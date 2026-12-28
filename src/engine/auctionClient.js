// ============================================================================
//  THE PARTY AT THE AUCTION HOUSE — ties the game (the party's inventory and gold) to the shared book.
// ============================================================================
// Every call: talk to the store first, then change the save only if the store agreed (and put things back if not).
// The view keeps the last thing the store said in `client.view` and redraws with game.refresh().

import { checkPackage, goldOf, packItem, payGold, playerOf, receiveMail, unpackItem } from './auction.js';
import { openAuctionStore } from './auctionStore.js';

export function createAuctionClient(game, storeOrPromise = null) {
  let store = null;
  let opening = null;
  const client = {
    view: { loading: true, listings: [], mail: [], now: Date.now(), error: null, message: null },
    get kind() { return store?.kind ?? null; },
    get canWrite() { return Boolean(store?.canWrite); },
    me: () => ({ ...playerOf(game.state), title: game.title?.() ?? undefined }), // the title worn (titles.js) shows on listings
    async open() {
      opening ??= Promise.resolve(storeOrPromise ?? openAuctionStore()).then((s) => { store = s; return s; });
      return opening;
    },
    /** Read the book again (closing any auctions that are due). */
    async refresh() {
      await client.open();
      const pid = game.withSave(() => playerOf(game.state).pid); // makes the id (and saves it) the first time
      client.view.loading = true;
      const r = await guard(() => store.load(pid));
      client.view = { ...client.view, loading: false, ...(r.error ? { error: r.error } : { error: null, listings: r.listings ?? [], mail: r.mail ?? [], now: r.now ?? Date.now() }) };
      game.refresh();
      return r;
    },
    /** Put items up for auction. */
    async post(itemId, count, startPrice) {
      await client.open();
      if (!store.canWrite) return say("Only browsing is possible here: this playtest doesn't let this account trade.");
      let pkg = null;
      const packed = game.withSave((ctx) => packItem(ctx, itemId, count));
      if (packed.error) return say(packed.error);
      pkg = packed.item;
      const r = await guard(() => store.post(client.me(), pkg, startPrice));
      if (r.error) { game.withSave((ctx) => unpackItem(ctx, pkg)); return say(r.error); }
      game.withSave((ctx) => ctx.log(`{Leader} puts ${pkg.name}${pkg.count > 1 ? ` ×${pkg.count}` : ''} up for auction, starting at ${Math.floor(startPrice)} gold.`, 'reward'));
      await client.refresh();
      return null;
    },
    /** Bid on a listing (the gold is taken now; the house gives it back if someone outbids the party). */
    async bid(listingId, amount) {
      await client.open();
      if (!store.canWrite) return say("Only browsing is possible here: this playtest doesn't let this account trade.");
      const have = goldOf(game.db, game.state);
      const r = await guard(() => store.bid(listingId, client.me(), amount, have));
      if (r.error) { await client.refresh(); return say(r.error); }
      game.withSave((ctx) => { payGold(ctx.db, ctx.state, r.charge); ctx.log(`{Leader} bids ${Math.floor(amount)} gold on ${r.listing?.item?.name ?? 'an auction'}.`, 'narration'); });
      await client.refresh();
      return null;
    },
    /** Withdraw a listing nobody has bid on (the item comes back by mail). */
    async cancel(listingId) {
      await client.open();
      const r = await guard(() => store.cancel(listingId, client.me().pid));
      if (r.error) return say(r.error);
      await client.refresh();
      return null;
    },
    /** Collect every piece of mail the party can take. */
    async collectAll() {
      await client.open();
      if (!store.canWrite) return say("Only browsing is possible here: this playtest doesn't let this account trade.");
      const pid = client.me().pid;
      let got = 0; const problems = [];
      for (const m of client.view.mail) {
        const bad = m.item ? checkPackage(game.db, m.item) : null;
        if (bad) { problems.push(`${m.text}: ${bad}`); continue; } // leave it in the mailbox
        const r = await guard(() => store.take(pid, m.id));
        if (r.error) { problems.push(r.error); continue; }
        if (!r.mail) continue; // already collected (another tab)
        const err = game.withSave((ctx) => receiveMail(ctx, r.mail));
        if (err) problems.push(err); else got += 1;
      }
      await client.refresh();
      return problems.length ? say(problems.join(' ')) : got ? null : say('The mailbox is empty.');
    },
  };
  const say = (msg) => { client.view.message = msg; game.refresh(); return msg; };
  const guard = async (fn) => { try { return (await fn()) ?? {}; } catch (e) { return { error: e?.message ?? "The Auction House can't be reached." }; } };
  return client;
}
