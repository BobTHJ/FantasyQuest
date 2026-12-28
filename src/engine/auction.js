// ============================================================================
//  THE AUCTION HOUSE — players sell items to each other.
// ============================================================================
//
// A seller posts an item (or a stack) with a starting price. Other players bid. When a listing goes ONE FULL
// REAL-WORLD DAY without a new bid (AUCTION_IDLE_MS), it closes: the highest bidder gets the item, and the seller
// gets the price less the house's cut (HOUSE_CUT). A listing nobody bid on goes back to its seller.
//
// MONEY: a bid takes the gold at once (the house holds it). Raising your own bid only takes the difference.
// When someone outbids you, your gold comes back to your Auction House mailbox.
// MAILBOX: everything the house owes a player (won items, sale money, refunds, returned items) waits as mail,
// collected at the Auction House. It's how a player who isn't online gets paid.
//
// THE BOOK: { listings: { id: listing }, mail: { id: mail } } — all the rules below work on a book, so the game
// server (scripts/auction-plugin.js), the playtest's shared store and this browser's fallback all apply the same rules.
//   listing = { id, seller: { pid, name }, item: { id, count, name, piece? }, startPrice, high: null | { pid, name,
//               amount, at }, bids, postedAt }
//   mail    = { id, to, text, at, gold?, item? }
// A player id ("pid") belongs to one character: state.auctionId, made the first time it's needed.

import { random } from './rng.js';
import { isCurrency, mainCurrency } from './shop.js';
import { GEM_COLORS, registerPiece } from './gearInstances.js';
import { discover, label } from './effects.js';

export const AUCTION_IDLE_MS = 24 * 60 * 60 * 1000; // a full real-world day without a bid closes a listing
export const HOUSE_CUT = 0.05;      // the house keeps 5% of each sale
export const MIN_INCREMENT = 0.05;  // a new bid beats the old one by at least 5% (and at least 1 gold)
export const MAX_LISTINGS = 10;     // open listings per character
export const MAX_PRICE = 10_000_000;
export const MAX_STACK = 999;

const int = (n) => Math.floor(Number(n));
export const newId = () => `${Date.now().toString(36)}${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`;

// ---------------------------------------------------------------------------------------------------------------
//  RULES (on a book)
// ---------------------------------------------------------------------------------------------------------------

/** When a listing closes if nobody bids again. */
export const closesAt = (l) => Number(l.high?.at ?? l.postedAt) + AUCTION_IDLE_MS;
export const isOpen = (l, now) => now < closesAt(l);
export const increment = (amount) => Math.max(1, Math.ceil(amount * MIN_INCREMENT));
/** The lowest bid the listing will take now. */
export const minBid = (l) => (l.high ? l.high.amount + increment(l.high.amount) : l.startPrice);
/** What the seller gets for a sale at this price. */
export const sellerShare = (amount) => amount - Math.ceil(amount * HOUSE_CUT);

const mail = (book, m) => { book.mail[m.id] = m; };
const itemText = (item) => `${item.name ?? item.id}${item.count > 1 ? ` ×${item.count}` : ''}`;

/** Post a listing. Returns { listing } or { error }. */
// Titles shown with names (titles.js). The server sets the game's list (setValidTitles); a title not in it is dropped.
let validTitles = null;
export function setValidTitles(list) { validTitles = list ? new Set(list) : null; }
const titleOf = (who) => {
  const t = typeof who?.title === 'string' ? who.title.slice(0, 60) : '';
  return t && (!validTitles || validTitles.has(t)) ? t : undefined;
};

export function postListing(book, { seller, item, startPrice }, now, id = newId()) {
  const price = int(startPrice);
  if (!seller?.pid) return { error: 'Unknown seller.' };
  if (!(price >= 1) || price > MAX_PRICE) return { error: 'The starting price must be at least 1 gold.' };
  if (!item?.id || !(int(item.count) >= 1)) return { error: 'Nothing to sell.' };
  const mine = Object.values(book.listings).filter((l) => l.seller.pid === seller.pid).length;
  if (mine >= MAX_LISTINGS) return { error: `A character can only have ${MAX_LISTINGS} auctions open at once.` };
  const listing = { id, seller: { pid: seller.pid, name: String(seller.name ?? '?').slice(0, 40), title: titleOf(seller) }, item, startPrice: price, high: null, bids: 0, postedAt: now };
  book.listings[id] = listing;
  return { listing };
}

/**
 * Bid `amount` on a listing. `have` is the most gold the bidder can pay now. Returns { charge, listing } — the gold
 * to take from the bidder (the whole bid, or the difference when raising their own) — or { error }.
 */
export function placeBid(book, listingId, bidder, amount, have, now) {
  const l = book.listings[listingId];
  amount = int(amount);
  if (!l || !isOpen(l, now)) return { error: 'That auction has closed.' };
  if (!bidder?.pid) return { error: 'Unknown bidder.' };
  if (l.seller.pid === bidder.pid) return { error: "A seller can't bid on their own auction." };
  if (!(amount >= minBid(l))) return { error: `The lowest bid now is ${minBid(l)} gold.` };
  if (amount > MAX_PRICE) return { error: 'That bid is too large.' };
  const own = l.high?.pid === bidder.pid ? l.high.amount : 0;
  const charge = amount - own;
  if (charge > int(have)) return { error: `That needs ${charge} gold.` };
  if (l.high && !own) mail(book, { id: `${l.id}-r${l.high.at}-${l.high.pid}`.slice(0, 190), to: l.high.pid, at: now, gold: l.high.amount,
    text: `Outbid on ${itemText(l.item)}: ${l.high.amount} gold returned.` });
  l.high = { pid: bidder.pid, name: String(bidder.name ?? '?').slice(0, 40), title: titleOf(bidder), amount, at: now };
  l.bids = (l.bids ?? 0) + 1;
  return { charge, listing: l };
}

/** A seller takes back a listing nobody has bid on (the item comes back by mail). */
export function cancelListing(book, listingId, pid, now) {
  const l = book.listings[listingId];
  if (!l) return { error: 'That auction has closed.' };
  if (l.seller.pid !== pid) return { error: 'Only the seller can withdraw an auction.' };
  if (l.high) return { error: "An auction with bids can't be withdrawn." };
  mail(book, { id: `${l.id}-ret`, to: pid, at: now, item: l.item, text: `Withdrawn: ${itemText(l.item)} returned.` });
  delete book.listings[listingId];
  return {};
}

/** Close every listing that has gone a full day without a bid. Returns the listings closed. */
export function settleListings(book, now) {
  const closed = [];
  for (const l of Object.values(book.listings)) {
    if (isOpen(l, now)) continue;
    const at = closesAt(l);
    if (l.high) {
      mail(book, { id: `${l.id}-won`, to: l.high.pid, at, item: l.item, text: `Won at auction: ${itemText(l.item)} for ${l.high.amount} gold.` });
      mail(book, { id: `${l.id}-gold`, to: l.seller.pid, at, gold: sellerShare(l.high.amount),
        text: `Sold at auction: ${itemText(l.item)} to ${l.high.name} for ${l.high.amount} gold (${sellerShare(l.high.amount)} after the house's cut).` });
    } else {
      mail(book, { id: `${l.id}-ret`, to: l.seller.pid, at, item: l.item, text: `No bids: ${itemText(l.item)} returned.` });
    }
    delete book.listings[l.id];
    closed.push(l);
  }
  return closed;
}

export const mailFor = (book, pid) => Object.values(book.mail).filter((m) => m.to === pid).sort((a, b) => a.at - b.at);
/** Remove a piece of mail and return it (null if it's gone or not theirs). */
export function takeMail(book, pid, mailId) {
  const m = book.mail[mailId];
  if (!m || m.to !== pid) return null;
  delete book.mail[mailId];
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
//  THE PARTY'S SIDE (on a game ctx)
// ---------------------------------------------------------------------------------------------------------------

/** This character's player id at the Auction House. */
export function playerOf(state) {
  state.auctionId ??= `p${newId()}`;
  return { pid: state.auctionId, name: state.player?.name ?? 'Someone' };
}

const usedCopies = (state, id) => (state.itemCharges?.[id] ?? []).length;
/** Can this kind of item go to auction at all? */
export const tradeable = (db, id) => {
  const item = db.items?.[id];
  return Boolean(item) && !isCurrency(item) && item.type !== 'quest' && !item.noTrade && !item.bound;
};

/** What the party can put up for auction: [{ id, count, name }]. Used charged items (a half-empty wand) stay out. */
export function auctionables(db, state) {
  return Object.entries(state.inventory ?? {})
    .filter(([id, n]) => n > 0 && tradeable(db, id))
    .map(([id, n]) => ({ id, count: state.gear?.[id] ? 1 : n - usedCopies(state, id), name: label(db.items[id], id) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Take items out of the inventory, packed for the auction (a gear piece keeps its sockets, gems and modifiers). */
export function packItem(ctx, itemId, count = 1) {
  const { db, state } = ctx;
  const have = auctionables(db, state).find((x) => x.id === itemId);
  count = int(count);
  if (!have) return { error: "The party can't auction that." };
  if (!(count >= 1) || count > have.count || count > MAX_STACK) return { error: `The party has ${have.count} to sell.` };
  const piece = state.gear?.[itemId];
  let pkg;
  if (piece) {
    pkg = { id: piece.base, count: 1, name: label(db.items[itemId], itemId), piece: { sockets: piece.sockets.map((s) => ({ color: s.color, gem: s.gem ?? null })), taint: piece.taint ?? 0, broken: Boolean(piece.broken), ...(piece.mods?.length ? { mods: [...piece.mods] } : {}) } };
    delete state.inventory[itemId];
    delete state.gear[itemId];
    delete db.items[itemId];
  } else {
    pkg = { id: itemId, count, name: label(db.items[itemId], itemId) };
    const left = state.inventory[itemId] - count;
    if (left > 0) state.inventory[itemId] = left; else delete state.inventory[itemId];
  }
  return { item: pkg };
}

/** Check an item that came from the auction house (other players' data) before it goes in the inventory. */
export function checkPackage(db, pkg) {
  const base = db.items?.[pkg?.id];
  if (!base || !tradeable(db, pkg.id) || base._piece) return 'This item no longer exists in the game.';
  const count = int(pkg.count);
  if (!(count >= 1) || count > MAX_STACK) return 'Bad item count.';
  if (pkg.piece) {
    if (base.type !== 'gear' || count !== 1) return 'Bad gear piece.';
    const p = pkg.piece;
    if (!Array.isArray(p.sockets) || p.sockets.length > 12) return 'Bad sockets.';
    for (const s of p.sockets) if (!GEM_COLORS[s?.color] || (s.gem != null && !db.items?.[s.gem]?.gem)) return 'Bad socket.';
    for (const m of p.mods ?? []) if (!db.gearModifiers?.[m]) return 'Unknown modifier.';
  }
  return null;
}

/** Put an auction item into the inventory. */
export function unpackItem(ctx, pkg) {
  const { db, state } = ctx;
  const bad = checkPackage(db, pkg);
  if (bad) return bad;
  if (pkg.piece) {
    state.gearSeq = (state.gearSeq ?? 0) + 1;
    const id = `${pkg.id}#${state.gearSeq}`;
    const p = pkg.piece;
    (state.gear ??= {})[id] = { base: pkg.id, sockets: p.sockets.map((s) => ({ color: s.color, gem: s.gem ?? null })), taint: Math.max(0, int(p.taint) || 0), broken: Boolean(p.broken), ...(p.mods?.length ? { mods: [...p.mods] } : {}) };
    registerPiece(db, state, id);
    state.inventory[id] = 1;
  } else {
    state.inventory[pkg.id] = (state.inventory[pkg.id] ?? 0) + int(pkg.count);
  }
  discover(ctx, 'items', pkg.id, { quiet: true });
  return null;
}

export const goldOf = (db, state) => state.inventory[mainCurrency(db)] ?? 0;
export function payGold(db, state, n) {
  const id = mainCurrency(db);
  const left = (state.inventory[id] ?? 0) - n;
  if (left > 0) state.inventory[id] = left; else delete state.inventory[id];
}
export function addGold(ctx, n) {
  const id = mainCurrency(ctx.db);
  ctx.state.inventory[id] = (ctx.state.inventory[id] ?? 0) + int(n);
  discover(ctx, 'items', id, { quiet: true });
}

/** Collect a piece of mail into the party's inventory. Returns an error, or null. */
export function receiveMail(ctx, m) {
  const gold = int(m.gold);
  if (m.item) { const err = unpackItem(ctx, m.item); if (err) return err; }
  if (gold > 0 && gold <= MAX_PRICE) addGold(ctx, gold);
  ctx.log(`📬 ${m.text}`, 'reward');
  return null;
}
