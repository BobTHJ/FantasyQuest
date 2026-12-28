// The Trophy Wall (the Adventurers' Guild, Isaborne): trophies mounted once each, with a brass plate naming who
// brought it in (the leader, with the title worn then).
//
//   effect  { "type": "mountTrophy", "item": "bloodmane_skull" }   takes the item, sets the flag trophy_<item>,
//           and records the plate (state.trophyPlates). The wall's choices add the reputation and gold.
//   object  "trophyWall": true   on looking at it, the log lists the plates, the count and the empty hooks by zone.
// A trophy item says which zone's hook it fills: "trophyZone": "saltreach" (else the wall groups it as "elsewhere").
//
// Save data: flags trophy_<item> = true (older saves have these too); state.trophyPlates = { item: { name, at } }.

import { label } from './effects.js';
import { titledName } from './titles.js';

export const trophyFlag = (item) => `trophy_${item}`;

/** The trophies a wall takes: the items its choices mount, in order. */
export function wallTrophies(obj) {
  const out = [];
  for (const c of obj?.choices ?? []) for (const e of c.effects ?? []) if (e.type === 'mountTrophy' && e.item && !out.includes(e.item)) out.push(e.item);
  return out;
}

/** Mount a trophy: take it, set its flag, and record the plate. */
export function mountTrophy(ctx, item) {
  const { db, state } = ctx;
  const n = state.inventory?.[item] ?? 0;
  if (n <= 0) return;
  if (n > 1) state.inventory[item] = n - 1; else delete state.inventory[item];
  state.flags[trophyFlag(item)] = true;
  (state.trophyPlates ??= {})[item] = { name: titledName(db, state), at: Date.now() };
}

/** How many of a wall's trophies are mounted. */
export function mountedCount(db, state, obj) {
  return wallTrophies(obj).filter((i) => state.flags?.[trophyFlag(i)]).length;
}

/** The wall as lines for the log: the count, each plate, and the empty hooks by zone. */
export function trophyWallText(db, state, obj) {
  const all = wallTrophies(obj);
  const up = all.filter((i) => state.flags?.[trophyFlag(i)]);
  const lines = [`🏆 ${up.length} of ${all.length} trophies mounted.`];
  for (const i of up) lines.push(`• ${label(db.items?.[i], i)} — ${state.trophyPlates?.[i]?.name ?? state.player?.name ?? 'the party'}`);
  const empty = {};
  for (const i of all) if (!up.includes(i)) { const z = db.items?.[i]?.trophyZone; const k = z && db.zones?.[z] ? label(db.zones[z], z) : 'elsewhere'; empty[k] = (empty[k] ?? 0) + 1; }
  const hooks = Object.entries(empty).map(([z, n]) => `${z}${n > 1 ? ` (${n})` : ''}`);
  if (hooks.length) lines.push(`Empty hooks, labelled: ${hooks.join(', ')}.`);
  else lines.push('Not one hook is empty. The Guild has never seen the like.');
  return lines.join('\n');
}
