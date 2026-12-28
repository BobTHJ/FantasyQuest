// Threat: how monster encounters scale with the party.
//
// A battle encounter with a "table" ([{ "id": "wolf_pup", "weight": 3 }, …]) builds its fight at the moment it starts:
//   1. Threat = the party's levels: every living PC + half the levels of every living pet and NPC ally (escorts,
//      called creatures), rounded down. Then a DIFFICULTY roll scales it (DIFFICULTIES): an easy fight half the time
//      (50–95% of the party's levels), a medium one 35% of the time (95–105%), a hard one 15% of the time (105–150%),
//      rounded to the nearest whole number, times the encounter's "threatFactor" (default 1). Plus its "threatBonus", the party's gear/buff "threat" and the
//      Endless Dungeon's depth. At least 1. The breakdown is shown in the log when the battle starts.
//   2. Roll the table for a monster. A monster costs its base level (at least 1) × its rank's threat factor
//      (normal 1, elite 2, boss 5). If it costs more than the threat left, discard it and roll again among cheaper
//      monsters. (If even the cheapest costs too much, the first monster is that one anyway.) Subtract its cost.
//   3. While threat is left: with EXTRA_MONSTER_CHANCE (halved after every extra monster) roll another monster the
//      same way; otherwise (or if nothing is cheap enough) a random monster already in the fight gains a level,
//      costing 1 threat.
// Bosses (and monsters marked "unique") appear at most once per fight.
// "first": a monster id that always starts the fight instead of the first roll (e.g. the boss of a lair). It still costs threat.
// The monsters on one table should be variations on a theme (wolf pup, grey wolf, scarfaced wolf, pack alpha…).

import { derive, rankOf, creatureSheet } from './combat/rules.js';
import { playerSheet } from './gear.js';
import { livingPcs, partyCompanions, partyMembers, partyPets } from './party.js';
import { random, weightedPick } from './rng.js';
import { dungeonThreat } from './dungeon.js';
import { encounterTable } from './mobTables.js';
import { lightRows, lightThreat } from './light.js';
import { stealthCut } from './partySkills.js';

// How hard a fight is: how often each comes up (weight) and the share of the party's levels it's worth (min–max).
export const DIFFICULTIES = [
  { id: 'easy', label: 'easy', weight: 50, min: 0.5, max: 0.95 },
  { id: 'medium', label: 'medium', weight: 35, min: 0.95, max: 1.05 },
  { id: 'hard', label: 'hard', weight: 15, min: 1.05, max: 1.5 },
];
export const EXTRA_MONSTER_CHANCE = 0.5;  // halved each time an extra monster joins
const MAX_STEPS = 500;

/**
 * The party's part of the threat: { pcs (levels of living PCs), others (levels of living pets, companions and NPC allies),
 * half (others / 2, rounded down), total (pcs + half) }. The Dead don't count.
 */
export function partyThreat(db, state) {
  const level = (m) => derive(playerSheet(db, m)).level;
  const pcs = livingPcs(state).reduce((n, m) => n + level(m), 0);
  let others = [...partyPets(state), ...partyCompanions(state)].filter((p) => !p.dead).reduce((n, m) => n + level(m), 0);
  for (const id of state.party?.followers ?? []) { const npc = db.npcs?.[id]; if (npc) others += derive(creatureSheet(npc)).level; } // escorted NPCs
  for (const c of state.party?.companions ?? []) others += Number(c.level ?? 0); // called creatures
  const half = Math.floor(others / 2);
  return { pcs, others, half, total: pcs + half };
}

/** The party's threat level before difficulty and bonuses (living PCs + half of pets and NPC allies). */
export const partyLevel = (db, state) => partyThreat(db, state).total;

/** This fight's difficulty: { id, label, factor } (factor: the share of the party's levels, e.g. 0.82). */
export function rollDifficulty(rng = random) {
  let r = rng() * DIFFICULTIES.reduce((n, d) => n + d.weight, 0);
  const d = DIFFICULTIES.find((x) => (r -= x.weight) < 0) ?? DIFFICULTIES[DIFFICULTIES.length - 1];
  return { id: d.id, label: d.label, factor: d.min + rng() * (d.max - d.min) };
}

/** "Threat 14: a hard fight, 118% of the party's levels 11 (PCs 8 + pets & allies 3, half of 6) − gear 2". */
export function describeThreat(b) {
  const party = b.others ? `PCs ${b.pcs} + pets & allies ${b.half}, half of ${b.others}` : `PCs ${b.pcs}`;
  const parts = b.difficulty
    ? [`${/^[aeiou]/.test(b.difficulty.label) ? 'an' : 'a'} ${b.difficulty.label} fight, ${Math.round(b.difficulty.factor * 100)}% of the party's levels ${b.total0 ?? b.pcs} (${party}) = ${b.scaled}`]
    : [party];
  const signed = (label, v) => { if (v) parts.push(`${v > 0 ? '+' : '−'} ${label} ${Math.abs(v)}`); };
  signed('encounter', b.bonus); signed('gear', b.gear); signed('depth', b.depth); signed('the dark', b.dark); signed('stealth', b.stealth);
  return `⚖️ Threat ${b.total}: ${parts.join(' ')}${b.floored ? ' (at least 1)' : ''}`;
}

/** What a monster costs from the threat budget. */
export function threatCost(monster) {
  return Math.max(1, Math.floor(Number(monster?.level ?? 0))) * rankOf(monster).threat;
}

const isUnique = (m) => m?.rank === 'boss' || m?.unique === true;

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
  const rows = [...encounterTable(db, enc), ...(encounterTable(db, enc).length ? lightRows(db, state, enc) : [])].filter((r) => db.monsters?.[r.id] && (r.weight ?? 1) > 0);
  const pt = partyThreat(db, state);
  const difficulty = rollDifficulty(rng);
  // "threatFactor" on the encounter (e.g. 2 for a zone-state quest's fight): the party's share is multiplied after the roll.
  const scaled = Math.round(pt.total * difficulty.factor * Math.max(0.1, Number(enc.threatFactor ?? 1)));
  const b = { ...pt, total0: pt.total, difficulty, scaled, bonus: Number(enc.threatBonus ?? 0), gear: partyGearThreat(db, state), depth: dungeonThreat(db, state), dark: lightThreat(db, state, scaled) };
  // Stealth (partySkills.js): every living party member's Stealth takes 1% per level off the threat.
  const sneak = stealthCut(db, state);
  b.stealth = sneak > 0 ? -Math.round((scaled + b.bonus + b.gear + b.depth + b.dark) * sneak) : 0;
  const raw = scaled + b.bonus + b.gear + b.depth + b.dark + b.stealth;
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
