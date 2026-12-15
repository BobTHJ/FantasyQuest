// Items that ripen: an egg that hatches after 7 days, a wine that needs to age. An item with
//   "ripens": { "days": 7, "waitText": "The egg rocks gently, but it isn't ready to hatch." }
// can't be used until that long after the party got that copy (game days: 4 real hours each). Each copy keeps its own clock:
// state.ripening = { item id: [time got, …] } (oldest first; the oldest ripe copy is used first).
// Copies without a recorded time (given some other way) start their clock when first noticed.

import { GAME_DAY_MS } from './calendar.js';

const DAY = GAME_DAY_MS; // ripening runs in game days (calendar.js)

export const ripens = (item) => Number(item?.ripens?.days ?? 0) > 0;

/** Note that the party got copies of an item now (giveItem). */
export function noteGot(db, state, itemId, count = 1, now = Date.now()) {
  if (!ripens(db.items?.[itemId]) || !(count > 0)) return;
  const list = ((state.ripening ??= {})[itemId] ??= []);
  for (let i = 0; i < count; i++) list.push(now);
}

/** Keep the clocks in step with how many the party has (oldest kept). */
function clocks(state, itemId, now) {
  const have = state.inventory?.[itemId] ?? 0;
  const list = ((state.ripening ??= {})[itemId] ??= []);
  while (list.length < have) list.push(now);
  list.length = Math.min(list.length, have);
  return list;
}

/** { ready: copies ripe now, total, nextAt: when the next one ripens (ms) or null, days } */
export function ripeInfo(db, state, itemId, now = Date.now()) {
  const item = db.items?.[itemId];
  if (!ripens(item)) return null;
  const wait = Number(item.ripens.days) * DAY;
  const list = clocks(state, itemId, now);
  const ready = list.filter((t) => now - t >= wait).length;
  const waiting = list.filter((t) => now - t < wait);
  return { ready, total: list.length, nextAt: waiting.length ? Math.min(...waiting) + wait : null, days: Number(item.ripens.days) };
}

/** Why it can't be used yet ("…ready in 6 days, 3 hours"), or null. */
export function ripeBlocker(db, state, itemId, now = Date.now()) {
  const info = ripeInfo(db, state, itemId, now);
  if (!info || info.ready > 0) return null;
  const item = db.items[itemId];
  return `${item.ripens.waitText ?? `The ${item.name ?? itemId} isn't ready yet.`} Ready in ${timeLeftText(info.nextAt - now)}.`;
}

/** Use up the oldest ripe copy's clock (after a successful use). */
export function useRipe(db, state, itemId, now = Date.now()) {
  const info = ripeInfo(db, state, itemId, now);
  if (!info) return;
  state.ripening[itemId].shift();
}

/** "6 days, 3 hours" / "2 hours, 5 minutes" / "1 minute" */
export function timeLeftText(ms) {
  const m = Math.max(1, Math.ceil(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  const part = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (d) return h ? `${part(d, 'day')}, ${part(h, 'hour')}` : part(d, 'day');
  if (h) return min ? `${part(h, 'hour')}, ${part(min, 'minute')}` : part(h, 'hour');
  return part(min, 'minute');
}
