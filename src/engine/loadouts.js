// ============================================================================
//  LOADOUTS — saved gear sets and saved decks, per character.
// ============================================================================
//
// GEAR LOADOUTS: pc.gearLoadouts = [{ name, slots: { slotId: pieceId } }]: a character's equipment saved under a name.
// Equipping one (game.js equipLoadout) puts each saved piece back in its slot: from the pack, or taken off another PC or
// pet who's wearing it (not companions' own bound gear). Pieces that are gone (sold, broken up, bound to someone) are
// reported as missing; slots the loadout left empty are left as they are.
// Unlocks for the party (state.unlocks.gearLoadouts) the first time a PC has every slot filled (an off hand held
// by a two-handed weapon counts).
//
// DECK LOADOUTS: pc.deckLoadouts = [{ name, deck: { actionId: count } }]: a deck saved under a name. Loading one sets
// the deck to it, with fewer copies of any card the character no longer has (and refused if that leaves too few cards).
// Unlocks (state.unlocks.deckLoadouts) the first time a PC has 10 or more special-action cards.
//
// At most MAX_LOADOUTS of each per character; saving under a name that's taken replaces that one.

import { slotLayout, heldTwoHanded } from './gear.js';
import { availableActions, deckCounts } from './combat/deck.js';

export const MAX_LOADOUTS = 8;
export const DECK_LOADOUT_CARDS = 10;
const NAME_MAX = 30;

/** Player characters (not pets, not NPC companions). */
const pcsOf = (state) => [state.player, ...Object.values(state.companions ?? {}).filter((c) => c && !c.npc)].filter(Boolean);

/** Every slot filled (an off hand held by a two-handed weapon counts as filled). */
export function allSlotsFilled(db, pc) {
  const layout = slotLayout(db, pc);
  return layout.length > 0 && layout.every((s) => pc.equipment?.[s.id] || heldTwoHanded(db, pc, s));
}

/** How many special-action cards a character has (all copies). */
export const cardCount = (db, pc) => Object.values(availableActions(db, pc) ?? {}).reduce((n, x) => n + Number(x || 0), 0);

/** Unlock the features the first time a PC qualifies (called on every commit). */
export function checkLoadoutUnlocks(ctx) {
  const { db, state } = ctx;
  const u = (state.unlocks ??= {});
  if (!u.gearLoadouts) {
    const pc = pcsOf(state).find((p) => allSlotsFilled(db, p));
    if (pc) {
      u.gearLoadouts = true;
      ctx.log(`🎒 New: Gear loadouts. ${pc.name} has something in every slot. On a character's Equipment tab, save their gear as a loadout, then put the whole set back on in one go.`, 'reward');
    }
  }
  if (!u.deckLoadouts) {
    const pc = pcsOf(state).find((p) => cardCount(db, p) >= DECK_LOADOUT_CARDS);
    if (pc) {
      u.deckLoadouts = true;
      ctx.log(`🃏 New: Saved decks. ${pc.name} has ${DECK_LOADOUT_CARDS} cards or more. On a character's Deck tab, save a deck under a name and load it again whenever you like.`, 'reward');
    }
  }
}

const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

function saveTo(list, name, entry) {
  const n = cleanName(name);
  if (!n) return { error: 'Give it a name.' };
  const i = list.findIndex((x) => x.name.toLowerCase() === n.toLowerCase());
  if (i < 0 && list.length >= MAX_LOADOUTS) return { error: `At most ${MAX_LOADOUTS}: delete one first.` };
  const value = { ...entry, name: n };
  if (i >= 0) list[i] = value; else list.push(value);
  return { error: null, name: n };
}

/** Save what the character wears now. Returns an error message or null. */
export function saveGearLoadout(db, state, pc, name) {
  if (!state.unlocks?.gearLoadouts) return 'Gear loadouts open up once a character has something in every slot.';
  const slots = Object.fromEntries(Object.entries(pc.equipment ?? {}).filter(([, id]) => id));
  if (!Object.keys(slots).length) return 'Nothing is equipped to save.';
  return saveTo((pc.gearLoadouts ??= []), name, { slots }).error;
}

/** Save the character's current deck. Returns an error message or null. */
export function saveDeckLoadout(db, state, pc, name) {
  if (!state.unlocks?.deckLoadouts) return `Saved decks open up once a character has ${DECK_LOADOUT_CARDS} cards.`;
  const deck = { ...deckCounts(db, pc) };
  if (!Object.keys(deck).length) return 'The deck is empty.';
  return saveTo((pc.deckLoadouts ??= []), name, { deck }).error;
}

/** Remove a saved loadout or deck by name. */
export function deleteLoadout(pc, kind, name) {
  const key = kind === 'deck' ? 'deckLoadouts' : 'gearLoadouts';
  const before = pc[key]?.length ?? 0;
  pc[key] = (pc[key] ?? []).filter((x) => x.name !== name);
  return pc[key].length < before ? null : 'No saved set by that name.';
}

/**
 * A saved deck, fitted to the cards the character has now: { deck, short: [ids with fewer copies than saved] }.
 */
export function fitDeck(db, pc, saved) {
  const have = availableActions(db, pc) ?? {};
  const deck = {};
  const short = [];
  for (const [id, n] of Object.entries(saved.deck ?? {})) {
    const k = Math.min(Number(n) || 0, Number(have[id] ?? 0));
    if (k < n) short.push(id);
    if (k > 0) deck[id] = k;
  }
  return { deck, short };
}
