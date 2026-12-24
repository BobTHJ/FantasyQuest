// Free skill uses: gear, gear sets, talents and class abilities can give a character a number of uses of a skill each
// game day that cost no TU (MP and components are still paid).
//
// Content:  item / set tier / talent  "freeSkillUses": { "foraging": 1, "skinning": 2 }
//           class ability             "perks": { "freeUses": { "foraging": 1 } }   (adds up per level when "every")
// Any skill that costs TU to use counts: gathering, combat gathering, crafting (and enchanting), and the "other"
// skills (Call Companion, Resurrection).
//
// A game day is the calendar's day (calendar.js, 4 real hours). Save data, per character:
//   pc.freeUses = { day: <game day number>, used: { skillId: n } }   (reset when the day changes)

import { gameDayNumber } from './calendar.js';
import { classPerks } from './classes.js';
import { activeSetTiers } from './itemSets.js';

/** Where a character's free uses of a skill come from: [{ label, n }]. */
export function freeUseSources(db, pc, skillId) {
  const out = [];
  const add = (label, n) => { if (Number(n) > 0) out.push({ label, n: Number(n) }); };
  const seen = new Set();
  for (const id of Object.values(pc?.equipment ?? {})) {
    if (seen.has(id)) continue;
    seen.add(id);
    const it = db.items?.[id];
    add(it?.name ?? id, it?.freeSkillUses?.[skillId]);
  }
  for (const { tier, label } of activeSetTiers(db, pc)) add(`${label} set`, tier.freeSkillUses?.[skillId]);
  for (const t of pc?.talents ?? []) add(db.talents?.[t]?.name ?? t, db.talents?.[t]?.freeSkillUses?.[skillId]);
  const fromClasses = classPerks(db, pc).freeUses?.[skillId];
  add('Class abilities', fromClasses);
  return out;
}

/** How many free uses of a skill a character gets each game day. */
export function freeUsesMax(db, pc, skillId) {
  return freeUseSources(db, pc, skillId).reduce((t, s) => t + s.n, 0);
}

function usedToday(pc, now) {
  const day = gameDayNumber(now);
  if (pc.freeUses?.day !== day) return {};
  return pc.freeUses.used ?? {};
}

/** Free uses of a skill a character has left today. */
export function freeUsesLeft(db, pc, skillId, now = Date.now()) {
  if (!pc) return 0;
  return Math.max(0, freeUsesMax(db, pc, skillId) - Number(usedToday(pc, now)[skillId] ?? 0));
}

/** Spend one free use (the caller checked one is left). */
export function spendFreeUse(pc, skillId, now = Date.now()) {
  const day = gameDayNumber(now);
  if (pc.freeUses?.day !== day) pc.freeUses = { day, used: {} };
  pc.freeUses.used[skillId] = Number(pc.freeUses.used[skillId] ?? 0) + 1;
}

/**
 * The TU a use of a skill costs this character now: { tu, free, left } (free: this use is free and costs 0 TU;
 * left: free uses left today before this one).
 */
export function skillTuCost(db, pc, skillId, tu, now = Date.now()) {
  const left = freeUsesLeft(db, pc, skillId, now);
  return left > 0 && tu > 0 ? { tu: 0, free: true, left, baseTu: tu } : { tu, free: false, left, baseTu: tu };
}

/** "free (2 left today)" for logs and buttons. */
export const freeText = (left) => `free use${left > 1 ? `, ${left - 1} more today` : ', the last today'}`;
