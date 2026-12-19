// ============================================================================
//  COMPANION GROWTH — NPC companions train and gear themselves (see party.js for who companions are).
// ============================================================================
//
// PRIMARY ATTRIBUTES: each companion has three, like a monster's role: the template's "primaryAttributes"
//   (["strength", "constitution", "dexterity"]), else its three highest template attributes.
//
// CLASS TRAINERS: when the party arrives somewhere an NPC "trains" classes, each companion in the party with level
//   points has TRAIN_CHANCE to spend them all there, in one class the trainer teaches whose attribute points can land
//   on one of its primaries (a fixed "attribute" or a "from" list that holds one; random-only classes don't count).
//   It keeps the class it already has the most levels in when several fit. The player never picks.
//
// GEAR AWARDS: a companion gets a random piece of gear on each level up, and GEAR_BATTLE_CHANCE after each won battle
//   it fought in. The piece (rollAwardGear):
//   - its slot is one of the companion's gear slots (two-handed weapons only if the off hand is empty);
//   - its rarity is rolled (AWARD_RARITY_WEIGHTS), falling back to a commoner one when nothing fits;
//   - its gear level is at most the companion's level + 2 (at least the lowest level available);
//   - every socket gets a random gem that fits it, and it has AWARD_MODIFIER_CHANCE of one modifier (or two).
//   They put it on only if it scores higher than what's in that slot (companionGearScore), and within their
//   encumbrance and arcana limits; the old piece is discarded. A piece they don't want is discarded too.
//
// SCORE (companionGearScore) = gear level × (1 + 0.25 × rarity step: Common 0 … Legendary 4)
//                              + 2 × the piece's bonus to the companion's primary attributes
//                              + 0.5 × its bonus to its other attributes.
//   An empty slot scores 0; a broken piece scores half.

import { random } from './rng.js';
import { RARITIES } from './rarity.js';
import { ATTRIBUTE_KEYS, grantsOf, trainBlocker, trainClass } from './classes.js';
import { slotLayout, fits, handsFreedBy } from './gear.js';
import { createPiece, gemFits, registerPiece } from './gearInstances.js';
import { rollModifiers } from './gearModifiers.js';
import { gearStats, loadoutError } from './gearLevel.js';
import { label } from './effects.js';

export const TRAIN_CHANCE = 0.5;
export const GEAR_BATTLE_CHANCE = 0.03;
export const AWARD_MODIFIER_CHANCE = 0.35;
export const AWARD_LEVEL_ABOVE = 2;
export const AWARD_RARITY_WEIGHTS = { common: 55, uncommon: 28, rare: 12, epic: 4, legendary: 1 };
export const PRIMARY_WEIGHT = 2;
export const OTHER_ATTRIBUTE_WEIGHT = 0.5;
export const RARITY_STEP_WEIGHT = 0.25;

const rarityStep = (item) => Math.max(0, Object.keys(RARITIES).indexOf(item?.rarity ?? 'common'));
const isNpc = (pc) => Boolean(pc && !pc.isPet && pc.npc);
const companionsIn = (state) => (state.party?.members ?? []).map((id) => state.companions?.[id]).filter(isNpc);

/** A companion's three primary attributes. */
export function primaryAttributes(db, pc) {
  const tpl = db.companions?.[pc?.template];
  const set = (tpl?.primaryAttributes ?? []).filter((a) => ATTRIBUTE_KEYS.includes(a));
  if (set.length) return set.slice(0, 3);
  const attrs = tpl?.attributes ?? {};
  return [...ATTRIBUTE_KEYS].sort((a, b) => Number(attrs[b] ?? 20) - Number(attrs[a] ?? 20)).slice(0, 3);
}

/** How much a companion wants a piece of gear (see the header). */
export function companionGearScore(db, pc, itemId, state = null) {
  const item = itemId && db.items?.[itemId];
  if (!item || item.type !== 'gear') return 0;
  const primaries = primaryAttributes(db, pc);
  const level = gearStats(db, item)?.level ?? 1;
  let score = level * (1 + RARITY_STEP_WEIGHT * rarityStep(item));
  for (const [k, v] of Object.entries(item.bonuses?.attributes ?? {})) score += Number(v) * (primaries.includes(k) ? PRIMARY_WEIGHT : OTHER_ATTRIBUTE_WEIGHT);
  if (state?.gear?.[itemId]?.broken) score /= 2;
  return Math.round(score * 100) / 100;
}

// ---- Class trainers ----

/** Does training a level of this class have a chance to raise one of these attributes? */
export function classFeedsPrimary(cls, primaries) {
  return grantsOf(cls).some((g) => (g.attribute && primaries.includes(g.attribute)) || (Array.isArray(g.from) && g.from.some((a) => primaries.includes(a))));
}

/** The class a companion would train with this trainer, or null. */
export function classToTrain(db, pc, classIds) {
  const primaries = primaryAttributes(db, pc);
  const ok = classIds.filter((id) => db.classes?.[id] && classFeedsPrimary(db.classes[id], primaries) && !trainBlocker(db, pc, id));
  if (!ok.length) return null;
  return ok.sort((a, b) => (pc.classes?.[b]?.level ?? 0) - (pc.classes?.[a]?.level ?? 0))[0];
}

/** The party arrived at a location: companions may train with a class trainer here. */
export function companionsVisitTrainers(ctx, npcIds, rng = random) {
  const { db, state } = ctx;
  const teaches = [...new Set(npcIds.flatMap((id) => db.npcs?.[id]?.trains ?? []))];
  if (!teaches.length) return;
  for (const pc of companionsIn(state)) {
    if (pc.dead || !(pc.levelPoints > 0) || rng() >= TRAIN_CHANCE) continue;
    const classId = classToTrain(db, pc, teaches);
    if (!classId) continue;
    let trained = 0;
    while (pc.levelPoints > 0 && !trainBlocker(db, pc, classId)) {
      if (trainClass(db, pc, classId, rng).error) break;
      trained += 1;
    }
    if (trained) ctx.log(`🎓 ${pc.name} spends some time with the trainer: ${label(db.classes[classId], classId)} ${pc.classes[classId].level}.`, 'levelup', { kind: 'classes', id: classId });
  }
}

// ---- Gear awards ----

function pickWeighted(entries, rng) {
  const total = entries.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) { r -= w; if (r < 0) return k; }
  return entries.at(-1)?.[0] ?? null;
}

/** Gear a companion could be given in a slot, by rarity: { rarity: [item ids] } within the level cap. */
function awardPool(db, pc, slot) {
  const cap = Math.max(1, Number(pc.stats?.level ?? 0) + AWARD_LEVEL_ABOVE);
  const all = Object.values(db.items ?? {}).filter((it) => it.type === 'gear' && !String(it.id).includes('#') && AWARD_RARITY_WEIGHTS[it.rarity ?? 'common']
    && fits(it, slot) && !it.use && !it.charges && !it.consumable && !it.partyBuffs && !handsFreedBy(db, pc, it, slot).length);
  const levelOf = (it) => gearStats(db, it)?.level ?? 1;
  const floor = Math.min(cap, ...all.map(levelOf));
  const byRarity = {};
  for (const it of all) if (levelOf(it) <= Math.max(cap, floor)) (byRarity[it.rarity ?? 'common'] ??= []).push(it.id);
  return byRarity;
}

/** Make a random gear piece for a companion's slot (gems in every socket, maybe modifiers). Returns its id or null. */
export function rollAwardGear(db, state, pc, slot, rng = random) {
  const pool = awardPool(db, pc, slot);
  const order = Object.keys(AWARD_RARITY_WEIGHTS);
  let rarity = pickWeighted(Object.entries(AWARD_RARITY_WEIGHTS), rng);
  while (rarity && !pool[rarity]?.length) rarity = order[order.indexOf(rarity) - 1] ?? null; // nothing that rare: commoner
  if (!rarity) rarity = order.find((r) => pool[r]?.length) ?? null;
  const list = rarity && pool[rarity];
  if (!list?.length) return null;
  const base = list[Math.floor(rng() * list.length)];
  const mods = rng() < AWARD_MODIFIER_CHANCE ? rollModifiers(db, db.items[base], rng, { force: true }) : [];
  const id = createPiece(db, state, base, rng, { mods });
  const gems = Object.values(db.items).filter((it) => it.type === 'gem' && it.gem?.color);
  for (const s of state.gear[id].sockets ?? []) {
    const fitting = gems.filter((g) => gemFits(g.gem.color, s.color));
    if (fitting.length) s.gem = fitting[Math.floor(rng() * fitting.length)].id;
  }
  registerPiece(db, state, id);
  return id;
}

/** Throw a piece away (the companion's old gear, or a piece it didn't want). */
function discardPiece(state, id) {
  if (state.gear?.[id]) delete state.gear[id];
}

/**
 * Give a companion a random piece of gear; it equips it if it beats what's in that slot. Returns
 * { piece, equipped, replaced } or null if nothing could be made.
 */
export function awardCompanionGear(ctx, pc, rng = random) {
  const { db, state } = ctx;
  const slots = slotLayout(db, pc);
  if (!slots.length) return null;
  const slot = slots[Math.floor(rng() * slots.length)];
  const piece = rollAwardGear(db, state, pc, slot, rng);
  if (!piece) return null;
  const current = pc.equipment?.[slot.id] ?? null;
  const freed = handsFreedBy(db, pc, db.items[piece], slot);
  const better = companionGearScore(db, pc, piece, state) > companionGearScore(db, pc, current, state);
  const next = { ...(pc.equipment ?? {}), [slot.id]: piece };
  for (const s of freed) delete next[s];
  const name = label(db.items[piece], piece);
  if (!better || freed.length || loadoutError(db, pc, next)) {
    discardPiece(state, piece);
    ctx.log(`🎁 ${pc.name} comes across a ${name} but keeps ${pc.equipment?.[slot.id] ? 'their own gear' : 'going without'}.`, 'system');
    return { piece, equipped: false, replaced: null };
  }
  (pc.equipment ??= {})[slot.id] = piece;
  if (current) discardPiece(state, current);
  ctx.log(`🎁 ${pc.name} finds a ${name} and puts it on${current ? `, throwing away the old ${label(db.items[current], 'piece')}` : ''}.`, 'reward', { kind: 'items', id: piece });
  return { piece, equipped: true, replaced: current };
}

/** A companion gained levels (experience.js): one gear award per level. */
export function companionLeveledUp(ctx, pc, levels, rng = random) {
  for (let i = 0; i < levels; i++) awardCompanionGear(ctx, pc, rng);
}

/** After a won battle: each companion who fought may find a piece of gear. */
export function companionBattleSpoils(ctx, fought, rng = random) {
  for (const pc of fought) if (isNpc(pc) && !pc.dead && rng() < GEAR_BATTLE_CHANCE) awardCompanionGear(ctx, pc, rng);
}

/** Why the player can't change this character's gear, deck, behaviors or skills, or null (a PC or pet). */
export const companionLock = (pc) => (isNpc(pc) ? `${pc.name} is a companion: they choose their own gear, cards, tactics and training.` : null);
