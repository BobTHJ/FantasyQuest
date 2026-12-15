// ============================================================================
//  CLASSES — trained at NPC trainers by spending level points.
// ============================================================================
//
// A class (content/classes/):
//   { "id": "warrior", "name": "Warrior", "icon": "⚔️", "maxLevel": 10,     0 = unlimited levels
//     "attributePoints": [                     gained at EVERY level (default: 2 random points)
//       { "attribute": "strength" },                           a specific attribute
//       { "from": ["strength", "constitution"], "points": 1 }, a random one of these
//       { "random": true }                                     any attribute
//     ],
//     "abilities": [
//       { "name": "Toughness", "level": 1, "every": 3,        first at class level 1, again every 3 levels
//         "bonuses": { "hp": 2 } },                            stat boosts (see bonuses.js), × times received
//       { "name": "Thrown Practice", "level": 3, "bonuses": { "accuracy": 0.01 },
//         "conditions": [{ "type": "equippedTag", "tag": "thrown" }] },   only while the conditions hold
//       { "name": "Rage", "level": 2, "procs": [ ... ], "buffs": ["battle_focus"] }   procs/ongoing buffs (once)
//     ] }
// An NPC trains classes with "trains": ["warrior", "scout"].
//
// The player's classes: player.classes = { warrior: { level: 2, attributes: { strength: 2, constitution: 1 } } }
// Random attribute points are rolled when the level is trained and saved, so they never change.

import { copyDamageMods } from './combat/damageTypes.js';
import { random } from './rng.js';
import { checkAll } from './conditions.js';
import { addBonuses } from './bonuses.js';
import { grantedBuffs } from './buffs.js';

export const ATTRIBUTE_KEYS = ['strength', 'agility', 'dexterity', 'constitution', 'wisdom', 'intelligence', 'charisma', 'perception'];
export const DEFAULT_GRANTS = [{ random: true, points: 2 }];

export const grantsOf = (cls) => (Array.isArray(cls?.attributePoints) ? cls.attributePoints : DEFAULT_GRANTS);
export const maxLevelOf = (cls) => Math.max(0, Math.floor(Number(cls?.maxLevel ?? 0)));
export const classLevel = (player, id) => player?.classes?.[id]?.level ?? 0;

/** How many times an ability has been received at a class level. */
export function timesReceived(ability, level) {
  const first = Math.max(1, Math.floor(Number(ability?.level ?? 1)));
  if (level < first) return 0;
  const every = Math.floor(Number(ability?.every ?? 0));
  return every > 0 ? 1 + Math.floor((level - first) / every) : 1;
}

/** Abilities gained exactly at this level: [{ ability, nth }] */
export function abilitiesGainedAt(cls, level) {
  return (cls?.abilities ?? [])
    .filter((a) => timesReceived(a, level) > timesReceived(a, level - 1))
    .map((a) => ({ ability: a, nth: timesReceived(a, level) }));
}

/** Roll one level's attribute points: { strength: 1, agility: 1 } */
export function rollLevelGains(cls, rng = random) {
  const gains = {};
  for (const g of grantsOf(cls)) {
    const points = Math.max(0, Math.floor(Number(g.points ?? 1)));
    for (let i = 0; i < points; i++) {
      let attr = null;
      if (g.attribute) attr = g.attribute;
      else if (Array.isArray(g.from) && g.from.length) attr = g.from[Math.floor(rng() * g.from.length)];
      else attr = ATTRIBUTE_KEYS[Math.floor(rng() * ATTRIBUTE_KEYS.length)];
      if (attr) gains[attr] = (gains[attr] ?? 0) + 1;
    }
  }
  return gains;
}

/** Why the player can't train this class right now, or null if they can. */
export function trainBlocker(db, player, classId) {
  const cls = db.classes?.[classId];
  if (!cls) return 'Unknown class.';
  const max = maxLevelOf(cls);
  if (max && classLevel(player, classId) >= max) return `${cls.name ?? classId} is at its maximum level.`;
  if (!((player.levelPoints ?? 0) >= 1)) return `${player.name ?? 'This character'} needs a level point (earn levels with experience).`;
  return null;
}

/** Spend a level point to gain a level in a class. Returns { level, gains } or { error }. */
export function trainClass(db, player, classId, rng = random) {
  const error = trainBlocker(db, player, classId);
  if (error) return { error };
  const cls = db.classes[classId];
  const entry = ((player.classes ??= {})[classId] ??= { level: 0, attributes: {} });
  const gains = rollLevelGains(cls, rng);
  entry.level += 1;
  for (const [k, v] of Object.entries(gains)) entry.attributes[k] = (entry.attributes[k] ?? 0) + v;
  player.levelPoints -= 1;
  return { level: entry.level, gains };
}

/**
 * Apply the player's classes to a stat block: saved attribute points, ability bonuses (× times received,
 * when their conditions hold) and ability procs. Conditions see the player's gear and tags.
 */
export function applyClasses(db, sheet, player) {
  const out = { ...sheet, attributes: { ...(sheet.attributes ?? {}) }, mods: { ...(sheet.mods ?? {}) }, damageTypes: copyDamageMods(sheet.damageTypes), procs: [...(sheet.procs ?? [])] };
  for (const [classId, entry] of Object.entries(player?.classes ?? {})) {
    const cls = db.classes?.[classId];
    for (const [k, v] of Object.entries(entry.attributes ?? {})) out.attributes[k] = Number(out.attributes[k] ?? 20) + Number(v);
    if (!cls) continue;
    for (const ability of cls.abilities ?? []) {
      const times = timesReceived(ability, entry.level ?? 0);
      if (!times) continue;
      if (ability.conditions?.length && !checkAll({ player }, ability.conditions, { db })) continue;
      addBonuses(out, ability.bonuses, times);
      for (const proc of ability.procs ?? []) out.procs.push({ ...proc, source: ability.name ?? cls.name ?? classId });
    }
  }
  return out;
}

/**
 * Out-of-battle and crafting perks from class abilities ("perks" on an ability), added up over the character's classes
 * (numbers add per time received, true stays true, objects merge):
 *   "perks": {
 *     "craft":  { "alchemy": { "success": 0.1, "masterwork": 0.1, "extra": 0.25 } },  // per crafting skill
 *     "gather": { "archaeology": { "extraRoll": 0.2 } },                            // a chance of a second roll
 *     "repair": { "chance": 0.15, "noDestroy": true },                                // this character's repairs
 *     "partyBreakFactor": 0.5,      // the party's gear breaks this much as often (the lowest in the party counts)
 *     "noTaintOnBreak": true,       // this character's own gear gains no Taint when it breaks
 *     "potionPotency": 0.5          // potions this character uses in battle heal / restore MP this much more
 *   }
 */
export function classPerks(db, player) {
  const out = {};
  const merge = (into, add, times) => {
    for (const [k, v] of Object.entries(add ?? {})) {
      if (k === 'partyBreakFactor') into[k] = Math.min(into[k] ?? 1, Number(v));
      else if (v && typeof v === 'object') merge((into[k] ??= {}), v, times);
      else if (typeof v === 'boolean') into[k] = into[k] || v;
      else into[k] = Number(into[k] ?? 0) + Number(v) * times;
    }
  };
  for (const [classId, entry] of Object.entries(player?.classes ?? {})) {
    for (const ability of db.classes?.[classId]?.abilities ?? []) {
      const times = timesReceived(ability, entry.level ?? 0);
      if (times && ability.perks) merge(out, ability.perks, times);
    }
  }
  return out;
}

/** Ongoing buffs granted by class abilities. */
export function classBuffs(db, player) {
  const out = [];
  for (const [classId, entry] of Object.entries(player?.classes ?? {})) {
    const cls = db.classes?.[classId];
    for (const ability of cls?.abilities ?? []) {
      if (timesReceived(ability, entry.level ?? 0)) out.push(...grantedBuffs(ability, { fromClass: cls.name ?? classId }));
    }
  }
  return out;
}

/** "+1 STR · +1 of CON/STR/AGI · +1 random" for one level's attribute points. */
export function describeGrants(cls, shortNames = {}) {
  return grantsOf(cls).map((g) => {
    const n = Math.max(0, Math.floor(Number(g.points ?? 1)));
    if (g.attribute) return `+${n} ${shortNames[g.attribute] ?? g.attribute}`;
    if (Array.isArray(g.from) && g.from.length) return `+${n} ${g.from.length === 1 ? (shortNames[g.from[0]] ?? g.from[0]) : `random of ${g.from.map((a) => shortNames[a] ?? a).join('/')}`}`;
    return `+${n} random attribute${n === 1 ? '' : 's'}`;
  }).join(' · ');
}

/** "Level 1, then every 3 levels" */
export function describeSchedule(ability) {
  const first = Math.max(1, Math.floor(Number(ability?.level ?? 1)));
  const every = Math.floor(Number(ability?.every ?? 0));
  return every > 0 ? `Level ${first}, then every ${every === 1 ? 'level' : `${every} levels`}` : `Level ${first}`;
}
