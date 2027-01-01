// ============================================================================
//  LOOT — loot tables, loot calls, and what monsters drop.
// ============================================================================
//
// A LOOT TABLE (content/lootTables/, hidden from players) is a weighted list:
//   { "id": "wolf_parts", "name": "Wolf parts", "entries": [
//       { "item": "wolf_pelt", "weight": 6, "count": [1, 2] },   an item (count: number or [min, max])
//       { "table": "rare_trinkets", "weight": 1 },               a roll on another (sub-)table
//       { "nothing": true, "weight": 4 }                         no drop (sets the odds of nothing)
//   Any entry can have "conditions": it's only in the running when they pass. Rolls that don't know the party's state
//   (none today besides shops) leave conditional entries out.
//   ] }
// Each roll picks ONE entry, weighted. Weight defaults to 1.
//
// A LOOT CALL says how to use a table (anywhere loot drops):
//   { "table": "wolf_parts",       which table (or "entries": [...] for an inline table)
//     "rolls": 1,                  how many rolls (default 1)
//     "extraRollChance": 0.25,     chance of one additional roll (default 0)
//     "chance": 0.5,               chance the call happens at all (default 1)
//     "rollChance": 0.7 }          chance each roll finds anything (default 1; gathering odds, skills.js)
//
// WHERE LOOT COMES FROM
//   - A monster's built-in table: its "loot" (a loot call, usually with inline "entries").
//   - Its "extraLoot": a list of further loot calls, each rolled on its own (e.g. a boss's guaranteed trophy in
//     "loot" plus a chance at a rare pelt: "extraLoot": [{ "table": "pristine_wolf_pelt", "chance": 0.5 }]).
//   - Its mob type's table: content/mobTypes/<type>.json "loot". Rolled with the type's "chance"
//     (default DEFAULT_TYPE_LOOT_CHANCE); a monster can override with "typeLootChance".
//   - Its race's table: content/races/<race>.json "loot" (e.g. wolves drop pelts). Rolled with the race's
//     "chance" (default DEFAULT_RACE_LOOT_CHANCE); a monster can override with "raceLootChance".
//     Rolled as well as the mob type's table, so beasts share fangs and wolves add pelts.
//   - The mob type's "extraLoot": more loot calls for every monster of that type (like a monster's own extraLoot).
//   - The battle location's "extraLoot": loot calls for every monster killed there (the Blackroot Mire's 2% Dragon Sign).
//   - The zone's table: the battle location's "zone" -> content/zones/<zone>.json "loot".
//     Rolled with the zone's "chance" (default DEFAULT_ZONE_LOOT_CHANCE); override with "zoneLootChance".
//   - GLOBAL tables: any loot table with "global": { "chance": 0.01 } (optional "rolls", "extraRollChance", "conditions")
//     is rolled for every monster killed anywhere in the game. A monster can override with "globalLootChance".
//     "minLevel" / "maxLevel" limit it to monsters of those levels (the monster's level, not the party's).
//   - Any encounter or choice: the effect { "type": "rollLoot", "table": "...", "rolls": 1, ... }.
// Monster loot drops when the player wins; monsters that fled drop nothing.

import { checkAll } from './conditions.js';
import { random } from './rng.js';

export const DEFAULT_TYPE_LOOT_CHANCE = 0.5;
export const DEFAULT_RACE_LOOT_CHANCE = 0.5;
export const DEFAULT_ZONE_LOOT_CHANCE = 0.05;
export const DEFAULT_GLOBAL_LOOT_CHANCE = 0.01;
const MAX_DEPTH = 8; // sub-table nesting limit (the content check also catches loops)

/** Roll a loot call. Returns [{ item, count }] (same items merged). */
export function rollLootCall(db, call, rng = random, luck = 0, state = null) {
  if (!call) return [];
  if (call.chance != null && rng() >= call.chance) return [];
  const table = call.entries ? { entries: call.entries } : db.lootTables?.[call.table];
  if (!table) return [];
  let rolls = Math.max(0, Math.floor(call.rolls ?? 1));
  if (call.extraRollChance && rng() < call.extraRollChance) rolls += 1;
  // Luck (a character stat): a chance of one more roll on this table. Only when the call happens at all.
  const lucky = luck > 0 && rolls > 0 && rng() < luck;
  if (lucky) rolls += 1;
  const drops = [];
  for (let i = 0; i < rolls; i++) {
    if (call.rollChance != null && rng() >= call.rollChance) continue; // this roll finds nothing
    drops.push(...rollTable(db, table, rng, 0, state)); // state: entries with conditions
  }
  const out = merge(drops);
  if (lucky) out.lucky = true; // callers can say so in the log
  return out;
}

/** One roll on a table: picks one entry (recursing into sub-tables). */
export function rollTable(db, table, rng = random, depth = 0, state = null) {
  if (!table || depth > MAX_DEPTH) return [];
  const entries = (table.entries ?? []).filter((e) => !e?.conditions?.length || (state && checkAll(state, e.conditions, { db })));
  const entry = pickWeighted(entries, rng);
  if (!entry || entry.nothing) return [];
  if (entry.table) {
    const rolls = Math.max(1, Math.floor(entry.rolls ?? 1));
    const out = [];
    for (let i = 0; i < rolls; i++) out.push(...rollTable(db, db.lootTables?.[entry.table], rng, depth + 1, state));
    return out;
  }
  if (entry.item) return [{ item: entry.item, count: rollCount(entry.count, rng) }];
  return [];
}

/** The loot calls for one defeated monster, fought at `location`. */
export function monsterLootCalls(db, monster, location, state = null, level = monster?.level) {
  if (!monster) return [];
  const calls = [];
  if (monster.loot && (monster.loot.entries?.length || monster.loot.table)) calls.push(monster.loot);
  for (const call of monster.extraLoot ?? []) if (call?.table || call?.entries?.length) calls.push(call);
  const type = db.mobTypes?.[monster.type ?? monster._raceType];
  const race = db.races?.[monster.race];
  // "typeLoot": false (on the monster or its race) skips the mob type's drops, e.g. no rat tails from Vermin slimes and beetles
  const noTypeLoot = monster.typeLoot === false || (monster.typeLoot === undefined && race?.typeLoot === false);
  if (type?.loot && !noTypeLoot) calls.push({ ...type.loot, chance: monster.typeLootChance ?? type.loot.chance ?? DEFAULT_TYPE_LOOT_CHANCE });
  for (const call of noTypeLoot ? [] : type?.extraLoot ?? []) if (call?.table || call?.entries?.length) calls.push(call); // e.g. humanoids' patterns
  if (race?.loot) calls.push({ ...race.loot, chance: monster.raceLootChance ?? race.loot.chance ?? DEFAULT_RACE_LOOT_CHANCE });
  for (const call of location?.extraLoot ?? []) if (call?.table || call?.entries?.length) calls.push(call);
  const zone = db.zones?.[location?.zone];
  if (zone?.loot) calls.push({ ...zone.loot, chance: monster.zoneLootChance ?? zone.loot.chance ?? DEFAULT_ZONE_LOOT_CHANCE });
  for (const table of globalTables(db)) {
    const g = table.global;
    if (g.conditions?.length && !(state && checkAll(state, g.conditions, { db }))) continue; // e.g. only while wearing a Wayfinding Compass
    const lvl = Number(level ?? 0);
    if ((g.minLevel != null && lvl < g.minLevel) || (g.maxLevel != null && lvl > g.maxLevel)) continue; // the monster's level, e.g. sets of tougher gear
    calls.push({ table: table.id, rolls: g.rolls, extraRollChance: g.extraRollChance, chance: monster.globalLootChance ?? g.chance ?? DEFAULT_GLOBAL_LOOT_CHANCE });
  }
  return calls;
}

/** Chance (0–1) of each entry per roll, for the editor: [{ entry, chance }] */
export function entryChances(entries = []) {
  const total = entries.reduce((s, e) => s + Math.max(0, Number(e.weight ?? 1) || 0), 0);
  return entries.map((entry) => ({ entry, chance: total ? Math.max(0, Number(entry.weight ?? 1) || 0) / total : 0 }));
}

function pickWeighted(entries, rng) {
  const weight = (e) => Math.max(0, Number(e?.weight ?? 1) || 0);
  const total = entries.reduce((s, e) => s + weight(e), 0);
  if (total <= 0) return null;
  let roll = rng() * total;
  for (const e of entries) {
    roll -= weight(e);
    if (roll < 0) return e;
  }
  return entries[entries.length - 1];
}

function rollCount(count, rng) {
  if (Array.isArray(count)) {
    const [min, max] = count.map((n) => Math.max(0, Math.floor(Number(n) || 0)));
    return min + Math.floor(rng() * (Math.max(min, max) - min + 1));
  }
  return Math.max(1, Math.floor(Number(count ?? 1)) || 1);
}

function merge(drops) {
  const totals = new Map();
  for (const d of drops) if (d.count > 0) totals.set(d.item, (totals.get(d.item) ?? 0) + d.count);
  return [...totals].map(([item, count]) => ({ item, count }));
}

/** Loot tables marked global (rolled on every kill in the game). */
export function globalTables(db) {
  return Object.values(db.lootTables ?? {}).filter((t) => t.global && typeof t.global === 'object' && t.global.chance != null);
}
