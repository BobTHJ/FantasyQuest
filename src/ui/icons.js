// 50×50 framed icons. Each content entry can have:
//   "image": "images/monsters/wolf.png"   (a file in the public/ folder)
//   "icon":  "🐺"                          (emoji fallback while there's no image yet)
// If neither is set (or the image fails to load), a default glyph for its kind is shown.
// Frame colors: by kind, and by rarity for items.

import { el } from './dom.js';
import { rarityOf } from '../engine/rarity.js';
import { BUFF_KINDS, buffKind } from '../engine/buffs.js';
import { ACTION_TYPES, actionType } from '../engine/combat/deck.js';

const GREY = '#8b8f99';

const KIND_STYLE = {
  locations:  { color: GREY,      glyph: '📍' },
  encounters: { color: GREY,      glyph: '❔' },
  monsters:   { color: '#e04444', glyph: '👹' },
  npcs:       { color: '#f2c94c', glyph: '🧑' },
  items:      { color: null,      glyph: '📦' }, // color comes from rarity
  lootTables: { color: GREY,      glyph: '🎲' },
  mobTables:  { color: GREY,      glyph: '⚔️' },
  mobTypes:   { color: GREY,      glyph: '🏷️' },
  zones:      { color: GREY,      glyph: '🗺️' },
  buffs:      { color: null,      glyph: '✨' }, // color comes from buff kind
  tags:       { color: GREY,      glyph: '#️⃣' },
  classes:    { color: '#d9a441', glyph: '🎓' },
  actions:    { color: null,      glyph: '🃏' }, // color comes from action type
  quests:     { color: '#c79bff', glyph: '📜' },
  factions:   { color: '#5aa9ff', glyph: '🏛️' },
  skills:     { color: '#6fcf97', glyph: '📘' },
  stances:    { color: '#8cc4ff', glyph: '🔀' },
  player:     { color: '#d9a441', glyph: '🧍' },
  portraits:  { color: '#d9a441', glyph: '🧍' }, // a PC's picture (portraits.js): framed like the player
  companions: { color: '#d9a441', glyph: '🧑' },
  pets:       { color: '#6fcf97', glyph: '🐾' },
  races:      { color: '#c49bff', glyph: '🧬' },
  bodyTypes:  { color: GREY,      glyph: '🦴' },
  gearModifiers: { color: '#c49bff', glyph: '🔮' },
  objects:    { color: '#b08d57', glyph: '🪧' },
};

export function frameColor(kind, entry) {
  if (kind === 'items') return rarityOf(entry).color;
  if (kind === 'buffs') return BUFF_KINDS[buffKind(entry)].color; // green buff, yellow neutral, red debuff
  if (kind === 'actions') return ACTION_TYPES[actionType(entry)].color; // red attack, green defense, grey utility
  return KIND_STYLE[kind]?.color ?? GREY;
}

/** ref = { kind, id } */
export function icon(db, ref) {
  return iconForEntry(ref.kind, db[ref.kind]?.[ref.id], ref.id);
}

/** Icon for an entry object directly (used by the admin editor's live preview). */
export function iconForEntry(kind, entry, id) {
  // Elites and bosses get a special frame everywhere their icon appears (sidebar, log, Bestiary…).
  const rank = (kind === 'monsters' || kind === 'npcs') && (entry?.rank === 'elite' || entry?.rank === 'boss') ? ` rank-${entry.rank}` : '';
  const box = el('span', {
    class: `icon${rank}`,
    style: `--frame: ${frameColor(kind, entry)}`,
    title: entry?.name ?? id,
  });
  const glyph = () => el('span', { class: 'glyph', 'aria-hidden': 'true' }, entry?.icon ?? KIND_STYLE[kind]?.glyph ?? '❔');

  if (entry?.image) {
    const img = el('img', { src: entry.image, alt: entry.name ?? id, loading: 'lazy' });
    img.addEventListener('error', () => img.replaceWith(glyph()));
    box.append(img);
  } else {
    box.append(glyph());
  }
  return box;
}
