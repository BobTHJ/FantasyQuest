// Titles: short honours shown after the party leader's name ("Ash, Trophy Hunter").
//
// Where they come from:
//   - an achievement with a "title" field: { "id": "trophy_hunter", "name": "Trophy Hunter", "title": "Trophy Hunter", … }
//     Earning the achievement unlocks the title (saves that already have it get the title at once).
//   - Champion standing with a faction: "Champion of the Deepkin". A faction whose own Champion achievement carries a
//     title (Merchant Prince, Hero of the Greenwood) gives that title instead of the "Champion of …" one.
// Titles stay earned: falling below Champion later, or a storyline starting over, takes nothing away.
//
// The party wears one title at a time, or none (state.title = a title's id). It shows after the leader's name on
// the party screen, room leaderboards, the auction house and the Trophy Wall's plates.
//
// Save data: state.title = 'ach:trophy_hunter' | 'champion:deepkin' | null;
//            state.champions = { factionId: timestamp } (factions the party has reached Champion with).

import { label } from './effects.js';
import { leaderOf } from './party.js';
import { rankOf, reputationOf } from './reputation.js';

// Factions whose names read as proper names after "Champion of" (no "the").
const PROPER = new Set(['Verdigrax', 'Alithar', 'Greenwood Village', 'Saltfang Landing', "Nestor's Bandits", "Halward's Well"]);

/** "The Deepkin" → "the Deepkin", "City Guard" → "the City Guard", "Verdigrax" → "Verdigrax". */
export function factionPhrase(name) {
  const n = String(name ?? '').trim();
  if (/^the /i.test(n)) return `the ${n.slice(4)}`;
  return PROPER.has(n) ? n : `the ${n}`;
}

/** The faction an achievement makes the party Champion of, if that's all it asks. */
function championFaction(a) {
  const g = a?.goals ?? [];
  return g.length === 1 && g[0].type === 'reputation' && g[0].faction && g[0].min === 'champion' && !g[0].count ? g[0].faction : null;
}

/** Note the factions the party is Champion of now (so their titles stay earned). Called with the achievement check. */
export function noteChampions(db, state) {
  for (const f of Object.keys(db.factions ?? {})) {
    if (state.champions?.[f]) continue;
    if (rankOf(reputationOf(db, state, f)).id === 'champion') (state.champions ??= {})[f] = Date.now();
  }
}

/** Every title in the game: [{ id, title, from }] (achievement titles, then one per faction). */
export function allTitles(db) {
  const out = [];
  const titled = new Set();
  for (const a of Object.values(db.achievements ?? {})) {
    if (!a.title) continue;
    out.push({ id: `ach:${a.id}`, title: a.title, from: label(a, a.id), achievement: a.id });
    const f = championFaction(a); if (f) titled.add(f);
  }
  for (const [f, def] of Object.entries(db.factions ?? {})) {
    if (titled.has(f) || def.noTitle) continue;
    out.push({ id: `champion:${f}`, title: `Champion of ${factionPhrase(label(def, f))}`, from: `Champion of ${label(def, f)}`, faction: f });
  }
  return out;
}

/** The titles this party has earned. */
export function earnedTitles(db, state) {
  return allTitles(db).filter((t) => (t.achievement ? Boolean(state.achievements?.[t.achievement]) : Boolean(state.champions?.[t.faction])));
}

/** The title the party wears now (its text), or null. A title no longer in the game, or not earned, is ignored. */
export function currentTitle(db, state) {
  if (!state.title) return null;
  return earnedTitles(db, state).find((t) => t.id === state.title)?.title ?? null;
}

/** Wear a title (or none: null). Returns an error, or null. */
export function setTitle(db, state, id) {
  if (id == null || id === '') { state.title = null; return null; }
  if (!earnedTitles(db, state).some((t) => t.id === id)) return 'That title has not been earned.';
  state.title = id;
  return null;
}

/** "Ash, Trophy Hunter" (or just "Ash"). */
export const withTitle = (name, title) => (title ? `${name}, ${title}` : name);

/** The leader's name with the title worn. */
export function titledName(db, state, name = (leaderOf(state) ?? state.player)?.name ?? 'The party') {
  return withTitle(name, currentTitle(db, state));
}
