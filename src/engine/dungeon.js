// The Endless Dungeon: a run down an endless stack of randomly themed floors.
//
// Floors are ordinary explorable locations marked "dungeon": true (e.g. a crypt, a sewer, goblin warrens). A run keeps
//   state.dungeon = { floor, stairs }   (stairs: the way down has been found on this floor)
// Each descent moves the party to a random dungeon location (a different one from the floor above).
//   - Deeper floors are more dangerous: threat-built fights on a dungeon floor add DEPTH_THREAT per floor below the first.
//   - Every BOSS_EVERY floors the stairs are guarded: content uses the "dungeonFloor" condition ({ "every": 5 }) to show a
//     guardian fight instead of the plain stairs, and the "dungeonCheckpoint" effect so later runs can start below it.
//   - Each descent pays prize tickets (more the deeper you go).
//   - Leaving (the way up), being defeated, or travelling anywhere that isn't a dungeon floor ends the run.
//
// Records (state.records, see the "record" effect/condition) keep the party's best:
//   dungeon_depth       the deepest floor reached
//   dungeon_checkpoint  the floor later runs may start from (1 until a guardian falls)
//   dungeon_floor_<location>  1 once the way down has been taken from a floor of that kind
//   dungeon_boss_<location>   guardians of that floor beaten (its guardian encounter's onVictory)
//
// Effects: dungeonStart { "from": "start" | "checkpoint" }, dungeonStairs, dungeonDescend, dungeonCheckpoint, dungeonLeave { "to" }.
// Conditions: inDungeon, dungeonFloor { min?, max?, every?, notEvery? }, dungeonStairs { "found": true|false }.

import { random } from './rng.js';
import { record, recordOf } from './records.js';

export const DEPTH_THREAT = 1;   // extra threat per floor below the first
export const BOSS_EVERY = 5;     // a guarded staircase every 5 floors
export const DUNGEON_EXIT = 'krunks_dungeon_gate';

export const dungeonFloors = (db) => Object.values(db.locations ?? {}).filter((l) => l.dungeon).map((l) => l.id);
export const inDungeon = (db, state) => Boolean(state.dungeon && db.locations?.[state.location]?.dungeon);

/** Tickets for reaching a floor: 1, plus 1 per guardian floor above it. */
export const descentTickets = (floor) => 1 + Math.floor((floor - 1) / BOSS_EVERY);

/** Extra threat for fights here (only on a dungeon floor during a run). */
export function dungeonThreat(db, state) {
  if (!inDungeon(db, state)) return 0;
  return Math.max(0, (state.dungeon.floor - 1) * DEPTH_THREAT);
}

function pickFloor(db, state, rng = random) {
  const all = dungeonFloors(db);
  const pool = all.filter((id) => id !== state.location);
  const list = pool.length ? pool : all;
  return list[Math.floor(rng() * list.length)];
}

function arrive(ctx, floor) {
  const { db, state } = ctx;
  const id = pickFloor(db, state);
  if (!id) { ctx.log('(No dungeon floors exist: add a location with "dungeon": true.)', 'error'); return; }
  state.dungeon = { floor, stairs: false };
  record(state, 'dungeon_depth', floor, 'max');
  ctx.enterLocation(id);
  ctx.log(`🕳️ Floor ${floor}${floor % BOSS_EVERY === 0 ? ': a guardian waits by the stairs on this floor.' : '.'}`, 'system');
}

export function startRun(ctx, from = 'start') {
  const checkpoint = Math.max(1, recordOf(ctx.state, 'dungeon_checkpoint'));
  arrive(ctx, from === 'checkpoint' ? checkpoint : 1);
}

export function foundStairs(ctx) {
  if (ctx.state.dungeon) ctx.state.dungeon.stairs = true;
}

export function descend(ctx) {
  const { state } = ctx;
  if (!state.dungeon) return;
  record(state, `dungeon_floor_${state.location}`, 1, 'max'); // a floor of this kind done (the "Every Floor a Stranger" achievement)
  const floor = state.dungeon.floor + 1;
  const tickets = descentTickets(floor);
  state.inventory.prize_ticket = (state.inventory.prize_ticket ?? 0) + tickets;
  ctx.log(`🎟️ ${tickets} prize ticket${tickets === 1 ? '' : 's'} for reaching floor ${floor}.`, 'loot');
  arrive(ctx, floor);
}

/** A guardian has fallen: later runs may start on the floor below. */
export function setCheckpoint(ctx) {
  const { state } = ctx;
  if (!state.dungeon) return;
  const next = state.dungeon.floor + 1;
  if (next > recordOf(state, 'dungeon_checkpoint')) {
    record(state, 'dungeon_checkpoint', next, 'max');
    ctx.log(`🚩 Checkpoint: future runs can start on floor ${next}.`, 'system');
  }
}

/** End the run (and go to `to`, if given). */
export function endRun(ctx, reason = 'left', to = null) {
  const { state } = ctx;
  if (!state.dungeon) return;
  const floor = state.dungeon.floor;
  state.dungeon = null;
  ctx.log(`🏁 The Endless Dungeon run ends on floor ${floor} (best: floor ${recordOf(state, 'dungeon_depth')}).`, 'system');
  if (reason === 'defeat') ctx.log('Krunk\'s goblin wardens drag {party} out by the ankles. "Krunk thanks you for your custom!"', 'narration');
  if (to) ctx.enterLocation(to);
}
