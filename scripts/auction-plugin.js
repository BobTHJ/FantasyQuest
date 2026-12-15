// Dev-server plugin: the game server's Auction House. The book of listings and mail is one JSON file,
// saves/auction.json, changed one request at a time, using the SERVER's clock (so a player can't end an auction early
// by changing their computer's time). Runs during `npm run dev`. The rules are in src/engine/auction.js.
//
// GET  /api/auction?pid=<id>                     -> { ok, now, listings: [...open], mail: [...theirs] }   (closes due auctions first)
// GET  /api/auction?ping=1                       -> { ok }
// POST /api/auction/post    { seller, item, startPrice }        -> { ok, listing } | { ok: false, error }
// POST /api/auction/bid     { id, bidder, amount, have }        -> { ok, charge, listing } | { ok: false, error }
// POST /api/auction/cancel  { id, pid }                         -> { ok } | { ok: false, error }
// POST /api/auction/take    { pid, mailId }                     -> { ok, mail }   (mail is null if it was already taken)

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cancelListing, mailFor, placeBid, postListing, settleListings, takeMail } from '../src/engine/auction.js';

const MAX_BODY = 256 * 1024;

export function auctionHandler({ file, clock = () => Date.now() }) {
  let queue = Promise.resolve();
  const load = async () => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return { listings: {}, mail: {} }; } };
  const save = async (book) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(book, null, 2), 'utf8');
    await rename(`${file}.tmp`, file);
  };
  // One change at a time: each request waits for the one before.
  const run = (fn) => (queue = queue.then(async () => { const book = await load(); const now = clock(); settleListings(book, now); const r = fn(book, now); await save(book); return r; }));

  return async function handle(method, route, query, body) {
    if (method === 'GET' && query.get('ping')) return { ok: true };
    if (method === 'GET') {
      const pid = String(query.get('pid') ?? '');
      return run((b, now) => ({ ok: true, now, listings: Object.values(b.listings).sort((x, y) => x.postedAt - y.postedAt), mail: pid ? mailFor(b, pid) : [] }));
    }
    if (method !== 'POST') return { ok: false, error: 'Unknown auction request', status: 404 };
    const r = await run((b, now) => {
      if (route === 'post') return postListing(b, body, now);
      if (route === 'bid') return placeBid(b, String(body.id), body.bidder, body.amount, body.have, now);
      if (route === 'cancel') return cancelListing(b, String(body.id), String(body.pid), now);
      if (route === 'take') return { mail: takeMail(b, String(body.pid), String(body.mailId)) };
      return { error: 'Unknown auction request' };
    });
    return r.error ? { ok: false, error: r.error } : { ok: true, ...r };
  };
}

export function auctionPlugin({ file }) {
  return {
    name: 'rpg-auction-api',
    apply: 'serve',
    configureServer(server) {
      const handle = auctionHandler({ file });
      server.middlewares.use('/api/auction', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://x');
          const route = url.pathname.split('/').filter(Boolean)[0] ?? '';
          const body = req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : null;
          const out = await handle(req.method, route, url.searchParams, body);
          res.statusCode = out.status ?? 200;
          delete out.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
    },
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('Too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
