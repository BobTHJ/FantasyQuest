// Dev-server plugin: the game server's save storage. Each character's save is a JSON file in /saves
// (next to /content), plus an index listing the characters. Runs during `npm run dev`.
// A real game server later only has to answer the same small API (and add player accounts).
//
// GET    /api/saves               -> { index, slots: { id: state } }   everything, loaded once at startup
// PUT    /api/saves/index         { active, slots: [...] }             the character list (POST too, for a beacon)
// PUT    /api/saves/slot/<id>     <state>                              one character's save
// POST   /api/saves/slot/<id>     <state>                              same (for navigator.sendBeacon on page close)
// DELETE /api/saves/slot/<id>                                          delete a character's save
// GET    /api/saves/rev           -> { revs: { id: n } }               each save's revision (a resumed tab checks it)
// GET    /api/saves/slot/<id>     -> { data, rev }                     one character's save
// PUT/POST …/slot/<id>?rev=N: refused (409, { conflict }) if the save has moved past N (played elsewhere)

import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SLOT_ID = /^[a-z0-9_-]{1,40}$/;
const MAX_BODY = 20 * 1024 * 1024;

export function savePlugin({ savesDir }) {
  return {
    name: 'rpg-save-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/saves', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://x');
          const parts = url.pathname.split('/').filter(Boolean); // [] | ['index'] | ['slot', id]
          if (req.method === 'GET' && parts.length === 0) return send(res, 200, { ok: true, ...(await readAll(savesDir)), revs: await readRevs(savesDir) });
          if (req.method === 'GET' && parts[0] === 'rev' && parts.length === 1) return send(res, 200, { ok: true, revs: await readRevs(savesDir) });
          if (parts[0] === 'index' && parts.length === 1 && (req.method === 'PUT' || req.method === 'POST')) { // POST: a beacon on page close
            const index = JSON.parse(await readBody(req));
            if (!index || !Array.isArray(index.slots)) throw httpError(400, 'Bad index');
            await writeJson(savesDir, 'index.json', index);
            return send(res, 200, { ok: true });
          }
          if (parts[0] === 'slot' && parts.length === 2) {
            const id = parts[1];
            if (!SLOT_ID.test(id)) throw httpError(400, 'Bad character id');
            if (req.method === 'GET') {
              const data = JSON.parse(await readFile(path.join(savesDir, `${id}.json`), 'utf8'));
              return send(res, 200, { ok: true, data, rev: (await readRevs(savesDir))[id] ?? 0 });
            }
            if (req.method === 'PUT' || req.method === 'POST') {
              const raw = await readBody(req);
              JSON.parse(raw); // must be valid JSON
              const revs = await readRevs(savesDir);
              const base = url.searchParams.get('rev');
              if (base != null && revs[id] != null && Number(base) !== revs[id]) return send(res, 409, { ok: false, conflict: true, rev: revs[id], error: 'Played elsewhere: sync first.' });
              await writeJson(savesDir, `${id}.json`, raw);
              revs[id] = (revs[id] ?? 0) + 1;
              await writeJson(savesDir, '_revs.meta', revs);
              return send(res, 200, { ok: true, rev: revs[id] });
            }
            if (req.method === 'DELETE') {
              await rm(path.join(savesDir, `${id}.json`), { force: true });
              return send(res, 200, { ok: true });
            }
          }
          throw httpError(404, 'Unknown save request');
        } catch (err) {
          send(res, err.status ?? 500, { ok: false, error: err.message });
        }
      });
    },
  };
}

async function readRevs(savesDir) {
  try { return JSON.parse(await readFile(path.join(savesDir, '_revs.meta'), 'utf8')); } catch { return {}; }
}

async function readAll(savesDir) {
  await mkdir(savesDir, { recursive: true });
  let index = null;
  const slots = {};
  for (const name of await readdir(savesDir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(await readFile(path.join(savesDir, name), 'utf8'));
      if (name === 'index.json') index = data;
      else slots[name.slice(0, -5)] = data;
    } catch { /* a damaged file is skipped */ }
  }
  return { index, slots };
}

// Write to a temporary file, then rename over the old one, so a crash never leaves half a save.
async function writeJson(dir, name, data) {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  const tmp = `${file}.tmp`;
  await writeFile(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, file);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(httpError(413, 'Save too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
