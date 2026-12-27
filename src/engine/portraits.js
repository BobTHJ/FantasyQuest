// ============================================================================
//  PORTRAITS — a picture for each player character (content/portraits/*.json)
// ============================================================================
//
// Each portrait entry is for one race and gender: { "id": "elf_female_2", "race": "elf", "gender": "female",
// "icon": "🧝", "image": "images/portraits/elf_female_2.svg" }. A genderless race lists "gender": null (or "any").
// A new character, and a stranger who joins the party, gets one at random (pc.portrait). Until a portrait has its
// drawing ("image"), the character shows its icon as before.

import { random } from './rng.js';

/** The portraits that fit a race and gender. */
export function portraitsFor(db, race, gender) {
  const all = Object.values(db.portraits ?? {}).filter((p) => p.race === race);
  const fit = all.filter((p) => !p.gender || p.gender === 'any' || !gender || p.gender === gender);
  return fit.length ? fit : all;
}

/** A random portrait id for a race and gender (null when there are none). */
export function pickPortrait(db, race, gender, rng = random) {
  const list = portraitsFor(db, race, gender);
  return list.length ? list[Math.floor(rng() * list.length)].id : null;
}

/** The drawing to show for a character, or null (show its icon). */
export const portraitImage = (db, pc) => (pc?.portrait ? db.portraits?.[pc.portrait]?.image ?? null : null);

/** Give a portrait to every PC that has a race but none yet (new games, recruits, older saves). */
export function ensurePortraits(db, state) {
  for (const pc of [state.player, ...Object.values(state.companions ?? {}).filter((c) => !c.template)]) {
    if (pc && pc.race && !pc.portrait) {
      const id = pickPortrait(db, pc.race, pc.gender);
      if (id) pc.portrait = id;
    }
  }
}
