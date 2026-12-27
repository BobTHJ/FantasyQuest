// The player's character: a stat block (same shape as monsters/NPCs) plus current HP/MP.

import { playerSheet } from '../gear.js';
import { derive, PLAYER_START } from './rules.js';
import { newTu } from '../time.js';
import { pickPortrait } from '../portraits.js';

/** GENDERS a new character can choose (stored as player.gender). A race with "genderless": true has none. */
export const GENDERS = { male: 'Male', female: 'Female' };
/** How a stored gender is shown (older saves may hold one no longer offered). */
export const GENDER_LABELS = { ...GENDERS, none: 'Genderless', nonbinary: 'Nonbinary' };
/** Genders a character of this race can have: [] for a genderless race. */
export const gendersFor = (race) => (race?.genderless ? [] : Object.keys(GENDERS));

/**
 * A new main character. choices: { name, gender, race } from character creation (else game.json "player" settings).
 * The race's attributes are the starting attributes (game.json "player.attributes" adjusts them); its cards and
 * bonuses stay linked to the race (pc.race), so editing the race changes them.
 */
export function newPlayer(db, choices = {}) {
  const cfg = db.config.player ?? {};
  const raceId = choices.race ?? cfg.race ?? null;
  const race = raceId ? db.races?.[raceId] : null;
  const stats = {
    level: cfg.level ?? PLAYER_START.level,
    mp: cfg.mp ?? PLAYER_START.mp,
    attributes: { ...PLAYER_START.attributes, ...(race?.attributes ?? {}), ...(cfg.attributes ?? {}) },
    attack: { ...PLAYER_START.attack, ...(cfg.attack ?? {}) },
  };
  const d = derive(stats);
  const gender = race?.genderless ? null : GENDERS[choices.gender] ? choices.gender : (cfg.gender ?? null);
  const portrait = race ? pickPortrait(db, raceId, gender) : null; // a random one for the race and gender (portraits.js)
  return {
    name: String(choices.name ?? '').trim() || cfg.name || PLAYER_START.name,
    icon: cfg.icon ?? race?.icon ?? PLAYER_START.icon,
    race: race ? raceId : null,    // see content.js linkRaces
    gender,
    ...(portrait ? { portrait } : {}),
    stats,
    hp: d.maxHp,
    mp: d.maxMp,
    xp: 0,   // experience within the current level (drops back to 0 at each level-up)
    levelPoints: 0,                // unspent; for class training
    equipment: {},                 // slot id -> item id
    buffs: [],                     // active buffs: [{ id, stacks, remaining?, expiresAt? }]
    classes: {},                   // class id -> { level, attributes: { strength: 2, ... } }
    skills: { ...(cfg.skills ?? {}) }, // skill id -> learned levels (classes and gear add more; see skills.js); game.json starts Leadership at 1
    petId: null,                   // chosen pet (see party.js)
    ...newTu(db),                  // tu, tuUpdatedAt: this character's time units
  };
}

/** Out-of-combat recovery (called on Explore and travel). */
export function regenerate(player, db) {
  const d = derive(db ? playerSheet(db, player) : player.stats);
  player.hp = Math.min(d.maxHp, player.hp + Math.round(d.hpRegen * Math.max(0, 1 + Number(d.healingAbsorption ?? 0))));
  player.mp = Math.min(d.maxMp, player.mp + d.mpRegen);
}
