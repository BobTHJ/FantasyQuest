// Room objects: inanimate things in a location the party can interact with (a notice board, a well, a statue…).
//
// Content kind "objects" (content/objects/*.json):
//   { "id", "name", "icon", "description",
//     "text": "…",                 shown when the party interacts (default: the description)
//     "conditions": [...],          only there while these pass
//     "choices": [{ label, text?, effects?, conditions?, next? }],   things to do with it (besides Leave)
//     "offersQuests": ["quest_id"], quests it always offers (like an NPC; turned in to an NPC's "completesQuests")
//     "dailyQuests": { "quests": [...], "count": 2 }   each day it offers `count` of these, picked at random
//                                                      ("count": [1, 2] = one or two, a different number each day)
//   }
// A location lists them in "objects": ["job_board"]; so can an encounter (shown while its scene is open; leaving the
// object goes back to that encounter). They show in the sidebar (no level or stats) with an
// Interact button; interacting opens a scene with their choices and a Quests button for what they offer.

import { checkAll } from './conditions.js';
import { isActive, isAvailable } from './quests.js';
import { dayKey } from './time.js';
import { stateObjects } from './zoneStates.js';
import { eventObjects } from './events.js';

/** The encounter whose scene is open (or that an object's scene was opened from), if any. */
export const sceneEncounter = (db, state) => db.encounters?.[state.scene?.encounterId ?? state.scene?.returnTo?.encounterId] ?? null;

/**
 * Objects here whose conditions pass: the location's, plus those of the encounter that's open (an encounter can list
 * "objects": ["forge"], e.g. a smithy scene with a forge in it; they show while that encounter is on screen).
 */
export function objectsHere(db, state) {
  const loc = db.locations?.[state.location];
  const ids = [...new Set([...eventObjects(db, state, state.location, stateObjects(db, state, state.location, loc?.objects ?? [])), ...(sceneEncounter(db, state)?.objects ?? [])])];
  return ids.filter((id) => db.objects?.[id] && checkAll(state, db.objects[id].conditions, { db }));
}

// A small seeded random generator, so a day's picks stay the same all day (and differ between characters).
function seededRng(text) {
  let h = 2166136261;
  for (const ch of text) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's picks from an object's "dailyQuests" (the same all day for this character). */
export function dailyQuestsOf(db, state, obj, now = Date.now()) {
  // Only quests the party could take (their conditions pass, e.g. a guild rank), so locked ones don't use up a slot.
  const pool = (obj?.dailyQuests?.quests ?? []).filter((id) => db.quests?.[id] && checkAll(state, db.quests[id].conditions, { db }));
  const rng = seededRng(`${dayKey(now)}:${obj.id}:${state.seed ?? ''}`);
  const raw = obj?.dailyQuests?.count ?? 1; // a number, or [min, max] for a different number each day
  const want = Array.isArray(raw) ? Number(raw[0]) + Math.floor(rng() * (Number(raw[1]) - Number(raw[0]) + 1)) : Number(raw);
  const count = Math.max(0, Math.min(pool.length, Math.floor(want)));
  const left = [...pool];
  const picks = [];
  while (picks.length < count && left.length) picks.push(left.splice(Math.floor(rng() * left.length), 1)[0]);
  return picks;
}

/** Every quest an object can ever offer. */
export const objectQuestPool = (obj) => [...new Set([...(obj?.offersQuests ?? []), ...(obj?.dailyQuests?.quests ?? [])])];

/** What an object has for the party, like npcQuests: { offers, turnIns, given }. */
export function objectQuests(db, state, objId, now = Date.now()) {
  const obj = db.objects?.[objId];
  if (!obj) return { offers: [], turnIns: [], given: [] };
  const offers = [...new Set([...(obj.offersQuests ?? []), ...dailyQuestsOf(db, state, obj, now)])].filter((id) => isAvailable(db, state, id));
  const given = objectQuestPool(obj).filter((id) => isActive(state, id));
  return { offers, turnIns: [], given };
}
