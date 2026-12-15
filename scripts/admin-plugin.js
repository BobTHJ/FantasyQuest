// Dev-server plugin that lets admin mode save content straight into /content.
// Only active during `npm run dev` (Vite only listens on your own computer by default).
// When the game later gets a real server and admin login, that server takes over this job.
//
// POST /__admin/save       { kind, entry, file? }  -> update the entry where it lives, or add it to `file`
// POST /__admin/save-many  { items: [{ kind, entry, file? }] }
// POST /__admin/save-config { changes: { startLocation, respawnLocation, gearModifiers: { chance, secondChance, shopChance } } }  (game.json; null removes a setting)
// POST /__admin/delete     { kind, id }            -> remove the entry (deletes the file if it becomes empty)
// GET  /__admin/ai-status                          -> is an API key set up?
// POST /__admin/generate   { system, messages, tools, tool_choice } -> relays to the Claude API
//
// The API key is read from .env.local on your computer and never sent to the browser.

import { readdir, readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';

const ID = /^[a-z0-9_]+$/;
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const API_VERSION = '2026-10-21';
const KIND = /^[A-Za-z0-9_-]+$/; // content folder names: lootTables, mobTypes, bodyTypes…

export function adminPlugin({ contentDir, env = {} }) {
  return {
    name: 'rpg-admin-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__admin', async (req, res) => {
        try {
          if (req.method === 'GET' && req.url === '/ai-status') {
            return send(res, 200, { ok: true, configured: Boolean(env.ANTHROPIC_API_KEY), model: env.RPG_AI_MODEL || DEFAULT_MODEL });
          }
          if (req.method !== 'POST') throw httpError(405, 'POST only');
          const body = JSON.parse((await readBody(req)) || '{}');
          let result;
          if (req.url === '/save') result = await save(contentDir, body);
          else if (req.url === '/save-many') result = await saveMany(contentDir, body);
          else if (req.url === '/delete') result = await remove(contentDir, body);
          else if (req.url === '/save-config') result = await saveConfig(contentDir, body);
          else if (req.url === '/generate') result = await generate(env, body);
          else throw httpError(404, 'Unknown admin action');
          send(res, 200, { ok: true, ...result });
        } catch (err) {
          send(res, err.status ?? 500, { ok: false, error: err.message });
        }
      });
    },
  };
}

async function save(contentDir, { kind, entry, file }) {
  checkKind(kind);
  if (!entry || !ID.test(entry.id ?? '')) throw httpError(400, 'Entry needs a valid "id"');
  const clean = stripInternal(entry);

  const found = await findEntry(contentDir, kind, entry.id);
  if (found) {
    const data = Array.isArray(found.data) ? found.data.map((e, i) => (i === found.index ? clean : e)) : clean;
    await writeJson(found.file, data);
    return { file: rel(contentDir, found.file) };
  }

  const target = safePath(contentDir, kind, file || `${entry.id}.json`);
  let existing;
  try {
    existing = JSON.parse(await readFile(target, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const data = existing === undefined ? clean : Array.isArray(existing) ? [...existing, clean] : [existing, clean];
  await mkdir(path.dirname(target), { recursive: true });
  await writeJson(target, data);
  return { file: rel(contentDir, target) };
}

// Admin Settings: merge changes into content/game.json (a null value removes that setting).
const CONFIG_KEYS = ['startLocation', 'respawnLocation', 'gearModifiers'];
async function saveConfig(contentDir, { changes = {} }) {
  const file = path.join(contentDir, 'game.json');
  const data = JSON.parse(await readFile(file, 'utf8'));
  for (const [k, v] of Object.entries(changes)) {
    if (!CONFIG_KEYS.includes(k)) throw httpError(400, `Unknown setting "${k}"`);
    if (k === 'gearModifiers') {
      // { chance, secondChance }: shares between 0 and 1
      const ok = v === null || (v && typeof v === 'object' && !Array.isArray(v)
        && Object.entries(v).every(([kk, n]) => ['chance', 'secondChance', 'shopChance'].includes(kk) && typeof n === 'number' && n >= 0 && n <= 1));
      if (!ok) throw httpError(400, 'Bad value for "gearModifiers"');
    } else if (v !== null && !ID.test(String(v))) throw httpError(400, `Bad value for "${k}"`);
    if (v === null) delete data[k];
    else data[k] = v;
  }
  await writeJson(file, data);
  return { file: 'game.json' };
}

async function saveMany(contentDir, { items = [] }) {
  const files = [];
  for (const item of items) files.push((await save(contentDir, item)).file);
  return { files };
}

// Relays one request to the Claude API, adding the key, model and limits here on the server side.
async function generate(env, { system, messages, tools, tool_choice }) {
  const key = env.ANTHROPIC_API_KEY;
  if (!key) throw httpError(400, 'No API key. Add ANTHROPIC_API_KEY to .env.local, then restart npm run dev.');
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${key}`,
    'anthropic-version': API_VERSION,
  };
  if (env.ANTHROPIC_WORKSPACE_ID) headers['anthropic-workspace-id'] = env.ANTHROPIC_WORKSPACE_ID;

  const baseUrl = (env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: env.RPG_AI_MODEL || DEFAULT_MODEL,
      max_tokens: Number(env.RPG_AI_MAX_TOKENS) || 16000,
      system,
      messages,
      tools,
      tool_choice,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw httpError(res.status, `Claude API error (${res.status}): ${data?.error?.message ?? res.statusText}`);
  return { content: data.content, stop_reason: data.stop_reason, usage: data.usage, model: data.model };
}

async function remove(contentDir, { kind, id }) {
  checkKind(kind);
  const found = await findEntry(contentDir, kind, id);
  if (!found) throw httpError(404, `No ${kind} entry "${id}" found`);
  const remaining = Array.isArray(found.data) ? found.data.filter((_, i) => i !== found.index) : [];
  if (remaining.length) await writeJson(found.file, remaining);
  else await unlink(found.file);
  return { file: rel(contentDir, found.file) };
}

async function findEntry(contentDir, kind, id) {
  for (const file of await listJson(path.join(contentDir, kind))) {
    const data = JSON.parse(await readFile(file, 'utf8'));
    const list = Array.isArray(data) ? data : [data];
    const index = list.findIndex((e) => e?.id === id);
    if (index >= 0) return { file, data, index };
  }
  return null;
}

async function listJson(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listJson(full)));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

function safePath(contentDir, kind, file) {
  const base = path.resolve(contentDir, kind);
  const target = path.resolve(base, file);
  if (!target.startsWith(base + path.sep) || !target.endsWith('.json')) throw httpError(400, `Bad file name "${file}"`);
  return target;
}

function checkKind(kind) {
  if (!KIND.test(kind ?? '')) throw httpError(400, `Bad content kind "${kind}"`);
}

function stripInternal(entry) {
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !key.startsWith('_')));
}

const writeJson = (file, data) => writeFile(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
const rel = (contentDir, file) => path.relative(contentDir, file).split(path.sep).join('/');

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
