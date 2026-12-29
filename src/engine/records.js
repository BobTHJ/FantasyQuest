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

/**
 * Rows for a leaderboard, best first: [{ name, icon, value, you, rank, player? }]. Ties go to the rival (they got there
 * first). With `online` (from the playtest server: every account's characters, see server/worker.js "Leaderboards"):
 *   { top: [{ name, title, value, mine, slot? }], values: [every character's value, best first], mine: [{ slot, value }] }
 * other players' characters join the rivals; this character's own server entry (slot = `slot`) gives way to its live
 * value. At most `limit` rows, plus the party's own row (with its true rank) when it falls below them.
 */
export function leaderboardRows(board, state, playerName = 'The party', now = Date.now(), { online = null, slot = null, limit = 10 } = {}) {
  if (!board) return [];
  const mine = recordOf(state, board.record);
  const rows = (board.entries ?? []).map((e) => ({ name: e.name, icon: e.icon ?? '', value: rivalValue(e, now), you: false }));
  if (online) for (const e of online.top ?? []) {
    if (e.mine && e.slot === slot) continue; // this character: its live value is below
    rows.push({ name: e.title ? `${e.name}, ${e.title}` : e.name, icon: '👤', value: Number(e.value ?? 0), you: false, player: true });
  }
  rows.sort((a, b) => b.value - a.value);
  // The party's rank: rivals and every other character above it (its own stored entry left out).
  let others = online ? [...(online.values ?? [])] : [];
  const stored = online?.mine?.find((m) => m.slot === slot);
  if (stored) { const i = others.indexOf(stored.value); if (i >= 0) others.splice(i, 1); }
  const rank = 1 + (board.entries ?? []).filter((e) => rivalValue(e, now) >= mine).length + others.filter((v) => v > mine).length;
  const you = { name: playerName, icon: '⭐', value: mine, you: true, rank };
  const out = [];
  let placed = false;
  for (const r of rows) {
    if (!placed && mine > r.value) { out.push(you); placed = true; }
    out.push(r);
  }
  if (!placed) out.push(you);
  out.forEach((r, i) => { if (!r.you) r.rank = i + 1; });
  // Keep the top `limit`; the party's row stays even below them (with its true rank).
  const shown = out.slice(0, limit);
  if (!shown.includes(you)) shown.push(you);
  // Numbers in order: when online, players beyond the top 10 push the party's rank down, and rows above it keep theirs.
  return shown;
}

/** The leaderboard as lines of text, for the log. */
export function leaderboardText(board, state, playerName, now = Date.now(), opts = {}) {
  const rows = leaderboardRows(board, state, playerName, now, opts);
  const unit = board.unit ? `${board.unit} ` : '';
  const lines = [];
  rows.forEach((r, i) => {
    if (i > 0 && r.rank > rows[i - 1].rank + 1) lines.push('…');
    lines.push(`${r.rank}. ${r.icon ? `${r.icon} ` : ''}${r.you ? `${r.name} (the party)` : r.name}: ${r.value ? `${unit}${r.value}` : '—'}`);
  });
  const foot = opts.online ? '\n👤 Players from every account · others are townsfolk' : '';
  return `${board.title ?? 'Leaderboard'}\n${lines.join('\n')}${foot}`;
}
