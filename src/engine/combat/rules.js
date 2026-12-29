// ============================================================================
//  COMBAT RULES — every number and formula in one place. Tune the game here.
// ============================================================================
//
// All creatures (the player, NPCs, monsters) share one stat block. In content files:
//
//   "level": 1,
//   (Max HP = Constitution, plus any flat Max HP bonuses from gear and buffs)
//   "mp": 0,          base mana points (INT scales this)
//   "attributes": { "strength": 24, "agility": 30, ... }   missing ones default to AVERAGE
//   "attack": { "name": "Bite", "damage": [1, 3] }         the Basic Attack
//   "primaryAttributes": ["agility", ...]                  optional, monsters/NPCs (see Creature levels)
//
// Attribute scale (see ATTRIBUTE_SCALE): 0–5 Dismal · 6–15 Poor · 16–25 Average (humans: 20) · 26–35 Good ·
//   36–45 Great · 46–55 Superb · 56–65 Exceptional · 66–75 Heroic · 76–85 Legendary · 86–94 Mythic · 95+ God-like
// Most effects are a multiplier that is exactly 1 at 20 (average), e.g. ×1.25 at 30.
// AP values are fractional (shown to one decimal place).

import { addDamageMods, copyDamageMods } from './damageTypes.js';
import { addBonuses } from '../bonuses.js';

// Critical hits (Basic Attacks and card strikes). A crit's damage is normal damage × crit damage (200% to start).
// The target's crit avoidance is subtracted from the attacker's crit chance, and its crit resist from the
// attacker's crit damage (a crit never does less than normal damage).
export const BASE_CRIT_CHANCE = 0.05;
export const BASE_CRIT_DAMAGE = 2;

/** Is this hit a crit, and how hard? { chance, multiplier } for attacker a against target t (derived stats). */
export function critOdds(a, t) {
  const chance = Math.max(0, Math.min(1, Number(a?.critChance ?? BASE_CRIT_CHANCE) - Number(t?.critAvoidance ?? 0)));
  const multiplier = Math.max(1, Number(a?.critDamage ?? BASE_CRIT_DAMAGE) - Number(t?.critResist ?? 0));
  return { chance, multiplier };
}

/** Luck per point of Charisma above (or below) average: 0.001 = 0.1%. */
export const CHA_LUCK = 0.001;

/** Magical resistance per point of Wisdom above (or below) average: 0.001 = 0.1%. */
export const WIS_MAGIC_RESIST = 0.001;
import { random, createRng } from '../rng.js';

export const AVERAGE = 20;

// Attribute bands, 10 wide and centred on the tens (16–25 is Average around the human 20): [lowest value, name].
export const ATTRIBUTE_SCALE = [
  [0, 'Dismal'],       //  0–5
  [6, 'Poor'],         //  6–15
  [16, 'Average'],     // 16–25
  [26, 'Good'],        // 26–35
  [36, 'Great'],       // 36–45
  [46, 'Superb'],      // 46–55
  [56, 'Exceptional'], // 56–65
  [66, 'Heroic'],      // 66–75
  [76, 'Legendary'],   // 76–85
  [86, 'Mythic'],      // 86–94
  [95, 'God-like'],    // 95+
];

export const ATTRIBUTES = {
  strength:     { short: 'STR', about: 'Weapon damage, HP regeneration, encumbrance limit (½ × (STR + CON) + level: how heavy a character\'s gear can be)' },
  agility:      { short: 'AGI', about: 'Avoiding attacks, AP gained per round' },
  dexterity:    { short: 'DEX', about: 'Cheaper physical actions, initiative' },
  constitution: { short: 'CON', about: 'Max HP, resisting physical debuffs, encumbrance limit (½ × (STR + CON) + level)' },
  wisdom:       { short: 'WIS', about: 'MP regeneration, magical resistance (±0.1% per point from 20), arcana limit (½ × (CHA + WIS) + level: how magical a character\'s gear can be)' },
  intelligence: { short: 'INT', about: 'Max MP, spell damage' },
  charisma:     { short: 'CHA', about: 'Resisting magical debuffs, Luck (+0.1% per point above 20), arcana limit (½ × (CHA + WIS) + level)' },
  perception:   { short: 'PER', about: 'Initiative, AP gained per round' },
};

/** Starting stats for a new player. game.json can override any of these under "player". */
export const PLAYER_START = {
  name: 'Adventurer',
  icon: '🧍',
  level: 0,
  mp: 0,
  attributes: {},                       // all AVERAGE (20), so 20 Max HP
  attack: { name: 'Punch', damage: [1, 3] },
};

/** Basic Attack for creatures whose content doesn't define one. */
export const DEFAULT_ATTACK = { name: 'Attack', damage: [1, 3] };

// ---- Action Points ----

export const BASE_AP_PER_ROUND = 10;     // at average AGI and PER
export const BASE_INITIATIVE = 10;       // at average DEX and PER: a battle starts with 0–10 AP

/** Base AP cost of each action at average DEX. */
export const ACTION_COSTS = {
  attack: 10,
  advance: 5,
  withdraw: 5,
  flee: 7,
  delay: 3,
};

/** Delay: AP taken off the next action that isn't another Delay (to a minimum of 0). Delays add up. */
export const DELAY_DISCOUNT = 3;

/**
 * How much faster DEX makes physical actions. Cost = base ÷ speed, where
 * speed = 1 + (DEX − 20) / SPEED_DIVISOR.
 *   DEX 10 → costs 112%   DEX 20 → 100%   DEX 30 → 90%   DEX 50 → 75%   DEX 100 → 53%
 */
export const SPEED_DIVISOR = 90;
export const MIN_SPEED = 0.25;

// ---- Hitting and damage ----

export const BASE_HIT_CHANCE = 0.85;     // before the target's evasion
export const EVASION_DIVISOR = 250;      // evasion = (AGI − 20) / 250 → AGI 30: 4%, 50: 12%, 100: 32%
export const MIN_HIT = 0.05;
export const MAX_HIT = 0.95;

/** Generic attribute multiplier: 1 at average, ±25% per 10 points (×0.75 at 10, ×1.25 at 30, ×3 at 100). */
export const SCALE_DIVISOR = 40;

export const BASE_HP_REGEN = 2;          // HP per Explore/journey at average STR
export const BASE_MP_REGEN = 2;          // MP per Explore/journey at average WIS
export const COMBAT_MP_REGEN_SHARE = 0.5; // in battle, each new round restores this share of a creature's MP regeneration (at least 1 MP)
export const DEFEAT_HP_FRACTION = 0.5;

/** Debuff resistance: CON (physical) or CHA (magic) ÷ this. 20 → 10%, 100 → 50%, 200+ → immune. */
export const DEBUFF_RESIST_DIVISOR = 200;   // after losing, you wake up with this share of max HP

const scale = (value, divisor = SCALE_DIVISOR) => Math.max(0, 1 + (value - AVERAGE) / divisor);
const round2 = (x) => Math.round(x * 100) / 100;

/** A creature's mob type: its own "type", else its race's. */
export const mobTypeOf = (entry) => entry?.type ?? entry?._raceType ?? null;

export function attributesOf(sheet) {
  return Object.fromEntries(
    Object.keys(ATTRIBUTES).map((k) => [k, Number(sheet?.attributes?.[k] ?? AVERAGE)]),
  );
}

/** "Average", "Heroic"… for an attribute value (see ATTRIBUTE_SCALE). */
export function describeAttribute(value) {
  let name = ATTRIBUTE_SCALE[0][1];
  for (const [threshold, label] of ATTRIBUTE_SCALE) if (value >= threshold) name = label;
  return name;
}

/** Everything calculated from a stat block. */
export function derive(sheet) {
  const a = attributesOf(sheet);
  const mods = sheet?.mods ?? {}; // accuracy / dodge / damage from gear, buffs and class abilities
  // Max HP = CON (+ Max HP bonuses), Max MP = INT (+ MP bonuses); both ×2 for elites and ×5 for bosses.
  const maxHp = Math.max(1, Math.round((a.constitution + Number(sheet?.hpBonus ?? 0)) * Number(sheet?.hpMultiplier ?? 1)));
  const maxMp = Math.max(0, Math.round((a.intelligence + Number(sheet?.mp ?? 0)) * Number(sheet?.mpMultiplier ?? 1)));
  const physicalSpeed = Math.max(MIN_SPEED, scale(a.dexterity, SPEED_DIVISOR));
  return {
    level: Number(sheet?.level ?? 0),
    attributes: a,
    maxHp,                                                        // CON + Max HP bonuses
    maxMp,                                                        // INT + MP bonuses
    // AP: proportional to the average of the two attributes (20/20 → 10, 30/30 → 15, 10/10 → 5)
    // Gear, buffs and abilities can add to any of these directly (bonuses.js MOD_KEYS).
    initiative: round2(Math.max(1, BASE_INITIATIVE * (a.dexterity + a.perception) / (2 * AVERAGE) + Number(mods.initiative ?? 0))),
    apPerRound: round2(Math.max(1, BASE_AP_PER_ROUND * (a.agility + a.perception) / (2 * AVERAGE) + Number(mods.apPerRound ?? 0))),
    physicalSpeed,                                                // physical actions cost base ÷ this
    evasion: (a.agility - AVERAGE) / EVASION_DIVISOR + Number(mods.dodge ?? 0), // subtracted from attackers' hit chance
    accuracy: Number(mods.accuracy ?? 0),                         // added to this creature's hit chance
    damageBonus: Number(mods.damage ?? 0),                        // flat extra damage per hit
    critChance: BASE_CRIT_CHANCE + Number(mods.critChance ?? 0),  // chance an attack is a critical hit
    critDamage: BASE_CRIT_DAMAGE + Number(mods.critDamage ?? 0),  // crit damage multiplier (2 = 200%)
    critResist: Number(mods.critResist ?? 0),                     // subtracted from attackers' crit damage
    critAvoidance: Number(mods.critAvoidance ?? 0),               // subtracted from attackers' crit chance
    // Luck: chance of an extra roll on loot (see luck.js). Charisma adds 0.1% per point above 20 and takes it away
    // below 20, but Luck never goes under 0%.
    luck: Math.max(0, Number(mods.luck ?? 0) + (a.charisma - AVERAGE) * CHA_LUCK),
    xpGain: Number(mods.xpGain ?? 0),                            // +share of XP gained (races, gear)
    threat: Number(mods.threat ?? 0),
    fleeChance: Number(mods.fleeChance ?? 0),                    // added to the Flee roll (actions.js)
    handSize: Math.max(0, Math.floor(Number(mods.handSize ?? 0))), // extra cards in the opening hand
    healing: Number(mods.healing ?? 0),
    healingAbsorption: Math.max(-1, Number(mods.healingAbsorption ?? 0)), // healing received: heals on this creature × (1 + this)                          // bonus healing: heals this creature gives are × (1 + this)
    lightFloor: Number(mods.lightFloor ?? 0),                    // Light can't burn below this (light.js)
    lightSave: Number(mods.lightSave ?? 0),                      // chance an Explore burns no Light (light.js)
    darkThreat: Number(mods.darkThreat ?? 0),
    bossDamage: Number(mods.bossDamage ?? 0),                    // more damage against bosses (partySkills.js nemesisMultiplier)
    bossGold: Number(mods.bossGold ?? 0),                        // more gold from bosses' loot (battle.js)
    guildDiscount: Number(mods.guildDiscount ?? 0),              // off the Adventurers' Guild's prices (shop.js)
    challengeEase: Number(mods.challengeEase ?? 0),              // Story Challenge targets lowered by this (storyChallenge.js)                    // cut to the Dark band's extra threat (light.js)
    exploreBonus: Number(mods.exploreBonus ?? 0),                // chance an Explore counts twice toward travel                            // added to encounter threat rolls (threat.js)
    // Per damage type: bonus, multiplier, resistance, reduction. Wisdom adds magical resistance:
    // +0.1% per point above 20 (−0.1% per point below).
    damageTypes: addDamageMods(copyDamageMods(sheet?.damageTypes), { magical: { resistance: (a.wisdom - AVERAGE) * WIS_MAGIC_RESIST } }),
    damageMultiplier: Math.max(0, scale(a.strength) + Number(mods.physicalPower ?? 0)),                          // Basic Attack / weapon damage
    spellMultiplier: Math.max(0, scale(a.intelligence) + Number(mods.spellPower ?? 0)),                       // spells and magical card/item damage (procs.js "damage")
    physicalResist: Math.min(1, Math.max(0, a.constitution / DEBUFF_RESIST_DIVISOR + Number(mods.physicalResist ?? 0))), // chance to resist a physical debuff (CON 20 → 10%)
    magicResist: Math.min(1, Math.max(0, a.charisma / DEBUFF_RESIST_DIVISOR + Number(mods.magicResist ?? 0))),        // chance to resist a magic debuff (CHA 20 → 10%)
    hpRegen: Math.max(1, Math.round(BASE_HP_REGEN * scale(a.strength)) + Number(mods.hpRegen ?? 0)),
    mpRegen: maxMp > 0 ? Math.max(1, Math.round(BASE_MP_REGEN * scale(a.wisdom)) + Number(mods.mpRegen ?? 0)) : 0,
  };
}

// ---- Creature levels (monsters & NPCs) ----
//
// "attributes" in content are the creature's level-0 (base) values. For every level it gets:
//   +1 to a primary attribute (one of its top 3, picked at random), and
//   +1 to a random attribute (any of the 8, so it can land on a primary too).
// Primary = the 3 highest base attributes (missing ones count as AVERAGE; ties go to the
// one listed first in ATTRIBUTES), unless the content sets "primaryAttributes".
// The player doesn't use this rule.

export const LEVEL_PRIMARY_COUNT = 3;
export const LEVEL_PRIMARY_GAIN = 1;
export const LEVEL_RANDOM_GAIN = 1;

export function primaryAttributes(sheet) {
  const chosen = (sheet?.primaryAttributes ?? []).filter((k) => ATTRIBUTES[k]);
  if (chosen.length) return chosen;
  const a = attributesOf(sheet);
  return Object.keys(ATTRIBUTES).sort((x, y) => a[y] - a[x]).slice(0, LEVEL_PRIMARY_COUNT);
}

/** Attribute points gained from levels: { strength: 2, agility: 1, ... } */
export function levelGains(sheet, rng = random) {
  const keys = Object.keys(ATTRIBUTES);
  const primary = primaryAttributes(sheet);
  const gains = Object.fromEntries(keys.map((k) => [k, 0]));
  const levels = Math.max(0, Math.floor(Number(sheet?.level ?? 0)));
  for (let i = 0; i < levels; i++) {
    gains[primary[Math.floor(rng() * primary.length)]] += LEVEL_PRIMARY_GAIN;
    gains[keys[Math.floor(rng() * keys.length)]] += LEVEL_RANDOM_GAIN;
  }
  return gains;
}

/**
 * A monster/NPC content entry with its level gains added to its attributes.
 * Pass { rng: random } for a fresh roll (each monster spawned in a battle). Without it, the
 * roll is seeded by id + level, so displays (Bestiary, editor) show the same numbers every time.
 * Call once per creature: the result already includes the gains.
 */
export function creatureSheet(entry, { rng, level } = {}) {
  if (!entry) return entry;
  // level: spawn at a different level than the content says (threat-generated encounters level monsters up).
  const at = level == null ? entry : { ...entry, level };
  const rank = rankOf(entry);
  const gains = levelGains(at, rng ?? createRng(`${entry.id}:${at.level ?? 0}`));
  for (const k of Object.keys(gains)) gains[k] *= rank.multiplier; // elites/bosses gain more per level
  // Race (see content.js linkRaces): its attributes are the base, the creature's own override them.
  const base = attributesOf({ attributes: { ...(entry._raceAttributes ?? {}), ...(entry.attributes ?? {}) } });
  const attributes = Object.fromEntries(Object.keys(base).map((k) => [k, base[k] + gains[k]]));
  // Damage-type stats: the mob type's (e.g. beasts are weak to fire), then the creature's own.
  const damageTypes = addDamageMods(addDamageMods({}, entry._typeDamage), entry.damageTypes);
  const sheet = { ...at, attributes, levelGains: gains, damageTypes };
  if (entry._raceBonuses) addBonuses(sheet, entry._raceBonuses); // its race's bonuses
  if (entry.bonuses) addBonuses(sheet, entry.bonuses); // a monster's/NPC's own combat bonuses (crit chance, dodge…)
  if (rank.multiplier !== 1) { sheet.hpMultiplier = rank.multiplier; sheet.mpMultiplier = rank.multiplier; }
  // A creature's own "hpMultiplier" replaces its rank's (a one-on-one boss, like the Pit's champion, needs far less
  // than a boss built for a whole party).
  if (Number(entry.hpMultiplier) > 0) sheet.hpMultiplier = Number(entry.hpMultiplier);
  return sheet;
}

// ---- Monster ranks: elites and bosses ----
// multiplier: HP, MP, XP and level-up attribute gains. threat: how much of an encounter's threat they use per base level.
// extraHand / extraDraw: extra special-action cards at the start of battle / each round.
export const MONSTER_RANKS = {
  normal: { label: 'Normal', multiplier: 1, threat: 1, extraHand: 0, extraDraw: 0 },
  elite:  { label: 'Elite', badge: '★ Elite', multiplier: 2, threat: 2, extraHand: 1, extraDraw: 0 },
  boss:   { label: 'Boss',  badge: '☠ Boss',  multiplier: 5, threat: 5, extraHand: 2, extraDraw: 1 },
};
export const rankOf = (entry) => MONSTER_RANKS[entry?.rank] ?? MONSTER_RANKS.normal;

// ---- Experience and levels (player characters) ----
//
// A killed creature is worth XP_PER_KILL + XP_PER_KILL_LEVEL × its level; one that fled is worth
// FLED_CREATURE_XP of that. A share = the total ÷ party members who didn't die (fled ones count).
// Members who fled get FLED_MEMBER_SHARE of a share; the rest of their share goes to the members who
// stayed (split equally), and the dead get nothing. If nobody is still standing (everyone fled or died),
// the battle wasn't won and no one gets XP.
// Fractional XP is fine.
// Total XP to reach level n = XP_LEVEL_STEP × n(n+1)/2  → 10, 30, 60, 100, 150, ...
// Each level gained gives LEVEL_POINTS_PER_LEVEL level point(s), spent on class training.

export const XP_PER_KILL = 1;
export const XP_PER_KILL_LEVEL = 1;
export const XP_LEVEL_STEP = 10;
// Non-combat XP is a multiple ("scale") of a baseline: the party's average level (at least 1) × STORY_XP_BASE for a
// story challenge, encounter, room object or NPC, × QUEST_XP_BASE for a quest's rewards. Simple ones are ×0.5, very
// hard challenges ×2–3, the hardest quests up to ×5.
export const STORY_XP_BASE = 1;
export const QUEST_XP_BASE = 4;
export const LEVEL_POINTS_PER_LEVEL = 1;
export const FLED_CREATURE_XP = 0.5;  // a creature that fled the battle is worth half its XP
export const FLED_MEMBER_SHARE = 0.5; // a party member who fled gets half a share

export function xpForKill(level) {
  return XP_PER_KILL + XP_PER_KILL_LEVEL * Math.max(0, Number(level) || 0);
}

/**
 * XP needed to go up to a level from the one below it: 10 for level 1, 30 for level 2, 60 for level 3…
 * (XP_LEVEL_STEP × level × (level + 1) / 2). A character's XP counts up within their current level and drops back to 0
 * (keeping any extra) each time they level up.
 */
export function xpForLevel(level) {
  return (XP_LEVEL_STEP * level * (level + 1)) / 2;
}

/** 12 → "12", 3.333 → "3.3" */
export function formatXp(x) {
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

export function actionCost(action, derived) {
  const base = ACTION_COSTS[action.id] ?? action.cost ?? 5;
  return action.physical ? round2(base / derived.physicalSpeed) : base;
}

export function hitChance(attacker, target) {
  const chance = BASE_HIT_CHANCE + (attacker.derived.accuracy ?? 0) - target.derived.evasion;
  return Math.min(MAX_HIT, Math.max(MIN_HIT, chance));
}

export function rollDamage(attacker) {
  const [min, max] = attacker.attack.damage ?? DEFAULT_ATTACK.damage;
  return Math.max(1, Math.round(randInt(min, max) * attacker.derived.damageMultiplier) + (attacker.derived.damageBonus ?? 0));
}

export function randInt(min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/** Random fractional number from 0 to max (two decimals). */
export function randAp(max) {
  return round2(random() * max);
}

/** 12 → "12", 9.09 → "9.1" */
export function formatAp(x) {
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}
