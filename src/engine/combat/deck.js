// ============================================================================
//  SPECIAL ACTIONS & DECKS
// ============================================================================
//
// A special action (content/actions/):
//   { "id": "power_strike", "name": "Power Strike", "icon": "💥",
//     "type": "attack",            attack (red border) | defense (green) | utility (grey)
//     "cost": 12,                  AP cost
//     "physical": true,            DEX makes it cheaper, like Attack/Advance/Flee
//     "target": "engaged",         engaged (an enemy you're in melee with) | enemy (any enemy) | self
//     "effects": [{ "type": "strike", "multiplier": 1.5 }] }
// Effects are the proc effects (damage, heal, restoreMp, gainAp, addBuff, removeBuff, text) plus "advance"
// (the target becomes the user's melee target) and "strike":
// a weapon attack using the Basic Attack's hit chance and damage, with "multiplier" (default 1),
// "accuracy" (extra hit chance) and "bonus" (flat damage). Strikes trigger on-attack/on-hit procs.
//
// DECKS — in battle every creature has a deck, a hand and a discard pile:
//   - start of battle: shuffle the deck and draw HAND_START cards
//   - start of each new round: draw DRAW_PER_ROUND card
//   - using a card puts it in the discard pile; an empty deck reshuffles the discard pile
//   - a deck with fewer than DECK_SIZE cards is filled up with blank cards. Drawing a blank gives nothing (it goes
//     straight to the discard pile), so a creature with one card doesn't redraw it every round.
// Monsters/NPCs: "deck": [{ "action": "lunge", "count": 2 }, "howl"]  (fixed, set in the editor)
// Player: built on the Deck tab from every special action they have. A PC starts with no cards;
//   they come from class abilities' "actions" and equipped gear's "actions".
//   A deck needs at least MIN_DECK cards (or all of them, if the player has fewer).

import { random } from '../rng.js';
import { timesReceived } from '../classes.js';
import { activeSetTiers } from '../itemSets.js';

export const ACTION_TYPES = {
  attack:  { label: 'Attack',  color: '#e04444' },
  defense: { label: 'Defense', color: '#4caf50' },
  utility: { label: 'Utility', color: '#8b8f99' },
};
export const ACTION_TARGETS = {
  engaged: 'Melee: the user\'s melee target, or an enemy targeting them',
  enemy: 'Any enemy',
  self: 'The user',
  ally: 'The user or an ally',
};
export const HAND_START = 3;
export const DRAW_PER_ROUND = 1;
export const MIN_DECK = 10;
export const DECK_SIZE = 10;     // decks smaller than this are padded with blanks in battle
export const BLANK_CARD = '_blank';

export const actionType = (def) => (ACTION_TYPES[def?.type] ? def.type : 'utility');
export const defaultTarget = (def) => def?.target ?? (actionType(def) === 'attack' ? 'engaged' : 'self');

/** ["lunge", { action: "howl", count: 2 }] → { lunge: 1, howl: 2 } */
/** How many copies of one spell a character can learn from scrolls. */
export const MAX_SPELL_COPIES = 2;

export function countList(list = []) {
  const out = {};
  for (const x of list) {
    const id = typeof x === 'string' ? x : x?.action;
    if (!id) continue;
    out[id] = (out[id] ?? 0) + Math.max(1, Math.floor(Number(typeof x === 'string' ? 1 : (x.count ?? 1))));
  }
  return out;
}

const addCounts = (into, more, times = 1) => { for (const [k, v] of Object.entries(more)) into[k] = (into[k] ?? 0) + v * times; return into; };

/** Every special action the player has, with how many copies: { power_strike: 2, brace: 1 } */
export function availableActions(db, player) {
  const out = {}; // no starting cards: everything comes from classes and gear
  for (const [classId, entry] of Object.entries(player?.classes ?? {})) {
    for (const ability of db.classes?.[classId]?.abilities ?? []) {
      const times = timesReceived(ability, entry.level ?? 0);
      if (times && ability.actions) addCounts(out, countList(ability.actions), times); // repeating abilities give more copies
    }
  }
  for (const itemId of Object.values(player?.equipment ?? {})) addCounts(out, countList(db.items?.[itemId]?.actions));
  for (const { tier } of activeSetTiers(db, player)) addCounts(out, countList(tier.actions)); // gear sets
  if (!player?.isPet) addCounts(out, player?.spells ?? {}); // spells learned from scrolls
  if (player?.isPet) addCounts(out, creatureDeck(db.monsters?.[db.pets?.[player.template]?.monster])); // a pet's own cards
  else if (player?.race) addCounts(out, countList(db.races?.[player.race]?.deck)); // a PC's race cards
  for (const id of Object.keys(out)) if (!db.actions?.[id]) delete out[id];
  return out;
}

/**
 * Where each of a character's cards comes from, for the Deck tab: { actionId: [{ kind, name, count }] } with kind
 * 'class' (name "Mage · Spellcraft"), 'gear' (the item), 'spell' (learned from a scroll), 'race' or 'pet' (its nature).
 * Mirrors availableActions.
 */
export function actionSources(db, player) {
  const out = {};
  const add = (id, kind, name, count) => { if (count > 0 && db.actions?.[id]) (out[id] ??= []).push({ kind, name, count }); };
  for (const [classId, entry] of Object.entries(player?.classes ?? {})) {
    const cls = db.classes?.[classId];
    for (const ability of cls?.abilities ?? []) {
      const times = timesReceived(ability, entry.level ?? 0);
      if (!times || !ability.actions) continue;
      for (const [id, n] of Object.entries(countList(ability.actions))) add(id, 'class', `${cls.name ?? classId} · ${ability.name ?? 'ability'}`, n * times);
    }
  }
  for (const itemId of Object.values(player?.equipment ?? {})) {
    for (const [id, n] of Object.entries(countList(db.items?.[itemId]?.actions))) add(id, 'gear', db.items[itemId].name ?? itemId, n);
  }
  for (const { tier, label } of activeSetTiers(db, player)) for (const [id, n] of Object.entries(countList(tier.actions))) add(id, 'gear', `${label} set`, n);
  if (player?.isPet) {
    const pet = db.pets?.[player.template];
    for (const [id, n] of Object.entries(creatureDeck(db.monsters?.[pet?.monster]))) add(id, 'pet', `${pet?.name ?? 'Its'} nature`, n);
  } else {
    for (const [id, n] of Object.entries(player?.spells ?? {})) add(id, 'spell', 'Learned from a scroll', n);
    const race = db.races?.[player?.race];
    for (const [id, n] of Object.entries(countList(race?.deck))) add(id, 'race', `${race?.name ?? player.race} (race)`, n);
  }
  return out;
}

export const minDeckSize = (available) => Math.min(MIN_DECK, Object.values(available).reduce((s, n) => s + n, 0));

/**
 * The player's deck as counts. Uses their saved choice (player.deck), clamped to what they still have,
 * topped up if losing gear/classes dropped it under the minimum. Without a saved choice: every card.
 */
export function deckCounts(db, player) {
  const available = availableActions(db, player);
  if (!player?.deck) return { ...available };
  const deck = {};
  for (const [id, n] of Object.entries(player.deck)) if (available[id]) deck[id] = Math.min(n, available[id]);
  let total = Object.values(deck).reduce((s, n) => s + n, 0);
  const min = minDeckSize(available);
  for (const [id, n] of Object.entries(available)) {
    while (total < min && (deck[id] ?? 0) < n) { deck[id] = (deck[id] ?? 0) + 1; total++; }
  }
  return deck;
}

/** Expand counts into a shuffled list of cards, padded with blanks up to DECK_SIZE (a deck with no cards stays empty). */
export function buildDeck(counts) {
  const cards = Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id));
  if (cards.length && cards.length < DECK_SIZE) cards.push(...Array(DECK_SIZE - cards.length).fill(BLANK_CARD));
  return shuffle(cards);
}

/** Draw n cards into the hand (reshuffling the discard pile when the deck runs out). */
export function draw(c, n = 1) {
  for (let i = 0; i < n; i++) {
    if (!c.deck?.length) {
      if (!c.discard?.length) return;
      c.deck = shuffle(c.discard);
      c.discard = [];
    }
    const card = c.deck.pop();
    if (card === BLANK_CARD) c.discard.push(card); // a blank: nothing drawn this time
    else c.hand.push(card);
  }
}

/** Play a card from the hand: it moves to the discard pile. Returns the action id. */
export function playCard(c, index) {
  const [id] = c.hand.splice(index, 1);
  if (id) c.discard.push(id);
  return id;
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A monster's or NPC's cards: its race's plus its own. */
export function creatureDeck(entry) {
  const out = countList(entry?._raceDeck);
  addCounts(out, countList(entry?.deck));
  return out;
}
