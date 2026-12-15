// Combat log mentions: which combatants a battle log line names, so the log can show a small icon before each name
// ("🐺 The Wolf Pup A bites 🧍 you"). Worked out when the line is logged (the battle is gone by the time it's read).
//
// entry.mentions = [{ name: "Wolf Pup A", ref: { kind: "monsters", id: "wolf_pup" } },
//                   { name: "you", you: true, ref: { kind: "player", glyph: "🧍" } }, …]
// ref is a content reference ({ kind, id }) where the combatant has one; otherwise ({ kind: "player", glyph }) the
// character's own icon. "you" covers the words You / you / Your / your for the main character.

/** The icon reference for a combatant. */
export function combatantRef(db, state, c) {
  if (c.pet) {
    const pet = state.pets?.[c.pet];
    if (pet?.template && db.pets?.[pet.template]) return { kind: 'pets', id: pet.template };
  }
  if (c.kind && c.kind !== 'player' && db[c.kind]?.[c.id]) return { kind: c.kind, id: c.id };
  const pc = c.uid === 'p' ? state.player : state.companions?.[String(c.uid ?? '').replace(/^pc:/, '')];
  return { kind: 'player', glyph: pc?.icon ?? state.player?.icon ?? '🧍', name: c.name };
}

const YOU = /\b(you|your)\b/i;

/** The combatants this text mentions (longest names first, so "Wolf Pup AB" wins over "Wolf Pup A"). */
export function battleMentions(db, state, text) {
  const battle = state.battle;
  if (!battle || typeof text !== 'string') return null;
  const out = [];
  const seen = new Set();
  const list = [...battle.combatants].sort((a, b) => String(b.name ?? '').length - String(a.name ?? '').length);
  for (const c of list) {
    const name = String(c.name ?? '');
    if (!name || seen.has(name)) continue;
    // (Everyone, the main character included, is named in the third person.)
    if (text.includes(name)) { out.push({ name, ref: combatantRef(db, state, c) }); seen.add(name); }
  }
  return out.length ? out : null;
}

/**
 * Split a line into text and mention pieces: [{ text }, { mention, text }, …], for the log renderer.
 * Each name gets its icon wherever it appears; names inside a longer name aren't matched twice.
 */
export function splitMentions(text, mentions) {
  if (!mentions?.length) return [{ text }];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = mentions.filter((m) => !m.you).sort((a, b) => b.name.length - a.name.length);
  const parts = named.map((m) => `(?:[Tt]he )?${esc(m.name)}`); // "The Wolf A": the icon goes before "The"
  const you = mentions.find((m) => m.you);
  if (you) parts.push('\\b(?:You|you|Your|your)\\b');
  if (!parts.length) return [{ text }];
  const re = new RegExp(parts.join('|'), 'g');
  const out = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const bare = m[0].replace(/^[Tt]he /, '');
    const hit = named.find((x) => x.name === bare) ?? you;
    out.push({ mention: hit, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
