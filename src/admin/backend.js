// Where admin edits are saved. Each backend has the same shape:
//   save(kind, entry, { file }), remove(kind, id) and saveConfig(changes) (game.json settings; null removes one)
// On the public playtest server, an admin's edits are committed to GitHub by the server (serverBackend below).

// ---- Dev: writes real files through the dev-server plugin (scripts/admin-plugin.js) ----

async function post(action, body) {
  const res = await fetch(`/__admin/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!json.ok) throw new Error(json.error ?? 'Save failed');
  return json;
}

export const fileBackend = {
  id: 'files',
  local: false,
  describe: (file) => `Saves to content/${file}`,
  save: (kind, entry, { file }) => post('save', { kind, entry, file }),
  saveMany: (items) => post('save-many', { items }),
  remove: (kind, id) => post('delete', { kind, id }),
  saveConfig: (changes) => post('save-config', { changes }),
};

// ---- Built game (no dev server): keeps changes in this browser, with export ----

const OVERRIDES_KEY = 'text-rpg-admin-overrides';

export function loadOverrides() {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDES_KEY)) ?? {};
  } catch {
    return {};
  }
}

function storeOverrides(overrides) {
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides)); // throws if storage is unavailable
}

const strip = (entry) => Object.fromEntries(Object.entries(entry).filter(([k]) => !k.startsWith('_')));

export const browserBackend = {
  id: 'browser',
  local: true,
  describe: () => 'Saves in this browser only (no dev server). Use Export in the Content view to copy changes into your files.',
  async save(kind, entry, { file }) {
    const overrides = loadOverrides();
    (overrides[kind] ??= {})[entry.id] = { ...strip(entry), _file: `${kind}/${file}` };
    storeOverrides(overrides);
  },
  async saveMany(items) {
    for (const item of items) await this.save(item.kind, item.entry, { file: item.file });
  },
  async remove(kind, id) {
    const overrides = loadOverrides();
    (overrides[kind] ??= {})[id] = null; // null = deleted
    storeOverrides(overrides);
  },
  async saveConfig(changes) {
    const overrides = loadOverrides();
    overrides.config = { ...(overrides.config ?? {}), ...changes };
    storeOverrides(overrides);
  },
  count() {
    return Object.values(loadOverrides()).reduce((n, entries) => n + Object.keys(entries).length, 0);
  },
  discard() {
    try { localStorage.removeItem(OVERRIDES_KEY); } catch {}
  },
  exportText() {
    const lines = [];
    for (const [kind, entries] of Object.entries(loadOverrides())) {
      if (kind === 'config') {
        const set = Object.fromEntries(Object.entries(entries).filter(([, v]) => v !== null));
        const removed = Object.keys(entries).filter((k) => entries[k] === null);
        lines.push(`// game.json: set these settings${removed.length ? ` (and remove: ${removed.join(', ')})` : ''}\n${JSON.stringify(set, null, 2)}\n`);
        continue;
      }
      for (const [id, entry] of Object.entries(entries)) {
        if (entry === null) {
          lines.push(`// DELETED: ${kind} "${id}"\n`);
          continue;
        }
        const { _file, ...data } = entry;
        lines.push(`// ${_file ?? `${kind}/${id}.json`}\n${JSON.stringify(data, null, 2)}\n`);
      }
    }
    return lines.join('\n');
  },
};

// ---- The public playtest server: an admin's edits are committed to the GitHub repository (server/worker.js) ----
// The commit redeploys the site in a couple of minutes. Until then the admin's own browser shows the edits from a
// short-lived local copy, which stops applying as soon as a build newer than the edit is running.

const SERVER_EDITS_KEY = 'text-rpg-admin-server-edits';
const BUILD_TIME = Number(import.meta.env.VITE_BUILD_TIME ?? 0);

function readServerEdits() { try { return JSON.parse(localStorage.getItem(SERVER_EDITS_KEY)) ?? []; } catch { return []; } }
function rememberServerEdit(apply) {
  const list = readServerEdits().filter((e) => e.at > BUILD_TIME);
  list.push({ at: Date.now(), ...apply });
  try { localStorage.setItem(SERVER_EDITS_KEY, JSON.stringify(list)); } catch { /* storage full: the deploy brings it */ }
}

/** Edits saved since this build: as overrides, like the browser backend's (see loadContent). */
export function pendingServerOverrides() {
  const list = readServerEdits().filter((e) => e.at > BUILD_TIME);
  try { localStorage.setItem(SERVER_EDITS_KEY, JSON.stringify(list)); } catch {}
  const out = {};
  for (const e of list) {
    if (e.config) out.config = { ...(out.config ?? {}), ...e.config };
    for (const { kind, entry, id, file } of e.entries ?? []) (out[kind] ??= {})[entry?.id ?? id] = entry ? { ...strip(entry), _file: `${kind}/${file}` } : null;
  }
  return out;
}

async function serverPost(body) {
  const res = await fetch('/api/admin/content', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!json.ok) throw new Error(json.error ?? 'Save failed');
  return json;
}

export const serverBackend = {
  id: 'server',
  local: false,
  describe: () => 'Saves to the GitHub repository; the playtest redeploys with it in about 2 minutes.',
  async save(kind, entry, { file }) {
    const r = await serverPost({ action: 'save', kind, entry: strip(entry), file });
    rememberServerEdit({ entries: [{ kind, entry, file: file || `${entry.id}.json` }] });
    return r;
  },
  async saveMany(items) {
    const r = await serverPost({ action: 'save-many', items: items.map((i) => ({ ...i, entry: strip(i.entry) })) });
    rememberServerEdit({ entries: items.map((i) => ({ kind: i.kind, entry: i.entry, file: i.file || `${i.entry.id}.json` })) });
    return r;
  },
  async remove(kind, id, { file } = {}) {
    const rel = String(file ?? '').startsWith(`${kind}/`) ? file.slice(kind.length + 1) : file;
    const r = await serverPost({ action: 'delete', kind, id, file: rel });
    rememberServerEdit({ entries: [{ kind, id, file: rel }] });
    return r;
  },
  async saveConfig(changes) {
    const r = await serverPost({ action: 'save-config', changes });
    rememberServerEdit({ config: changes });
    return r;
  },
};
