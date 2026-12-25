// Faction stats: extra tracked values a faction keeps on the party besides reputation (e.g. Suspicion), shown with the
// faction on the Factions screen.
//
// A faction lists them in "stats":
//   { "id": "suspicion", "name": "Suspicion", "icon": "👁️", "max": 100, "start": 0,
//     "description": "How strongly they suspect you of working against them.",
//     "warnAt": 75,                                   log a warning when it rises to this
//     "decay": { "amount": 5, "per": "day" },          drifts back toward "start" over real time ("day" or "hour": real ones, not game days)
//     "limit": { "text": "…", "effects": [...], "resetTo": 0 } }   when it reaches "max": text, effects, then reset
//   "counter": true shows it as a plain count (no bar), e.g. contracts completed.
//   "onGain": [effects]   run once for each point the stat goes up (e.g. each clue found advances a quest)
//   "rise": { "amount": 5, "per": "day", "whileFlag": "brine_tide_started" }   creeps UP toward "max" over real time
//       (only while that flag is set; e.g. a cult's ritual clock). Reaching max by rising doesn't run "limit": use a
//       condition ({ "type": "factionStat", …, "min": 100 }) in an encounter or a location's onEnter instead.
//       "plusPerFlag": ["rite_bones_done", …]  the rise is 1 a period faster for each of these flags that is set
//       (a storyline clock that speeds up as things go wrong). Set the flag right after a change to the stat (a
//       { "factionStat", "amount": 0 } effect settles the rise so far at the old rate).
// Effect:    { "type": "factionStat", "faction": "gilded_chamber", "stat": "suspicion", "amount": 10 }  (or "set": 0)
// Condition: { "type": "factionStat", "faction": "gilded_chamber", "stat": "suspicion", "min": 40 }   (min / max)
// Save data: state.factionStats = { faction: { stat: { value, at } } } (at = when it was last changed, for decay).

import { label } from './effects.js';
import { markDiscovered } from './state.js';


const PERIOD = { hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000 }; // real hours and days (not the game calendar)

export const statDef = (db, factionId, statId) => (db.factions?.[factionId]?.stats ?? []).find((s) => s.id === statId) ?? null;
const lo = (def) => Number(def.min ?? 0);
const hi = (def) => Number(def.max ?? 100);
const start = (def) => Math.max(lo(def), Math.min(hi(def), Number(def.start ?? lo(def))));

/** How much a rising stat goes up each period: its amount, +1 for each of its "plusPerFlag" flags that is set. */
export function riseAmount(def, state) {
  const base = Math.abs(Number(def?.rise?.amount ?? 0));
  if (!base) return 0;
  return base + (def.rise.plusPerFlag ?? []).filter((f) => state.flags?.[f]).length;
}
const rising = (def, state) => Boolean(def?.rise) && (!def.rise.whileFlag || state.flags?.[def.rise.whileFlag]);

/** The stat's current value, with any decay since it was last changed. */
export function statValue(db, state, factionId, statId, now = Date.now()) {
  const def = statDef(db, factionId, statId);
  if (!def) return 0;
  const rec = state.factionStats?.[factionId]?.[statId];
  if (!rec) return start(def);
  let v = Number(rec.value ?? start(def));
  const per = PERIOD[def.decay?.per] ?? 0;
  const amt = Math.abs(Number(def.decay?.amount ?? 0));
  if (per && amt && rec.at) {
    const steps = Math.floor(Math.max(0, now - rec.at) / per) * amt;
    const s = start(def);
    v = v > s ? Math.max(s, v - steps) : Math.min(s, v + steps);
  }
  const rPer = PERIOD[def.rise?.per] ?? 0;
  const rAmt = riseAmount(def, state);
  if (rPer && rAmt && rec.at && rising(def, state)) {
    v += Math.floor(Math.max(0, now - rec.at) / rPer) * rAmt;
  }
  return Math.max(lo(def), Math.min(hi(def), Math.round(v)));
}

/** Every stat of a faction with its value: [{ def, value, share }] (for the Factions screen). */
export function factionStats(db, state, factionId, now = Date.now()) {
  return (db.factions?.[factionId]?.stats ?? []).map((def) => {
    const value = statValue(db, state, factionId, def.id, now);
    return { def, value, share: hi(def) > lo(def) ? (value - lo(def)) / (hi(def) - lo(def)) : 0 };
  });
}

function store(state, factionId, statId, value, now, at = now) {
  ((state.factionStats ??= {})[factionId] ??= {})[statId] = { value, at };
}

/** For a stat that's rising now: when its current period began, so a change doesn't throw away a part-done period. */
function riseClock(db, state, def, rec, now) {
  const per = PERIOD[def.rise?.per] ?? 0;
  if (!per || !rec?.at || !riseAmount(def, state) || !rising(def, state) || def.decay) return now;
  return now - (Math.max(0, now - rec.at) % per);
}

/** Change (or set) a stat, logging it; at its "max", its "limit" happens (e.g. you're exposed). */
export function changeFactionStat(ctx, factionId, statId, { amount = 0, set } = {}, apply = () => {}, now = Date.now()) {
  const { db, state } = ctx;
  const def = statDef(db, factionId, statId);
  if (!def) return;
  const before = statValue(db, state, factionId, statId, now);
  const after = Math.max(lo(def), Math.min(hi(def), Math.round(set != null ? Number(set) : before + Number(amount || 0))));
  const rec = state.factionStats?.[factionId]?.[statId];
  store(state, factionId, statId, after, now, set != null ? now : riseClock(db, state, def, rec, now));
  if (after === before) return;
  const gained = () => { if (after > before && def.onGain?.length) for (let i = 0; i < after - before; i++) apply(def.onGain); };
  markDiscovered(state, 'factions', factionId); // the faction shows on the Reputation screen from now on
  const fname = label(db.factions[factionId], factionId);
  const icon = { kind: 'factions', id: factionId };
  if (def.counter) { ctx.tagNextLog = { factionChange: { faction: fname, stat: def.name ?? statId, value: after, counter: true } }; ctx.log(`${def.icon ? `${def.icon} ` : ''}${def.name ?? statId}: ${after}.`, 'reward', icon); gained(); return; }
  ctx.tagNextLog = { factionChange: { faction: fname, stat: def.name ?? statId, delta: after - before, value: after, max: hi(def) } };
  ctx.log(`${after > before ? '+' : '−'}${Math.abs(after - before)} ${def.name ?? statId} with ${fname} (${after}/${hi(def)}).`, after > before ? 'hurt' : 'reward', icon);
  if (def.warnAt != null && before < def.warnAt && after >= def.warnAt && after < hi(def)) {
    ctx.log(def.warnText ?? `${fname}'s ${String(def.name ?? statId).toLowerCase()} of {party} is running dangerously high.`, 'hurt', icon);
  }
  if (after >= hi(def) && before < hi(def) && def.limit) {
    if (def.limit.text) ctx.log(def.limit.text, 'hurt', icon);
    apply(def.limit.effects ?? []);
    store(state, factionId, statId, Math.max(lo(def), Math.min(hi(def), Number(def.limit.resetTo ?? start(def)))), now);
  }
  gained();
}
