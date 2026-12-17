// Threat: how monster encounters scale with the party.
//
// A battle encounter with a "table" ([{ "id": "wolf_pup", "weight": 3 }, …]) builds its fight at the moment it starts:
//   1. Threat = the levels of every living PC + half the levels of every living pet and NPC ally (escorts, called
//      creatures), rounded down. Then a SURGE: a 25% chance to add 5, rolled again after every success (so +5 one
//      fight in four, +10 one in sixteen…). Plus the encounter's "threatBonus", the party's gear/buff "threat" and
//      the Endless Dungeon's depth. At least 1. The breakdown is shown in the log when the battle starts.
//   2. Roll the table for a monster. A monster costs its base level (at least 1) × its rank's threat factor
//      (normal 1, elite 2, boss 5). If it costs more than the threat left, discard it and roll again among cheaper
//      monsters. (If even the cheapest costs too much, the first monster is that one anyway.) Subtract its cost.
//   3. While threat is left: with EXTRA_MONSTER_CHANCE (halved after every extra monster) roll another monster the
//      same way; otherwise (or if nothing is cheap enough) a random monster already in the fight gains a level,
//      costing 1 threat.
//   Level band: a table can hold monsters from level 1 to the top of the game, so the party's level picks which ones
//   come up. Monsters whose base level is more than LEVEL_REACH above the party's highest-level member (plus any
//   encounter or depth bonus) are left out (a surge then means more or tougher-levelled monsters, not a far
//   higher-level kind), and monsters more than FADE_BELOW levels under it are rolled at FADE_WEIGHT of their weight, so
//   as the party levels up it meets the tougher variants.
// Bosses (and monsters marked "unique") appear at most once per fight.
// "first": a monster id that always starts the fight instead of the first roll (e.g. the boss of a lair). It still costs threat.
// The monsters on one table should be variations on a theme (wolf pup, grey wolf, scarfaced wolf, pack alpha…).

import { derive, rankOf, creatureSheet } from './combat/rules.js';
import { playerSheet } from './gear.js';
import { livingPcs, partyMembers, partyPets } from './party.js';
import { random, weightedPick } from './rng.js';
import { dungeonThreat } from './dungeon.js';
import { encounterTable } from './mobTables.js';

export const SURGE_CHANCE = 0.25;         // chance of a threat surge; rolled again after every success
export const SURGE_AMOUNT = 5;            // threat added by each surge
const MAX_SURGES = 8;
export const EXTRA_MONSTER_CHANCE = 0.5;  // halved each time an extra monster joins
const MAX_STEPS = 500;
export const LEVEL_REACH = 2;   // monsters up to this many levels above the party's top level can come up
export const FADE_BELOW = 5;    // monsters more than this many levels under it…
export const FADE_WEIGHT = 0.3; // …are rolled at this share of their weight

/**
 * The party's part of the threat: { pcs (levels of living PCs), others (levels of living pets and NPC allies),
 * half (others / 2, rounded down), total (pcs + half) }. The Dead don't count.
 */
export function partyThreat(db, state) {
  const level = (m) => derive(playerSheet(db, m)).level;
  const pcs = livingPcs(state).reduce((n, m) => n + level(m), 0);
  let others = partyPets(state).filter((p) => !p.dead).reduce((n, m) => n + level(m), 0);
  for (const id of state.party?.followers ?? []) { const npc = db.npcs?.[id]; if (npc) others += derive(creatureSheet(npc)).level; } // escorted NPCs
  for (const c of state.party?.companions ?? []) others += Number(c.level ?? 0); // called creatures
  const half = Math.floor(others / 2);
  const top = livingPcs(state).reduce((n, m) => Math.max(n, level(m)), 0);
  return { pcs, others, half, total: pcs + half, top };
}

/** The party's threat level without surges or bonuses (living PCs + half of pets and NPC allies). */
export const partyLevel = (db, state) => partyThreat(db, state).total;

/** How many threat surges this fight: 25% for the first, rolled again after each one. */
export function rollSurges(rng = random) {
  let n = 0;
  while (n < MAX_SURGES && rng() < SURGE_CHANCE) n++;
  return n;
}

/** "Threat 14: PCs 8 + pets & allies 3 (half of 6) + surge 5 − gear 2" from a breakdown. */
export function describeThreat(b) {
  const parts = [`PCs ${b.pcs}`];
  if (b.others) parts.push(`+ pets & allies ${b.half} (half of ${b.others})`);
  if (b.surges) parts.push(`+ ${b.surges > 1 ? `${b.surges} surges` : 'surge'} ${b.surges * SURGE_AMOUNT}`);
  const signed = (label, v) => { if (v) parts.push(`${v > 0 ? '+' : '−'} ${label} ${Math.abs(v)}`); };
  signed('encounter', b.bonus); signed('gear', b.gear); signed('depth', b.depth);
  return `⚖️ Threat ${b.total}: ${parts.join(' ')}${b.floored ? ' (at least 1)' : ''}`;
}

/** What a monster costs from the threat budget. */
export function threatCost(monster) {
  return Math.max(1, Math.floor(Number(monster?.level ?? 0))) * rankOf(monster).threat;
}

const isUnique = (m) => m?.rank === 'boss' || m?.unique === true;

/**
 * Keep a table's rows within reach of the party: drop monsters above `maxLevel` (keeping the lowest if that would
 * leave nothing), and fade those far below it.
 */
export function levelBand(db, rows, maxLevel) {
  const base = (r) => Math.max(1, Math.floor(Number(db.monsters[r.id]?.level ?? 0)));
  let inReach = rows.filter((r) => base(r) <= maxLevel);
  if (!inReach.length && rows.length) { const low = Math.min(...rows.map(base)); inReach = rows.filter((r) => base(r) === low); }
  const top = maxLevel - LEVEL_REACH;
  return inReach.map((r) => (base(r) < top - FADE_BELOW ? { ...r, weight: Number(r.weight ?? 1) * FADE_WEIGHT } : r));
}

/** Extra threat from the party's gear and buffs ("threat" bonuses on every living PC and pet; can be negative). */
export function partyGearThreat(db, state) {
  const members = state.companions || state.pets ? partyMembers(state) : [state.player];
  return members.filter((m) => m && !m.dead).reduce((sum, m) => sum + Number(derive(playerSheet(db, m)).threat ?? 0), 0);
}

/**
 * Build a fight from an encounter's table.
 * Returns { threat (starting value), partyLevel, monsters: [{ id, level }] }.
 */
export function generateMonsters(db, state, enc, rng = random) {
  const pt = partyThreat(db, state);
  const rows = levelBand(db, encounterTable(db, enc).filter((r) => db.monsters?.[r.id] && (r.weight ?? 1) > 0),
    pt.top + LEVEL_REACH + Math.max(0, Number(enc.threatBonus ?? 0) + dungeonThreat(db, state)));
  const surges = rollSurges(rng);
  const b = { ...pt, surges, bonus: Number(enc.threatBonus ?? 0), gear: partyGearThreat(db, state), depth: dungeonThreat(db, state) };
  const raw = pt.total + surges * SURGE_AMOUNT + b.bonus + b.gear + b.depth;
  const start = Math.max(1, raw);
  const breakdown = { ...b, total: start, floored: raw < 1 };
  const party = pt.total;
  if (!rows.length && !db.monsters?.[enc.first]) return { threat: start, partyLevel: party, breakdown, monsters: [] };

  let threat = start;
  const picked = [];
  const cost = (r) => threatCost(db.monsters[r.id]);
  const allowed = () => rows.filter((r) => !(isUnique(db.monsters[r.id]) && picked.some((p) => p.id === r.id)));

  // Roll the table; if the result costs more than the threat left, roll again among cheaper monsters.
  const roll = () => {
    let pool = allowed();
    for (let i = 0; i < MAX_STEPS && pool.length; i++) {
      const row = weightedPick(pool);
      if (cost(row) <= threat) return row;
      pool = pool.filter((r) => cost(r) < cost(row));
    }
    return null;
  };

  // The first monster always appears (the cheapest one if nothing fits).
  const fixed = enc.first && db.monsters?.[enc.first] ? { id: enc.first } : null;
  const first = fixed ?? roll() ?? [...allowed()].sort((a, b) => cost(a) - cost(b))[0];
  picked.push({ id: first.id, level: Math.floor(Number(db.monsters[first.id].level ?? 0)) });
  threat = Math.max(0, threat - cost(first));

  let extraChance = EXTRA_MONSTER_CHANCE;
  for (let i = 0; threat > 0 && i < MAX_STEPS; i++) {
    const row = rng() < extraChance ? roll() : null;
    if (row) {
      picked.push({ id: row.id, level: Math.floor(Number(db.monsters[row.id].level ?? 0)) });
      threat -= cost(row);
      extraChance /= 2;
    } else {
      picked[Math.floor(rng() * picked.length)].level += 1;
      threat -= 1;
    }
  }
  return { threat: start, partyLevel: party, breakdown, monsters: picked };
}
