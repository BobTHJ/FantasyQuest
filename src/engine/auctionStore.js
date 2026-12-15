// ============================================================================
//  WHERE THE AUCTION HOUSE LIVES — one shared book of listings and mail that every player sees.
// ============================================================================
//
// Three places, tried in this order (all apply the rules in auction.js):
// - 'server': the GAME SERVER answers /api/auction (during `npm run dev`: scripts/auction-plugin.js keeps the book in
//   saves/auction.json, and uses the server's clock). Every character on that server trades together.
// - 'shared': the published playtest's shared store (the artifact's `db` capability). Everyone who opens the playtest
//   sees the same auctions; people the platform only lets read (most visitors from outside the owner's organization)
//   can browse but not trade.
// - 'local': neither: a book in this browser, so only the characters saved in this browser trade with each other.
//
// Every call is async and resolves to a plain object; errors come back as { error } rather than throwing.

import { cancelListing, isOpen as isOpenNow, mailFor, newId, placeBid, postListing, settleListings, takeMail } from './auction.js';

const LOCAL_KEY = 'text-rpg-auction';
const API = '/api/auction';
const emptyBook = () => ({ listings: {}, mail: {} });
const sortListings = (ls) => ls.sort((a, b) => a.postedAt - b.postedAt);

// ---- 'local': a book in this browser (or in memory, for tests) ----
export function localStore(storage = globalThis.localStorage ?? null, clock = () => Date.now()) {
  let memory = emptyBook();
  const read = () => { try { return storage ? JSON.parse(storage.getItem(LOCAL_KEY) ?? 'null') ?? emptyBook() : memory; } catch { return emptyBook(); } };
  const write = (b) => { if (storage) storage.setItem(LOCAL_KEY, JSON.stringify(b)); else memory = b; };
  const run = (fn) => { const b = read(); const r = fn(b, clock()); write(b); return r; };
  return {
    kind: 'local', canWrite: true,
    async load(pid) { return run((b, now) => { settleListings(b, now); return { now, listings: sortListings(Object.values(b.listings)), mail: mailFor(b, pid) }; }); },
    async post(seller, item, startPrice) { return run((b, now) => postListing(b, { seller, item, startPrice }, now)); },
    async bid(id, bidder, amount, have) { return run((b, now) => placeBid(b, id, bidder, amount, have, now)); },
    async cancel(id, pid) { return run((b, now) => cancelListing(b, id, pid, now)); },
    async take(pid, mailId) { return run((b) => ({ mail: takeMail(b, pid, mailId) })); },
  };
}

// ---- 'server': the game server ----
export function serverStore(fetchFn = globalThis.fetch) {
  const call = async (path, body) => {
    try {
      const r = await fetchFn(`${API}${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
      const data = await r.json();
      return data?.ok === false && !data.error ? { error: 'The Auction House is closed.' } : data;
    } catch { return { error: "The Auction House can't be reached." }; }
  };
  return {
    kind: 'server', canWrite: true,
    load: (pid) => call(`?pid=${encodeURIComponent(pid)}`),
    post: (seller, item, startPrice) => call('/post', { seller, item, startPrice }),
    bid: (id, bidder, amount, have) => call('/bid', { id, bidder, amount, have }),
    cancel: (id, pid) => call('/cancel', { id, pid }),
    take: (pid, mailId) => call('/take', { pid, mailId }),
  };
}

// ---- 'shared': the playtest artifact's shared store ----
// One document per listing (auction/<id>) and per piece of mail (auctionMail/<id>). Changes to a listing happen
// under a short lease on its document, so two bids at once can't both win.
export function sharedStore(db, { canWrite = true, clock = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const holder = `h${newId()}`; // this tab: its own changes never wait for each other
  // Leases can't be released early, so they're short (1.5 s); someone who finds one busy waits for it, up to 4 times.
  const lease = async (ref) => {
    for (let i = 0; i < 4; i++) {
      const r = await ref.acquire({ holder, ttlMs: 1500 });
      if (r.acquired) return true;
      const wait = r.expiresAt ? Date.parse(r.expiresAt) - clock() : 500;
      await sleep(Math.min(1600, Math.max(100, wait + 50)));
    }
    return false;
  };
  const store = {
    kind: 'shared', canWrite,
    async load(pid) {
      const now = clock();
      const snap = await db.collection('auction').get();
      const listings = snap.docs.filter((d) => d.exists).map((d) => ({ ...d.data(), id: d.id }));
      if (store.canWrite) for (const l of listings.filter((x) => !isOpenNow(x, now))) await withListing(l.id, (b, t) => settleListings(b, t));
      const fresh = (await db.collection('auction').get()).docs.filter((d) => d.exists).map((d) => ({ ...d.data(), id: d.id }));
      const mail = (await db.collection('auctionMail').where('to', '==', pid).get()).docs.filter((d) => d.exists).map((d) => ({ ...d.data(), id: d.id }));
      return { now, listings: sortListings(fresh.filter((l) => isOpenNow(l, now))), mail: mail.sort((a, b) => a.at - b.at) };
    },
    async post(seller, item, startPrice) {
      const now = clock();
      const mine = await db.collection('auction').where('sellerPid', '==', seller.pid).get();
      const b = emptyBook();
      for (const d of mine.docs) if (d.exists) b.listings[d.id] = { ...d.data(), id: d.id };
      const r = postListing(b, { seller, item, startPrice }, now, newId());
      if (r.error) return r;
      await db.doc(`auction/${r.listing.id}`).set(json({ ...r.listing, sellerPid: seller.pid }));
      return r;
    },
    bid: (id, bidder, amount, have) => withListing(id, (b, now) => placeBid(b, id, bidder, amount, have, now)),
    cancel: (id, pid) => withListing(id, (b, now) => cancelListing(b, id, pid, now)),
    async take(pid, mailId) {
      const ref = db.doc(`auctionMail/${mailId}`);
      if (!(await lease(ref))) return { error: 'The mailbox is busy. Try again in a moment.' };
      const snap = await ref.get();
      const m = snap.exists ? { ...snap.data(), id: snap.id } : null;
      if (!m || m.to !== pid) return { mail: null };
      await ref.delete();
      return { mail: m };
    },
  };
  async function withListing(id, fn) {
    const ref = db.doc(`auction/${id}`);
    if (!(await lease(ref))) return { error: 'Someone else is bidding on that right now. Try again in a moment.' };
    const snap = await ref.get();
    if (!snap.exists) return { error: 'That auction has closed.' };
    const b = emptyBook();
    b.listings[id] = { ...snap.data(), id };
    const r = fn(b, clock());
    if (r?.error) return r;
    const kept = b.listings[id];
    if (kept) await ref.set(json({ ...kept, sellerPid: kept.seller.pid }));
    for (const m of Object.values(b.mail)) await db.doc(`auctionMail/${m.id}`).set(json(m));
    if (!kept) await ref.delete();
    return r;
  }
  return store;
}
const json = (o) => JSON.parse(JSON.stringify(o)); // plain JSON only (no undefined)

/** Pick where the Auction House lives: the game server, the playtest's shared store, or this browser. */
export async function openAuctionStore() {
  const server = serverStore();
  if (typeof fetch !== 'undefined') {
    try { const r = await fetch(`${API}?ping=1`, { cache: 'no-store' }); if (r.ok && (await r.json())?.ok) return server; } catch { /* no game server */ }
  }
  const use = globalThis.claude?.use;
  if (typeof use === 'function') {
    try {
      const db = await Promise.race([use('db'), new Promise((res) => setTimeout(() => res(null), 10000))]);
      if (db) {
        let canWrite = true;
        try { const user = await use('user'); const can = await user?.can?.('data.write'); if (can === false) canWrite = false; } catch { /* unknown: try and see */ }
        return sharedStore(db, { canWrite });
      }
    } catch { /* no shared store */ }
  }
  return localStore();
}
