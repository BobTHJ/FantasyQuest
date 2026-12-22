// What kind of encounter an entry of a location's "encounters" list is, for the weighting rule:
//   always      no conditions: the location's basic, always-available encounters
//   story       conditional on quests or story progress (quests, flags, records, items, reputation, faction and
//               zone states, pets, followers…): on average about TWICE as common as the always-available ones
//   transition  changes a zone's state (a "setZoneState" effect), or is marked "pacing": "immediate" (a zone-wide
//               story beat): meant to fire almost as soon as its conditions are met, so it is left out of the rule
//   environment conditional only on time, weather, moon, season, day or chance: neither group
// The validator warns when a location's story encounters average outside STORY_RATIO_MIN–MAX × its always-available ones.

export const STORY_RATIO = 2;
export const STORY_RATIO_MIN = 1.5;
export const STORY_RATIO_MAX = 2.5;

export const STORY_CONDITIONS = new Set(['quest', 'questGoal', 'flag', 'notFlag', 'record', 'hasItem', 'lacksItem', 'reputation',
  'notSeen', 'seen', 'discovered', 'factionStat', 'zoneState', 'hasPet', 'hasFollower', 'hasItemOfType', 'partyLevel', 'visited']);

const condTypes = (list) => (list ?? []).flatMap((c) => [c?.type, ...condTypes(c?.conditions)]);
const hasEffect = (node, type) => (Array.isArray(node) ? node.some((n) => hasEffect(n, type))
  : node && typeof node === 'object' ? node.type === type || Object.values(node).some((v) => hasEffect(v, type)) : false);

/** 'always' | 'story' | 'transition' | 'environment' for one entry of a location's encounter list. */
export function encounterKind(db, entry) {
  const enc = db.encounters?.[entry?.id];
  if (enc && (enc.pacing === 'immediate' || hasEffect(enc, 'setZoneState'))) return 'transition';
  const types = [...condTypes(entry?.conditions), ...condTypes(enc?.conditions)];
  if (!types.length) return 'always';
  return types.some((t) => STORY_CONDITIONS.has(t)) ? 'story' : 'environment';
}

/** A location's average weights: { always, story, ratio } (null when it lacks either group). */
export function storyWeighting(db, location) {
  const g = { always: [], story: [] };
  for (const e of location?.encounters ?? []) {
    const k = encounterKind(db, e);
    if (g[k]) g[k].push(Number(e.weight ?? 1));
  }
  if (!g.always.length || !g.story.length) return null;
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  return { always: avg(g.always), story: avg(g.story), ratio: avg(g.story) / avg(g.always), counts: { always: g.always.length, story: g.story.length } };
}
