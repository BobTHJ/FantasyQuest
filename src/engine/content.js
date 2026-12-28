// Turns the raw JSON files in /content into one database:
//   db.locations.village, db.monsters.wolf, db.items.herb, ...
//
// Rules:
// - The first folder under /content is the kind: content/monsters/*.json -> db.monsters
//   New folders become new kinds automatically (e.g. content/recipes/ -> db.recipes).
// - A file can hold one entry { "id": ... } or a list of entries [ {...}, {...} ].
//   Organize files however you like: one per entry, or one per region/theme.
// - content/game.json holds global settings (title, starting location).

export const CORE_KINDS = ['locations', 'encounters', 'monsters', 'items', 'npcs', 'lootTables', 'mobTypes', 'zones', 'buffs', 'tags', 'classes', 'actions', 'quests', 'factions', 'skills', 'companions', 'pets', 'bodyTypes', 'races', 'gearModifiers', 'objects', 'achievements', 'talents', 'feats', 'events', 'mobTables', 'monsterFamilies', 'itemSets', 'portraits'];

/** files: [{ path: 'monsters/wolf.json', data: <parsed JSON> }] (paths relative to /content) */
export function buildDatabase(files) {
  const db = { config: {} };
  for (const kind of CORE_KINDS) db[kind] = {};
  const errors = [];

  for (const { path, data } of files) {
    const parts = path.split('/');
    if (parts.length === 1) {
      if (path === 'game.json') Object.assign(db.config, data);
      else errors.push(`${path}: files directly in /content are ignored (put it in a folder like content/items/)`);
      continue;
    }
    const kind = parts[0];
    db[kind] ??= {};
    for (const entry of Array.isArray(data) ? data : [data]) {
      if (!entry || typeof entry.id !== 'string' || !entry.id) {
        errors.push(`${path}: an entry is missing its "id"`);
        continue;
      }
      const existing = db[kind][entry.id];
      if (existing) {
        errors.push(`${path}: duplicate ${kind} id "${entry.id}" (already defined in ${existing._file})`);
        continue;
      }
      db[kind][entry.id] = { ...entry, _file: path };
    }
  }
  linkRaces(db);
  linkMobTypeDamage(db);
  return { db, errors };
}

/**
 * Monsters/NPCs inherit their mob type's damage stats ("damageTypes" on the mob type, e.g. beasts are weak to fire).
 * Stored as _typeDamage (underscore fields are never saved back to content files).
 */
export function linkMobTypeDamage(db) {
  for (const kind of ['monsters', 'npcs']) {
    for (const e of Object.values(db[kind] ?? {})) {
      const mods = db.mobTypes?.[e.type ?? e._raceType]?.damageTypes;
      if (mods) e._typeDamage = mods;
      else delete e._typeDamage;
    }
  }
}

/**
 * RACES (content/races/): every creature has a "race" that gives its base attributes, cards, bonuses and mob type.
 *   { "id": "wolf", "name": "Wolf", "mobType": "beast", "attributes": { "agility": 24 },
 *     "deck": [{ "action": "lunge", "count": 2 }], "bonuses": { "xpGain": 0.05 }, "playable": false }
 * Monsters, NPCs and companions with a "race" get these as underscore fields (never saved back to content):
 * _raceAttributes (their own "attributes" override them), _raceDeck (added to their own "deck"),
 * _raceBonuses, _raceType (used when they have no "type"). Player characters keep their race id (pc.race) and
 * look it up directly (gear.js, deck.js). "playable" races can be chosen when starting a new game.
 */
export function linkRaces(db) {
  for (const kind of ['monsters', 'npcs', 'companions']) {
    for (const e of Object.values(db[kind] ?? {})) {
      const race = e.race && db.races?.[e.race];
      for (const k of ['_raceAttributes', '_raceDeck', '_raceBonuses', '_raceType']) delete e[k];
      if (!race) continue;
      if (race.attributes) e._raceAttributes = race.attributes;
      if (race.deck?.length) e._raceDeck = race.deck;
      if (race.bonuses) e._raceBonuses = race.bonuses;
      if (race.mobType) e._raceType = race.mobType;
    }
  }
}

/** Layer admin edits saved in the browser over the bundled content. null = deleted. */
export function applyOverrides(db, overrides = {}) {
  for (const [kind, entries] of Object.entries(overrides)) {
    // Admin Settings (game.json) saved in the browser: { startLocation, respawnLocation, … }; null removes a setting.
    if (kind === 'config') {
      for (const [k, v] of Object.entries(entries ?? {})) { if (v === null) delete db.config[k]; else db.config[k] = v; }
      continue;
    }
    db[kind] ??= {};
    for (const [id, entry] of Object.entries(entries)) {
      if (entry === null) delete db[kind][id];
      else db[kind][id] = { ...entry, id, _file: entry._file ?? `${kind}/${id}.json`, _changed: true };
    }
  }
  linkRaces(db);         // edited races / creatures
  linkMobTypeDamage(db); // edited monsters / mob types
  return db;
}
