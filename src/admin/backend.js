// Where admin edits are saved. Each backend has the same shape:
//   save(kind, entry, { file }), remove(kind, id) and saveConfig(changes) (game.json settings; null removes one)
// Later, a server backend with an admin login can be added here.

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

// ---- AI (dev server only: the API key lives in .env.local on your computer) ----

let statusPromise = null;

/** { configured, model, devServer } — cached for the page's lifetime. */
export function aiStatus() {
  statusPromise ??= (import.meta.env.DEV
    ? fetch('/__admin/ai-status').then((r) => r.json()).then((j) => ({ ...j, devServer: true }))
    : Promise.resolve({ configured: false, devServer: false })
  ).catch(() => ({ configured: false, devServer: false }));
  return statusPromise;
}

/** One Claude API call, relayed by the dev server. Returns { content, stop_reason, usage, model }. */
export function callAi(request) {
  return post('generate', request);
}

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
