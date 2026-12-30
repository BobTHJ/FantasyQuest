// ============================================================================
//  MISHAPS — errand PCs who come home late: stranded at a far dock, or kidnapped and held under guard.
// ============================================================================
//
// STRANDED  pc.stranded = { location, why }   (ship errands only: the ship damaged, sunk, or the crew deserted)
//   The PC waits at a Sanctuary by another dock (the port's "sanctuary"). They are not at Home, can't run errands,
//   and rejoin the party (Party panel, Pick up) when the party is there.
// CAPTIVE   pc.captive = { near, table, captors, at }   (a failed errand through hostile humanoid ground, or ground
//   held by a faction the party is Hated with; small odds: CAPTIVE_CHANCE of failures)
//   A way opens from "near" (where it happened) to the captors' hideout (the location with "hideout": true). Going
//   there starts the rescue (encounter type "rescue": a fight with the captors' mob table); winning frees every
//   captive held from that place, who joins the party on the spot.

import { label } from './effects.js';
import { isHostile } from './reputation.js';
import { random } from './rng.js';

export const CAPTIVE_CHANCE = 0.12;
export const HIDEOUT_DISTANCE = 1;

const allPcs = (state) => [state.player, ...Object.values(state.companions ?? {})].filter(Boolean);
export const strandedPcs = (state) => allPcs(state).filter((pc) => pc.stranded);
export const captivePcs = (state) => allPcs(state).filter((pc) => pc.captive);
export const hideoutOf = (db) => Object.values(db.locations ?? {}).find((l) => l.hideout)?.id ?? null;

export function strand(ctx, pc, location, why) {
  pc.stranded = { location, why: why ?? null, at: Date.now() };
  delete pc.captive;
}

/** Humanoid captors who might take a PC at this location: a mob table of humanoids (or a Hated faction's), or null. */
export function captorsAt(db, state, locationId) {
  const loc = db.locations?.[locationId];
  const typeOf = (m) => m?.type ?? db.races?.[m?.race]?.mobType ?? null;
  let best = null;
  for (const r of loc?.encounters ?? []) {
    const e = db.encounters?.[r?.id ?? r];
    if (e?.type !== 'battle') continue;
    for (const t of [e.mobTable, ...(e.mobTables ?? [])].filter(Boolean)) {
      const ms = (db.mobTables?.[t]?.entries ?? []).map((x) => db.monsters?.[x.id]).filter(Boolean);
      if (!ms.length) continue;
      const humanoid = ms.filter((m) => typeOf(m) === 'humanoid').length / ms.length;
      const hated = ms.some((m) => m.faction && isHostile(db, state, m));
      if (hated || humanoid >= 0.6) { const score = (hated ? 2 : 0) + humanoid; if (!best || score > best.score) best = { table: t, score, captors: ms[0]?.faction ? label(db.factions?.[ms[0].faction], ms[0].faction) : null }; }
    }
  }
  return best ? { table: best.table, captors: best.captors } : null;
}

/** On a failed errand: maybe the PC is taken. Returns true if they were. */
export function maybeKidnap(ctx, pc, locationId, { chance = CAPTIVE_CHANCE, table = null, captors = null, rng = random } = {}) {
  const { db, state } = ctx;
  if (!hideoutOf(db)) return false;
  const c = table ? { table, captors } : captorsAt(db, state, locationId);
  if (!c || !db.mobTables?.[c.table] || rng() >= chance) return false;
  pc.captive = { near: locationId, table: c.table, captors: c.captors ?? null, at: Date.now() };
  delete pc.stranded;
  return true;
}

/** Dynamic ways: from a place where someone is held to the hideout, and from the hideout back. */
export function hideoutConnections(db, state, locId) {
  const hideout = hideoutOf(db);
  if (!hideout) return [];
  if (locId === hideout) return state.hideoutFrom && db.locations?.[state.hideoutFrom] ? [{ id: state.hideoutFrom, distance: 0, alwaysAvailable: true }] : [];
  return captivePcs(state).some((pc) => pc.captive.near === locId) ? [{ id: hideout, distance: HIDEOUT_DISTANCE, alwaysAvailable: true }] : [];
}

/** Entering the hideout: remember where from (the captives held from there are the ones to rescue). */
export function enteringHideout(db, state, from, to) {
  if (to === hideoutOf(db) && from && from !== to) state.hideoutFrom = from;
}

/** The captives the party came for (held from where it came in). */
export const captivesHere = (db, state) => captivePcs(state).filter((pc) => pc.captive.near === state.hideoutFrom);

/** Rescue won: they're free, and fall in with the party. */
export function freeCaptives(ctx) {
  const { db, state } = ctx;
  const freed = captivesHere(db, state);
  for (const pc of freed) {
    delete pc.captive;
    if (pc === state.player) delete state.party.mainAtHome;
    else if (!state.party.members.includes(pc.id)) state.party.members.push(pc.id);
    ctx.log(`🔓 ${pc.name} is cut loose and joins the party.`, 'reward');
  }
  return freed.length;
}
