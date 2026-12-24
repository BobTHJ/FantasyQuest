// ============================================================================
//  ENCHANTING — a crafting skill whose patterns add a gear modifier to a piece of gear the party owns.
// ============================================================================
//
// An enchanting pattern is a pattern item with "enchant" in place of "result":
//   { "type": "pattern", "pattern": { "skill": "enchanting", "level": 2, "enchant": "of_warding",
//                                     "components": [{ "item": "ley_mote", "count": 3 }] } }
// It works on one chosen piece (in the Inventory or worn by anyone in the party) that the modifier fits: its "slots"
// (blank = any gear) and not already on the piece.
// The odds are the usual crafting odds (craftOdds: lose the components / keep them / success / masterwork), with the
// success and masterwork chances times a penalty for the modifiers already on the piece: none ×1, one ×0.4 (a second
// modifier fails more often than not), two ×0.1, three or more ×0.04. The success taken away by the penalty becomes
// "fizzles, the components are used up". A failure never harms the piece.
// A MASTERWORK enchantment adds the modifier with every positive stat ×1.5, rounded up (bonuses, proc chances, skill
// bonuses, value): a variant modifier "<id>~mw" named "<name>+" ("Flaming+ Rusty Sword"), saved with the game
// (state.craftedModifiers) and registered in db.gearModifiers.

import { craftInfo, costText, pay, payFor, masterworkStats, masterworkStat, useComponents } from './skills.js';
import { registerPiece } from './gearInstances.js';
import { label } from './effects.js';
import { random } from './rng.js';

export const ENCHANT_PENALTY = [1, 0.4, 0.1, 0.04];
export const enchantPenalty = (count) => ENCHANT_PENALTY[Math.min(ENCHANT_PENALTY.length - 1, Math.max(0, count))];

/** A masterwork modifier's own modifier ("flaming~mw" → "flaming"). */
export const baseModId = (id) => String(id).split('~')[0];

/** The masterwork version of a gear modifier: its id, made and registered (db.gearModifiers, state.craftedModifiers) the first time. */
export function masterworkModifier(db, state, modId) {
  const id = `${modId}~mw`;
  if (db.gearModifiers?.[id]) return id;
  const mod = db.gearModifiers[modId];
  const def = { ...masterworkStats(mod), id, name: `${mod.name ?? modId}+`, masterwork: true,
    ...(mod.value ? { value: masterworkStat(mod.value) } : {}),
    description: `${mod.description ?? ''} A masterwork enchantment: its effects are half again as strong.`.trim() };
  delete def._file;
  (state.craftedModifiers ??= {})[id] = def;
  registerCraftedModifiers(db, { [id]: def });
  return id;
}

/** Put masterwork modifiers (from a save) into the database. */
export function registerCraftedModifiers(db, mods = {}) {
  for (const [id, def] of Object.entries(mods ?? {})) (db.gearModifiers ??= {})[id] = { ...def, id, _file: '(crafted)', _crafted: true };
}

/** Pieces of gear the party has: [{ id, where }] (where: 'pack' or the wearer's name). */
export function partyPieces(state) {
  const out = [];
  for (const [id, n] of Object.entries(state.inventory ?? {})) if (n > 0 && state.gear?.[id]) out.push({ id, where: 'pack' });
  for (const pc of [state.player, ...Object.values(state.companions ?? {})].filter(Boolean)) {
    for (const id of Object.values(pc.equipment ?? {})) if (id && state.gear?.[id] && !out.some((o) => o.id === id)) out.push({ id, where: pc.name ?? 'worn' });
  }
  return out;
}

/** Why this modifier can't go on this piece, or null. */
export function enchantBlocker(db, state, modId, pieceId) {
  const mod = db.gearModifiers?.[modId];
  const piece = state.gear?.[pieceId];
  const base = db.items?.[piece?.base];
  if (!mod) return 'That enchantment is unknown.';
  if (!piece || !base) return 'Choose a piece of gear.';
  if (mod.slots?.length && !mod.slots.includes(base.slot)) return `${mod.name} only goes on ${mod.slots.map((s) => s.replace('_', ' ')).join(', ')} gear.`;
  if ((piece.mods ?? []).some((m) => baseModId(m) === modId)) return `It is already ${mod.name}.`;
  return null;
}

/** The pieces a pattern can enchant, best first (fewest modifiers). */
export function enchantTargets(db, state, patternId) {
  const mod = db.items?.[patternId]?.pattern?.enchant;
  return partyPieces(state).filter((p) => !enchantBlocker(db, state, mod, p.id))
    .sort((a, b) => (state.gear[a.id].mods?.length ?? 0) - (state.gear[b.id].mods?.length ?? 0));
}

/** craftInfo for an enchantment on a chosen piece: { …craftInfo, mod, pieceId, existing, chance, reason }. */
export function enchantInfo(db, state, pc, patternId, pieceId) {
  const info = craftInfo(db, state, pc, patternId);
  const modId = info?.pattern?.enchant;
  if (!info || !modId) return null;
  const existing = state.gear?.[pieceId]?.mods?.length ?? 0;
  const blocked = pieceId ? enchantBlocker(db, state, modId, pieceId) : 'Choose a piece of gear.';
  const pen = enchantPenalty(existing);
  const r = (x) => Math.round(x * 1e6) / 1e6;
  const o = info.odds;
  const odds = { ...o, success: r(o.success * pen), masterwork: r(o.masterwork * pen), plain: r(o.plain * pen), loss: r(o.loss + o.success * (1 - pen)) };
  return { ...info, odds, lossChance: odds.loss, mod: db.gearModifiers?.[modId] ?? null, pieceId, existing, penalty: pen, baseChance: o.success, chance: odds.success, masterworkChance: odds.masterwork, reason: info.reason ?? blocked };
}

/** Enchant a piece. Returns an error message, or null (success or a fizzle: see the log). */
export function enchant(ctx, pc, patternId, pieceId, rng = random) {
  const { db, state } = ctx;
  const info = enchantInfo(db, state, pc, patternId, pieceId);
  if (!info) return "That isn't an enchanting pattern.";
  if (info.reason) return info.reason;
  payFor(pc, info, info.pattern.skill);
  const before = label(db.items[pieceId], pieceId);
  const { odds } = info;
  const roll = rng(); // one roll: [masterwork | success | fizzle, components kept | fizzle, components used up]
  if (roll >= odds.success + odds.keep) {
    useComponents(state, info.needs);
    ctx.log(`✨ ${pc.name} works ${info.mod.name} into the ${before}, but the magic fizzles out. (${costText(info.tu, 0, info.free && info.freeLeft)}; the components are used up, the piece is unharmed.)`, 'hurt', { kind: 'skills', id: 'enchanting' });
    return null;
  }
  if (roll >= odds.success) {
    ctx.log(`✨ ${pc.name} works ${info.mod.name} into the ${before}, but it won't take hold. (${costText(info.tu, 0, info.free && info.freeLeft)}; the components are safe.)`, 'hurt', { kind: 'skills', id: 'enchanting' });
    return null;
  }
  useComponents(state, info.needs);
  const masterwork = roll < odds.masterwork;
  (state.gear[pieceId].mods ??= []).push(masterwork ? masterworkModifier(db, state, info.mod.id) : info.mod.id);
  registerPiece(db, state, pieceId);
  ctx.log(`✨ ${masterwork ? 'A masterwork enchantment! ' : ''}${pc.name} enchants the ${before}: it is now the ${label(db.items[pieceId], pieceId)}! (${costText(info.tu, 0, info.free && info.freeLeft)})`, masterwork ? 'levelup' : 'reward', { kind: 'items', id: pieceId });
  return null;
}
