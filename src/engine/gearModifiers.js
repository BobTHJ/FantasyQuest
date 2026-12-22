// ============================================================================
//  GEAR MODIFIERS — "Flaming Rusty Sword", "Leather Cap of the Wolf".
// ============================================================================
//
// Content: content/gearModifiers/*.json, each one
//   { "id": "flaming", "name": "Flaming", "position": "prefix", "weight": 1,
//     "slots": ["main_hand"],                    optional: only gear of these slot types can roll it (blank = any)
//     "materials": { "metal": 2, "cloth": 0.25 },  optional: weight × this for gear of that material (gearLevel.js),
//                                                 e.g. damage reduction common on plate, rare on cloth (default 1)
//     "description": "…",
//     "bonuses": { … },                          like gear bonuses (attributes, hp, accuracy, damageTypes…)
//     "procs": [ … ],                            like gear procs (e.g. fire damage on hit)
//     "buffs": ["keen_eyes"],                    ongoing buffs while equipped
//     "skillBonuses": { "alchemy": 1 },          skill levels while equipped (any skill: a bonus level lets them use it)
//     "trainedSkillBonuses": { … },               the same, but only for skills the wearer has trained a level in
//     "tags": ["warm"],                           tags the piece gains (e.g. warm against mountain storms)
//     "value": 15 }                              extra gold the piece is worth
// "position": "prefix" goes before the gear's name, "suffix" after it ("name": "of the Wolf").
//
// WHERE THEY COME FROM:
//   - DROPS (battle loot, rollLoot effects, gathering): each dropped piece has a chance (game.json
//     "gearModifiers": { "chance": 0.1 }, default MODIFIER_CHANCE) to roll one modifier (weighted by "weight", among
//     those whose "slots" fit), and then "secondChance" (default SECOND_MODIFIER_CHANCE) to also roll one of the other
//     position: a prefix and a suffix.
//   - SHOPS: each day, each piece of gear a shop sells has "shopChance" (default SHOP_MODIFIER_CHANCE) of a one-off
//     modified copy on offer that day (shop.js), priced with the modifiers' value.
//   - CRAFTING: a pattern's optional component can carry "modifier": "of_the_wolf"; adding it gives the finished
//     gear that modifier (skills.js).
//   Gear given any other way (quests, plain shop stock, crafting without such a component) has none.
// The piece keeps its modifiers in the save: state.gear["leather_cap#12"].mods = ["of_the_wolf"].

import { addDamageMods } from './combat/damageTypes.js';
import { random } from './rng.js';

export const MODIFIER_CHANCE = 0.1;
export const SECOND_MODIFIER_CHANCE = 0.25;
export const SHOP_MODIFIER_CHANCE = 0.05;
export const MODIFIER_POSITIONS = { prefix: 'Prefix (before the name)', suffix: 'Suffix (after the name)' };

const positionOf = (m) => (m?.position === 'suffix' ? 'suffix' : 'prefix');

/** How likely a modifier is on this gear: its weight × its weight for the gear's material. */
export const modifierWeight = (m, base) => Number(m?.weight ?? 1) * Number(m?.materials?.[base?.material ?? 'none'] ?? 1);

/** Modifiers that a gear item can roll (its slot type fits, weight above 0 for its material). */
export function eligibleModifiers(db, base) {
  return Object.values(db.gearModifiers ?? {})
    .filter((m) => modifierWeight(m, base) > 0 && (!m.slots?.length || m.slots.includes(base?.slot)));
}

function pickWeighted(list, rng, base) {
  const total = list.reduce((s, m) => s + modifierWeight(m, base), 0);
  if (!(total > 0)) return null;
  let r = rng() * total;
  for (const m of list) { r -= modifierWeight(m, base); if (r < 0) return m; }
  return list.at(-1) ?? null;
}

/** Roll modifiers for a dropped piece of gear: [] (usually), [id] or [prefixId, suffixId]. force: skip the first chance. */
export function rollModifiers(db, base, rng = random, { force = false } = {}) {
  const cfg = db.config?.gearModifiers ?? {};
  if (!force && rng() >= Number(cfg.chance ?? MODIFIER_CHANCE)) return [];
  const pool = eligibleModifiers(db, base);
  const first = pickWeighted(pool, rng, base);
  if (!first) return [];
  const out = [first];
  if (rng() < Number(cfg.secondChance ?? SECOND_MODIFIER_CHANCE)) {
    const second = pickWeighted(pool.filter((m) => positionOf(m) !== positionOf(first)), rng, base);
    if (second) out.push(second);
  }
  return out.sort((a, b) => (positionOf(a) === 'prefix' ? -1 : 1) - (positionOf(b) === 'prefix' ? -1 : 1)).map((m) => m.id);
}

/** "Flaming Rusty Sword of the Wolf" */
export function modifiedName(db, baseName, mods = []) {
  const list = mods.map((id) => db.gearModifiers?.[id]).filter(Boolean);
  const pre = list.filter((m) => positionOf(m) === 'prefix').map((m) => m.name ?? m.id);
  const suf = list.filter((m) => positionOf(m) === 'suffix').map((m) => m.name ?? m.id);
  // Several suffixes share one "of": "Heavy Axe of Warding and Vigilance", "… of Warding, the Wolf and Vigilance".
  const tail = suf.map((n, i) => (i ? n.replace(/^of\s+/i, '') : n));
  const joined = tail.length > 1 ? `${tail.slice(0, -1).join(', ')} and ${tail.at(-1)}` : tail[0];
  return [...pre, baseName, ...(joined ? [joined] : [])].join(' ');
}

/** Add bonuses together, attributes and damage types included. */
function addBonusBlocks(a = {}, b = {}) {
  const out = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) {
    if (k === 'attributes') {
      out.attributes = { ...(out.attributes ?? {}) };
      for (const [ak, av] of Object.entries(v ?? {})) out.attributes[ak] = Number(out.attributes[ak] ?? 0) + Number(av);
    } else if (k === 'damageTypes') {
      out.damageTypes = addDamageMods(JSON.parse(JSON.stringify(out.damageTypes ?? {})), v);
    } else if (typeof v === 'number') out[k] = Number(out[k] ?? 0) + v;
  }
  return out;
}

/** Apply a piece's modifiers to its item (name, bonuses, procs, buffs, value). */
export function applyModifiers(db, def, mods = []) {
  const list = mods.map((id) => db.gearModifiers?.[id]).filter(Boolean);
  if (!list.length) return def;
  def.modifiers = list.map((m) => m.id);
  for (const m of list) {
    if (m.bonuses) def.bonuses = addBonusBlocks(def.bonuses, m.bonuses);
    if (m.procs?.length) def.procs = [...(def.procs ?? []), ...m.procs];
    if (m.buffs?.length) def.buffs = [...(def.buffs ?? []), ...m.buffs];
    if (m.skillBonuses) { def.skillBonuses = { ...(def.skillBonuses ?? {}) }; for (const [k, v] of Object.entries(m.skillBonuses)) def.skillBonuses[k] = Number(def.skillBonuses[k] ?? 0) + Number(v); }
    if (m.trainedSkillBonuses) { def.trainedSkillBonuses = { ...(def.trainedSkillBonuses ?? {}) }; for (const [k, v] of Object.entries(m.trainedSkillBonuses)) def.trainedSkillBonuses[k] = Number(def.trainedSkillBonuses[k] ?? 0) + Number(v); }
    if (m.value) def.value = Number(def.value ?? 0) + Number(m.value);
    if (m.tags?.length) def.tags = [...new Set([...(def.tags ?? []), ...m.tags])]; // e.g. "warm" (Fur-Lined)
  }
  return def;
}

/** Total extra gold value of a list of modifiers. */
export const modifiersValue = (db, mods = []) => mods.reduce((s, id) => s + Number(db.gearModifiers?.[id]?.value ?? 0), 0);

/** Gear about to enter the inventory with set modifiers (a shop's special offer, a crafted piece): see gearInstances.js. */
export function queueModifiers(state, item, mods, count = 1) {
  if (!mods?.length) return;
  const q = ((state.pendingMods ??= {})[item] ??= []);
  for (let i = 0; i < count; i++) q.push([...mods]);
}

/** Gear that drops (loot): note it, so it can roll modifiers when it becomes a piece (see gearInstances.js). */
export function noteDroppedGear(db, state, item, count = 1) {
  if (db.items?.[item]?.type !== 'gear' || state.gear?.[item] || !(count > 0)) return;
  (state.pendingDrops ??= {})[item] = (state.pendingDrops[item] ?? 0) + count;
}
