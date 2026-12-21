// ============================================================================
//  SAVES — characters (save slots), stored on the game server, or in the browser when there is none.
// ============================================================================
//
// Each character is its own game with its own save. An index lists them:
//   { active: "c1", slots: [{ id, name, race, level, location, updatedAt, creating? }] }
//
// WHERE SAVES LIVE
// - On the GAME SERVER when it answers /api/saves (during `npm run dev`: scripts/save-plugin.js keeps them as JSON
//   files in /saves). initSaves() loads the index and every character once at startup; after that everything runs
//   from that copy in memory, and changes are sent to the server in the background (each save at most every
//   SEND_DELAY ms, and right away when the page is hidden or closed).
// - In the BROWSER (localStorage) when there's no server (a static build, the published preview, tests):
//   "text-rpg-saves" = the index, "text-rpg-save:<id>" = each character.
// The first time the server is used, characters already saved in this browser are copied up to it (the browser
// copies stay as a backup). The single save from before characters ("text-rpg-save") becomes the first character.

export const SAVE_VERSION = 1;
const LEGACY_KEY = 'text-rpg-save';
const INDEX_KEY = 'text-rpg-saves';
const slotKey = (id) => `${LEGACY_KEY}:${id}`;
const API = '/api/saves';
let SEND_DELAY = 800;

let mode = 'local';  // 'server' | 'local'
let memory = null;   // server mode: { index, slots: { id: state } }
const pending = new Map(); // server mode: what still has to be sent: 'index' | slot id -> timer
let onStatus = null; // (status) => void: 'saving' | 'saved' | 'error'
// Server mode: each character save's revision as this browser last knew it. A save is sent with it (?rev=N) and the
// server refuses it if the save has moved on since (played on another device): then onConflict(id) is called and
// the game must sync (resync()) before going on. checkSync() asks the server, cheaply, whether that has happened.
const revs = {};
let onConflict = null;
/** Get told when the server refuses a save because the character was played on another device. */
export const watchConflicts = (fn) => { onConflict = fn; };

/** Where saves go right now: 'server' or 'local' (this browser). */
export const saveMode = () => mode;
/** Get told when background saving starts, finishes or fails (for a status line). */
export const watchSaves = (fn) => { onStatus = fn; };

/**
 * Call once at startup, before loadSave(): use the game server if it answers, else this browser.
 * Resolves to 'server' or 'local'.
 * Options (the public playtest server, with accounts): sendDelay — wait this long after the last change before
 * sending a save (fewer database writes; still sent at once when the page is hidden or closed); askImport(count) —
 * resolves true to copy this browser's characters into an account that has none yet (else they're copied silently).
 */
export async function initSaves({ sendDelay = null, askImport = null } = {}) {
  if (sendDelay != null) SEND_DELAY = sendDelay;
  if (typeof fetch === 'undefined') return mode;
  try {
    const r = await fetch(API, { cache: 'no-store' });
    const data = r.ok ? await r.json() : null;
    if (!data?.ok) throw new Error('no save server');
    mode = 'server';
    memory = { index: data.index ?? { active: null, slots: [] }, slots: data.slots ?? {} };
    Object.assign(revs, data.revs ?? {});
    if (!data.index && Object.keys(memory.slots).length) { // characters saved, but their list never arrived: rebuild it
      const ids = Object.keys(memory.slots);
      memory.index = { active: ids[0], slots: ids.map((id) => ({ id, ...summarize(memory.slots[id]) })) };
      queue('index');
    } else if (!data.index) { // first time on this server: bring this browser's characters along (asking first, with accounts)
      const count = readLocalIndex().slots.length;
      if (count && (!askImport || (await askImport(count)))) uploadLocalSaves();
      else queue('index'); // an empty character list, so the question isn't asked again
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => flushAll(true)); // closing: only a beacon is sure to go out
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(false); }); // hidden: a normal send, so its new revision comes back
    }
  } catch {
    mode = 'local';
  }
  return mode;
}

// ---- Storage, either kind ----

const storage = () => (typeof localStorage === 'undefined' ? null : localStorage);

function readIndex() {
  if (mode === 'server') return memory.index;
  return readLocalIndex();
}

function writeIndex(index) {
  if (mode === 'server') { memory.index = index; queue('index'); return; }
  try { storage()?.setItem(INDEX_KEY, JSON.stringify(index)); } catch {}
}

function readSlot(id) {
  if (mode === 'server') return memory.slots[id] ? structuredClone(memory.slots[id]) : null;
  const raw = storage()?.getItem(slotKey(id));
  return raw ? JSON.parse(raw) : null;
}

function writeSlot(id, state) {
  if (mode === 'server') { memory.slots[id] = structuredClone(state); queue(id); return; }
  storage()?.setItem(slotKey(id), JSON.stringify(state));
}

function removeSlot(id) {
  if (mode === 'server') {
    delete memory.slots[id];
    clearTimeout(pending.get(id));
    pending.delete(id);
    send('DELETE', `${API}/slot/${id}`);
    return;
  }
  try { storage()?.removeItem(slotKey(id)); } catch {}
}

/** The browser's own index (moving the pre-characters single save into slot c1 the first time). */
function readLocalIndex() {
  try {
    const ls = storage();
    if (!ls) return { active: null, slots: [] };
    let index = JSON.parse(ls.getItem(INDEX_KEY) ?? 'null');
    if (!index) {
      index = { active: null, slots: [] };
      const legacy = ls.getItem(LEGACY_KEY);
      if (legacy) {
        ls.setItem(slotKey('c1'), legacy);
        ls.removeItem(LEGACY_KEY);
        index = { active: 'c1', slots: [{ id: 'c1', ...summarize(JSON.parse(legacy)) }] };
      }
      ls.setItem(INDEX_KEY, JSON.stringify(index));
    }
    return index;
  } catch {
    return { active: null, slots: [] };
  }
}

/** First use of the server: copy this browser's characters up (they stay in the browser as a backup). */
function uploadLocalSaves() {
  const local = readLocalIndex();
  if (!local.slots.length) return;
  for (const s of local.slots) {
    try {
      const raw = storage()?.getItem(slotKey(s.id));
      if (raw) { memory.slots[s.id] = JSON.parse(raw); queue(s.id); }
    } catch {}
  }
  memory.index = { active: local.active, slots: local.slots.filter((s) => memory.slots[s.id]) };
  queue('index');
}

// ---- Sending to the server ----

function queue(key) {
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => sendKey(key), SEND_DELAY));
}

function sendKey(key, beacon = false) {
  pending.delete(key);
  if (key === 'index') return send('PUT', `${API}/index`, memory.index, beacon);
  if (memory.slots[key]) return send('PUT', `${API}/slot/${key}${revs[key] != null ? `?rev=${revs[key]}` : ''}`, memory.slots[key], beacon, key);
  return null;
}

let inFlight = 0;
function send(method, url, body, beacon = false, slotId = null) {
  const json = body === undefined ? undefined : JSON.stringify(body);
  // On page close only a beacon (POST) is sure to go out.
  if (beacon && json && typeof navigator !== 'undefined' && navigator.sendBeacon) {
    navigator.sendBeacon(url, new Blob([json], { type: 'application/json' }));
    return null;
  }
  inFlight++;
  onStatus?.('saving');
  return fetch(url, { method, headers: json ? { 'Content-Type': 'application/json' } : {}, body: json, keepalive: !beacon && (json?.length ?? 0) < 60000 })
    .then((r) => r.json())
    .then((r) => {
      if (r?.conflict && slotId) { // played on another device since this browser's copy: don't overwrite, sync
        if (--inFlight === 0) onStatus?.('saved');
        clearTimeout(pending.get(slotId));
        pending.delete(slotId);
        onConflict?.(slotId);
        return;
      }
      if (!r?.ok) throw new Error(r?.error ?? 'save failed');
      if (slotId && r.rev != null) revs[slotId] = r.rev;
      if (--inFlight === 0) onStatus?.('saved');
    })
    .catch(() => { inFlight = Math.max(0, inFlight - 1); onStatus?.('error'); });
}

/**
 * Has the active character been saved from another device since this browser's copy? Resolves true if so (then call
 * resync() before letting play go on), false if this copy is current (or there's no server).
 */
export async function checkSync() {
  if (mode !== 'server') return false;
  try {
    const r = await fetch(`${API}/rev`, { cache: 'no-store' });
    const data = r.ok ? await r.json() : null;
    if (!data?.ok) return false;
    const active = memory.index?.active;
    if (!active) return false;
    const server = data.revs?.[active];
    return server != null && server !== (revs[active] ?? null);
  } catch {
    return false; // offline: carry on; the server still refuses a stale save
  }
}

/** Throw away this browser's copy (and any unsent changes) and load everything fresh from the server. */
export async function resync() {
  if (mode !== 'server') return false;
  const r = await fetch(API, { cache: 'no-store' });
  const data = r.ok ? await r.json() : null;
  if (!data?.ok) return false;
  for (const t of pending.values()) clearTimeout(t);
  pending.clear();
  const active = memory.index?.active;
  memory = { index: data.index ?? { active: null, slots: [] }, slots: data.slots ?? {} };
  if (active && memory.slots[active]) memory.index.active = active; // stay on the character this tab was playing
  for (const k of Object.keys(revs)) delete revs[k];
  Object.assign(revs, data.revs ?? {});
  return true;
}

/** Send everything still waiting (page hidden / closed: as beacons). */
export function flushAll(beacon = false) {
  if (mode !== 'server') return;
  for (const key of [...pending.keys()]) { clearTimeout(pending.get(key)); sendKey(key, beacon); }
}

// ---- Characters ----

/** What the character list shows about a save. */
function summarize(state) {
  return {
    name: state?.player?.name ?? '?',
    race: state?.player?.race ?? null,
    level: state?.player?.stats?.level ?? 0,
    location: state?.location ?? null,
    updatedAt: Date.now(),
    ...(state?.creating ? { creating: true } : {}),
  };
}

/** Every saved character: { active, slots: [{ id, name, race, level, location, updatedAt, creating? }] }. */
export function listCharacters() {
  return structuredClone(readIndex());
}

/** Make a new, empty character slot active (its state is saved on the next save()). */
export function newCharacterSlot() {
  const index = readIndex();
  let n = index.slots.length + 1;
  while (index.slots.some((s) => s.id === `c${n}`)) n++;
  const id = `c${n}`;
  index.slots.push({ id, name: 'New character', creating: true, updatedAt: Date.now() });
  index.active = id;
  writeIndex(index);
  return id;
}

/** Switch the active character. Returns its saved state (or null if it can't be read). */
export function selectCharacter(id) {
  const index = readIndex();
  if (!index.slots.some((s) => s.id === id)) return null;
  index.active = id;
  writeIndex(index);
  return loadSave();
}

/** Delete a character for good. */
export function deleteCharacter(id) {
  const index = readIndex();
  index.slots = index.slots.filter((s) => s.id !== id);
  if (index.active === id) index.active = index.slots[0]?.id ?? null;
  writeIndex(index);
  removeSlot(id);
  return index.active;
}

/** The active character's saved state, or null. */
export function loadSave() {
  try {
    const index = readIndex();
    if (!index.active) return null;
    return migrate(readSlot(index.active));
  } catch {
    return null;
  }
}

/** Save the active character (creating its slot if there is none yet). */
export function save(state) {
  try {
    if (mode === 'local' && !storage()) return; // Node / no storage: the game still runs
    const index = readIndex();
    if (!index.active) { newCharacterSlot(); return save(state); }
    writeSlot(index.active, state);
    index.slots = index.slots.map((s) => (s.id === index.active ? { id: s.id, ...summarize(state) } : s));
    writeIndex(index);
  } catch {
    // Storage full or unavailable (private mode…) — the game still runs.
  }
}

// When the save format changes, bump SAVE_VERSION and upgrade old saves here
// so players don't lose progress.
function migrate(state) {
  if (!state || typeof state !== 'object') return null;
  // if (state.version === 1) { ...upgrade to 2...; state.version = 2; }
  if (state.version !== SAVE_VERSION) return null;
  return state;
}

// ---- Races unlocked for this player (all characters) ----
// A race with "unlock": { faction, rank } becomes playable for every character of a player once one of them reaches
// that rank with the faction (raceUnlocks.js). The list lives in the index, so it follows the account to any device.
let memoryUnlocks = []; // no storage at all (Node, tests): kept for this run only

/** Races this player has unlocked: [race id]. */
export function unlockedRaces() {
  if (mode === 'local' && !storage()) return [...memoryUnlocks];
  return [...(readIndex().unlockedRaces ?? [])];
}

/** Add races to this player's unlocked list. Returns the ones that were new. */
export function unlockRaces(ids) {
  const have = new Set(unlockedRaces());
  const added = ids.filter((id) => !have.has(id));
  if (!added.length) return [];
  if (mode === 'local' && !storage()) { memoryUnlocks = [...have, ...added]; return added; }
  const index = readIndex();
  index.unlockedRaces = [...have, ...added];
  writeIndex(index);
  return added;
}

/** Every saved character's state except the active one (for unlocks earned before this rule existed). */
export function otherSavedStates() {
  try {
    const index = readIndex();
    return index.slots.filter((s) => s.id !== index.active && !s.creating).map((s) => readSlot(s.id)).filter(Boolean);
  } catch {
    return [];
  }
}
