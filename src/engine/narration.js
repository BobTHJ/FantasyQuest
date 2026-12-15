// Narration: content text is written in the third person about the party leader (party.js leaderOf), using tokens
// that are filled in when the text is shown or logged:
//   {leader}  the leader's name ("Ash")                {party} / {Party}  "the party" with several PCs, else the name
//   {he} {him} {his} {hers} {himself}                   the leader's pronouns (capitalize the token for a capital:
//   {He} {Him} {His} {Hers} {Himself}                    "{He} looks up")
//   {its} {it} {itself}  the party's pronouns: "its"/"it"/"itself" with several PCs, else the leader's ("her")
//   {they} {They}  the party as the subject of a verb: "it" with several PCs, else the leader's ("she"): "until {they} moves on"
//   {s}  verb ending after a pronoun: "{he} look{s}" → "she looks" / "they look"
//   {is} {was} {has}  → "is"/"are", "was"/"were", "has"/"have" to agree with the pronoun
// Use {party} (singular verb) for group actions and {leader} for one person: "{party} pushes on; {leader} spots tracks."
//
// The game fills these in for every log line and for scene text, choices, descriptions and quest text in the UI.

import { leaderOf, partyName, partyPcs, pronounsOf } from './party.js';

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Fill in the narration tokens for this save's party leader. Text without tokens comes back unchanged. */
export function narrate(state, text) {
  if (typeof text !== 'string' || !text.includes('{') || !state?.player) return text;
  const leader = leaderOf(state);
  const p = pronounsOf(leader);
  return text.replace(/\{(leader|Leader|party|Party|he|He|him|Him|his|His|hers|Hers|himself|Himself|its|Its|it|It|itself|they|They|s|is|was|has)\}/g, (m, k) => {
    switch (k) {
      case 'leader': case 'Leader': return leader.name ?? 'The adventurer';
      case 'party': return partyName(state, false);
      case 'Party': return partyName(state, true);
      case 'its': case 'Its': { const v = partyPcs(state).length > 1 ? 'its' : p.his; return k === 'Its' ? cap(v) : v; }
      case 'it': case 'It': { const v = partyPcs(state).length > 1 ? 'it' : p.him; return k === 'It' ? cap(v) : v; }
      case 'they': case 'They': { const v = partyPcs(state).length > 1 ? 'it' : p.he; return k === 'They' ? cap(v) : v; }
      case 'itself': return partyPcs(state).length > 1 ? 'itself' : p.himself;
      case 's': return p.plural ? '' : 's';
      case 'is': return p.plural ? 'are' : 'is';
      case 'was': return p.plural ? 'were' : 'was';
      case 'has': return p.plural ? 'have' : 'has';
      default: { const v = p[k.toLowerCase()]; return k[0] === k[0].toUpperCase() ? cap(v) : v; }
    }
  });
}
