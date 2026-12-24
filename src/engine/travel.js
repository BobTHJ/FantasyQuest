// Travel distances between locations.
//
// In a location's content:
//   "connections": [{ "id": "forest", "distance": 2 }, "old_mill"]
// A plain id (older format) or a missing distance counts as DEFAULT_DISTANCE.
// Distance = how many times the player must Explore at the current location
// before they can travel there. The count resets on arriving somewhere new.
// Connections are one-way: give the destination its own connection back
// (usually with the same distance).
//
// A connection is OPEN (shown in the Travel menu, usable for fast travel) when it has "alwaysAvailable": true, or once
// the player has completed a discovery encounter (type "path") in the departure location's Explore table that leads to
// that destination. Completed = seen at least once, so older saves keep the routes they already found.
// Unlocking works both ways: once the way from A to B is unlocked (a discovery or an "openPath"), the way back from B to
// A is open too (if B has a connection back). A connection marked "oneWay": true opts out: only its own discovery opens
// it. ("Always available" on one side doesn't open the other: a back room's door out doesn't reveal the way in.)

// A connection with "conditions" is open only while they pass, whatever else would open it: the way up to a floating
// isle while it is overhead ({ "type": "overhead" }). Give the way back its own conditions.

export const DEFAULT_DISTANCE = 0;
let checkConds = null; // set by conditions.js (avoids an import loop)
export const setTravelHooks = ({ conditions }) => { checkConds = conditions; };

/** A location's connections as [{ id, distance }]. */
export function connectionsOf(location) {
  return (location?.connections ?? []).map((c) =>
    typeof c === 'string'
      ? { id: c, distance: DEFAULT_DISTANCE }
      : { id: c?.id, distance: Math.max(0, Math.floor(Number(c?.distance ?? DEFAULT_DISTANCE)) || 0), alwaysAvailable: c?.alwaysAvailable === true, oneWay: c?.oneWay === true,
        ...(c?.conditions?.length ? { conditions: c.conditions } : {}) });
}

/** The discovery (path) encounters in a location's Explore table that lead to `toId`. */
export function discoveryEncounters(db, fromId, toId) {
  return (db.locations?.[fromId]?.encounters ?? []).map((row) => db.encounters?.[row.id])
    .filter((e) => e?.type === 'path' && e.to === toId);
}

/** Can the party use this connection (see above)? */
export function connectionOpen(db, state, fromId, c) {
  if (c?.conditions?.length && checkConds && !checkConds(state, c.conditions, { db })) return false;
  if (c?.alwaysAvailable) return true;
  if (unlocked(db, state, fromId, c?.id)) return true;
  if (knownSubLocation(db, state, fromId, c?.id)) return true;
  // The way back: unlocked from the other end (unless this connection is one-way, or there's no way back to unlock).
  return !c?.oneWay && connectionsOf(db.locations?.[c?.id]).some((x) => x.id === fromId) && unlocked(db, state, c?.id, fromId);
}

/**
 * A sub-location (a place you can't explore, with an always-open way back to its parent: an inn, a gate, a shrine) is
 * found by exploring the parent. Once the party has been inside it, by any route (in through a city gate from
 * outside, say), the way to it from the parent stays known.
 */
export function knownSubLocation(db, state, fromId, toId) {
  const sub = db.locations?.[toId];
  if (!sub || sub.explorable !== false || !(state.visits?.[toId] > 0)) return false;
  return connectionsOf(sub).some((b) => b.id === fromId && b.alwaysAvailable);
}

/** Has the party unlocked the way from one place to another itself: an "openPath" effect, or its discovery encounter? */
export function unlocked(db, state, fromId, toId) {
  if ((state.openedPaths?.[fromId] ?? []).includes(toId)) return true; // opened by an "openPath" effect (a map…)
  return discoveryEncounters(db, fromId, toId).some((e) => (state.seen?.[e.id] ?? 0) > 0);
}
