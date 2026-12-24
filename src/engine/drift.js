// Drift Days: floating isles that pass over the ground on a schedule (the Sundered Steppe's Drift).
//
// An isle (a location) lists its course:
//   "drift": { "cycle": 6, "over": { "st_thunder_downs": [1, 2], "st_grass_sea": [4] },
//              "doubleInStates": ["gathering_storm"],          in these zone states it comes by twice as often
//              "conditions"?: [...],                           never overhead unless these pass (the Vulture Roost)
//              "chained"?: { "conditions", "over" } }          once chained (the conditions pass), always over that place
// Day N of the cycle is the game day; each save has its own sky (a fixed offset per isle, from the save's seed), so
// one party's isle may be overhead while another's is far off. The Sky Chart ("skyChart" effect) lists what's coming.
// Condition { "type": "overhead", "isle", "over"? } (conditions.js). The ways up and down are connections with
// conditions (travel.js).

import { GAME_DAY_MS, CALENDAR_EPOCH } from './calendar.js';
import { zoneStateOf } from './zoneStates.js';

let checkConds = null;
export const setDriftHooks = ({ conditions }) => { checkConds = conditions; };

const hash = (str) => { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
/** This save's own offset for an isle (stored the first time it's needed, so it never changes). */
export function driftOffset(state, isleId, cycle) {
  const seed = state.driftSeed ?? `${state.player?.name ?? ''}|${state.createdAt ?? ''}`;
  return hash(`${seed}|${isleId}`) % cycle;
}
export const gameDayIndex = (now = Date.now()) => Math.floor((now - CALENDAR_EPOCH) / GAME_DAY_MS);

/** Where an isle is on a given game day: the location it's over, or null (far off). */
export function isleOver(db, state, isleId, day = gameDayIndex()) {
  const isle = db?.locations?.[isleId];
  const d = isle?.drift;
  if (!d) return null;
  if (d.conditions?.length && checkConds && !checkConds(state, d.conditions, { db })) return null;
  // A chained isle hangs over its anchor for good: "chained": { "conditions": [...], "over": "<location>" }.
  if (d.chained?.over && (!d.chained.conditions?.length || (checkConds && checkConds(state, d.chained.conditions, { db })))) return d.chained.over;
  const cycle = Math.max(1, Number(d.cycle ?? 1));
  const pos = ((((day + driftOffset(state, isleId, cycle)) % cycle) + cycle) % cycle) + 1;
  const doubled = (d.doubleInStates ?? []).includes(zoneStateOf(db, state, isle.zone));
  for (const [loc, days] of Object.entries(d.over ?? {})) {
    if (days.includes(pos)) return loc;
    if (doubled && days.includes(((pos - 1 + Math.floor(cycle / 2)) % cycle) + 1)) return loc;
  }
  return null;
}
export function driftOverhead(db, state, isleId, over = null, now = Date.now()) {
  const at = isleOver(db, state, isleId, gameDayIndex(now));
  return over ? at === over : at != null;
}
/** The isles' courses for the next `days` game days, starting today: [{ isle, days: [locId|null, …] }]. */
export function skyChart(db, state, days = 3, now = Date.now()) {
  const today = gameDayIndex(now);
  return Object.values(db?.locations ?? {}).filter((l) => l.drift && !(l.drift.conditions?.length && checkConds && !checkConds(state, l.drift.conditions, { db })))
    .map((l) => ({ isle: l.id, days: Array.from({ length: days }, (_, i) => isleOver(db, state, l.id, today + i)) }));
}
