// ============================================================================
//  GEAR LEVEL, ENCUMBRANCE AND ARCANA — worked out from what a piece of gear gives.
// ============================================================================
//
// LEVEL: every stat bonus, the weapon's attack, procs, cards, stances and buffs it grants add up to a score
// (POINTS below). Level = score ÷ (POINTS_PER_LEVEL × RARITY_FACTOR), rounded up, at least 1. Rarity factors are
// Common 1, Uncommon 2, Rare 3, Epic 6, Legendary 10 (Mythical 15): a level 1 Uncommon piece gives twice what a level 1
// Common one does, a level 1 Epic six times. Zone gear is about a quarter of the zone's level (Kedric, 6: level 1–2).
// Level is information only (no level needed to equip it). Starting gear lands at about 1–10.
//
// MATERIAL (item "material": metal | leather | cloth | wood | bone | none): heavy gear is built for defense.
//   On metal, defensive stats (HP, dodge, crit protection, resistance, reduction) count for less toward the level and
//   other stats for more; on cloth it's the other way round. So at the same level, plate holds more defense and cloth
//   more of everything else, and the rare cloth piece with damage reduction is a higher level for it.
//
// ENCUMBRANCE = load level × the material's encumbrance factor (metal heavy, leather medium, cloth light). The load
//   level is the level with rarity growing +50% per step instead of doubling (loadRarityFactor), so rarer gear is
//   lighter for its stats but not nearly weightless.
//   A character's limit is ½ × (STR + CON), rounded down, + their level (+1 per Weightlifting level).
// ARCANA = the magical part of the score (magic damage/resistances, MP, INT, spell cards, magical procs) in load levels.
//   A character's limit is ½ × (CHA + WIS), rounded down, + their level (+1 per Arcane Mastery level).
// Equipping something that would put a character over either limit is refused (gear.js).
// BONUSES DON'T WEIGH: level, encumbrance and arcana come from the plain base item. A piece's gear modifiers, socketed
//   gems, a crafted variant's optional components and a masterwork are bonuses on top (the sought-after versions of
//   basic gear), so they never raise them (baseGear).

import { DAMAGE_TYPES } from './combat/damageTypes.js';
import { RARITIES } from './rarity.js';
import { playerSheet } from './gear.js';
import { derive } from './combat/rules.js';
import { skillLevel } from './skills.js';

export const POINTS_PER_LEVEL = 3;

const rarityStep = (item) => Math.max(0, Object.keys(RARITIES).indexOf(item?.rarity ?? 'common'));
/** Score multiplier per rarity for the level: Common 1, Uncommon 2, Rare 3, Epic 6, Legendary 10, Mythical 15. */
export const RARITY_FACTORS = [1, 2, 3, 6, 10, 15];
export const rarityFactor = (item) => RARITY_FACTORS[rarityStep(item)] ?? RARITY_FACTORS.at(-1);
/**
 * For encumbrance and arcana, rarity lightens the load at half that rate (+50% per step instead of doubling):
 * Common 1, Uncommon 1.5, Rare 2.25, Epic 3.375, Legendary ≈5.06, Mythical ≈7.59. So rarer gear packs more into
 * each point of weight and magic, but no longer weighs almost nothing.
 */
export const LOAD_RARITY_GROWTH = 1.5;
export const loadRarityFactor = (item) => LOAD_RARITY_GROWTH ** rarityStep(item);

export const MATERIALS = {
  metal:   { label: 'Metal',   encumbrance: 1,   defense: 0.6, other: 1.3, about: 'Heavy: defensive stats come cheap, others cost more.' },
  leather: { label: 'Leather', encumbrance: 0.6, defense: 1,   other: 1,   about: 'Medium: balanced.' },
  wood:    { label: 'Wood',    encumbrance: 0.6, defense: 1,   other: 1,   about: 'Medium: balanced (bows, staves, shields).' },
  bone:    { label: 'Bone',    encumbrance: 0.6, defense: 1,   other: 1,   about: 'Medium: balanced.' },
  cloth:   { label: 'Cloth',   encumbrance: 0.3, defense: 1.6, other: 0.8, about: 'Light: other stats come cheap, defense costs more.' },
  none:    { label: 'None',    encumbrance: 0.2, defense: 1,   other: 1,   about: 'Jewelry and trinkets: barely any weight.' },
};
export const materialOf = (item) => MATERIALS[item?.material] ?? MATERIALS.none;

// Points per unit of each bonus (shares like accuracy are per 1.0 = 100%). "defense" ones are affected by material.
export const POINTS = {
  hp:            { points: 1,   defense: true },
  mp:            { points: 1,   magic: true },
  accuracy:      { points: 100 },
  dodge:         { points: 150, defense: true },
  critChance:    { points: 150 },
  critDamage:    { points: 30 },
  critResist:    { points: 30,  defense: true },
  critAvoidance: { points: 100, defense: true },
  damage:        { points: 4 },
  luck:          { points: 100 },
  xpGain:        { points: 50 },
  healing:       { points: 60,  magic: true },
  healingAbsorption: { points: 50, defense: true },
  initiative:    { points: 3 },
  apPerRound:    { points: 8 },
  physicalPower: { points: 80 },
  spellPower:    { points: 80,  magic: true },
  physicalResist: { points: 60, defense: true },
  magicResist:   { points: 60,  defense: true, magic: true },
  hpRegen:       { points: 3 },
  mpRegen:       { points: 3,   magic: true },
  threat:        { points: -3 }, // a drawback
};
export const ATTRIBUTE_POINTS = 2;
export const SKILL_POINTS = 3;
/** Points per free skill use a day (freeUses.js): a use is worth a few TU. */
export const FREE_USE_POINTS = 4;
export const CARD_POINTS = 3;
export const STANCE_POINTS = 4;
export const ATTACK_POINTS = 2;   // per point of the attack's average damage
export const PROC_POINTS = 10;    // per point of average proc damage/healing, × its chance
export const PROC_EFFECT_POINTS = 6; // a buff/debuff or other proc effect, × its chance
// Damage types: points per unit, × 2 for a whole group (physical/magical), × 3 for "all".
const DAMAGE_TYPE_POINTS = { bonus: 3, multiplier: 50, resistance: 50, reduction: 4 };
const DAMAGE_DEFENSE = { resistance: true, reduction: true };
const groupFactor = (key) => (key === 'all' ? 3 : DAMAGE_TYPES[key] ? 1 : 2);
const isMagicKey = (key) => key === 'magical' || DAMAGE_TYPES[key]?.super === 'magical';

const avg = (r) => (Array.isArray(r) ? (Number(r[0]) + Number(r[1] ?? r[0])) / 2 : Number(r ?? 0));

/** Score a bonuses block: { defense, other, magic } points. */
export function scoreBonuses(b = {}) {
  const out = { defense: 0, other: 0, magic: 0 };
  const add = (pts, { defense = false, magic = false } = {}) => { out[defense ? 'defense' : 'other'] += pts; if (magic) out.magic += pts; };
  for (const [k, v] of Object.entries(b ?? {})) {
    if (POINTS[k] && typeof v === 'number') add(v * POINTS[k].points, POINTS[k]);
    else if (k === 'attributes') for (const [a, n] of Object.entries(v ?? {})) add(Number(n) * ATTRIBUTE_POINTS, { magic: a === 'intelligence' });
    else if (k === 'skills') for (const n of Object.values(v ?? {})) add(Number(n) * SKILL_POINTS);
    else if (k === 'damageTypes') {
      for (const [key, stats] of Object.entries(v ?? {})) {
        for (const [stat, n] of Object.entries(stats ?? {})) {
          if (!DAMAGE_TYPE_POINTS[stat]) continue;
          add(Number(n) * DAMAGE_TYPE_POINTS[stat] * groupFactor(key), { defense: Boolean(DAMAGE_DEFENSE[stat]), magic: isMagicKey(key) });
        }
      }
    }
  }
  return out;
}

/** Score one proc: { points, magic } (chance × how much it does). */
function scoreProc(proc) {
  const chance = Math.min(1, Math.max(0, Number(proc?.chance ?? 1)));
  let points = 0, magic = 0;
  for (const e of proc?.effects ?? []) {
    let p = PROC_EFFECT_POINTS;
    if (e?.type === 'damage') p = avg(e.amount) * PROC_POINTS;
    else if (e?.type === 'heal') p = avg(e.amount) * PROC_POINTS * 0.8;
    p *= chance;
    points += p;
    if ((e?.type === 'damage' && isMagicKey(e.damageType)) || e?.magic) magic += p;
  }
  return { points, magic };
}

/**
 * Everything about a gear item's level: { score, magicScore, level, encumbrance, arcana, material }.
 * Works on base items and on gear pieces (with their modifiers, gems and masterwork already in their stats).
 */
/** The plain item a piece or crafted variant was made from: no modifiers, gems, optional components or masterwork. */
export function baseGear(db, item) {
  let root = item;
  if (root?._baseId && db.items?.[root._baseId]) root = db.items[root._baseId]; // a gear piece → its item
  for (let i = 0; i < 5 && root?.crafted?.base && db.items?.[root.crafted.base]; i++) root = db.items[root.crafted.base]; // a crafted variant → its base
  return root?.type === 'gear' ? root : item;
}

export function gearStats(db, gear) {
  if (gear?.type !== 'gear') return null;
  const item = baseGear(db, gear);
  const mat = materialOf(item);
  const s = scoreBonuses(item.bonuses);
  let other = s.other, defense = s.defense, magic = s.magic;
  if (item.attack) {
    const p = avg(item.attack.damage) * ATTACK_POINTS;
    other += p;
    if (isMagicKey(item.attack.damageType)) magic += p;
  }
  for (const n of Object.values(item.skillBonuses ?? {})) other += Number(n) * SKILL_POINTS;
  for (const n of Object.values(item.trainedSkillBonuses ?? {})) other += Number(n) * SKILL_POINTS;
  for (const n of Object.values(item.freeSkillUses ?? {})) other += Number(n) * FREE_USE_POINTS;
  if (item.riderBonuses) { const r = scoreBonuses(item.riderBonuses); other += r.other; defense += r.defense; magic += r.magic; } // saddles
  other += Math.max(0, Number(item.mountCapacity ?? 0)) * 40; // a saddle's extra seat
  for (const proc of item.procs ?? []) { const r = scoreProc(proc); other += r.points; magic += r.magic; }
  for (const a of item.actions ?? []) {
    const id = typeof a === 'string' ? a : a?.action;
    const n = Number(typeof a === 'string' ? 1 : a?.count ?? 1);
    other += CARD_POINTS * n;
    const def = db.actions?.[id];
    if (def && def.physical === undefined && def.type === 'attack') magic += CARD_POINTS * n; // spells (not physical)
  }
  other += (item.stances ?? []).length * STANCE_POINTS;
  for (const b of item.buffs ?? []) {
    const def = db.buffs?.[typeof b === 'string' ? b : b?.id];
    const r = scoreBonuses(def?.bonuses);
    other += r.other + r.defense + 2;
    magic += r.magic;
  }
  const score = Math.max(0, defense * mat.defense + other * mat.other);
  const perLevel = POINTS_PER_LEVEL * rarityFactor(item);
  const level = Math.max(1, Math.ceil(score / perLevel));
  const perLoad = POINTS_PER_LEVEL * loadRarityFactor(item);
  const loadLevel = Math.max(1, Math.ceil(score / perLoad)); // the level, with rarity scaled at the gentler load rate
  const encumbrance = Math.max(1, Math.round(loadLevel * mat.encumbrance));
  const arcana = magic > 0 ? Math.max(1, Math.round(magic / perLoad)) : 0;
  return { score: Math.round(score * 10) / 10, magicScore: Math.round(magic * 10) / 10, level, encumbrance, arcana, material: item.material ?? 'none' };
}

// ---- Limits ----

/** The share of the two attributes that makes a limit: ½ × (STR + CON) and ½ × (CHA + WIS); plus 1 per character level. */
export const LIMIT_SHARE = 0.5;
export const LIMIT_PER_LEVEL = 1;
const levelPart = (pc) => LIMIT_PER_LEVEL * Math.max(0, Math.floor(Number(pc?.stats?.level ?? 0)));
export const ENCUMBRANCE_SKILL = 'weightlifting';
export const ARCANA_SKILL = 'arcane_mastery';

/**
 * A character's encumbrance and arcana: { encumbrance: { used, limit }, arcana: { used, limit } }.
 * Limits: ½ × (STR + CON) and ½ × (CHA + WIS), rounded down, from the character's current attributes (gear, buffs and
 * classes included), + their level, + their Weightlifting / Arcane Mastery level.
 */
export function carryInfo(db, pc, sheet = playerSheet(db, pc)) {
  let enc = 0, arc = 0;
  for (const id of new Set(Object.values(pc?.equipment ?? {}))) {
    const s = gearStats(db, db.items?.[id]);
    if (s) { enc += s.encumbrance; arc += s.arcana; }
  }
  const a = derive(sheet ?? {}).attributes ?? {}; // finished attributes (unset ones default to the average)
  return {
    encumbrance: { used: enc, limit: Math.max(0, Math.floor(LIMIT_SHARE * (Number(a.strength ?? 0) + Number(a.constitution ?? 0))) + levelPart(pc) + skillLevel(db, pc, ENCUMBRANCE_SKILL).total) },
    arcana: { used: arc, limit: Math.max(0, Math.floor(LIMIT_SHARE * (Number(a.charisma ?? 0) + Number(a.wisdom ?? 0))) + levelPart(pc) + skillLevel(db, pc, ARCANA_SKILL).total) },
  };
}

/**
 * Would wearing this equipment put the character over a limit? An error message, or null. Going over is only refused
 * when the change also adds to that total (so someone already over, e.g. from a STR debuff, can still swap down).
 */
export function loadoutError(db, pc, newEquipment) {
  const before = carryInfo(db, pc);
  const saved = pc.equipment;
  pc.equipment = newEquipment;
  let after;
  try { after = carryInfo(db, pc); } finally { pc.equipment = saved; }
  const who = pc.name ?? 'This character';
  const e = after.encumbrance, r = after.arcana;
  if (e.used > e.limit && e.used > before.encumbrance.used)
    return `Too heavy: ${who} can carry ${e.limit} encumbrance (½ × (STR + CON) + level${skillLevel(db, pc, ENCUMBRANCE_SKILL).total ? ' + Weightlifting' : ''}), and this would make it ${e.used}.`;
  if (r.used > r.limit && r.used > before.arcana.used)
    return `Too much magic: ${who} can bear ${r.limit} arcana (½ × (CHA + WIS) + level${skillLevel(db, pc, ARCANA_SKILL).total ? ' + Arcane Mastery' : ''}), and this would make it ${r.used}.`;
  return null;
}
