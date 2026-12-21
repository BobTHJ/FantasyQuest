// ============================================================================
//  RACE UNLOCKS — a race that isn't playable from the start can be earned.
// ============================================================================
//
// A race with "unlock": { "faction": "silver_court", "rank": "champion" } becomes a choice for new characters once
// any of the player's characters reaches that rank with that faction (default rank: Champion). The unlock belongs to
// the player (saved in the character index, saves.js), not to one character.

import { reputationOf, RANK_VALUES } from './reputation.js';
import { otherSavedStates, unlockedRaces, unlockRaces } from './saves.js';

const need = (u) => (typeof u.rank === 'number' ? u.rank : RANK_VALUES[u.rank ?? 'champion'] ?? 10000);

/** Races that can be unlocked, and the ones this state has earned. */
export const unlockableRaces = (db) => Object.values(db.races ?? {}).filter((r) => !r.playable && r.unlock?.faction);
const earnedBy = (db, state) => unlockableRaces(db).filter((r) => state?.reputation && reputationOf(db, state, r.unlock.faction) >= need(r.unlock)).map((r) => r.id);

/** Check the active character (and, once per run, the player's other characters). Logs each new unlock. */
let scannedOthers = false;
export function checkRaceUnlocks(ctx) {
  const { db, state } = ctx;
  if (!unlockableRaces(db).length || !state || state.creating) return [];
  const earned = new Set(earnedBy(db, state));
  if (!scannedOthers) { scannedOthers = true; for (const s of otherSavedStates()) for (const id of earnedBy(db, s)) earned.add(id); }
  const added = unlockRaces([...earned]);
  for (const id of added) ctx.log?.(`🧬 New race unlocked: ${db.races[id].name}. New characters can now be ${db.races[id].name}.`, 'system');
  return added;
}

/** Races a new character can choose: playable ones and the player's unlocked ones. */
export const choosableRaces = (db) => {
  const unlocked = new Set(unlockedRaces());
  return Object.values(db.races ?? {}).filter((r) => r.playable || (r.unlock && unlocked.has(r.id))).map((r) => r.id);
};

/** For tests: forget that the other characters were scanned. */
export const resetRaceUnlockScan = () => { scannedOthers = false; };
