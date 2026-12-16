// ============================================================================
//  ENCHANTING — a crafting skill whose patterns add a gear modifier to a piece of gear the party owns.
// ============================================================================
//
// An enchanting pattern is a pattern item with "enchant" in place of "result":
//   { "type": "pattern", "pattern": { "skill": "enchanting", "level": 2, "enchant": "of_warding",
//                                     "components": [{ "item": "ley_mote", "count": 3 }] } }
// It works on one chosen piece (in the Inventory or worn by anyone in the party) that the modifier fits: its "slots"
// (blank = any gear) and not already on the piece.
// The chance is the usual crafting chance (craftInfo), times a penalty for the modifiers already on the piece:
// none ×1, one ×0.4 (a second modifier fails more often than not), two ×0.1, three or more ×0.04.
// TU is paid and the components are used up either way: a failed enchantment fizzles, but never harms the piece.

import { craftInfo, costText, pay } from './skills.js';
import { registerPiece } from './gearInstances.js';
import { label } from './effects.js';
import { random } from './rng.js';

export const ENCHANT_PENALTY = [1, 0.4, 0.1, 0.04];
export const enchantPenalty = (count) => ENCHANT_PENALTY[Math.min(ENCHANT_PENALTY.length - 1, Math.max(0, count))];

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
  if ((piece.mods ?? []).includes(modId)) return `It is already ${mod.name}.`;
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
  return { ...info, mod: db.gearModifiers?.[modId] ?? null, pieceId, existing, baseChance: info.chance, chance: info.chance * enchantPenalty(existing), reason: info.reason ?? blocked };
}

/** Enchant a piece. Returns an error message, or null (success or a fizzle: see the log). */
export function enchant(ctx, pc, patternId, pieceId, rng = random) {
  const { db, state } = ctx;
  const info = enchantInfo(db, state, pc, patternId, pieceId);
  if (!info) return "That isn't an enchanting pattern.";
  if (info.reason) return info.reason;
  pay(pc, info.tu);
  for (const n of info.needs) state.inventory[n.item] = Math.max(0, (state.inventory[n.item] ?? 0) - n.need);
  for (const n of info.needs) if (!state.inventory[n.item]) delete state.inventory[n.item];
  const before = label(db.items[pieceId], pieceId);
  if (rng() >= info.chance) {
    ctx.log(`✨ ${pc.name} works ${info.mod.name} into the ${before}, but the magic fizzles out. (${costText(info.tu)}; the components are used up, the piece is unharmed.)`, 'hurt', { kind: 'skills', id: 'enchanting' });
    return null;
  }
  (state.gear[pieceId].mods ??= []).push(info.mod.id);
  registerPiece(db, state, pieceId);
  ctx.log(`✨ ${pc.name} enchants the ${before}: it is now the ${label(db.items[pieceId], pieceId)}! (${costText(info.tu)})`, 'reward', { kind: 'items', id: pieceId });
  return null;
}
