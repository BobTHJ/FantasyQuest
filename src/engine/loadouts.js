// ============================================================================
//  LOADOUTS — saved gear sets and saved decks, per character.
// ============================================================================
//
// GEAR LOADOUTS: pc.gearLoadouts = [{ name, slots: { slotId: pieceId }, keep: [slotId] }]: a character's equipment saved
// under a name. The Equipment tab has an "Include slot in loadout" box on each slot; the unticked ones are saved in
// "keep" and left out: equipping the loadout leaves whatever is in them (so are slots it has nothing saved for). A
// ticked slot that was empty is saved as empty (null): equipping the loadout takes off whatever is there.
// Re-saving a loadout saves the gear worn now with the boxes as they are.
// Equipping one (game.js equipLoadout) puts each saved piece back in its slot: from the pack, or taken off another PC or
// pet who's wearing it (not companions' own bound gear). Pieces that are gone (sold, broken up, bound to someone) are
// reported as missing; slots the loadout left empty are left as they are.
// Unlocks for the party (state.unlocks.gearLoadouts) the first time a PC has GEAR_LOADOUT_SLOTS slots filled (15 of
// the 21 a humanoid has; an off hand held by a two-handed weapon counts).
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
export const GEAR_LOADOUT_SLOTS = 15;
const NAME_MAX = 30;

/** Player characters (not pets, not NPC companions). */
const pcsOf = (state) => [state.player, ...Object.values(state.companions ?? {}).filter((c) => c && !c.npc)].filter(Boolean);

/** How many slots have something in them (an off hand held by a two-handed weapon counts as filled). */
export function filledSlots(db, pc) {
  return slotLayout(db, pc).filter((s) => pc.equipment?.[s.id] || heldTwoHanded(db, pc, s)).length;
}

/** Enough slots filled to unlock gear loadouts (GEAR_LOADOUT_SLOTS, or every slot of a smaller body). */
export function enoughGear(db, pc) {
  const n = slotLayout(db, pc).length;
  return n > 0 && filledSlots(db, pc) >= Math.min(GEAR_LOADOUT_SLOTS, n);
}

/** How many special-action cards a character has (all copies). */
export const cardCount = (db, pc) => Object.values(availableActions(db, pc) ?? {}).reduce((n, x) => n + Number(x || 0), 0);

/** Unlock the features the first time a PC qualifies (called on every commit). */
export function checkLoadoutUnlocks(ctx) {
  const { db, state } = ctx;
  const u = (state.unlocks ??= {});
  if (!u.gearLoadouts) {
    const pc = pcsOf(state).find((p) => enoughGear(db, p));
    if (pc) {
      u.gearLoadouts = true;
      ctx.log(`🎒 New: Gear loadouts. ${pc.name} is well kitted out. On a character's Equipment tab, save their gear as a loadout, then put the whole set back on in one go.`, 'reward');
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

/** Every included slot (not in `keep`): its piece, or null for an empty one; and the keep list to store. */
function gearToSave(db, pc, keep) {
  const off = new Set((keep ?? []).map(String));
  const slots = Object.fromEntries(slotLayout(db, pc).filter((s) => !off.has(s.id)).map((s) => [s.id, pc.equipment?.[s.id] || null]));
  return { slots, ...(off.size ? { keep: [...off] } : {}) };
}

/** Save what the character wears now (leaving out the slots in `keep`). Returns an error message or null. */
export function saveGearLoadout(db, state, pc, name, keep = []) {
  if (!state.unlocks?.gearLoadouts) return `Gear loadouts open up once a character has something in ${GEAR_LOADOUT_SLOTS} slots.`;
  const entry = gearToSave(db, pc, keep);
  if (!Object.keys(entry.slots).length) return 'Tick at least one slot to include.';
  return saveTo((pc.gearLoadouts ??= []), name, entry).error;
}

/** Save the character's current deck. Returns an error message or null. */
export function saveDeckLoadout(db, state, pc, name) {
  if (!state.unlocks?.deckLoadouts) return `Saved decks open up once a character has ${DECK_LOADOUT_CARDS} cards.`;
  const deck = { ...deckCounts(db, pc) };
  if (!Object.keys(deck).length) return 'The deck is empty.';
  return saveTo((pc.deckLoadouts ??= []), name, { deck }).error;
}

/** The gear loadouts a piece is in: [{ who (the character's name), name (the loadout's) }]. */
export function loadoutsWith(state, pieceId) {
  const out = [];
  for (const pc of pcsOf(state)) for (const lo of pc.gearLoadouts ?? []) if (pieceId && Object.values(lo.slots ?? {}).includes(pieceId)) out.push({ who: pc.name, name: lo.name });
  return out;
}

/** Save a loadout again from the gear worn now; `keep` = the slots left out (default: as it was). */
export function resaveGearLoadout(db, state, pc, name, keep = null) {
  const lo = (pc.gearLoadouts ?? []).find((x) => x.name === name);
  if (!lo) return 'No loadout by that name.';
  const entry = gearToSave(db, pc, keep ?? lo.keep ?? []);
  if (!Object.keys(entry.slots).length) return 'Tick at least one slot to include.';
  lo.slots = entry.slots;
  if (entry.keep) lo.keep = entry.keep; else delete lo.keep;
  return null;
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
