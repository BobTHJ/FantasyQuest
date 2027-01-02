// World events (content/events/): things that happen for a while and change some places, smaller than a zone state.
// An event can reach into several zones, and it lasts through zone-state changes unless it says otherwise.
//
// {
//   "id", "name", "icon", "description", "zones": ["isaborne", "kedric_valley"],      (where its badge shows)
//   "startText", "endText", "onStart": [effects], "onEnd": [effects], "dailyEffects": [effects] (once per game day),
//   "triggers": [                                                                       (any one starts it)
//     { "type": "season", "months": [...], "weather"?: { "blizzard": 3 }, "window"?, "min"? }  (each season it's in)
//     { "type": "conditions", "conditions": [...] }                                     (as soon as they pass)
//     { "type": "random", "chance": 0.04, "conditions"?: [...], "modifiers"?: [{ "conditions", "factor" }] } (each game day)
//     { "type": "schedule", "firstDay": 4, "days": 40, "gap": [103, 293] }   game-wide: the same dates for every player.
//        The first opens "firstDay" game days after the calendar epoch and lasts "days"; each next one opens a rolled
//        "gap" game days after the last one closed (rolled from the event id, so every player gets the same dates).
//        A party that isn't allowed to see it ("conditions") still has it running, unseen. Ending it early for a party
//        ("endConditions") ends only that party's; it doesn't start again until the next one opens.
//   ],
//   "days"?: 5,                       how long it lasts (a season trigger lasts to the end of its months otherwise)
//   "endConditions"?: [...],          ends early when these pass
//   "cooldownDays"?: 20,              game days after it ends before it can start again
//   "once"?: true,                    only ever happens once
//   "secret"?: true,                  never announced: no start/end notices (give it no "zones" so it shows no badge or
//                                     notice-board line either). For a party's own storyline clock, e.g. the Brine Choir.
//   "conditions"?: [...],             the party only sees it while these pass (e.g. friends of the village)
//   "onlyInStates"?: { "zone": [states] }, "notInStates"?: { "zone": [states] },   (not while a zone is otherwise)
//   "priceFactor"?: 0.85,             shops in its zones
//   "places": { "location": { "encounters": [{ id, weight, conditions? }], "hideEncounters": [], "npcs": [],
//                             "hideNpcs": [], "objects": [], "hideObjects": [], "description": "…" } },
//   "connections": [{ "from", "to", "distance" }]    temporary ways in (both ways), e.g. to a crater that only exists now
// }
// Save data: state.events = { id: { start, end?, endedAt?, seasonStart?, lastRoll?, times } }.
// Condition { "type": "event", "event" } (old "seasonalEvent" too); effects { "type": "startEvent" / "endEvent", "event" }.

import { CALENDAR_EPOCH, GAME_DAY_MS, dayKey } from './calendar.js';
import { defaultZoneState, inMonths, monthsStart, triggerTime, zoneOfLocation, zoneStateOf } from './zoneStates.js';

let checkConditions = null; // set by conditions.js (avoids an import loop)
let runEffects = null;      // set by effects.js
export const setEventHooks = ({ conditions, effects }) => { if (conditions) checkConditions = conditions; if (effects) runEffects = effects; };
const passes = (db, state, list) => !list?.length || (checkConditions ? checkConditions(state, list, { db }) : true);

const recOf = (state, id) => state.events?.[id] ?? null;

/** Is the event running now (ignoring whether the party can see it)? */
export function eventRunning(db, state, id, now = Date.now()) {
  const r = recOf(state, id);
  return Boolean(r && r.start <= now && r.endedAt == null && (r.end == null || now < r.end));
}
/** Is it running and visible to this party, in a zone state it allows? */
export function eventActive(db, state, id, now = Date.now()) {
  const ev = db.events?.[id];
  if (!ev || !eventRunning(db, state, id, now)) return false;
  for (const [z, ok] of Object.entries(ev.onlyInStates ?? {})) if (!ok.includes(zoneStateOf(db, state, z, now))) return false;
  for (const [z, no] of Object.entries(ev.notInStates ?? {})) if (no.includes(zoneStateOf(db, state, z, now))) return false;
  return passes(db, state, ev.conditions);
}
/** The active events, optionally only those in a zone. */
export const activeEvents = (db, state, zoneId = null, now = Date.now()) => Object.values(db.events ?? {})
  .filter((ev) => (!zoneId || (ev.zones ?? []).includes(zoneId)) && eventActive(db, state, ev.id, now));

/**
 * Start and end notices only reach a party inside one of the event's zones (an event with no zones is everywhere):
 * the Mirage Market closing is no news in the Greenwood. Its badge still shows on arriving while it runs.
 */
const nearby = (db, state, ev) => !ev.zones?.length || ev.zones.includes(zoneOfLocation(db, state.location));

/** Start an event now (for "days" game days, or until `end`). */
export function startEvent(ctx, id, { start = Date.now(), end = undefined, seasonStart = undefined } = {}) {
  const ev = ctx.db.events?.[id];
  if (!ev) return;
  const prev = recOf(ctx.state, id) ?? {};
  const until = end !== undefined ? end : ev.days ? start + ev.days * GAME_DAY_MS : null;
  (ctx.state.events ??= {})[id] = { ...prev, start, end: until, endedAt: null, seasonStart: seasonStart ?? prev.seasonStart ?? null, times: (prev.times ?? 0) + 1, lastDaily: null };
  if (!ev.secret && eventActive(ctx.db, ctx.state, id) && nearby(ctx.db, ctx.state, ev)) {
    ctx.log(`${ev.icon ?? '🎉'} ${ev.name}${ev.startText ? `: ${ev.startText}` : ''}`, 'system');
  }
  runEffects?.(ctx, ev.onStart);
}
/** End a running event now. */
export function endEvent(ctx, id, { at = Date.now(), quiet = false } = {}) {
  const ev = ctx.db.events?.[id]; const r = recOf(ctx.state, id);
  if (!ev || !r || r.endedAt != null) return;
  const seen = eventActive(ctx.db, ctx.state, id, Math.max(r.start, at - 1)) && nearby(ctx.db, ctx.state, ev);
  r.endedAt = at;
  if (!quiet && !ev.secret && ev.endText && seen) ctx.log(`${ev.icon ?? '🎉'} ${ev.endText}`, 'narration');
  runEffects?.(ctx, ev.onEnd);
}

/**
 * A game-wide schedule's window at `now`: { index, start, end, running } for the window running now or, if none, the next
 * one to open. Windows never overlap and every player computes the same ones.
 */
export function scheduleWindow(t, evId, now = Date.now()) {
  const span = Math.max(1, Number(t.days ?? 1)) * GAME_DAY_MS;
  const [lo, hi] = Array.isArray(t.gap) ? t.gap.map(Number) : [Number(t.gap ?? 100), Number(t.gap ?? 100)];
  let start = CALENDAR_EPOCH + Math.max(0, Number(t.firstDay ?? 0)) * GAME_DAY_MS;
  let i = 0;
  while (start + span <= now && i < 100000) {
    const gap = lo + Math.floor(roll(`${evId}:gap:${i}`) * (hi - lo + 1));
    start = start + span + Math.max(1, gap) * GAME_DAY_MS; i++;
  }
  return { index: i, start, end: start + span, running: now >= start && now < start + span };
}

const roll = (seed) => { let h = 2166136261; for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return (h >>> 0) / 4294967296; };

/** Start, end and run events that are due (called on every commit). */
export function tickEvents(ctx, now = Date.now()) {
  const { db, state } = ctx;
  for (const ev of Object.values(db.events ?? {})) {
    const r = recOf(state, ev.id);
    const running = eventRunning(db, state, ev.id, now);
    if (running) {
      if (ev.endConditions?.length && passes(db, state, ev.endConditions)) { endEvent(ctx, ev.id, { at: now }); continue; }
      if (ev.dailyEffects?.length && r.lastDaily !== dayKey(now)) { r.lastDaily = dayKey(now); if (eventActive(db, state, ev.id, now)) runEffects?.(ctx, ev.dailyEffects); }
      continue;
    }
    // It was running and its time is up: close it (quietly fixed in time)
    if (r && r.endedAt == null && r.end != null && now >= r.end) { endEvent(ctx, ev.id, { at: r.end }); }
    if (ev.once && r?.times) continue;
    const last = recOf(state, ev.id);
    if (last?.endedAt != null && ev.cooldownDays && now < last.endedAt + ev.cooldownDays * GAME_DAY_MS) continue;
    for (const t of ev.triggers ?? []) {
      if (t.type === 'season') {
        if (!inMonths(t, now)) continue;
        const ss = monthsStart(t, now);
        if (last?.seasonStart === ss) continue; // already had (or ended) this season's
        const fired = triggerTime(db, ev.zones?.[0] ?? 'world', { ...t, state: `event:${ev.id}`, trigger: t.weather ? { weather: t.weather, window: t.window, min: t.min } : null }, ss);
        if (fired == null || fired > now || !passes(db, state, t.conditions)) continue;
        // lasts to the end of its months
        let end = ss; while (inMonths(t, end)) end += GAME_DAY_MS;
        startEvent(ctx, ev.id, { start: fired, end: ev.days ? fired + ev.days * GAME_DAY_MS : end, seasonStart: ss });
        break;
      }
      if (t.type === 'schedule') {
        const w = scheduleWindow(t, ev.id, now);
        if (!w.running || last?.start === w.start) continue; // not open, or this party has already had this one
        startEvent(ctx, ev.id, { start: w.start, end: w.end });
        break;
      }
      if (t.type === 'conditions') { if (passes(db, state, t.conditions)) { startEvent(ctx, ev.id, { start: now }); break; } continue; }
      if (t.type === 'random') {
        const day = dayKey(now); const key = `${ev.id}:${day}`;
        if ((state.eventRolls ??= {})[ev.id] === day) continue;
        state.eventRolls[ev.id] = day;
        if (!passes(db, state, t.conditions)) continue;
        let chance = Number(t.chance ?? 0);
        for (const m of t.modifiers ?? []) if (passes(db, state, m.conditions)) chance *= Number(m.factor ?? 1);
        if (roll(`${key}:${state.seed ?? ''}`) < chance) { startEvent(ctx, ev.id, { start: now }); break; }
      }
    }
  }
}

// ---- What active events change at a place ----
const placeChanges = (db, state, locId) => activeEvents(db, state).map((ev) => ev.places?.[locId]).filter(Boolean);
export function eventEncounterRows(db, state, locId, rows) {
  const ch = placeChanges(db, state, locId); if (!ch.length) return rows;
  const hidden = new Set(ch.flatMap((c) => c.hideEncounters ?? []));
  return [...rows.filter((r) => !hidden.has(r.id)), ...ch.flatMap((c) => c.encounters ?? [])];
}
export function eventNpcs(db, state, locId, ids) {
  const ch = placeChanges(db, state, locId); if (!ch.length) return ids;
  const hidden = new Set(ch.flatMap((c) => c.hideNpcs ?? []));
  return [...new Set([...ids.filter((i) => !hidden.has(i)), ...ch.flatMap((c) => c.npcs ?? [])])];
}
export function eventObjects(db, state, locId, ids) {
  const ch = placeChanges(db, state, locId); if (!ch.length) return ids;
  const hidden = new Set(ch.flatMap((c) => c.hideObjects ?? []));
  return [...new Set([...ids.filter((i) => !hidden.has(i)), ...ch.flatMap((c) => c.objects ?? [])])];
}
export const eventDescriptions = (db, state, locId) => placeChanges(db, state, locId).map((c) => c.description).filter(Boolean);
export const eventPriceFactor = (db, state) => activeEvents(db, state, zoneOfLocation(db, state.location)).reduce((m, ev) => m * (Number(ev.priceFactor ?? 1) || 1), 1);
/** Temporary connections from a place, while their events run: [{ id, distance, alwaysAvailable: true }]. */
export function eventConnections(db, state, locId) {
  const out = [];
  for (const ev of activeEvents(db, state)) for (const c of ev.connections ?? []) {
    if (c.from === locId) out.push({ id: c.to, distance: Number(c.distance ?? 1), alwaysAvailable: true, event: ev.id });
    else if (c.to === locId) out.push({ id: c.from, distance: Number(c.distance ?? 1), alwaysAvailable: true, event: ev.id });
  }
  return out;
}
export { defaultZoneState };

// ---- Notice boards ----
/** Zones one step from this one: any location in it with a connection to a location in another zone. */
export function neighborZones(db, zoneId) {
  const out = new Set();
  for (const loc of Object.values(db.locations ?? {})) {
    if (loc.zone !== zoneId) continue;
    for (const c of loc.connections ?? []) { const z = db.locations?.[c.id]?.zone; if (z && z !== zoneId && z !== 'endless_dungeon') out.add(z); }
  }
  for (const loc of Object.values(db.locations ?? {})) {
    if (loc.zone === zoneId || !loc.zone || loc.zone === 'endless_dungeon') continue;
    if ((loc.connections ?? []).some((c) => db.locations?.[c.id]?.zone === zoneId)) out.add(loc.zone);
  }
  return [...out];
}

const zoneName = (db, z) => db.zones?.[z]?.name ?? z;
const whereText = (db, ev, zones) => { const hit = (ev.zones ?? []).filter((z) => zones.includes(z)); return hit.map((z) => zoneName(db, z)).join(', '); };
const daysText = (n) => (n <= 1 ? 'within the day' : `in about ${Math.round(n)} days`);

/**
 * What a notice board says about world events in `zones`: those running now (and visible to the party) and those whose
 * season is coming within `horizonDays` game days. Random events can't be foreseen, so only seasonal and scheduled ones are announced.
 * Returns lines of text: name, where and when, plus the event's optional "notice" (an in-world line for the board).
 */
export function eventNotices(db, state, zones, { now = Date.now(), horizonDays = 45 } = {}) {
  const lines = [];
  // "noticeGroup": events that take turns (the Primal Reach's tides) post as one: the one running now, and only the
  // next one coming ("next: …"), not every one of them.
  const groups = {};
  const coming = (ev, when, text) => {
    if (!ev.noticeGroup) { lines.push(text); return; }
    const g = (groups[ev.noticeGroup] ??= { now: false, next: null });
    if (!g.next || when < g.next.when) g.next = { when, ev, text };
  };
  for (const ev of Object.values(db.events ?? {})) {
    if (ev.secret || !(ev.zones ?? []).some((z) => zones.includes(z))) continue;
    // "noticeConditions": the board only posts it for parties that pass them (a zone they haven't unlocked yet stays quiet)
    if (ev.noticeConditions?.length && !passes(db, state, ev.noticeConditions)) continue;
    const where = whereText(db, ev, zones);
    if (eventActive(db, state, ev.id, now)) {
      const r = recOf(state, ev.id);
      const left = r?.end != null ? (r.end - now) / GAME_DAY_MS : null;
      lines.push(`📌 ${ev.icon ?? '🎉'} NOW: ${ev.name} (${where})${left != null ? `, ending ${daysText(left)}` : ''}.${ev.notice ? ` ${ev.notice}` : ''}`);
      if (ev.noticeGroup) { (groups[ev.noticeGroup] ??= { now: false, next: null }).now = lines.length - 1; }
      continue;
    }
    if (eventRunning(db, state, ev.id, now)) continue; // happening, but not for this party
    if (ev.once && recOf(state, ev.id)?.times) continue;
    if (ev.conditions?.length && !passes(db, state, ev.conditions)) continue;
    for (const t of ev.triggers ?? []) {
      if (t.type === 'schedule') {
        const w = scheduleWindow(t, ev.id, now);
        const when = (w.start - now) / GAME_DAY_MS;
        if (w.running || when > horizonDays) continue;
        coming(ev, when, `📌 ${ev.icon ?? '🎉'} COMING: ${ev.name} (${where}), expected ${daysText(Math.max(1, Math.floor(when)))}.${ev.notice ? ` ${ev.notice}` : ''}`);
        break;
      }
      if (t.type !== 'season') continue;
      let at = null;
      for (let d = 1; d <= horizonDays; d++) { const x = now + d * GAME_DAY_MS; if (inMonths(t, x) && !inMonths(t, x - GAME_DAY_MS)) { at = x; break; } }
      if (at == null) continue;
      const when = Math.max(1, Math.floor((at - now) / GAME_DAY_MS));
      coming(ev, when, `📌 ${ev.icon ?? '🎉'} COMING: ${ev.name} (${where}), expected ${daysText(when)}${t.weather ? ', when the weather turns' : ''}.${ev.notice ? ` ${ev.notice}` : ''}`);
      break;
    }
  }
  for (const g of Object.values(groups)) {
    if (!g.next) continue;
    if (g.now === false) lines.push(g.next.text);
    else lines[g.now] += ` Next: ${g.next.ev.name}, expected ${daysText(Math.max(1, Math.floor(g.next.when)))}.`;
  }
  return lines;
}
