// Talents: party-wide bonuses the party unlocks (mostly from achievements, see achievements.js) and fits into a grid.
//
// Content (content/talents/*.json):
//   { "id": "seasoned_travellers", "name": "Seasoned Travellers", "icon": "🥾", "rarity": "uncommon",
//     "shape": "domino",                                one block per rarity level (SHAPES below; default by rarity)
//     "description": "…",
//     "bonuses": { "exploreBonus": 0.05, "hp": 2 },     standard stat bonuses (bonuses.js), for every party member
//     "skillBonuses": { "fishing": 1 },                 +levels to a skill for each member (any level lets them use it)
//     "trainedSkillBonuses": { "fishing": 1 },          the same, only for members who have trained a level in it
//     "procs": [ … ] }                                  procs every party member gets (like gear procs)
//
// THE TALENT GRID: each talent is a Tetris-like shape with one block per rarity level (common 1 … legendary 5). The
// party has a grid of BASE_GRID × BASE_GRID cells and fits as many talents into it as it can; a talent can be turned
// (4 rotations) and placed anywhere it fits without overlapping another. Achievements add rows and columns
// ("talentGrid" effect: { "rows": 1 } / { "columns": 1 }), up to MAX_EXTRA of each (a 6×6 grid).
// Every member of the party (the main character, companions in the party, their pets) gets each placed talent.
// Talents are unlocked with the "unlockTalent" effect (it's placed at once if it fits anywhere) and moved freely on
// the Talents screen (not in battle).
//
// Save data: state.talents = { unlocked: { id: true }, placed: [{ id, r, c, rot }], extraRows: n, extraCols: n }
// (older saves' "active" list and "extraSlots" are converted on first use). Each party member carries the placed ids
// as member.talents (set by syncParty, party.js), which gearSheet, bonusSources and skillLevel read.

import { label } from './effects.js';

export const BASE_GRID = 3;
export const MAX_EXTRA = 3;

/** Shapes as [row, col] cells. Names: mono (1), domino (2), i3/l3 (3), tetrominoes (4), pentominoes (5). */
export const SHAPES = {
  mono: [[0, 0]],
  domino: [[0, 0], [0, 1]],
  i3: [[0, 0], [0, 1], [0, 2]],
  l3: [[0, 0], [1, 0], [1, 1]],
  i4: [[0, 0], [0, 1], [0, 2], [0, 3]],
  o4: [[0, 0], [0, 1], [1, 0], [1, 1]],
  t4: [[0, 0], [0, 1], [0, 2], [1, 1]],
  s4: [[0, 1], [0, 2], [1, 0], [1, 1]],
  z4: [[0, 0], [0, 1], [1, 1], [1, 2]],
  l4: [[0, 0], [1, 0], [2, 0], [2, 1]],
  j4: [[0, 1], [1, 1], [2, 1], [2, 0]],
  i5: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
  plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  t5: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]],
  u5: [[0, 0], [0, 2], [1, 0], [1, 1], [1, 2]],
  v5: [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]],
  w5: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
  l5: [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]],
  p5: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]],
  z5: [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]],
  y5: [[0, 1], [1, 0], [1, 1], [2, 1], [3, 1]],
  n5: [[0, 1], [1, 1], [2, 0], [2, 1], [3, 0]],
  f5: [[0, 1], [0, 2], [1, 0], [1, 1], [2, 1]],
};
export const RARITY_SIZE = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5 };
const DEFAULT_SHAPE = { common: 'mono', uncommon: 'domino', rare: 'l3', epic: 't4', legendary: 'plus' };

export const shapeOf = (t) => SHAPES[t?.shape] ?? SHAPES[DEFAULT_SHAPE[t?.rarity] ?? 'mono'];

/** A shape's cells turned rot quarter-turns clockwise, shifted so the top-left cell is at row 0, col 0. */
export function rotated(cells, rot = 0) {
  let out = cells.map(([r, c]) => [r, c]);
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) out = out.map(([r, c]) => [c, -r]);
  const r0 = Math.min(...out.map(([r]) => r)); const c0 = Math.min(...out.map(([, c]) => c));
  return out.map(([r, c]) => [r - r0, c - c0]);
}
/** The grid cells a talent covers placed at (r, c) with rotation rot. */
export const cellsAt = (t, r, c, rot = 0) => rotated(shapeOf(t), rot).map(([dr, dc]) => [r + dr, c + dc]);

export function talentState(state) {
  state.talents ??= {};
  const ts = state.talents;
  ts.unlocked ??= {};
  ts.extraRows ??= 0;
  ts.extraCols ??= 0;
  if (!Array.isArray(ts.placed)) {
    // Older saves: extra slots become extra rows (then columns); the slotted talents are placed where they fit.
    const extra = Math.max(0, Math.round(Number(ts.extraSlots ?? 0)));
    ts.extraRows = Math.min(MAX_EXTRA, ts.extraRows + Math.min(extra, MAX_EXTRA));
    ts.extraCols = Math.min(MAX_EXTRA, ts.extraCols + Math.max(0, extra - MAX_EXTRA));
    ts.placed = [];
    ts.pending = [...(ts.active ?? [])]; // placed by the next call that has the db (placePending)
    delete ts.active; delete ts.extraSlots;
  }
  return ts;
}

/** The grid's size: { rows, cols }. */
export function talentGrid(db, state) {
  const ts = talentState(state);
  const base = Number(db?.config?.talentGrid ?? BASE_GRID);
  return { rows: base + Math.min(MAX_EXTRA, ts.extraRows), cols: base + Math.min(MAX_EXTRA, ts.extraCols) };
}

export const isUnlocked = (state, id) => Boolean(state.talents?.unlocked?.[id]);

/** Unlocked talent ids, in content order. */
export function unlockedTalents(db, state) {
  return Object.keys(db.talents ?? {}).filter((id) => isUnlocked(state, id));
}

/** Why a talent can't go at (r, c, rot), or null if it fits. ignoreId: a placed talent to leave out (moving it). */
export function placementError(db, state, id, r, c, rot = 0, ignoreId = null) {
  const t = db.talents?.[id];
  if (!t) return 'Unknown talent.';
  if (!isUnlocked(state, id)) return "The party hasn't unlocked that talent.";
  const { rows, cols } = talentGrid(db, state);
  const cells = cellsAt(t, r, c, rot);
  if (cells.some(([y, x]) => y < 0 || x < 0 || y >= rows || x >= cols)) return "It doesn't fit there: it runs off the grid.";
  const taken = occupied(db, state, ignoreId ?? id);
  if (cells.some(([y, x]) => taken.has(`${y},${x}`))) return "It doesn't fit there: another talent is in the way.";
  return null;
}
/** "row,col" → talent id for every cell covered by a placed talent (except skipId). */
export function occupied(db, state, skipId = null) {
  const out = new Map();
  for (const p of talentState(state).placed) {
    if (p.id === skipId || !db.talents?.[p.id]) continue;
    for (const [y, x] of cellsAt(db.talents[p.id], p.r, p.c, p.rot)) out.set(`${y},${x}`, p.id);
  }
  return out;
}
/** The first spot (scanning rows, then columns, then rotations) where a talent fits, or null. */
export function firstFit(db, state, id) {
  const { rows, cols } = talentGrid(db, state);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) for (let rot = 0; rot < 4; rot++) {
    if (!placementError(db, state, id, r, c, rot)) return { r, c, rot };
  }
  return null;
}

/** Place the talents an older save had slotted, where they fit. */
function placePending(db, state) {
  const ts = talentState(state);
  if (!ts.pending) return;
  const pending = ts.pending; delete ts.pending;
  for (const id of pending) {
    if (ts.placed.some((p) => p.id === id) || !db.talents?.[id]) continue;
    const spot = firstFit(db, state, id);
    if (spot) ts.placed.push({ id, ...spot });
  }
}

/** The placed talents that still exist, are unlocked and sit fully inside the grid without overlapping. */
export function activeTalents(db, state) {
  const ts = talentState(state);
  placePending(db, state);
  const { rows, cols } = talentGrid(db, state);
  const seen = new Set(); const out = [];
  for (const p of ts.placed) {
    const t = db.talents?.[p.id];
    if (!t || !isUnlocked(state, p.id) || out.includes(p.id)) continue;
    const cells = cellsAt(t, p.r, p.c, p.rot);
    if (cells.some(([y, x]) => y < 0 || x < 0 || y >= rows || x >= cols || seen.has(`${y},${x}`))) continue;
    cells.forEach(([y, x]) => seen.add(`${y},${x}`));
    out.push(p.id);
  }
  return out;
}

/** Unlock a talent. It goes straight into the grid if it fits anywhere. Returns true if it was new. */
export function unlockTalent(ctx, id) {
  const { db, state } = ctx;
  const t = db.talents?.[id];
  if (!t) return false;
  const ts = talentState(state);
  if (ts.unlocked[id]) return false;
  ts.unlocked[id] = true;
  const spot = firstFit(db, state, id);
  if (spot) ts.placed.push({ id, ...spot });
  ctx.log(`✨ New talent: ${label(t, id)}${spot ? ' (placed in the talent grid)' : ' — make room for it on the Talents screen'}.`, 'quest', { kind: 'talents', id });
  return true;
}

/** Grow the talent grid: { rows, columns } (each capped at MAX_EXTRA extra). */
export function growTalentGrid(ctx, { rows = 0, columns = 0 } = {}) {
  const ts = talentState(ctx.state);
  const before = talentGrid(ctx.db, ctx.state);
  ts.extraRows = Math.min(MAX_EXTRA, ts.extraRows + Math.max(0, Math.round(Number(rows) || 0)));
  ts.extraCols = Math.min(MAX_EXTRA, ts.extraCols + Math.max(0, Math.round(Number(columns) || 0)));
  const after = talentGrid(ctx.db, ctx.state);
  if (after.rows !== before.rows || after.cols !== before.cols) ctx.log(`✨ The talent grid grows to ${after.rows}×${after.cols}.`, 'quest');
}
/** Older content: a talent slot is an extra row (then an extra column once the rows are all added). */
export function addTalentSlots(ctx, amount = 1) {
  const ts = talentState(ctx.state);
  for (let i = 0; i < Math.max(1, Math.round(Number(amount) || 1)); i++) {
    growTalentGrid(ctx, ts.extraRows < MAX_EXTRA ? { rows: 1 } : { columns: 1 });
  }
}

/** Put a talent at (r, c, rot), moving it if it's already in the grid. Returns an error message or null. */
export function placeTalent(db, state, id, r, c, rot = 0) {
  if (state.battle) return "Talents can't be changed during a battle.";
  const err = placementError(db, state, id, r, c, rot);
  if (err) return err;
  const ts = talentState(state);
  ts.placed = [...ts.placed.filter((p) => p.id !== id), { id, r, c, rot: ((rot % 4) + 4) % 4 }];
  return null;
}
/** Take a talent out of the grid. */
export function removeTalent(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  const ts = talentState(state);
  ts.placed = ts.placed.filter((p) => p.id !== id);
  return null;
}
/** Turn a placed talent a quarter-turn where it stands (if the turned shape fits). */
export function rotateTalent(db, state, id) {
  const p = talentState(state).placed.find((x) => x.id === id);
  if (!p) return 'That talent is not in the grid.';
  return placeTalent(db, state, id, p.r, p.c, (p.rot + 1) % 4);
}
/** Put a talent in the first spot it fits (Activate). */
export function activateTalent(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  if (!db.talents?.[id]) return 'Unknown talent.';
  if (!isUnlocked(state, id)) return "The party hasn't unlocked that talent.";
  if (activeTalents(db, state).includes(id)) return null;
  const spot = firstFit(db, state, id);
  if (!spot) return 'No room in the talent grid: remove or move a talent first.';
  talentState(state).placed.push({ id, ...spot });
  return null;
}
export const deactivateTalent = removeTalent;
/** Older interface: replace one placed talent with another where it fits. */
export function swapTalent(db, state, outId, inId) {
  const ts = talentState(state);
  const before = ts.placed;
  ts.placed = ts.placed.filter((p) => p.id !== outId);
  const err = activateTalent(db, state, inId);
  if (err) ts.placed = before;
  return err;
}

/** Talent definitions on a party member (member.talents is set by syncParty). */
export const memberTalents = (db, who) => (who?.talents ?? []).map((id) => db.talents?.[id]).filter(Boolean);
