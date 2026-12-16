// Recall magic: items that move the whole party at once (the "recall" effect), and waypoints.
//
//   { "type": "recall", "to": "home" }                         the party's Home (Potion of Recall)
//   { "type": "recall", "to": "bound", "key": "<key>" }        first use binds to where the party is, later uses go back
//                                                              (Iuor's Pocketwatch; state.boundPlaces[key])
//   { "type": "recall", "to": "place", "location": "<id>" }   a fixed place (the factions' Way-Runes)
//   { "type": "recall", "to": "sanctuary" }                    the last Sanctuary visited (Waystone Shard; state.lastSanctuary)
//   { "type": "recall", "to": "previous" }                     the place the party was in before this one (Hourglass of the
//                                                              Last Step; state.prevLocation)
//   { "type": "recall", "to": "entrance" }                     out of a maze (back where the party came in) or an Endless
//                                                              Dungeon run (to its exit) (Rope of Retreat)
//   { "type": "recall", "to": "waypoints" }                    a menu of the party's waypoints (Wayfinding Compass;
//                                                              state.waypoints, up to MAX_WAYPOINTS)
// Used in battle (Scroll of Homecoming, "to": "home"), the party escapes the fight and lands at Home Exhausted; it doesn't
// work against a boss or in a challenge match.
// Optional: "text" (logged on arrival), "bindText" ({place} names it), "tu" (on "waypoints": the TU each trip costs).
//
//   { "type": "setWaypoint" }   marks where the party is as a waypoint (Waypoint Needle); with all MAX_WAYPOINTS set, asks
//                               which one to replace.

import { connectionsOf } from './travel.js';
import { homeLocation } from './party.js';

export const MAX_WAYPOINTS = 3;

/** A place magic can hold on to: not an Endless Dungeon floor, and not a temporary event place with no roads of its own. */
export function anchorable(db, id) {
  const loc = db.locations?.[id];
  return Boolean(loc && !loc.dungeon && connectionsOf(loc).length);
}

const name = (db, id) => db.locations?.[id]?.name ?? id;

/**
 * Where a recall effect would take the party now: { to } (a location id), { bind: true } (a bound item's first use), or
 * { error } (why it can't be used: the item is not spent).
 */
export function recallTarget(db, state, e) {
  const here = state.location;
  const check = (to, missing) => {
    if (!to || !db.locations?.[to]) return { error: missing };
    if (to === here) return { error: `The party is already at ${name(db, to)}.` };
    return { to };
  };
  switch (e?.to) {
    case 'home': {
      const to = homeLocation(db, state);
      return to === here ? { error: 'The party is already at Home.' } : check(to, 'The party has no Home.');
    }
    case 'bound': {
      const to = state.boundPlaces?.[e.key ?? 'recall'];
      if (to && db.locations?.[to]) return check(to);
      return anchorable(db, here) ? { bind: true } : { error: 'Nothing here will hold: this place is too strange or too fleeting to bind to.' };
    }
    case 'place': return check(e.location, 'That place is gone.');
    case 'sanctuary': return check(state.lastSanctuary, 'The party hasn\'t rested at a Sanctuary yet.');
    case 'previous': {
      const to = state.prevLocation;
      if (to && !anchorable(db, to)) return { error: `The way back to ${name(db, to)} has closed.` };
      return check(to, 'There is no step to take back.');
    }
    case 'entrance': {
      if (state.dungeon) return { dungeon: true };
      if (state.lostIn && state.lostIn === here) return check(state.prevLocation, 'The rope has nothing to follow back.');
      return { error: 'The rope only helps in a maze or a dungeon.' };
    }
    case 'waypoints': {
      const list = (state.waypoints ?? []).filter((id) => db.locations?.[id] && id !== here);
      return list.length ? { menu: list } : { error: (state.waypoints ?? []).length ? 'The only waypoint is here.' : 'The compass has no waypoints yet: a Waypoint Needle sets one.' };
    }
    default: return { error: 'Nothing happens.' };
  }
}

/** Why a Waypoint Needle can't be used here, or null. */
export function waypointBlocker(db, state) {
  if (!anchorable(db, state.location)) return 'The needle spins and won\'t settle: this place is too strange or too fleeting.';
  if ((state.waypoints ?? []).includes(state.location)) return `${name(db, state.location)} is already a waypoint.`;
  return null;
}
