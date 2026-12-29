// ============================================================================
//  PARTY SKILLS — the utility skills that work for the whole party or on the road
// ============================================================================
//
// Passive (always on, no TU):
//   haggling     shops sell 1% cheaper and buy 1% dearer per level (the party's best)            shop.js
//   stealth      encounter threat −1% per level, every living PC and companion adds theirs       threat.js
//   diplomacy    reputation gains +3% per level (the party's best)                               reputation.js
//   pathfinding  +1% per level to find a Discovery on each Explore (the party's best)            game.js
//   survival     environmental debuffs (weather, heat, spores…) hit 3% softer per level for that
//                character, and they have +2% per level to shrug one off; the party leader's Survival
//                also cuts the Dark band's extra threat by 3% per level                            gear.js, effects.js, light.js
//   animal_handling  the character's pets: +1 to their three primary attributes and +0.5 to the
//                other five per level                                                            party.js
//   nemesis_<type>   +1% damage dealt to, and 1% less damage taken from, creatures of that mob type
//                per level (Beast Nemesis, Undead Nemesis…)                                       gear.js, combat
//
// Active (1 TU; a character needs at least one level to use them. A skill marked "untrained": true would let anyone try):
//   lockpicking  locked chests (items with "lock": { "level", "table" }) and lock spots in encounters
//                ("gathering": [{ "skill": "lockpicking", "level": 6, "table": "…" }])
//   first_aid    tends the party: a Linen Bandage on each hurt member (+1 healing per level) and a
//                10% + 5% per level chance per member to clear one debuff
//   tracking     pick a monster that hunts this zone; on a success it's found and the fight starts
//
// Everything reads skill levels through skillLevel(), so gear, classes, potions and talents count.

import { skillLevel } from './skills.js';
import { partyPcs, partyPeople, leaderOf } from './party.js';
import { mobTypeOf } from './combat/rules.js';

export const HAGGLE_PER_LEVEL = 0.01;
export const HAGGLE_CAP = 0.5;
export const STEALTH_PER_LEVEL = 0.01;
export const STEALTH_CAP = 0.75;
export const DIPLOMACY_PER_LEVEL = 0.03;
export const PATHFINDING_PER_LEVEL = 0.01;
export const SURVIVAL_SOFTEN_PER_LEVEL = 0.03;
export const SURVIVAL_AVOID_PER_LEVEL = 0.02;
export const NEMESIS_PER_LEVEL = 0.01;
export const ANIMAL_PRIMARY_PER_LEVEL = 1;
export const ANIMAL_OTHER_PER_LEVEL = 0.5;

// Lockpicking: 70% at the lock's level, +5% per level above (max 95%), −12% per level below (min 3%).
export const LOCK_BASE_ODDS = 0.7;
export const LOCK_ABOVE = 0.05;
export const LOCK_BELOW = 0.12;
export const LOCK_MIN = 0.03;
export const LOCK_MAX = 0.95;
/** Lock levels for chests of each rarity. */
export const CHEST_LOCK_LEVELS = { common: 1, uncommon: 4, rare: 8, epic: 13, legendary: 19 };

// First Aid
export const FIRST_AID_BANDAGE = 'linen_bandage';
export const FIRST_AID_CURE_BASE = 0.1;
export const FIRST_AID_CURE_PER_LEVEL = 0.05;
export const FIRST_AID_HEAL_PER_LEVEL = 1;

// Tracking: 30% + 5% per level, −15% for an elite (5%–90%).
export const TRACK_BASE = 0.3;
export const TRACK_PER_LEVEL = 0.05;
export const TRACK_ELITE = -0.15;
export const TRACK_MIN = 0.05;
export const TRACK_MAX = 0.9;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lv = (db, pc, id) => (pc ? skillLevel(db, pc, id).total : 0);

/** The best level of a skill among the party's living PCs and companions. */
export function partyBest(db, state, skillId) {
  return Math.max(0, ...partyPeople(state).filter((m) => m && !m.dead).map((m) => lv(db, m, skillId)));
}

/** The sum of a skill's levels across the party's living PCs and companions. */
export function partySum(db, state, skillId) {
  return partyPeople(state).filter((m) => m && !m.dead).reduce((n, m) => n + lv(db, m, skillId), 0);
}

/** Haggling: { buy: price multiplier (≤ 1), sell: multiplier (≥ 1), level }. */
export function haggleRates(db, state) {
  const level = partyBest(db, state, 'haggling');
  const cut = clamp(level * HAGGLE_PER_LEVEL, 0, HAGGLE_CAP);
  return { level, buy: 1 - cut, sell: 1 + cut };
}

/** Stealth: the share of threat removed (0–0.75), from every living party member's Stealth. */
export function stealthCut(db, state) {
  return clamp(partySum(db, state, 'stealth') * STEALTH_PER_LEVEL, 0, STEALTH_CAP);
}

/** Diplomacy: multiplier on reputation gains (never on losses). */
export const diplomacyFactor = (db, state) => 1 + partyBest(db, state, 'diplomacy') * DIPLOMACY_PER_LEVEL;

/** Pathfinding: extra chance each Explore turns up a Discovery. */
export const pathfindingBonus = (db, state) => partyBest(db, state, 'pathfinding') * PATHFINDING_PER_LEVEL;

/** Survival, for one character: { soften: share of an environmental debuff's numbers removed, avoid: chance to shrug it off }. */
export function survivalOf(db, pc) {
  const level = lv(db, pc, 'survival');
  return { level, soften: clamp(level * SURVIVAL_SOFTEN_PER_LEVEL, 0, 1), avoid: clamp(level * SURVIVAL_AVOID_PER_LEVEL, 0, 0.95) };
}

/** Survival of the party leader: the share of the Dark band's extra threat it removes. */
export const leaderSurvivalCut = (db, state) => survivalOf(db, leaderOf(state)).soften;

/** Is a buff an environmental one (weather, heat, cold, spores…) that Survival softens? */
export const isEnvironmental = (def) => Boolean(def?.environmental);

/** Nemesis skills: { mobType: share } for a character (e.g. { undead: 0.03 }). */
export function nemesisOf(db, pc) {
  const out = {};
  if (!pc || pc.isPet) return out;
  for (const type of Object.keys(db.mobTypes ?? {})) {
    const n = lv(db, pc, `nemesis_${type}`);
    if (n > 0) out[type] = n * NEMESIS_PER_LEVEL;
  }
  return out;
}

/**
 * The Nemesis multiplier on one hit: the attacker's bonus against the defender's mob type, and the defender's guard
 * against the attacker's. Combatants carry `nemesis` (set from their sheet) and `mobType`.
 */
export function nemesisMultiplier(attacker, defender) {
  const dealt = Number(attacker?.nemesis?.[defender?.mobType] ?? 0);
  const guard = Number(defender?.nemesis?.[attacker?.mobType] ?? 0);
  const boss = defender?.rank === 'boss' ? Number(attacker?.derived?.bossDamage ?? 0) : 0; // "bossDamage" bonus
  return Math.max(0, (1 + dealt) * (1 - guard) * (1 + boss));
}

/** A combatant's mob type, for Nemesis: a monster's own type (or its race's), a PC's race's. */
export function combatantMobType(db, entry, kind) {
  if (kind === 'pc') return db.races?.[entry?.race]?.mobType ?? 'humanoid';
  return mobTypeOf(entry);
}

/** Lockpicking odds for a skill level against a lock level. */
export function lockOdds(level, lockLevel) {
  const d = Number(level) - Number(lockLevel);
  return clamp(LOCK_BASE_ODDS + (d >= 0 ? LOCK_ABOVE * d : LOCK_BELOW * d), LOCK_MIN, LOCK_MAX);
}

/** First Aid cure chance per party member at a skill level. */
export const firstAidCure = (level) => clamp(FIRST_AID_CURE_BASE + FIRST_AID_CURE_PER_LEVEL * level, 0, 1);

/** Tracking odds against one monster. */
export function trackOdds(level, monster) {
  return clamp(TRACK_BASE + TRACK_PER_LEVEL * level + (monster?.rank === 'elite' ? TRACK_ELITE : 0), TRACK_MIN, TRACK_MAX);
}

/** PCs in the party, for the skills screen. */
export const partyPcList = (state) => partyPcs(state);
