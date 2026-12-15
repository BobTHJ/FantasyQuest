// Location event hooks: things that happen when the party enters or leaves a location.
//
// On a location: "hooks": [
//   { "id": "welcome", "on": "enter", "once": true, "npc": "guild_captain_brennan",
//     "text": "Guild Captain Garrett waves you over…" },
//   { "id": "train_first", "on": "leave", "to": "village", "block": true, "npc": "guild_captain_brennan",
//     "conditions": [{ "type": "notVisited", "location": "training_ground" }],
//     "text": "\"I wouldn't head out until you've spent some time training first.\"" }
// ]
//   on          "enter" (after arriving, every way in) or "leave" (when the party travels or rides out)
//   from / to   only when arriving from / leaving for these location ids (one id or a list)
//   conditions  only when these pass (any condition; "visited" / "notVisited" count visits to a location)
//   once        fires only the first time (kept per save, by "id", else by position in the list)
//   text, npc   a message; with "npc" it's shown with that NPC's icon (their line)
//   effects     any effects (give items, set flags, start an encounter's effects…)
//   block       (leave only) the party stays put: travel to that destination is refused this time
//
// Leave hooks run for Travel and fast travel, not for being carried off (defeat, story effects).

import { applyEffects } from './effects.js';
import { checkAll } from './conditions.js';

export const HOOK_EVENTS = ['enter', 'leave'];

const listOf = (x) => (x == null ? null : Array.isArray(x) ? x : [x]);

/** Run a location's hooks for an event. Returns true if a leave hook blocked the trip. */
export function runHooks(ctx, loc, on, { to = null, from = null } = {}) {
  const { state, db } = ctx;
  let blocked = false;
  (loc?.hooks ?? []).forEach((h, i) => {
    if (!h || h.on !== on) return;
    if (on === 'leave' && listOf(h.to) && !listOf(h.to).includes(to)) return;
    if (on === 'enter' && listOf(h.from) && !listOf(h.from).includes(from)) return;
    const key = `${loc.id}#${h.id ?? i}`;
    if (h.once && state.hooksFired?.[key]) return;
    if (!checkAll(state, h.conditions, { db })) return;
    if (h.once) (state.hooksFired ??= {})[key] = true;
    if (h.text) ctx.log(h.text, h.npc ? 'narration' : (h.style ?? 'system'), h.npc && db.npcs?.[h.npc] ? { kind: 'npcs', id: h.npc } : null);
    applyEffects(ctx, h.effects);
    if (h.block && on === 'leave') blocked = true;
  });
  return blocked;
}
