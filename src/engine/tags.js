// Tags: labels like "magic", "noisy" or "outdoor" that any object can carry ("tags": ["outdoor"]).
// Tags are content themselves (content/tags/), so admins create them in the Content view.
// Conditions can test them (see conditions.js): locationTag, creatureTag, equippedTag.

import { grantedBuffs } from './buffs.js';

export const tagsOf = (entry) => (Array.isArray(entry?.tags) ? entry.tags : []);

/** Tags of a location, including its zone's tags. */
export function locationTags(db, locationId) {
  const loc = db.locations?.[locationId];
  return new Set([...tagsOf(loc), ...tagsOf(db.zones?.[loc?.zone])]);
}

/**
 * Tags of a creature: a battle combatant, or the player when `c` is missing.
 * Monsters/NPCs: their own tags. The player: game.json "player.tags" + equipped gear's tags.
 * Everyone: tags of their active buffs.
 */
export function creatureTags(db, state, c) {
  const out = new Set();
  const isPlayer = !c || c.kind === 'player' || (c.side === 'player' && !c.kind);
  // The saved character behind it: a PC (main or companion) or a pet. Their gear adds tags.
  const who = !c || (!c.kind && c.side === 'player') ? state?.player
    : c.kind === 'player' ? (c.id === 'player' ? state?.player : state?.companions?.[c.id])
      : c.pet ? state?.pets?.[c.pet] : null;
  let buffs = c?.buffs;
  if (isPlayer) for (const t of db.config.player?.tags ?? []) out.add(t);
  else for (const t of tagsOf(db[c.kind]?.[c.id])) out.add(t);
  if (who) {
    const equipped = Object.values(who.equipment ?? {}).map((id) => db.items?.[id]).filter(Boolean);
    for (const item of equipped) for (const t of tagsOf(item)) out.add(t);
    buffs ??= [...(who.buffs ?? []), ...equipped.flatMap((item) => grantedBuffs(item, {}))];
  }
  for (const b of buffs ?? []) for (const t of tagsOf(db.buffs?.[b.id])) out.add(t);
  return out;
}
