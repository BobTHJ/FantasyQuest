// Strangers: a random person the party meets (a prisoner to rescue, a lost traveller), who can join as a new PC.
//
// A story encounter with  "stranger": true  (or { "races": ["human", "elf"], "genders": ["female"] } to narrow it)
// rolls a random playable race, gender and name when it starts. Its text and its choices' labels/text can use:
//   {name}  {race} (e.g. "elf")  {Race} ("Elf")  {they} {them} {their} {theirs} {They} {Their}  {man} ("man"/"woman"/"person")
// The effect  { "type": "recruitStranger", "level": 0 }  makes them a party member (a new PC at that level).
//
// Names: a race can list its own  "names": { "male": [...], "female": [...], "any": [...] }; otherwise DEFAULT_NAMES.
// A name already used by someone in the party is avoided when possible.
// Gender is male or female; a race with "genderless": true has none (pronouns they/them, {man} = "person", names from "any").

import { gendersFor } from './combat/player.js';
import { random } from './rng.js';

export const DEFAULT_NAMES = {
  male: ['Aldric', 'Bren', 'Corwin', 'Dain', 'Edric', 'Fenwick', 'Garrick', 'Hal', 'Ivo', 'Jory', 'Kellan', 'Lorne', 'Merek', 'Nolan', 'Osmund', 'Pell', 'Rowan', 'Soren', 'Tobias', 'Wendel'],
  female: ['Adela', 'Brynn', 'Cora', 'Dessa', 'Elin', 'Freya', 'Gwen', 'Hilde', 'Isolde', 'Juna', 'Kira', 'Lisbet', 'Maren', 'Nell', 'Orla', 'Petra', 'Rhosyn', 'Sabine', 'Tamsin', 'Wren'],
  any: ['Ash', 'Briar', 'Cael', 'Ember', 'Fen', 'Lark', 'Morrow', 'Quill', 'Rue', 'Sage', 'Tarn', 'Vale'],
};

const PRONOUNS = {
  male: { they: 'he', them: 'him', their: 'his', theirs: 'his', man: 'man' },
  female: { they: 'she', them: 'her', their: 'her', theirs: 'hers', man: 'woman' },
  none: { they: 'they', them: 'them', their: 'their', theirs: 'theirs', man: 'person' },
};

const pickOne = (list, rng) => list[Math.floor(rng() * list.length)];

/** Races a stranger can be: playable ones (or the given list). */
export const strangerRaces = (db, only = null) => Object.values(db.races ?? {}).filter((r) => (only?.length ? only.includes(r.id) : r.playable)).map((r) => r.id);

/** Roll a stranger: { name, race, gender }. */
export function rollStranger(db, state, opts = {}, rng = random) {
  const races = strangerRaces(db, Array.isArray(opts.races) ? opts.races : null);
  const race = races.length ? pickOne(races, rng) : null;
  const allowed = gendersFor(db.races?.[race]);
  const genders = Array.isArray(opts.genders) && opts.genders.length ? allowed.filter((g) => opts.genders.includes(g)) : allowed;
  const gender = genders.length ? pickOne(genders, rng) : allowed.length ? pickOne(allowed, rng) : null;
  const own = db.races?.[race]?.names ?? {};
  const pool = own[gender]?.length ? own[gender] : own.any?.length ? own.any : gender ? DEFAULT_NAMES[gender] : DEFAULT_NAMES.any;
  const taken = new Set([state.player?.name, ...Object.values(state.companions ?? {}).map((c) => c.name)]);
  const free = pool.filter((n) => !taken.has(n));
  return { name: pickOne(free.length ? free : pool, rng), race, gender };
}

/** Fill {name}, {race}, {they}… in a text with the stranger's details. */
export function fillStranger(db, text, s) {
  if (!text || !s) return text;
  const p = PRONOUNS[s.gender] ?? PRONOUNS.none;
  const raceName = db.races?.[s.race]?.name ?? s.race ?? 'person';
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const map = { name: s.name, race: raceName.toLowerCase(), Race: raceName, ...p, They: cap(p.they), Them: cap(p.them), Their: cap(p.their), Man: cap(p.man) };
  return String(text)
    .replace(/\b([aA]) \{race\}/g, (m, a) => `${/^[aeiou]/i.test(raceName) ? `${a}n` : a} {race}`) // "an elf", "a dwarf"
    .replace(/\{(they|They)\}'re\b/g, (m, k) => `${map[k]}${s.gender === 'male' || s.gender === 'female' ? "'s" : "'re"}`) // "she's"
    .replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}

/** Encounters a stranger encounter leads into (a choice's or a challenge's "next", any depth): they still name that stranger. */
const chains = new WeakMap();
export function strangerChain(db) {
  let set = chains.get(db);
  if (set) return set;
  set = new Set();
  const nexts = (enc) => { const out = []; const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.next === 'string') out.push(v.next); Object.values(v).forEach(walk); } }; walk(enc); return out; };
  const queue = Object.values(db.encounters ?? {}).filter((e) => e.stranger).map((e) => e.id);
  while (queue.length) { const id = queue.shift(); for (const n of nexts(db.encounters?.[id])) if (db.encounters?.[n] && !db.encounters[n].stranger && !set.has(n)) { set.add(n); queue.push(n); } }
  chains.set(db, set);
  return set;
}
