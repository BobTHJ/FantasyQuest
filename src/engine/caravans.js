// ============================================================================
//  CARAVANS — the land version of ship errands: an off-duty PC leads a caravan between two trading posts.
// ============================================================================
//
// THE ROUTE (CARAVAN_ROUTE): Isaborne → Derrick's Mill → Halward's Well → the Caravanserai of Nine Wells → the Gates of
//   Qasrimar, in three legs: the King's Road, the Sunward Road and the Spice Road. Each post sits at a "mile" along the
//   route (in TU of travel). A post can be used once the party has been there (and its "conditions" hold).
// ROAD SAFETY (state.roadSafety = { leg: { v, at } }): 0–100 per leg. It starts at ROAD_START, falls ROAD_DECAY a
//   game day, and rises ROAD_PER_WIN for every battle the party wins in one of the leg's areas (and by the
//   "roadSafety" effect, for big deeds). A zone state that makes the road dangerous (a leg's "hazards") takes
//   ROAD_HAZARD off while it lasts. Once the Spice Road is open for good (flag sr3_open_road), no leg falls below
//   ROAD_FLOOR_OPEN. A caravan is only as safe as the weakest leg it crosses.
// THE ERRAND (errands.js type "caravan": { from, to, guards, carters }): there and back. Guards (CARAVAN_GUARD_COST
//   each, up to CARAVAN_MAX_HIRES) lower the risk; carters (CARAVAN_CARTER_COST each) carry more: a bigger payoff and
//   a bigger loss. Both are paid up front. Caravaneering lowers the risk 2% a level and raises the payoff 3% a level.
//   Standing matters: Friendly or better with the Qasrimari Consulate, hires cost a quarter less; a leg's "hostile"
//   faction that hates the party adds risk. While the Saltreach is in the Sirocco Pact the Pact takes a toll
//   (CARAVAN_TOLL of the payoff) from a caravan that crosses its legs.
// PAYOFF: caravanPayoff, 65–455 gold by distance and carters (× 1.25 on the Spice Road: spice and silk): about 65% of a
//   sailing run's 100–700, since a caravan needs no ship.
// MISHAPS (mishaps.js): a caravan that goes wrong loses its cargo; sometimes the leader is left stranded at the far
//   post, or taken captive by the raiders of the weakest leg.

import { GAME_DAY_MS } from './calendar.js';
import { checkAll } from './conditions.js';
import { reputationOf } from './reputation.js';
import { zoneStateOf } from './zoneStates.js';
import { label } from './effects.js';

export const ROAD_START = 25;
export const ROAD_DECAY = 3;
export const ROAD_PER_WIN = 3;
export const ROAD_HAZARD = 25;
export const ROAD_FLOOR_OPEN = 35;
export const CARAVAN_GUARD_COST = 40;
export const CARAVAN_CARTER_COST = 25;
export const CARAVAN_MAX_HIRES = 4;
export const CARAVAN_TOLL = 0.15;
// Caravans pay about 65% of what a sailing run of the same reach does: no ship to buy first.
export const CARAVAN_SHARE = 0.65;
export const CARAVAN_PAYOFF_MIN = 65;
export const CARAVAN_PAYOFF_MAX = 455;
export const CARAVANEERING = 'caravaneering';

export const CARAVAN_ROUTE = {
  posts: [
    { id: 'isaborne_trade_district', mile: 0 },
    { id: 'derricks_mill', mile: 3 },
    { id: 'halwards_well', mile: 8 },
    { id: 'sr3_nine_wells', mile: 11 },
    { id: 'sr3_caravan_ground', mile: 16, conditions: [{ type: 'flag', flag: 'sr3_markets_open' }], name: 'the Gates of Qasrimar' },
  ],
  legs: [
    { id: 'kings_road', name: "the King's Road", icon: '👑', from: 0, to: 3, areas: ['kedric_kings_road'],
      hazards: [{ zone: 'kedric_valley', states: ['long_winter', 'nestors_road'] }] },
    { id: 'sunward_road', name: 'the Sunward Road', icon: '☀️', from: 3, to: 8, areas: ['sunward_road'],
      hazards: [{ zone: 'saltreach', states: ['dry_season', 'laughing_horde'] }], toll: true },
    { id: 'spice_road', name: 'the Spice Road', icon: '🐫', from: 8, to: 16, areas: ['sr3_spice_road'],
      hazards: [{ zone: 'saltreach', states: ['sand_tide'] }], toll: true, rich: true, hostile: 'duneborn', captors: 'sr3_road_raiders' },
  ],
};

const postOf = (id) => CARAVAN_ROUTE.posts.find((p) => p.id === id) ?? null;
const legById = (id) => CARAVAN_ROUTE.legs.find((l) => l.id === id) ?? null;
export const postName = (db, id) => postOf(id)?.name ?? label(db.locations?.[id], id);

/** The legs a caravan between two posts crosses. */
export function legsBetween(from, to) {
  const a = postOf(from); const b = postOf(to);
  if (!a || !b || a === b) return [];
  const lo = Math.min(a.mile, b.mile); const hi = Math.max(a.mile, b.mile);
  return CARAVAN_ROUTE.legs.filter((l) => l.from < hi && l.to > lo);
}
export const routeMiles = (from, to) => Math.abs((postOf(from)?.mile ?? 0) - (postOf(to)?.mile ?? 0));

/** The leg an area belongs to, or null. */
export const legOfArea = (locationId) => CARAVAN_ROUTE.legs.find((l) => l.areas.includes(locationId)) ?? null;

/** A leg's hazard state, if one holds now: the state's id, or null. */
export function legHazard(db, state, leg) {
  for (const h of leg?.hazards ?? []) { const s = zoneStateOf(db, state, h.zone); if (s && h.states.includes(s)) return s; }
  return null;
}

/** A leg's Road Safety now (0–100), with its decay, hazard and floor. */
export function roadSafety(db, state, legId, t = Date.now()) {
  const leg = legById(legId);
  if (!leg) return 0;
  const rec = state.roadSafety?.[legId];
  const base = rec ? Math.max(0, rec.v - ROAD_DECAY * Math.max(0, t - rec.at) / GAME_DAY_MS) : ROAD_START;
  let v = base - (legHazard(db, state, leg) ? ROAD_HAZARD : 0);
  if (state.flags?.sr3_open_road) v = Math.max(ROAD_FLOOR_OPEN, v);
  return Math.round(Math.max(0, Math.min(100, v)));
}

/** Change a leg's Road Safety (before hazard and floor). */
export function changeRoadSafety(state, legId, amount, t = Date.now()) {
  if (!legById(legId)) return;
  const rec = state.roadSafety?.[legId];
  const base = rec ? Math.max(0, rec.v - ROAD_DECAY * Math.max(0, t - rec.at) / GAME_DAY_MS) : ROAD_START;
  (state.roadSafety ??= {})[legId] = { v: Math.max(0, Math.min(100, base + Number(amount || 0))), at: t };
}

/** A battle won at this location makes its leg a little safer. */
export function roadSafetyOnWin(state, locationId) {
  const leg = legOfArea(locationId);
  if (leg) changeRoadSafety(state, leg.id, ROAD_PER_WIN);
}

/** Every leg, for the UI: [{ id, name, icon, value, hazard }]. */
export const roadReport = (db, state) => CARAVAN_ROUTE.legs.map((l) => ({ id: l.id, name: l.name, icon: l.icon, value: roadSafety(db, state, l.id), hazard: legHazard(db, state, l) }));

const visited = (state, id) => Boolean(state.discovered?.locations?.[id]) || (state.visits?.[id] ?? 0) > 0;

/** Posts the party can run caravans between: visited, and their conditions hold. */
export function knownPosts(db, state) {
  return CARAVAN_ROUTE.posts.filter((p) => db.locations?.[p.id] && visited(state, p.id) && checkAll(state, p.conditions, { db })).map((p) => p.id);
}

/** Caravans need the Caravan Board: met Caravan Master Odalys. */
export const caravansOpen = (state) => Boolean(state.discovered?.npcs?.sr3_caravan_master_odalys);

/** What hiring costs: [guard, carter] (a quarter less when Friendly with the Qasrimari Consulate). */
export function hireCosts(db, state) {
  const off = db.factions?.qasrimari_consulate && reputationOf(db, state, 'qasrimari_consulate') >= 1000 ? 0.75 : 1;
  return [Math.round(CARAVAN_GUARD_COST * off), Math.round(CARAVAN_CARTER_COST * off)];
}

/** What a caravan brings back, in gold (before luck): CARAVAN_SHARE of the sailing scale. */
export function caravanPayoff(db, state, from, to, carters, caravaneering = 0) {
  const legs = legsBetween(from, to);
  const rich = legs.some((l) => l.rich) ? 1.25 : 1;
  const raw = (70 + 28 * routeMiles(from, to) + 45 * Math.max(0, carters)) * rich * (1 + 0.03 * caravaneering) * CARAVAN_SHARE;
  return Math.round(Math.max(CARAVAN_PAYOFF_MIN, Math.min(CARAVAN_PAYOFF_MAX, raw)));
}

/** The chance a caravan goes wrong: by the weakest leg's safety, guards, carters, Caravaneering and standing (5%–70%). */
export function caravanRisk(db, state, from, to, guards, carters, caravaneering = 0) {
  const legs = legsBetween(from, to);
  const weakest = legs.length ? Math.min(...legs.map((l) => roadSafety(db, state, l.id))) : 100;
  let r = 0.4 - 0.003 * weakest - 0.04 * Math.max(0, guards) + 0.015 * Math.max(0, carters) - 0.02 * caravaneering + 0.01 * Math.max(0, legs.length - 1);
  for (const l of legs) if (l.hostile && db.factions?.[l.hostile] && reputationOf(db, state, l.hostile) <= -3000) r += 0.05;
  return Math.max(0.05, Math.min(0.7, r));
}

/** The toll the Sirocco Pact takes (a share of the payoff), or 0. */
export function caravanToll(db, state, from, to) {
  return legsBetween(from, to).some((l) => l.toll) && zoneStateOf(db, state, 'saltreach') === 'sirocco_pact' ? CARAVAN_TOLL : 0;
}

/** The weakest leg of a run (where trouble comes from). */
export function weakestLeg(db, state, from, to) {
  const legs = legsBetween(from, to);
  return legs.reduce((a, l) => (!a || roadSafety(db, state, l.id) < roadSafety(db, state, a.id) ? l : a), null);
}
