// "References": which other content points at an entry, and how. Built from the content checker (validate.js), which
// already visits every reference by kind, so an item and a quest that happen to share an id aren't mixed up.

import { validate } from '../engine/validate.js';

const cache = new WeakMap(); // db → Map("kind/id" → [{ kind, id, how: Set }])

// "› goal 1 › item" → "goal 1 › item"; field names made readable ("offersQuests" → "offers quests").
function describeHow(rest) {
  const parts = rest.replace(/^[:\s›]+/, '').split(/\s*›\s*/).filter(Boolean)
    .map((p) => p.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
  return parts.join(' › ');
}

function buildIndex(db) {
  const index = new Map();
  const add = (toKind, toId, fromKind, fromId, how) => {
    const key = `${toKind}/${toId}`;
    const list = index.get(key) ?? index.set(key, []).get(key);
    let row = list.find((r) => r.kind === fromKind && r.id === fromId);
    if (!row) list.push(row = { kind: fromKind, id: fromId, how: new Set() });
    if (how) row.how.add(how);
  };
  validate(db, {
    onRef(at, kind, id) {
      const m = String(at).match(/^([A-Za-z]+)\/[^ ]+ \(([^)]+)\)(.*)$/);
      if (!m || !db[m[1]]?.[m[2]] || (m[1] === kind && m[2] === id)) return;
      add(kind, id, m[1], m[2], describeHow(m[3]));
    },
  });
  // The game settings (game.json) aren't an entry, but they can point at locations.
  for (const [key, label] of [['startLocation', 'start location'], ['respawnLocation', 'respawn location']]) {
    if (db.config?.[key]) add('locations', db.config[key], 'config', 'game', label);
  }
  return index;
}

/** Entries that reference this one: [{ kind, id, how: ['effects', 'conditions'] }], sorted by kind then name. */
export function referencesTo(db, kind, id) {
  if (!cache.has(db)) cache.set(db, buildIndex(db));
  return (cache.get(db).get(`${kind}/${id}`) ?? [])
    .map((r) => ({ ...r, how: [...r.how] }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || String(db[a.kind]?.[a.id]?.name ?? a.id).localeCompare(String(db[b.kind]?.[b.id]?.name ?? b.id)));
}
