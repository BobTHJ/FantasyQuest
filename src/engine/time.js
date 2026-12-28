// Time units (TU): each player character has their own TU ({ tu, tuUpdatedAt } on the character).
// They earn TU_PER_GAME_DAY for each game day (calendar.js: a game day is 4 real hours), up to TU_MAX. Time doesn't
// bank while full; the clock restarts when they spend some. TU pay for resting (REST_COST, free at a Sanctuary) and skills.
//
// NOTE: this uses the device's clock, so a player could change their clock to earn TU.
// When the game has a server, move this check there.
import { GAME_DAY_MS } from './calendar.js';
export { dayKey, weekKey } from './calendar.js'; // "today" and "this week" are game-calendar days and weeks

export const TU_MAX = 30;
export const TU_PER_GAME_DAY = 6;
export const REST_COST = 2; // a campsite encounter's "Make camp" costs 1 TU, so camping out is the cheaper rest
export const MS_PER_TU = GAME_DAY_MS / TU_PER_GAME_DAY;

// Timebending: a character's "tuBonus" (their Timebending level, kept up to date by syncParty) raises their TU cap by
// that much and speeds their clock so a game day earns TU_PER_GAME_DAY + tuBonus.
const bonusOf = (holder) => Math.max(0, Math.floor(Number(holder?.tuBonus ?? 0)));
/** This character's TU cap. */
export const tuMaxOf = (holder) => TU_MAX + bonusOf(holder);
/** Milliseconds per TU for this character. */
export const msPerTuOf = (holder) => GAME_DAY_MS / (TU_PER_GAME_DAY + bonusOf(holder));

/** A fresh TU clock for a new character: { tu, tuUpdatedAt }. */
export function newTu(db, now = Date.now()) {
  return { tu: Math.min(TU_MAX, db.config.startingTu ?? TU_MAX), tuUpdatedAt: now };
}

/** The party's shared (non-TU) data. */
export function newParty() {
  return { members: [] };
}

/** Spend TU from a character (who must have enough). */
export function spendTu(holder, n, now = Date.now()) {
  if (!(n > 0)) return;
  accrueTime(holder, now);
  if (holder.tu >= tuMaxOf(holder)) holder.tuUpdatedAt = now; // was full: the clock starts now
  holder.tu -= n;
}

/** Add any TU earned since the last check. Returns how many were added. */
export function accrueTime(party, now = Date.now()) {
  if (!(party.tuUpdatedAt <= now)) party.tuUpdatedAt = now; // missing, or the clock went backwards
  const max = tuMaxOf(party); const ms = msPerTuOf(party);
  if (party.tu >= max) {
    party.tu = max;
    party.tuUpdatedAt = now;
    return 0;
  }
  const earned = Math.floor((now - party.tuUpdatedAt) / ms);
  if (earned <= 0) return 0;
  const added = Math.min(earned, max - party.tu);
  party.tu += added;
  party.tuUpdatedAt = party.tu >= max ? now : party.tuUpdatedAt + earned * ms;
  return added;
}

/** Milliseconds until the next TU, or null when full. */
export function msUntilNextTu(party, now = Date.now()) {
  if (party.tu >= tuMaxOf(party)) return null;
  return Math.max(0, msPerTuOf(party) - (now - party.tuUpdatedAt));
}

/** 754000 → "13 min", 3600000 → "1 h 0 min" */
export function formatWait(ms) {
  const minutes = Math.ceil(ms / 60000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

