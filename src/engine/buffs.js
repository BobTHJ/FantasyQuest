// ============================================================================
//  BUFFS & DEBUFFS
// ============================================================================
//
// A buff DEFINITION is content (content/buffs/):
//   { "id": "poisoned", "name": "Poisoned", "icon": "🤢", "kind": "debuff",     buff | neutral | debuff (icon frame color)
//     "stackLimit": 3,                     max stacks (default 1; 0 = unlimited)
//     "duration": { "type": "rounds", "amount": 3 },
//                                          rounds | combats | time (amount = minutes) | ongoing
//     "onExpire": "stack",                 when the timer runs out: lose one "stack" (timer restarts) or "all"
//     "debuffType": "physical",            debuffs only: physical (resisted with CON) or magic (resisted with CHA)
//     "bonuses": { "attributes": { "agility": -2 }, "hp": 0, "mp": 0 },   per stack
//     "procs": [ { "name": "Venom", "on": "round", "effects": [{ "type": "damage", "amount": 1, "target": "self" }] } ] }
//
// An ACTIVE buff on a creature is plain data: { id, stacks, remaining?, expiresAt?, source? }
//   - rounds: ticks down when a battle round ends, and outside battle whenever the character regenerates
//     (on Explore and travel).
//   - combats: ticks down at the end of each battle.
//   - time: real time; expires at expiresAt (ms).
//   - ongoing: never runs out; lasts while its source exists. Gear "buffs" and a monster's innate "buffs"
//     are ongoing and are worked out from the gear/monster, so they vanish when the item is unequipped.
//
// Adding a buff that's already there adds stacks (up to the limit) and restarts its timer.

import { copyDamageMods } from './combat/damageTypes.js';
import { addBonuses, describeBonusParts } from './bonuses.js';

/** Buffs that come from something (gear, a class, a creature's nature) rather than being applied. */
export const isGranted = (b) => Boolean(b?.fromGear || b?.fromClass || b?.innate || b?.fromParty);

export const BUFF_KINDS = {
  buff:    { label: 'Buff',    color: '#4caf50' },
  neutral: { label: 'Neutral', color: '#f2c94c' },
  debuff:  { label: 'Debuff',  color: '#e04444' },
};
export const DURATION_TYPES = {
  rounds:  'Rounds (outside battle: each regen tick)',
  combats: 'Combats',
  time:    'Real time (minutes)',
  ongoing: 'Ongoing (until its source is removed)',
};
const MINUTE = 60 * 1000;

export const buffKind = (def) => (BUFF_KINDS[def?.kind] ? def.kind : 'neutral');
export const stackLimitOf = (def) => Math.max(0, Math.floor(Number(def?.stackLimit ?? 1)));

/** Start (or restart) an active buff's timer from its definition. */
function startTimer(def, active, now, scale = 1) {
  const d = def?.duration ?? { type: 'ongoing' };
  delete active.remaining;
  delete active.expiresAt;
  if (d.type === 'rounds' || d.type === 'combats') active.remaining = Math.max(1, Math.floor(Number(d.amount ?? 1) * scale));
  else if (d.type === 'time') active.expiresAt = now + Math.max(0, Number(d.amount ?? 1)) * scale * MINUTE;
}

/**
 * Add stacks of a buff to a creature's active list (mutates it).
 * Returns { stacks, added } — added is how many stacks were actually gained (0 if at the limit; the timer still restarts).
 */
export function addBuff(db, list, buffId, stacks = 1, { now = Date.now(), source, durationScale = 1 } = {}) { // durationScale: a crafted item's longer buff
  const def = db.buffs?.[buffId];
  if (!def) return { stacks: 0, added: 0 };
  const limit = stackLimitOf(def);
  let active = list.find((b) => b.id === buffId && !isGranted(b));
  if (!active) {
    active = { id: buffId, stacks: 0, ...(source ? { source } : {}) };
    list.push(active);
  }
  const before = active.stacks;
  active.stacks = limit === 0 ? before + stacks : Math.min(limit, before + stacks);
  startTimer(def, active, now, Math.max(0.1, Number(durationScale) || 1));
  return { stacks: active.stacks, added: active.stacks - before };
}

/** Remove stacks (or all, if stacks is null). Returns how many were removed. Gear/innate buffs can't be removed. */
export function removeBuff(list, buffId, stacks = null) {
  const i = list.findIndex((b) => b.id === buffId && !isGranted(b));
  if (i < 0) return 0;
  const active = list[i];
  const n = stacks == null ? active.stacks : Math.min(active.stacks, stacks);
  active.stacks -= n;
  if (active.stacks <= 0) list.splice(i, 1);
  return n;
}

/**
 * Advance timers of one type: 'rounds' or 'combats' count down by one; 'time' checks the clock.
 * Mutates the list. Returns [{ id, lost, gone }] for buffs that ran out.
 */
export function tickBuffs(db, list, unit, now = Date.now()) {
  const out = [];
  for (const active of [...list]) {
    const def = db.buffs?.[active.id];
    if (!def || isGranted(active)) continue;
    const type = def.duration?.type ?? 'ongoing';
    let expired = false;
    if (unit === 'time' && type === 'time') expired = active.expiresAt != null && now >= active.expiresAt;
    else if (unit !== 'time' && type === unit) {
      active.remaining = (active.remaining ?? 1) - 1;
      expired = active.remaining <= 0;
    }
    if (!expired) continue;
    const loseAll = def.onExpire === 'all';
    const lost = loseAll ? active.stacks : 1;
    active.stacks -= lost;
    if (active.stacks <= 0) list.splice(list.indexOf(active), 1);
    else startTimer(def, active, now);
    out.push({ id: active.id, lost, gone: active.stacks <= 0 });
  }
  return out;
}

/** Ongoing buffs granted by a creature or item: "buffs": ["id", { "id": "x", "stacks": 2 }] */
export function grantedBuffs(entry, flag) {
  return (entry?.buffs ?? []).map((b) => (typeof b === 'string' ? { id: b, stacks: 1 } : { id: b?.id, stacks: Math.max(1, b?.stacks ?? 1) }))
    .filter((b) => b.id)
    .map((b) => ({ ...b, ...flag }));
}

/** A stat block with active buffs applied: bonuses × stacks, plus buff procs. */
export function applyBuffs(db, sheet, actives = []) {
  const out = { ...sheet, attributes: { ...(sheet.attributes ?? {}) }, mods: { ...(sheet.mods ?? {}) }, damageTypes: copyDamageMods(sheet.damageTypes), procs: [...(sheet.procs ?? [])] };
  for (const active of actives) {
    const def = db.buffs?.[active.id];
    if (!def) continue;
    // Survival (partySkills.js): an environmental debuff's numbers are softened on a character with the skill.
    const soften = def.environmental && def.kind === 'debuff' ? Math.min(1, Math.max(0, Number(sheet.survivalSoften ?? 0))) : 0;
    const n = (active.stacks ?? 1) * (1 - soften);
    addBonuses(out, def.bonuses, n);
    for (const proc of def.procs ?? []) out.procs.push({ ...proc, source: def.name ?? def.id, fromBuff: def.id, stacks: n });
  }
  return out;
}

/** "2 rounds left", "1 combat left", "14 min left", "ongoing", "while Ember Blade is equipped" */
export function describeDuration(db, active, now = Date.now()) {
  if (active.fromGear) return `while ${active.fromGear} is equipped`;
  if (active.fromClass) return `from the ${active.fromClass} class`;
  if (typeof active.fromParty === 'string') return `from a party member's ${active.fromParty}`;
  if (active.innate) return 'innate';
  const type = db.buffs?.[active.id]?.duration?.type ?? 'ongoing';
  if (type === 'rounds') return `${active.remaining} round${active.remaining === 1 ? '' : 's'} left`;
  if (type === 'combats') return `${active.remaining} combat${active.remaining === 1 ? '' : 's'} left`;
  if (type === 'time') {
    const mins = Math.max(0, Math.ceil(((active.expiresAt ?? now) - now) / MINUTE));
    return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min left` : `${mins} min left`;
  }
  return 'ongoing';
}

/** Per-stack bonuses as text, multiplied by stacks: "+4 STR, −2 AGI" */
export function describeBonuses(def, stacks = 1, shortNames = {}) {
  return describeBonusParts(def?.bonuses, stacks, shortNames).join(', ');
}

export const DEBUFF_TYPES = { physical: 'Physical (resisted with CON)', magic: 'Magic (resisted with CHA)' };

/** Chance (0–1) that a creature with these derived stats resists this buff. Only debuffs can be resisted. */
export function resistChance(def, derived) {
  if (buffKind(def) !== 'debuff' || !derived || def.irresistible) return 0; // "irresistible": true (the weather, a curse): no resist roll
  return def.debuffType === 'magic' ? (derived.magicResist ?? 0) : (derived.physicalResist ?? 0);
}
