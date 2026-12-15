// Records: the party's personal bests and tallies (state.records), e.g. the deepest Endless Dungeon floor reached.
//
//   effect    { "type": "record", "record": "arena_wins", "value": 1, "mode": "add" | "max" | "set" }   (default "add")
//   condition { "type": "record", "record": "dungeon_depth", "min": 10, "max"? }
//
// Leaderboards: a room object can show a record beside rival entries:
//   "leaderboard": { "title": "Deepest delvers", "record": "dungeon_depth", "unit": "floor",
//                    "entries": [{ "name": "Old Mother Hubb", "icon": "🧓", "value": 12, "perWeek": 1, "max": 30 }] }
// Rivals with "perWeek" creep upwards as real weeks pass (from LEADERBOARD_EPOCH, up to "max"), so the board stays alive.

export const LEADERBOARD_EPOCH = Date.UTC(2026, 11, 1); // 1 Dec 2026
const WEEK = 7 * 24 * 3600e3;

export const recordOf = (state, id) => Number(state.records?.[id] ?? 0);

export function record(state, id, value, mode = 'add') {
  const records = (state.records ??= {});
  const v = Number(value ?? 0);
  const old = Number(records[id] ?? 0);
  records[id] = mode === 'set' ? v : mode === 'max' ? Math.max(old, v) : old + v;
  return records[id];
}

/** A rival's value now. */
export function rivalValue(entry, now = Date.now()) {
  const weeks = Math.max(0, Math.floor((now - LEADERBOARD_EPOCH) / WEEK));
  const v = Number(entry.value ?? 0) + Math.floor(weeks * Number(entry.perWeek ?? 0));
  return entry.max != null ? Math.min(Number(entry.max), v) : v;
}

/** Rows for a leaderboard, best first: [{ name, icon, value, you }]. Ties go to the rival (they got there first). */
export function leaderboardRows(board, state, playerName = 'The party', now = Date.now()) {
  if (!board) return [];
  const rows = (board.entries ?? []).map((e) => ({ name: e.name, icon: e.icon ?? '', value: rivalValue(e, now), you: false }));
  rows.push({ name: playerName, icon: '⭐', value: recordOf(state, board.record), you: true });
  return rows.sort((a, b) => b.value - a.value || Number(a.you) - Number(b.you));
}

/** The leaderboard as lines of text, for the log. */
export function leaderboardText(board, state, playerName, now = Date.now()) {
  const rows = leaderboardRows(board, state, playerName, now);
  const unit = board.unit ? `${board.unit} ` : '';
  const lines = rows.map((r, i) => `${i + 1}. ${r.icon ? `${r.icon} ` : ''}${r.you ? `${r.name} (the party)` : r.name}: ${r.value ? `${unit}${r.value}` : '—'}`);
  return `${board.title ?? 'Leaderboard'}\n${lines.join('\n')}`;
}
