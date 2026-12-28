// Talents: party-wide bonuses the party unlocks (mostly from achievements, see achievements.js) and switches on within
// a budget of talent points.
//
// Content (content/talents/*.json):
//   { "id": "seasoned_travellers", "name": "Seasoned Travellers", "icon": "🥾", "rarity": "uncommon",
//     "themes": ["road"],                               one theme (a few have two): might guard arcana road craft fortune
//     "description": "…",
//     "bonuses": { "exploreBonus": 0.05, "hp": 2 },     standard stat bonuses (bonuses.js), for every party member
//     "skillBonuses": { "fishing": 1 },                 +levels to a skill for each member (any level lets them use it)
//     "trainedSkillBonuses": { "fishing": 1 },          the same, only for members who have trained a level in it
//     "procs": [ … ] }                                  procs every party member gets (like gear procs)
//
// THE BUDGET: each active talent costs talent points by rarity (COST: common 1 … legendary 8). The party's budget
// starts at BASE_POINTS, grows by 1 for every POINTS_PER_BUDGET achievement points, and by GROWTH_POINTS for each
// "talentGrid" reward (the achievements that used to grow the old grid: { "rows": 1 } or { "columns": 1 } count alike).
//
// RESONANCE: active talents of the same theme add up. A resonance tier is a talent entry with
//   "resonance": { "theme": "might", "count": 3 }
// (content/talents/resonance.json). It's never unlocked or chosen: it applies while that many active talents carry
// the theme, and counts as an active talent for the party's bonuses.
//
// Talents can be switched on and off freely outside battle. Every member of the party (the main character, companions
// in the party, their pets) gets each active talent and resonance tier.
//
// Save data: state.talents = { unlocked: { id: true }, active: [ids], growth: n, trimmed?: [ids] }
// (older saves' grid — placed, extraRows, extraCols, extraSlots — converts on first use: growth = the rows and columns
// added; the talents that were in the grid stay active while the budget allows, rarest dropped first, listed in
// "trimmed" for the Talents screen to mention). Each party member carries the active ids as member.talents (set by
// syncParty, party.js), which gearSheet, bonusSources and skillLevel read.

import { label } from './effects.js';
import { achievementTotals } from './achievements.js';

export const COST = { common: 1, uncommon: 2, rare: 3, epic: 5, legendary: 8 };
export const BASE_POINTS = 8;
export const POINTS_PER_BUDGET = 500; // achievement points per extra talent point
export const GROWTH_POINTS = 2;       // per "talentGrid" reward
export const THEMES = {
  might:   { label: 'Might',   icon: '⚔️', blurb: 'Damage, crits, accuracy' },
  guard:   { label: 'Guard',   icon: '🛡️', blurb: 'HP, dodge, resistances' },
  arcana:  { label: 'Arcana',  icon: '🔮', blurb: 'MP, spells, magic' },
  road:    { label: 'Road',    icon: '🥾', blurb: 'Exploring, light, travel' },
  craft:   { label: 'Craft',   icon: '⚒️', blurb: 'Skills, gathering, crafting' },
  fortune: { label: 'Fortune', icon: '🍀', blurb: 'Luck, XP, gold, people' },
};
// Kept for older content and the editor: a talent's "shape" no longer matters.
export const SHAPES = {};
export const RARITY_SIZE = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };

/** A talent's cost in talent points. */
export const costOf = (t) => COST[t?.rarity] ?? 1;
/** A talent's themes. */
export const themesOf = (t) => (Array.isArray(t?.themes) ? t.themes : t?.theme ? [t.theme] : []).filter((x) => THEMES[x]);
/** Is this entry a resonance tier (not a choosable talent)? */
export const isResonance = (t) => Boolean(t?.resonance);

export function talentState(state) {
  state.talents ??= {};
  const ts = state.talents;
  ts.unlocked ??= {};
  if (!Array.isArray(ts.active)) {
    // Older saves: the grid. Its rows and columns become growth; its talents stay active (trimmed to the budget later).
    const extra = Math.max(0, Math.round(Number(ts.extraSlots ?? 0)));
    ts.growth = Math.max(0, Math.round(Number(ts.extraRows ?? 0))) + Math.max(0, Math.round(Number(ts.extraCols ?? 0))) + extra;
    ts.active = [...new Set([...(ts.placed ?? []).map((p) => p.id), ...(ts.pending ?? [])])];
    ts.needsTrim = true;
    delete ts.placed; delete ts.pending; delete ts.extraRows; delete ts.extraCols; delete ts.extraSlots;
  }
  ts.growth ??= 0;
  return ts;
}

export const isUnlocked = (state, id) => Boolean(state.talents?.unlocked?.[id]);

/** Unlocked (choosable) talent ids, in content order. */
export function unlockedTalents(db, state) {
  return Object.keys(db.talents ?? {}).filter((id) => isUnlocked(state, id) && !isResonance(db.talents[id]));
}

/** The party's talent-point budget. */
export function talentBudget(db, state) {
  const ts = talentState(state);
  const points = achievementTotals(db, state).points ?? 0;
  return Number(db?.config?.talentPoints ?? BASE_POINTS) + Math.floor(points / POINTS_PER_BUDGET) + GROWTH_POINTS * ts.growth;
}

/** The chosen talents that still exist and are unlocked (no resonance tiers). */
export function chosenTalents(db, state) {
  const ts = talentState(state);
  const out = ts.active.filter((id, i) => db.talents?.[id] && !isResonance(db.talents[id]) && isUnlocked(state, id) && ts.active.indexOf(id) === i);
  if (ts.needsTrim) { delete ts.needsTrim; trimToBudget(db, state, out); return talentState(state).active.slice(); }
  return out;
}

/** Points spent by the chosen talents. */
export const pointsUsed = (db, state) => chosenTalents(db, state).reduce((s, id) => s + costOf(db.talents[id]), 0);

/** How many chosen talents carry each theme: { might: 3, … }. */
export function themeCounts(db, state) {
  const out = Object.fromEntries(Object.keys(THEMES).map((k) => [k, 0]));
  for (const id of chosenTalents(db, state)) for (const th of themesOf(db.talents[id])) out[th] += 1;
  return out;
}

/** Every resonance tier: [{ id, theme, count, talent }] sorted by theme, then count. */
export function resonanceTiers(db) {
  return Object.values(db.talents ?? {}).filter(isResonance)
    .map((t) => ({ id: t.id, theme: t.resonance.theme, count: Number(t.resonance.count ?? 0), talent: t }))
    .sort((a, b) => Object.keys(THEMES).indexOf(a.theme) - Object.keys(THEMES).indexOf(b.theme) || a.count - b.count);
}

/** The resonance tiers the chosen talents reach now. */
export function activeResonance(db, state) {
  const counts = themeCounts(db, state);
  return resonanceTiers(db).filter((r) => (counts[r.theme] ?? 0) >= r.count).map((r) => r.id);
}

/** Every talent the party has working: the chosen ones and the resonance tiers they reach. */
export function activeTalents(db, state) {
  return [...chosenTalents(db, state), ...activeResonance(db, state)];
}

/** Drop chosen talents, rarest first (then the last chosen), until they fit the budget. */
function trimToBudget(db, state, chosen) {
  const ts = talentState(state);
  const budget = talentBudget(db, state);
  let keep = [...chosen];
  const dropped = [];
  const spent = () => keep.reduce((s, id) => s + costOf(db.talents[id]), 0);
  while (keep.length && spent() > budget) {
    const worst = [...keep].sort((a, b) => costOf(db.talents[b]) - costOf(db.talents[a]) || keep.indexOf(b) - keep.indexOf(a))[0];
    keep = keep.filter((id) => id !== worst); dropped.push(worst);
  }
  ts.active = keep;
  if (dropped.length) ts.trimmed = dropped;
}

/** Why a talent can't be switched on now, or null. */
export function activationError(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  const t = db.talents?.[id];
  if (!t || isResonance(t)) return 'Unknown talent.';
  if (!isUnlocked(state, id)) return "The party hasn't unlocked that talent.";
  if (chosenTalents(db, state).includes(id)) return null;
  const left = talentBudget(db, state) - pointsUsed(db, state);
  if (costOf(t) > left) return `Not enough talent points: it costs ${costOf(t)}, and ${left} ${left === 1 ? 'is' : 'are'} free. Switch another talent off first.`;
  return null;
}

/** Switch a talent on. Returns an error message, or null. */
export function activateTalent(db, state, id) {
  const err = activationError(db, state, id);
  if (err) return err;
  const ts = talentState(state);
  if (!chosenTalents(db, state).includes(id)) ts.active.push(id);
  delete ts.trimmed;
  return null;
}
/** Switch a talent off. */
export function deactivateTalent(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  const ts = talentState(state);
  ts.active = ts.active.filter((x) => x !== id);
  delete ts.trimmed;
  return null;
}
/** Replace one active talent with another (if the budget allows). */
export function swapTalent(db, state, outId, inId) {
  const ts = talentState(state);
  const before = ts.active.slice();
  ts.active = ts.active.filter((x) => x !== outId);
  const err = activateTalent(db, state, inId);
  if (err) ts.active = before;
  return err;
}
// Older names, kept for callers: placing = switching on, removing = switching off, rotating does nothing.
export const placeTalent = (db, state, id) => activateTalent(db, state, id);
export const removeTalent = deactivateTalent;
export const rotateTalent = () => null;

/** Unlock a talent. It's switched on at once if the budget has room. Returns true if it was new. */
export function unlockTalent(ctx, id) {
  const { db, state } = ctx;
  const t = db.talents?.[id];
  if (!t) return false;
  const ts = talentState(state);
  if (ts.unlocked[id]) return false;
  ts.unlocked[id] = true;
  const on = !activationError(db, state, id);
  if (on) ts.active.push(id);
  ctx.log(`✨ New talent: ${label(t, id)}${on ? ' (switched on)' : ` — it costs ${costOf(t)} talent points: make room on the Talents screen`}.`, 'quest', { kind: 'talents', id });
  return true;
}

/** More talent points: { rows, columns } (older content's grid growth) each count as one step of GROWTH_POINTS. */
export function growTalentGrid(ctx, { rows = 0, columns = 0 } = {}) {
  const ts = talentState(ctx.state);
  const steps = Math.max(0, Math.round(Number(rows) || 0)) + Math.max(0, Math.round(Number(columns) || 0));
  if (!steps) return;
  ts.growth += steps;
  ctx.log(`✨ +${steps * GROWTH_POINTS} talent points: the party has ${talentBudget(ctx.db, ctx.state)} now.`, 'quest');
}
/** Older content: a talent slot. */
export function addTalentSlots(ctx, amount = 1) { growTalentGrid(ctx, { rows: Math.max(1, Math.round(Number(amount) || 1)) }); }

/** Talent definitions on a party member (member.talents is set by syncParty). */
export const memberTalents = (db, who) => (who?.talents ?? []).map((id) => db.talents?.[id]).filter(Boolean);
