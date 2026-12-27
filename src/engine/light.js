// Light: a party counter (0–10) for dark zones such as the Underdeep.
//
// A zone turns it on with "light" (content/zones/):
//   "light": { "start": 6, "burn": 1,                       Light on first arrival; Light lost per Explore
//              "tables": { "dark": "ud_lightless", "bright": "ud_gleamseekers" },  mob tables that join every
//                                                           threat fight in that band (their rows are added)
//              "darkThreat": 0.15 }                         extra threat in the Dark band (share of the scaled threat)
// A location can override the burn with "lightBurn" (0 = a lit place), a zone state with "lightBurn", and a running
// event with "lightBurn": { "<location>": 0 }. Non-explorable places never burn Light.
//
// Bands: Dark 0–2, Dim 3–6, Bright 7–10.
// Conditions (conditions.js): { "type": "light", "min"?, "max"? } and { "type": "lightBand", "bands": ["dark"] }.
// Effect (effects.js):       { "type": "light", "amount": 3 } or { "type": "light", "set": 10 }.
// Bonuses (bonuses.js): lightFloor (Light can't drop below it; the party's best), lightSave (chance an Explore
// burns no Light; the party's best), darkThreat (cuts the Dark band's extra threat by this share; the leader's).

import { derive } from './combat/rules.js';
import { playerSheet } from './gear.js';
import { partyMembers, partyPets, leaderOf } from './party.js';
import { random } from './rng.js';
import { hereStateDef, zoneOfLocation } from './zoneStates.js';
import { activeEvents } from './events.js';
import { leaderSurvivalCut } from './partySkills.js';

export const LIGHT_MAX = 10;
export const BANDS = [
  { id: 'dark', name: 'Dark', icon: '🌑', min: 0, max: 2, about: 'Blind hunters close in; traps go unseen; more threat.' },
  { id: 'dim', name: 'Dim', icon: '🕯️', min: 3, max: 6, about: 'Enough light to see by, not enough to be seen.' },
  { id: 'bright', name: 'Bright', icon: '🔆', min: 7, max: 10, about: 'Sight hunters come to the light; traps are spotted; better gathering.' },
];

/** The light rules of a zone, or null if it has none. */
export const zoneLight = (db, zoneId) => db?.zones?.[zoneId]?.light ?? null;
/** The light rules where the party is now. */
export const lightHere = (db, state) => zoneLight(db, zoneOfLocation(db, state.location));

/** The party's Light (starting at the zone's "start" the first time it's needed). */
export function lightOf(db, state) {
  if (state.light == null) return Number(lightHere(db, state)?.start ?? 6);
  return Number(state.light);
}
export const bandOf = (v) => BANDS.find((b) => v >= b.min && v <= b.max) ?? BANDS[1];
export const lightBand = (db, state) => bandOf(lightOf(db, state));

const best = (db, state, key) => Math.max(0, ...partyMembers(state).filter((m) => !m.dead).map((m) => Number(derive(playerSheet(db, m))[key] ?? 0)));
// A pet can carry a light of its own: "lightFloor" on the pet's template (pets/), e.g. a Glow-beetle.
const petFloor = (db, state) => Math.max(0, ...partyPets(state).filter((p) => !p.dead).map((p) => Number(db.pets?.[p.template]?.lightFloor ?? 0)));
export const lightFloor = (db, state) => Math.min(LIGHT_MAX, Math.floor(Math.max(best(db, state, 'lightFloor'), petFloor(db, state))));

/** Change the party's Light (amount or set), clamped to 0–10 and the party's floor. Logs a line; returns the new value. */
export function changeLight(ctx, { amount = 0, set = null, quiet = false, why = '' } = {}) {
  const { db, state } = ctx;
  const before = lightOf(db, state);
  let v = set != null ? Number(set) : before + Number(amount);
  v = Math.max(lightFloor(db, state), Math.min(LIGHT_MAX, Math.round(v)));
  state.light = v;
  if (!quiet && v !== before) {
    const b0 = bandOf(before); const b1 = bandOf(v);
    ctx.log(`${b1.icon} Light ${before} → ${v}${why ? ` (${why})` : ''}${b0.id !== b1.id ? `: ${b1.name}. ${b1.about}` : '.'}`, 'system');
  }
  return v;
}

/** How much Light an Explore here burns. */
export function burnHere(db, state) {
  const rules = lightHere(db, state);
  const loc = db.locations?.[state.location];
  if (!rules || !loc || loc.explorable === false) return 0;
  let burn = Number(rules.burn ?? 1);
  const st = hereStateDef(db, state);
  if (st?.lightBurn != null) burn = Number(st.lightBurn);
  for (const ev of activeEvents(db, state, loc.zone) ?? []) {
    const o = ev.lightBurn?.[state.location];
    if (o != null) burn = Math.min(burn, Number(o));
  }
  if (loc.lightBurn != null) burn = Number(loc.lightBurn);
  return Math.max(0, burn);
}

/** Called on every Explore: burn the Light (unless saved by a talent or gear), then count the streaks. */
export function burnLight(ctx) {
  const { db, state } = ctx;
  if (!lightHere(db, state)) return;
  if (state.light == null) state.light = lightOf(db, state);
  const burn = burnHere(db, state);
  if (burn && !(random() < Math.min(0.9, best(db, state, 'lightSave')))) changeLight(ctx, { amount: -burn, why: 'the lamps burn down' });
  countStreaks(db, state);
}

// Streaks: explores in a row (in explorable places of a light zone) spent at the very top or the very bottom.
//   bright: Light 9 or more after the Explore; dark: Light 0. "where" is the location of the last one (the streak
//   breaks if the party moves to another place, for "here" checks).
// Condition { "type": "lightStreak", "streak": "bright" | "dark", "min": 3, "here"?: true }.
export const BRIGHT_STREAK_AT = 9;
function countStreaks(db, state) {
  if (db.locations?.[state.location]?.explorable === false) return;
  const v = lightOf(db, state);
  const s = (state.lightStreak ??= { bright: 0, dark: 0, where: null });
  const moved = s.where !== state.location;
  s.bright = v >= BRIGHT_STREAK_AT ? (moved ? 1 : s.bright + 1) : 0;
  s.dark = v <= 0 ? s.dark + 1 : 0; // the dark follows the party from place to place
  s.brightWhere = s.bright ? state.location : null;
  s.where = state.location;
}
export function lightStreak(state, which, here = false) {
  const s = state?.lightStreak; if (!s) return 0;
  if (here && which === 'bright' && s.brightWhere !== state.location) return 0;
  return Number(s[which] ?? 0);
}

/** Extra threat from the dark: share of the scaled threat in the Dark band (less for a party with dark-sight). */
export function lightThreat(db, state, scaled) {
  const rules = lightHere(db, state);
  if (!rules || lightBand(db, state).id !== 'dark') return 0;
  const leader = leaderOf(state);
  // The leader's own "darkThreat" (Deep Gnomes, gear) plus their Survival (3% a level, partySkills.js).
  const cut = leader ? Math.min(1, Math.max(0, Number(derive(playerSheet(db, leader)).darkThreat ?? 0) + leaderSurvivalCut(db, state))) : 0;
  return Math.round(Number(scaled) * Number(rules.darkThreat ?? 0.15) * (1 - cut));
}

/** Mob-table rows that join a threat fight in the current band ([] outside light zones, and for "noLightTable" fights). */
export function lightRows(db, state, enc) {
  const rules = lightHere(db, state);
  if (!rules || enc?.noLightTable) return [];
  const id = rules.tables?.[lightBand(db, state).id];
  return id ? db.mobTables?.[id]?.entries ?? [] : [];
}
