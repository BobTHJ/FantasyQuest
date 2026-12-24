// Zone states: after a major event a zone can change to a new state that gives it a different feel. Different
// encounters appear, some NPCs and room objects go (or come), places read differently and prices change.
//
// A zone lists its states (content/zones/):
//   "states": [
//     { "id": "fragile_peace", "name": "Fragile Peace", "icon": "🕊️", "description": "…" },   (the first is the default)
//     { "id": "gilded_throne", "name": "The Gilded Throne", "icon": "💰", "description": "…",
//       "enterText": "…",                                  logged when the zone changes to it
//       "priceFactor": 1.25,                               shops in the zone cost this much more (or less)
//       "descriptions": { "isaborne_slums": "…" },          what a place says on arrival in this state
//       "encounters": { "isaborne_slums": [{ "id": "…", "weight": 3, "conditions"? }] },  added to a place's table
//       "hideEncounters": ["…"], "hideNpcs": ["…"], "hideObjects": ["…"],                 gone in this state
//       "npcs": { "location": ["…"] }, "objects": { "location": ["…"] }                     here only in this state
//       "closedRoutes": [["from", "to"], …]                                              routes shut both ways
//       "onEnter": [effects]                               run each time the zone changes to this state (e.g. a
//                                                          storyline starting over when the city is at peace again)
//     }, …]
// Save data: state.zoneStates = { zone: { id, since, next?, at? } }. With "next"/"at" the zone is on its way to another
// state: it changes on its own once "at" (a real time) has passed (e.g. a few game days of Restoration).
//
// State rules (a zone's "stateRules"): states that follow the party's standings on their own. On every commit, while
// the party is in the zone or has been there, the first rule whose conditions pass picks the zone's state; if none
// passes, the zone goes back to its default state. A state set by an effect lasts only until the rules say otherwise,
// so give such a state its own rule (a flag). Rules can look at the current state ({ "type": "zoneState" }) to hold
// a state until a stat falls further than it rose (Clan War begins at Feud 70 and ends below 50).
//   "stateRules": [{ "state": "clan_war", "conditions": [...] }, …]
//
// Conditions: { "type": "zoneState", "states": ["gilded_throne"], "zone"? } (the party's zone if none given).
// Effects:    { "type": "setZoneState", "zone": "isaborne", "state": "restoration", "then"?: "fragile_peace", "days"?: 3 }
//             (with "then": the zone changes again to that state "days" game days later).

let runEffects = null; // set by effects.js (avoids an import loop)
let checkConds = null; // set by conditions.js
export const setZoneStateHooks = ({ effects, conditions }) => { if (effects) runEffects = effects; if (conditions) checkConds = conditions; };

import { CALENDAR_EPOCH, dayKey, GAME_DAY_MS, GAME_HOUR_MS, gameDate, WEATHER_SPAN, weatherAt } from './calendar.js';

export const zoneOfLocation = (db, locId) => db.locations?.[locId]?.zone ?? null;
export const zoneStatesOf = (db, zoneId) => db.zones?.[zoneId]?.states ?? [];
export const defaultZoneState = (db, zoneId) => zoneStatesOf(db, zoneId)[0]?.id ?? null;

/**
 * Seasonal states (a zone's "seasonalStates"): while the zone is in its default state, a seasonal state can show
 * during its months. They come and go on their own with the calendar and the weather, and are never saved. A state the
 * party causes (anything but the default) overrides them, and ends that season's for good.
 *   { "state": "long_winter", "months": ["frostfall", "dark_days", "hearthmoon"],
 *     "trigger": { "weather": { "blizzard": 3, "snowing": 1 }, "window": 16, "min": 18 } }
 * Without a "trigger" it is on for all of its months. With one, it begins only once the zone's weather passes the
 * threshold within the season: the weather periods (3 game hours each) in the last "window" periods, each scored by
 * its weather, add up to at least "min" (e.g. a two-day blizzard). Some seasons it never does.
 */
export const inMonths = (entry, now) => (entry.months ?? []).includes(gameDate(now).monthId);
const seasonEntry = (db, zoneId, now) => (db.zones?.[zoneId]?.seasonalStates ?? []).find((x) => inMonths(x, now)) ?? null;

/** When the run of months the season entry covers began (real ms, at the start of a game day). */
export function monthsStart(entry, now) {
  let t = Math.floor((now - CALENDAR_EPOCH) / GAME_DAY_MS) * GAME_DAY_MS + CALENDAR_EPOCH;
  for (let i = 0; i < 400 && inMonths(entry, t - 1); i++) t -= GAME_DAY_MS;
  return t;
}
/** When this season's trigger fired (real ms), or null if it doesn't this season. Worked out once per season. */
const triggerCache = new Map();
export function triggerTime(db, zoneId, entry, seasonStartAt) {
  const t = entry.trigger;
  if (!t) return seasonStartAt;
  const key = `${zoneId}|${entry.state}|${seasonStartAt}`;
  if (triggerCache.has(key)) return triggerCache.get(key);
  const span = GAME_HOUR_MS * WEATHER_SPAN; const windowN = Math.max(1, Number(t.window ?? 16)); const min = Number(t.min ?? 1);
  const zone = db.zones?.[zoneId] ?? zoneId; const scores = []; let fired = null;
  for (let at = seasonStartAt; inMonths(entry, at) && scores.length < 2000; at += span) {
    scores.push(Number(t.weather?.[weatherAt(zone, at).id] ?? 0));
    if (scores.length > windowN) scores.shift();
    if (scores.reduce((a, b) => a + b, 0) >= min) { fired = at + span; break; }
  }
  triggerCache.set(key, fired);
  return fired;
}
/** The seasonal state showing now in the zone (ignoring what the party has done), or null. */
export function seasonalStateOf(db, zoneId, now = Date.now()) {
  const entry = seasonEntry(db, zoneId, now);
  if (!entry) return null;
  const fired = triggerTime(db, zoneId, entry, monthsStart(entry, now));
  return fired != null && fired <= now ? entry.state : null;
}
/** When this season's seasonal state began (real ms). */
function seasonStart(db, zoneId, now) {
  const entry = seasonEntry(db, zoneId, now);
  return entry ? triggerTime(db, zoneId, entry, monthsStart(entry, now)) ?? now : now;
}

/** The zone's current state id (or null if it has no states). */
export function zoneStateOf(db, state, zoneId, now = Date.now()) {
  if (!zoneStatesOf(db, zoneId).length) return null;
  const rec = state.zoneStates?.[zoneId];
  const def = defaultZoneState(db, zoneId);
  let id = !rec ? def : rec.next && rec.at != null && rec.at <= now ? rec.next : rec.id ?? def;
  if (id === def && !(rec?.next && rec.at > now)) {
    const season = seasonalStateOf(db, zoneId, now);
    // A state the party caused during this season ended it for good (until next year's).
    if (season && !(rec?.seasonEndedAt != null && rec.seasonEndedAt >= seasonStart(db, zoneId, now))) id = season;
  }
  return id;
}
/** The definition of a zone's current state. */
export const zoneStateDef = (db, state, zoneId, now = Date.now()) => zoneStatesOf(db, zoneId).find((s) => s.id === zoneStateOf(db, state, zoneId, now)) ?? null;
/** The current state of the zone the party is in. */
export const hereStateDef = (db, state) => zoneStateDef(db, state, zoneOfLocation(db, state.location));
/**
 * Is the route between two places closed by the zone's state? A state's "closedRoutes": [["from", "to"], …] shuts
 * those routes both ways while it lasts (snowed-in passes in the Whiteout).
 */
export function routeClosed(db, state, fromId, toId, now = Date.now()) {
  const def = zoneStateDef(db, state, zoneOfLocation(db, fromId), now);
  return (def?.closedRoutes ?? []).some(([a, b]) => (a === fromId && b === toId) || (a === toId && b === fromId));
}

/** Change a zone's state now (and optionally again later). */
export function setZoneState(ctx, zoneId, to, { then = null, days = 0 } = {}) {
  const { db, state } = ctx;
  if (!zoneStatesOf(db, zoneId).some((s) => s.id === to)) return;
  const now = Date.now();
  const before = zoneStateOf(db, state, zoneId, now); // (a seasonal state counts: setting any state ends it)
  const seasonal = seasonalStateOf(db, zoneId, now);
  const endsSeason = seasonal && before === seasonal && to !== seasonal; // the party's doing overrides the season
  (state.zoneStates ??= {})[zoneId] = { id: to, since: now, ...(then ? { next: then, at: now + Math.max(0, Number(days) || 0) * GAME_DAY_MS } : {}),
    ...(endsSeason ? { seasonEndedAt: now } : state.zoneStates?.[zoneId]?.seasonEndedAt != null ? { seasonEndedAt: state.zoneStates[zoneId].seasonEndedAt } : {}) };
  if (before !== to) announce(ctx, zoneId, to);
}

/** Apply any changes that have come due (called on every commit). */
export function settleZoneStates(ctx, now = Date.now()) {
  const { db, state } = ctx;
  for (const [zoneId, rec] of Object.entries(state.zoneStates ?? {})) {
    if (rec?.next && rec.at != null && rec.at <= now) {
      state.zoneStates[zoneId] = { id: rec.next, since: rec.at };
      announce(ctx, zoneId, rec.next);
    }
  }
  if (!checkConds) return;
  for (const [zoneId, zone] of Object.entries(db.zones ?? {})) {
    const rules = zone.stateRules;
    if (!rules?.length) continue;
    const been = Object.entries(state.visits ?? {}).some(([loc, n]) => n > 0 && db.locations?.[loc]?.zone === zoneId);
    if (!been) continue;
    const env = { db, zone: zoneId };
    const hit = rules.find((r) => checkConds(state, r.conditions ?? [], env));
    const want = hit?.state ?? defaultZoneState(db, zoneId);
    if (want && zoneStateOf(db, state, zoneId, now) !== want) setZoneState(ctx, zoneId, want);
  }
}

function announce(ctx, zoneId, to) {
  const def = zoneStatesOf(ctx.db, zoneId).find((s) => s.id === to);
  const zone = ctx.db.zones?.[zoneId];
  ctx.log(`${def?.icon ?? '🏛️'} ${zone?.name ?? zoneId}: ${def?.name ?? to}.`, 'system');
  if (def?.enterText) ctx.log(def.enterText, 'narration');
  if (def?.onEnter?.length) runEffects?.(ctx, def.onEnter);
}

// ---- What the state changes at a location ----
export function stateEncounterRows(db, state, locId, rows) {
  const def = zoneStateDef(db, state, zoneOfLocation(db, locId));
  if (!def) return rows;
  const hidden = new Set(def.hideEncounters ?? []);
  return [...rows.filter((r) => !hidden.has(r.id)), ...(def.encounters?.[locId] ?? [])];
}
export function stateNpcs(db, state, locId, ids) {
  const def = zoneStateDef(db, state, zoneOfLocation(db, locId));
  if (!def) return ids;
  const hidden = new Set(def.hideNpcs ?? []);
  return [...new Set([...ids.filter((id) => !hidden.has(id)), ...(def.npcs?.[locId] ?? [])])];
}
export function stateObjects(db, state, locId, ids) {
  const def = zoneStateDef(db, state, zoneOfLocation(db, locId));
  if (!def) return ids;
  const hidden = new Set(def.hideObjects ?? []);
  return [...new Set([...ids.filter((id) => !hidden.has(id)), ...(def.objects?.[locId] ?? [])])];
}
export const stateDescription = (db, state, locId) => zoneStateDef(db, state, zoneOfLocation(db, locId))?.descriptions?.[locId] ?? null;
export const statePriceFactor = (db, state) => Number(hereStateDef(db, state)?.priceFactor ?? 1) || 1;

/**
 * Shifting paths: a state with "shiftingPaths": [min, max] adds min…max to every travel distance from a place in the
 * zone, different for each way and each game day (the fae moving the paths about). Never below 0.
 */
export function stateDistance(db, state, fromId, c, now = Date.now()) {
  const zone = zoneOfLocation(db, fromId);
  const sh = zoneStateDef(db, state, zone, now)?.shiftingPaths;
  let d = c.distance;
  if (Array.isArray(sh) && !c?.alwaysAvailable) {
    let h = 2166136261; for (const ch of `${dayKey(now)}|${fromId}|${c.id}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    const lo = Number(sh[0] ?? 0), hi = Number(sh[1] ?? lo);
    d = Math.max(0, c.distance + lo + ((h >>> 0) % (hi - lo + 1)));
  }
  return Math.max(Math.min(d, 1), d - travelDiscount(db, state, zone)); // never below 1 (or 0 if it was 0)
}

/**
 * A buff with "travelDiscount": { "zones": ["saltreach"], "amount": 1 } on anyone in the party (a rented strider),
 * or a ridden mount with one ("mount": { "travelDiscount": … }: a steppe horse),
 * shortens every route from a place in those zones (the party's best). Routes never drop below 1 Explore this way.
 */
export function travelDiscount(db, state, zone) {
  let best = 0;
  const consider = (td) => { if (td && (!td.zones || td.zones.includes(zone))) best = Math.max(best, Number(td.amount ?? 0)); };
  for (const who of [state.player, ...Object.values(state.companions ?? {})]) {
    for (const b of who?.buffs ?? []) consider(db.buffs?.[b.id ?? b.buff]?.travelDiscount);
  }
  // A mount's own "travelDiscount" (a steppe horse on the steppe), if a party member rides it.
  const inParty = new Set(state.party?.members ?? []);
  const pcs = [...(state.party?.mainAtHome ? [] : [state.player]), ...Object.values(state.companions ?? {}).filter((c) => c && inParty.has(c.id))];
  for (const pc of pcs) for (const id of [pc?.petId, ...(pc?.extraPets ?? [])].filter(Boolean)) {
    const pet = state.pets?.[id];
    if (pet && !pet.dead) { const m = db.pets?.[pet.template]?.mount; if (m && Number(pet.stats?.level ?? 0) >= Number(m.minLevel ?? 0)) consider(m.travelDiscount); }
  }
  return best;
}


