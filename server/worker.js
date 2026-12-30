// ============================================================================
//  THE PUBLIC PLAYTEST SERVER — a Cloudflare Worker.
// ============================================================================
//
// Serves the playtest build (dist-playtest: no admin mode or editor) and the game's server API, with player accounts:
//
//   POST /api/auth/register  { email, password }          -> { ok, user }        (logs in: sets the session cookie)
//   POST /api/auth/login     { email, password }          -> { ok, user }
//   POST /api/auth/logout                                 -> { ok }
//   GET  /api/auth/me                                     -> { ok, user } | 401 { ok: false, auth: true }
//   POST /api/auth/password  { current, password }        -> { ok }              (change password; other devices logged out)
//   POST /api/auth/forgot    { email }                    -> { ok, emailDisabled? } (sends a reset link when mail is set up)
//   POST /api/auth/reset     { token, password }          -> { ok, user }        (from the emailed link; logs in)
//   POST /api/admin/reset-link { email }                  -> { ok, link }        (admins only: for players who can't get email)
//   POST /api/admin/content  { action, … }                -> { ok, files }       (admins only: the in-game editor's saves,
//        committed to the GitHub repository, which redeploys the site; actions as in scripts/admin-plugin.js:
//        save { kind, entry, file }, save-many { items }, delete { kind, id, file }, save-config { changes })
//
//   /api/saves …   the same API as the dev server's scripts/save-plugin.js, but each account has its own characters.
//   /api/forum …   the forum (see "The forum" below): categories by admins, topics and replies by players.
//   /api/leaderboard/:record  every account's characters on a leaderboard (see "Leaderboards" below)
//   /api/auction … the same API as scripts/auction-plugin.js, run by one Durable Object (the AuctionHouse class below)
//                  so changes happen one at a time; each character id (pid) belongs to the account that first used it.
//
// Storage: D1 (binding DB; tables in server/migrations) for accounts, sessions and saves; the AuctionHouse Durable
// Object for the auction book. Settings (wrangler.toml [vars] / secrets): APP_URL, ADMIN_EMAILS (comma separated),
// MAIL_FROM and the secret RESEND_API_KEY (password-reset email through Resend; without them, resets are by admin link).

import { cancelListing, mailFor, placeBid, postListing, setValidTitles, settleListings, takeMail } from '../src/engine/auction.js';
import TITLES from './titles.json'; // every title in the game (scripts/titles.mjs writes it at each build)
import TITLE_IDS from './title_ids.json'; // title id → { title, achievement | faction } (the same script)
import PATCH_NOTES from './patch_notes.json'; // [{ release, title, body }]: posted in Game Updates (publishReleases)
setValidTitles(TITLES);

const SESSION_COOKIE = 'fq_session';
const SESSION_DAYS = 30;
const RESET_MINUTES = 60;
const PBKDF2_ITERATIONS = 100000; // the most Workers allow
const MAX_SAVE_BYTES = 2 * 1024 * 1024;
const MAX_SLOTS = 30;
const SLOT_ID = /^[a-z0-9_-]{1,40}$/;
const INDEX_SLOT = '__index';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const LOGIN_MAX_FAILS_PER_IP = 50;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (!sameOrigin(request, url)) return json({ ok: false, error: 'Bad origin' }, 403);
      if (url.pathname.startsWith('/api/auth/')) return await auth(request, env, url);
      if (url.pathname === '/api/admin/reset-link') return await adminResetLink(request, env);
      if (url.pathname === '/api/admin/content') return await adminContent(request, env);
      if (url.pathname === '/api/admin/stats') return await adminStats(request, env);
      const user = await currentUser(request, env);
      if (!user) return json({ ok: false, auth: true, error: 'Please log in.' }, 401);
      if (url.pathname === '/api/saves' || url.pathname.startsWith('/api/saves/')) return await saves(request, env, url, user);
      if (url.pathname === '/api/forum' || url.pathname.startsWith('/api/forum/')) return await forum(request, env, url, user);
      if (url.pathname.startsWith('/api/leaderboard/') && request.method === 'GET') return await leaderboard(env, url, user);
      if (url.pathname === '/api/auction' || url.pathname.startsWith('/api/auction/')) {
        const stub = env.AUCTION.get(env.AUCTION.idFromName('main'));
        const fwd = new Request(request.url, { method: request.method, headers: { 'Content-Type': 'application/json', 'X-User': String(user.id) }, body: request.method === 'POST' ? await request.text() : undefined });
        return await stub.fetch(fwd);
      }
      return json({ ok: false, error: 'Unknown request' }, 404);
    } catch (err) {
      return json({ ok: false, error: err.expose ? err.message : 'Server error' }, err.status ?? 500);
    }
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Helpers

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

/** State-changing requests must come from this site (the cookie is also SameSite=Lax). */
function sameOrigin(request, url) {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  const origin = request.headers.get('Origin');
  return !origin || origin === url.origin;
}

async function readJson(request, max = 64 * 1024) {
  const text = await request.text();
  if (text.length > max) throw fail(413, 'Too large');
  try { return text ? JSON.parse(text) : {}; } catch { throw fail(400, 'Bad JSON'); }
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
const randomToken = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function hashPassword(password, saltHex = randomToken(16)) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${hex(bits)}`;
}
async function verifyPassword(password, stored) {
  const [, , salt, want] = String(stored).split('$');
  if (!salt || !want) return false;
  const got = (await hashPassword(password, salt)).split('$')[3];
  // constant-time comparison
  let diff = got.length ^ want.length;
  for (let i = 0; i < Math.min(got.length, want.length); i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const normEmail = (e) => String(e ?? '').trim().toLowerCase();
function checkEmail(email) {
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Please enter a valid email address.');
}
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw fail(400, 'Passwords need at least 8 characters.');
  if (pw.length > 200) throw fail(400, 'That password is too long.');
}
const publicUser = (u) => ({ email: u.email, admin: false });

function cookie(token, maxAgeSec) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
function sessionToken(request) {
  const m = (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}

async function startSession(env, userId) {
  const token = randomToken();
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + SESSION_DAYS * 864e5).run();
  return cookie(token, SESSION_DAYS * 86400);
}

async function currentUser(request, env) {
  const token = sessionToken(request);
  if (!token) return null;
  const row = await env.DB.prepare('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(token), Date.now()).first();
  return row ?? null;
}

// Admins: ADMIN_EMAILS (comma separated), or ADMIN_EMAIL_HASHES — SHA-256 hashes of lower-case emails, so a public
// repository doesn't show anyone's address. Make one with: node -e "console.log(require('crypto').createHash('sha256').update('you@example.com').digest('hex'))"
const listOf = (v) => String(v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
async function isAdminAsync(env, user) {
  if (!user) return false;
  if (listOf(env.ADMIN_EMAILS).includes(user.email)) return true;
  return listOf(env.ADMIN_EMAIL_HASHES).includes(await sha256(user.email));
}
const userView = async (env, u) => ({ ...publicUser(u), admin: await isAdminAsync(env, u) });

/** Too many failed logins for this email or from this address recently? */
async function loginBlocked(env, email, ip) {
  const since = Date.now() - LOGIN_WINDOW_MS;
  const r = await env.DB.prepare('SELECT SUM(email = ?) AS byEmail, SUM(ip = ?) AS byIp FROM login_fails WHERE at > ?').bind(email, ip, since).first();
  // One account: 10 tries. One address: 50 (a shared network shouldn't be locked out by one person's typos).
  return (r?.byEmail ?? 0) >= LOGIN_MAX_FAILS || (r?.byIp ?? 0) >= LOGIN_MAX_FAILS_PER_IP;
}

// ---------------------------------------------------------------------------------------------------------------
// Accounts

async function auth(request, env, url) {
  const route = url.pathname.slice('/api/auth/'.length);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';

  if (route === 'me' && request.method === 'GET') {
    const user = await currentUser(request, env);
    return user ? json({ ok: true, user: await userView(env, user), mail: mailReady(env) }) : json({ ok: false, auth: true, mail: mailReady(env) }, 401);
  }
  if (request.method !== 'POST') throw fail(404, 'Unknown request');
  const body = await readJson(request);

  if (route === 'register') {
    const email = normEmail(body.email);
    checkEmail(email); checkPassword(body.password);
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) throw fail(409, 'An account with that email already exists. Log in instead?');
    const r = await env.DB.prepare('INSERT INTO users (email, pass_hash, created_at) VALUES (?, ?, ?) RETURNING id, email')
      .bind(email, await hashPassword(body.password), Date.now()).first();
    return json({ ok: true, user: await userView(env, r) }, 200, { 'Set-Cookie': await startSession(env, r.id) });
  }
  if (route === 'login') {
    const email = normEmail(body.email);
    if (await loginBlocked(env, email, ip)) throw fail(429, 'Too many tries. Please wait 15 minutes and try again.');
    const u = await env.DB.prepare('SELECT id, email, pass_hash FROM users WHERE email = ?').bind(email).first();
    if (!u || !(await verifyPassword(String(body.password ?? ''), u.pass_hash))) {
      await env.DB.prepare('INSERT INTO login_fails (email, ip, at) VALUES (?, ?, ?)').bind(email, ip, Date.now()).run();
      await env.DB.prepare('DELETE FROM login_fails WHERE at < ?').bind(Date.now() - LOGIN_WINDOW_MS).run();
      throw fail(401, 'That email and password don\'t match.');
    }
    return json({ ok: true, user: await userView(env, u) }, 200, { 'Set-Cookie': await startSession(env, u.id) });
  }
  if (route === 'logout') {
    const token = sessionToken(request);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  if (route === 'password') {
    const user = await currentUser(request, env);
    if (!user) throw fail(401, 'Please log in.');
    const u = await env.DB.prepare('SELECT pass_hash FROM users WHERE id = ?').bind(user.id).first();
    if (!(await verifyPassword(String(body.current ?? ''), u.pass_hash))) throw fail(401, 'Your current password isn\'t right.');
    checkPassword(body.password);
    await env.DB.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').bind(await hashPassword(body.password), user.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    return json({ ok: true }, 200, { 'Set-Cookie': await startSession(env, user.id) });
  }
  if (route === 'forgot') {
    const email = normEmail(body.email);
    if (!mailReady(env)) return json({ ok: true, emailDisabled: true });
    const u = await env.DB.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
    if (u) {
      const link = await makeResetLink(env, u.id, request);
      await sendMail(env, u.email, 'Reset your FantasyQuest password',
        `Someone (hopefully you) asked to reset the password for your FantasyQuest account.\n\nTo choose a new password, open this link within ${RESET_MINUTES} minutes:\n${link}\n\nIf you didn't ask for this, you can ignore this email: your password hasn't changed.`);
    }
    return json({ ok: true }); // the same answer whether or not the account exists
  }
  if (route === 'reset') {
    checkPassword(body.password);
    const row = await env.DB.prepare('SELECT user_id FROM resets WHERE token_hash = ? AND expires_at > ?').bind(await sha256(String(body.token ?? '')), Date.now()).first();
    if (!row) throw fail(400, 'That reset link has expired or was already used. Ask for a new one.');
    await env.DB.prepare('DELETE FROM resets WHERE user_id = ?').bind(row.user_id).run();
    await env.DB.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').bind(await hashPassword(body.password), row.user_id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
    const u = await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(row.user_id).first();
    return json({ ok: true, user: await userView(env, u) }, 200, { 'Set-Cookie': await startSession(env, row.user_id) });
  }
  throw fail(404, 'Unknown request');
}

const mailReady = (env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);

async function makeResetLink(env, userId, request) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + RESET_MINUTES * 60000).run();
  const base = env.APP_URL || new URL(request.url).origin;
  return `${base.replace(/\/$/, '')}/#reset=${token}`;
}

async function sendMail(env, to, subject, text) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
  });
  if (!r.ok) console.error('Email failed', r.status, await r.text());
}

/** An admin makes a reset link for a player (when email isn't set up, or it didn't arrive). */
async function adminResetLink(request, env) {
  if (request.method !== 'POST') throw fail(404, 'Unknown request');
  const me = await currentUser(request, env);
  if (!(await isAdminAsync(env, me))) throw fail(403, 'Admins only.');
  const email = normEmail((await readJson(request)).email);
  const u = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (!u) throw fail(404, 'No account with that email.');
  return json({ ok: true, link: await makeResetLink(env, u.id, request), minutes: RESET_MINUTES });
}

// ---------------------------------------------------------------------------------------------------------------
// Player statistics (admins only): every account and character, summarised from the saves. Read-only.
// GET /api/admin/stats → { summary, accounts: [...], characters: [...], levels, races, locations }

async function adminStats(request, env) {
  if (request.method !== 'GET') throw fail(404, 'Unknown request');
  const me = await currentUser(request, env);
  if (!(await isAdminAsync(env, me))) throw fail(403, 'Admins only.');
  const chars = (await env.DB.prepare(`SELECT user_id, slot_id, updated_at,
      json_extract(data, '$.player.name') AS name, CAST(json_extract(data, '$.player.stats.level') AS INTEGER) AS level,
      json_extract(data, '$.player.race') AS race, json_extract(data, '$.location') AS location,
      json_array_length(json_extract(data, '$.companions')) AS companions
    FROM saves WHERE slot_id != ?`).bind(INDEX_SLOT).all()).results ?? [];
  const users = (await env.DB.prepare('SELECT id, email, created_at FROM users ORDER BY id').all()).results ?? [];
  const now = Date.now();
  const DAY = 86400000;
  const byUser = new Map(users.map((u) => [u.id, { id: u.id, email: u.email, created: u.created_at, characters: 0, highestLevel: null, highestCharacter: null, lastPlayed: null }]));
  const tally = (m, k) => m.set(k ?? '—', (m.get(k ?? '—') ?? 0) + 1);
  const levels = new Map(); const races = new Map(); const locations = new Map();
  for (const c of chars) {
    const a = byUser.get(c.user_id);
    if (!a) continue;
    a.characters += 1;
    if (a.highestLevel == null || (c.level ?? 0) > a.highestLevel) { a.highestLevel = c.level ?? 0; a.highestCharacter = c.name ?? null; }
    if (a.lastPlayed == null || c.updated_at > a.lastPlayed) a.lastPlayed = c.updated_at;
    tally(levels, c.level ?? 0); tally(races, c.race); tally(locations, c.location);
  }
  const accounts = [...byUser.values()].sort((x, y) => (y.highestLevel ?? -1) - (x.highestLevel ?? -1) || x.id - y.id);
  const within = (t, days) => t != null && now - t <= days * DAY;
  const sorted = (m) => [...m.entries()].map(([key, count]) => ({ key, count })).sort((x, y) => y.count - x.count || String(x.key).localeCompare(String(y.key), undefined, { numeric: true }));
  const lv = chars.map((c) => c.level ?? 0);
  return json({
    ok: true, at: now,
    summary: {
      accounts: users.length, characters: chars.length,
      newAccounts7d: users.filter((u) => within(u.created_at, 7)).length, newAccounts30d: users.filter((u) => within(u.created_at, 30)).length,
      active1d: accounts.filter((a) => within(a.lastPlayed, 1)).length, active7d: accounts.filter((a) => within(a.lastPlayed, 7)).length,
      active30d: accounts.filter((a) => within(a.lastPlayed, 30)).length, neverPlayed: accounts.filter((a) => !a.characters).length,
      highestLevel: lv.length ? Math.max(...lv) : null, averageLevel: lv.length ? Math.round((lv.reduce((x, y) => x + y, 0) / lv.length) * 10) / 10 : null,
    },
    accounts,
    characters: chars.map((c) => ({ account: c.user_id, name: c.name, level: c.level ?? 0, race: c.race, location: c.location, companions: c.companions ?? 0, lastPlayed: c.updated_at })),
    levels: sorted(levels).sort((x, y) => Number(x.key) - Number(y.key)), races: sorted(races), locations: sorted(locations).slice(0, 25),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Saves: the dev server's API, per account

async function saves(request, env, url, user) {
  const parts = url.pathname.split('/').filter(Boolean).slice(2); // [] | ['index'] | ['slot', id]
  if (request.method === 'GET' && parts.length === 0) {
    const rows = (await env.DB.prepare('SELECT slot_id, data, rev FROM saves WHERE user_id = ?').bind(user.id).all()).results ?? [];
    let index = null;
    const slots = {};
    const revs = {};
    for (const r of rows) {
      try { if (r.slot_id === INDEX_SLOT) index = JSON.parse(r.data); else { slots[r.slot_id] = JSON.parse(r.data); revs[r.slot_id] = r.rev ?? 0; } } catch { /* skip damaged */ }
    }
    return json({ ok: true, index, slots, revs });
  }
  // GET /api/saves/rev: each character's save revision (cheap: a resumed tab checks it before play goes on).
  if (request.method === 'GET' && parts[0] === 'rev' && parts.length === 1) {
    const rows = (await env.DB.prepare('SELECT slot_id, rev FROM saves WHERE user_id = ? AND slot_id != ?').bind(user.id, INDEX_SLOT).all()).results ?? [];
    return json({ ok: true, revs: Object.fromEntries(rows.map((r) => [r.slot_id, r.rev ?? 0])) });
  }
  const put = async (slotId, text) => {
    await env.DB.prepare('INSERT INTO saves (user_id, slot_id, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, slot_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .bind(user.id, slotId, text, Date.now()).run();
  };
  if (parts[0] === 'index' && parts.length === 1 && (request.method === 'PUT' || request.method === 'POST')) { // POST: a beacon on page close
    const text = await request.text();
    if (text.length > 256 * 1024) throw fail(413, 'Index too large');
    const index = JSON.parse(text);
    if (!index || !Array.isArray(index.slots) || index.slots.length > MAX_SLOTS) throw fail(400, 'Bad index');
    await put(INDEX_SLOT, text);
    return json({ ok: true });
  }
  if (parts[0] === 'slot' && parts.length === 2 && SLOT_ID.test(parts[1]) && parts[1] !== INDEX_SLOT) {
    const id = parts[1];
    if (request.method === 'GET') { // one character's save, with its revision
      const row = await env.DB.prepare('SELECT data, rev FROM saves WHERE user_id = ? AND slot_id = ?').bind(user.id, id).first();
      if (!row) throw fail(404, 'No such character.');
      return json({ ok: true, data: JSON.parse(row.data), rev: row.rev ?? 0 });
    }
    if (request.method === 'PUT' || request.method === 'POST') {
      const text = await request.text();
      if (text.length > MAX_SAVE_BYTES) throw fail(413, 'Save too large');
      JSON.parse(text);
      const now = Date.now();
      // ?rev=N: the revision this browser last had. A save made on an older copy is refused (409), so a tab left open
      // can't overwrite progress made elsewhere; it has to sync first. (No ?rev: an old client, saved as before.)
      const base = url.searchParams.get('rev');
      const existing = await env.DB.prepare('SELECT rev FROM saves WHERE user_id = ? AND slot_id = ?').bind(user.id, id).first();
      if (!existing) {
        const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM saves WHERE user_id = ? AND slot_id != ? AND slot_id != ?').bind(user.id, INDEX_SLOT, id).first();
        if ((count?.n ?? 0) >= MAX_SLOTS) throw fail(400, 'Too many characters on this account.');
        await env.DB.prepare('INSERT INTO saves (user_id, slot_id, data, updated_at, rev) VALUES (?, ?, ?, ?, 1) ON CONFLICT (user_id, slot_id) DO NOTHING').bind(user.id, id, text, now).run();
        const row = await env.DB.prepare('SELECT rev FROM saves WHERE user_id = ? AND slot_id = ?').bind(user.id, id).first();
        return json({ ok: true, rev: row?.rev ?? 1 });
      }
      if (base == null) { // a page still running the old code (no revisions): only until the new code has saved once
        if ((existing.rev ?? 0) > 0) return json({ ok: false, conflict: true, rev: existing.rev, error: 'Reload the page: this character is newer on the server.' }, 409);
        await env.DB.prepare('UPDATE saves SET data = ?, updated_at = ? WHERE user_id = ? AND slot_id = ? AND rev = 0').bind(text, now, user.id, id).run();
        return json({ ok: true, rev: 0 });
      }
      const r = await env.DB.prepare('UPDATE saves SET data = ?, updated_at = ?, rev = rev + 1 WHERE user_id = ? AND slot_id = ? AND rev = ?').bind(text, now, user.id, id, Number(base)).run();
      if (!(r.meta?.changes > 0)) {
        const cur = await env.DB.prepare('SELECT rev FROM saves WHERE user_id = ? AND slot_id = ?').bind(user.id, id).first();
        return json({ ok: false, conflict: true, rev: cur?.rev ?? 0, error: 'This character was played on another device. Sync first.' }, 409);
      }
      return json({ ok: true, rev: Number(base) + 1 });
    }
    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM saves WHERE user_id = ? AND slot_id = ?').bind(user.id, id).run();
      return json({ ok: true });
    }
  }
  throw fail(404, 'Unknown save request');
}

// ---------------------------------------------------------------------------------------------------------------
// The forum. Everyone logged in reads and posts; admins make categories, close, remove (and restore) topics and posts.
//
//   GET  /api/forum                      -> { categories: [{ id, name, description, adminTopics, topics, posts, lastPostAt }], admin }
//   GET  /api/forum/category/:id?page=N  -> { category, topics: [{ id, title, author, createdAt, lastPostAt, replies, closed, removed? }], page, pages }
//   GET  /api/forum/topic/:id?page=N     -> { topic, category, posts: [{ id, body, createdAt, author, removed? }], page, pages }
//   POST /api/forum/topic  { category, title, body }   -> { ok, topic }
//   POST /api/forum/reply  { topic, body }             -> { ok, post, page }
//   POST /api/forum/admin  { action, … }  (admins only): createCategory { name, description, adminTopics },
//        deleteCategory { category } (only once it shows no topics), closeTopic { topic, closed }, removeTopic { topic, removed },
//        removePost { post, removed }
// An author is { name, level, title, admin, mine }: their highest-level PC (main character or recruited PC, any save)
// and the title that party wears, as they were when they posted. Never the account's email.

const FORUM_TOPICS_PAGE = 30;
const FORUM_POSTS_PAGE = 40;
const FORUM_TITLE_MAX = 120;
const FORUM_BODY_MAX = 6000;
const FORUM_GAP_MS = 15 * 1000;  // at most one post every 15 seconds…
const FORUM_HOUR_MAX = 30;       // …and 30 an hour, per account

/** The account's highest-level PC and the title its party wears: { name, level, title }. */
async function forumIdentity(env, userId) {
  const pc = await env.DB.prepare(`SELECT name, level, slot_id FROM (
      SELECT json_extract(data, '$.player.name') AS name, CAST(json_extract(data, '$.player.stats.level') AS INTEGER) AS level, slot_id, updated_at
        FROM saves WHERE user_id = ?1 AND slot_id != ?2
      UNION ALL
      SELECT json_extract(c.value, '$.name'), CAST(json_extract(c.value, '$.stats.level') AS INTEGER), s.slot_id, s.updated_at
        FROM saves s, json_each(s.data, '$.companions') c
        WHERE s.user_id = ?1 AND s.slot_id != ?2 AND json_type(c.value) = 'object'
          AND COALESCE(json_extract(c.value, '$.npc'), 0) = 0 AND COALESCE(json_extract(c.value, '$.isPet'), 0) = 0
    ) WHERE name IS NOT NULL ORDER BY level DESC, updated_at DESC LIMIT 1`).bind(userId, INDEX_SLOT).first();
  // The title: the one that PC's party wears, else the one worn in the most recently played save. Only if earned there.
  const rows = (await env.DB.prepare(`SELECT slot_id, json_extract(data, '$.title') AS t, json_extract(data, '$.achievements') AS a,
      json_extract(data, '$.champions') AS c FROM saves WHERE user_id = ? AND slot_id != ? AND json_extract(data, '$.title') IS NOT NULL
      ORDER BY updated_at DESC`).bind(userId, INDEX_SLOT).all()).results ?? [];
  const earned = (r) => {
    const def = TITLE_IDS[r.t];
    if (!def) return null;
    let got = {};
    try { got = JSON.parse((def.achievement ? r.a : r.c) || '{}') ?? {}; } catch { return null; }
    return got[def.achievement ?? def.faction] ? def.title : null;
  };
  const mineFirst = [...rows.filter((r) => r.slot_id === pc?.slot_id), ...rows.filter((r) => r.slot_id !== pc?.slot_id)];
  let title = null;
  for (const r of mineFirst) { title = earned(r); if (title) break; }
  return { name: pc?.name ? String(pc.name).slice(0, 40) : null, level: pc ? Math.max(0, Number(pc.level ?? 0)) : null, title };
}

const forumText = (v, max, what) => {
  const t = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!t) throw fail(400, `Please write ${what}.`);
  if (t.length > max) throw fail(400, `That ${what.replace(/^an? /, '')} is too long (at most ${max} characters).`);
  return t;
};
const author = (r, userId) => ({ name: r.author_name ?? null, level: r.author_level ?? null, title: r.author_title ?? null, admin: Boolean(r.author_admin), mine: r.user_id === userId });
const pageOf = (url) => Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));

async function forumThrottle(env, userId) {
  const now = Date.now();
  const r = await env.DB.prepare('SELECT MAX(created_at) AS last, SUM(created_at > ?) AS hour FROM forum_posts WHERE user_id = ?').bind(now - 3600000, userId).first();
  if (r?.last && now - r.last < FORUM_GAP_MS) throw fail(429, 'Slow down a little: wait a few seconds between posts.');
  if ((r?.hour ?? 0) >= FORUM_HOUR_MAX) throw fail(429, 'That\'s a lot of posts for one hour. Please wait a while.');
}

// Patch notes: each release in server/patch_notes.json is posted once in Game Updates by the built-in Claude account
// (migration 0004: it can't log in). Checked on forum requests, so new notes appear the first time anyone opens the
// forum once they're due. forum_releases remembers what has been posted. A release with a "date" ("2026-12-29", a
// day in Central time) is that day's summary: it's filled in through the day and posted once the day is over. Editing a
// posted release's text updates its post (syncPostedReleases, once per Worker instance).
const CENTRAL_OFFSET_H = 6; // Central Standard Time (UTC−6); during daylight time a day's notes post an hour late
const releaseDue = (r, now) => !r.date || now >= Date.parse(`${r.date}T00:00:00Z`) + (24 + CENTRAL_OFFSET_H) * 3600e3;
const PATCH_AUTHOR = 'claude@fantasyquest.invalid';
let releasesPosted = 0; // the newest release this Worker instance knows is posted
let releasesSynced = false; // this Worker instance has brought posted notes up to date with patch_notes.json
async function syncPostedReleases(env, due) {
  // Notes edited after posting (spoilers trimmed, a mistake fixed): update the posted topic's title and first post.
  const rows = ((await env.DB.prepare('SELECT num, topic_id FROM forum_releases').all()).results ?? []);
  const byNum = new Map(due.map((r) => [r.release, r]));
  for (const row of rows) {
    const r = byNum.get(row.num);
    if (!r) continue;
    const title = `Release ${r.release}: ${r.title}`.slice(0, FORUM_TITLE_MAX);
    const body = String(r.body).slice(0, FORUM_BODY_MAX);
    await env.DB.prepare('UPDATE forum_topics SET title = ? WHERE id = ? AND title != ?').bind(title, row.topic_id, title).run();
    await env.DB.prepare('UPDATE forum_posts SET body = ? WHERE id = (SELECT MIN(id) FROM forum_posts WHERE topic_id = ?) AND body != ?').bind(body, row.topic_id, body).run();
  }
  releasesSynced = true;
}
async function publishReleases(env) {
  const due = PATCH_NOTES.filter((r) => releaseDue(r, Date.now()));
  const newest = Math.max(0, ...due.map((r) => Number(r.release) || 0));
  if (!releasesSynced) await syncPostedReleases(env, due).catch(() => {});
  if (releasesPosted >= newest) return;
  const done = new Set(((await env.DB.prepare('SELECT num FROM forum_releases').all()).results ?? []).map((r) => r.num));
  const cat = await env.DB.prepare("SELECT id FROM forum_categories WHERE name = 'Game Updates' ORDER BY id LIMIT 1").first();
  const author = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(PATCH_AUTHOR).first();
  if (!cat || !author) return;
  for (const r of [...due].sort((a, b) => a.release - b.release)) {
    if (done.has(r.release)) continue;
    const now = Date.now();
    const title = `Release ${r.release}: ${r.title}`.slice(0, FORUM_TITLE_MAX);
    const t = await env.DB.prepare('INSERT INTO forum_topics (category_id, user_id, title, created_at, last_post_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(cat.id, author.id, title, now, now).first();
    // Another request may have posted it meanwhile: the release number is the key, so only one stays.
    const claimed = await env.DB.prepare('INSERT OR IGNORE INTO forum_releases (num, topic_id, posted_at) VALUES (?, ?, ?)').bind(r.release, t.id, now).run();
    if (!(claimed.meta?.changes > 0)) { await env.DB.prepare('DELETE FROM forum_topics WHERE id = ?').bind(t.id).run(); continue; }
    await env.DB.prepare('INSERT INTO forum_posts (topic_id, user_id, body, created_at, author_name, author_level, author_title, author_admin) VALUES (?, ?, ?, ?, ?, NULL, ?, 1)')
      .bind(t.id, author.id, String(r.body).slice(0, FORUM_BODY_MAX), now, 'Claude', 'Developer').run();
  }
  releasesPosted = newest;
}

async function forum(request, env, url, user) {
  await publishReleases(env);
  const parts = url.pathname.split('/').filter(Boolean).slice(2); // [] | ['category', id] | ['topic', id] | ['topic'] | ['reply'] | ['admin']
  const admin = await isAdminAsync(env, user);
  const seeRemoved = admin ? 1 : 0;
  if (request.method === 'GET' && parts.length === 0) {
    const rows = (await env.DB.prepare(`SELECT c.id, c.name, c.description, c.admin_topics,
        (SELECT COUNT(*) FROM forum_topics t WHERE t.category_id = c.id AND t.removed = 0) AS topics,
        (SELECT COALESCE(SUM(t.replies + 1), 0) FROM forum_topics t WHERE t.category_id = c.id AND t.removed = 0) AS posts,
        (SELECT MAX(t.last_post_at) FROM forum_topics t WHERE t.category_id = c.id AND t.removed = 0) AS last
      FROM forum_categories c ORDER BY c.sort, c.id`).all()).results ?? [];
    return json({ ok: true, admin, categories: rows.map((c) => ({ id: c.id, name: c.name, description: c.description, adminTopics: Boolean(c.admin_topics), topics: c.topics, posts: c.posts, lastPostAt: c.last })) });
  }
  if (request.method === 'GET' && parts[0] === 'category' && parts.length === 2) {
    const cat = await env.DB.prepare('SELECT id, name, description, admin_topics FROM forum_categories WHERE id = ?').bind(Number(parts[1])).first();
    if (!cat) throw fail(404, 'No such category.');
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM forum_topics WHERE category_id = ? AND (removed = 0 OR ? = 1)').bind(cat.id, seeRemoved).first())?.n ?? 0;
    const pages = Math.max(1, Math.ceil(n / FORUM_TOPICS_PAGE));
    const page = Math.min(pageOf(url), pages);
    const rows = (await env.DB.prepare(`SELECT t.id, t.title, t.user_id, t.created_at, t.last_post_at, t.replies, t.closed, t.removed,
        p.author_name, p.author_level, p.author_title, p.author_admin
      FROM forum_topics t LEFT JOIN forum_posts p ON p.id = (SELECT MIN(id) FROM forum_posts WHERE topic_id = t.id)
      WHERE t.category_id = ? AND (t.removed = 0 OR ? = 1) ORDER BY t.last_post_at DESC LIMIT ? OFFSET ?`)
      .bind(cat.id, seeRemoved, FORUM_TOPICS_PAGE, (page - 1) * FORUM_TOPICS_PAGE).all()).results ?? [];
    return json({ ok: true, admin, page, pages,
      category: { id: cat.id, name: cat.name, description: cat.description, adminTopics: Boolean(cat.admin_topics) },
      topics: rows.map((t) => ({ id: t.id, title: t.title, author: author(t, user.id), createdAt: t.created_at, lastPostAt: t.last_post_at, replies: t.replies, closed: Boolean(t.closed), ...(t.removed ? { removed: true } : {}) })) });
  }
  if (request.method === 'GET' && parts[0] === 'topic' && parts.length === 2) {
    const t = await env.DB.prepare('SELECT t.*, c.name AS cat_name FROM forum_topics t JOIN forum_categories c ON c.id = t.category_id WHERE t.id = ?').bind(Number(parts[1])).first();
    if (!t || (t.removed && !admin)) throw fail(404, 'That topic is gone.');
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM forum_posts WHERE topic_id = ?').bind(t.id).first())?.n ?? 0;
    const pages = Math.max(1, Math.ceil(n / FORUM_POSTS_PAGE));
    const page = url.searchParams.get('page') === 'last' ? pages : Math.min(pageOf(url), pages);
    const rows = (await env.DB.prepare('SELECT * FROM forum_posts WHERE topic_id = ? ORDER BY id LIMIT ? OFFSET ?').bind(t.id, FORUM_POSTS_PAGE, (page - 1) * FORUM_POSTS_PAGE).all()).results ?? [];
    return json({ ok: true, admin, page, pages,
      category: { id: t.category_id, name: t.cat_name },
      topic: { id: t.id, title: t.title, closed: Boolean(t.closed), replies: t.replies, createdAt: t.created_at, ...(t.removed ? { removed: true } : {}) },
      // A removed post shows as removed to players (so a thread still reads in order); admins see what it said.
      posts: rows.map((p) => ({ id: p.id, createdAt: p.created_at, author: author(p, user.id), body: p.removed && !admin ? '' : p.body, ...(p.removed ? { removed: true } : {}) })) });
  }
  if (request.method !== 'POST') throw fail(404, 'Unknown forum request');
  const body = await readJson(request, 32 * 1024);
  const now = Date.now();
  if (parts[0] === 'topic' && parts.length === 1) {
    const cat = await env.DB.prepare('SELECT id, admin_topics FROM forum_categories WHERE id = ?').bind(Number(body.category)).first();
    if (!cat) throw fail(404, 'No such category.');
    if (cat.admin_topics && !admin) throw fail(403, 'Only the game\'s admins start topics here. You can reply to theirs.');
    const title = forumText(body.title, FORUM_TITLE_MAX, 'a title').replace(/\s+/g, ' ');
    const text = forumText(body.body, FORUM_BODY_MAX, 'a message');
    await forumThrottle(env, user.id);
    const me = await forumIdentity(env, user.id);
    const t = await env.DB.prepare('INSERT INTO forum_topics (category_id, user_id, title, created_at, last_post_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(cat.id, user.id, title, now, now).first();
    await env.DB.prepare('INSERT INTO forum_posts (topic_id, user_id, body, created_at, author_name, author_level, author_title, author_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(t.id, user.id, text, now, me.name, me.level, me.title, admin ? 1 : 0).run();
    return json({ ok: true, topic: t.id });
  }
  if (parts[0] === 'reply' && parts.length === 1) {
    const t = await env.DB.prepare('SELECT id, closed, removed FROM forum_topics WHERE id = ?').bind(Number(body.topic)).first();
    if (!t || (t.removed && !admin)) throw fail(404, 'That topic is gone.');
    if (t.closed && !admin) throw fail(403, 'This topic is closed.');
    const text = forumText(body.body, FORUM_BODY_MAX, 'a message');
    await forumThrottle(env, user.id);
    const me = await forumIdentity(env, user.id);
    const p = await env.DB.prepare('INSERT INTO forum_posts (topic_id, user_id, body, created_at, author_name, author_level, author_title, author_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(t.id, user.id, text, now, me.name, me.level, me.title, admin ? 1 : 0).first();
    await env.DB.prepare('UPDATE forum_topics SET replies = replies + 1, last_post_at = ? WHERE id = ?').bind(now, t.id).run();
    return json({ ok: true, post: p.id });
  }
  if (parts[0] === 'admin' && parts.length === 1) {
    if (!admin) throw fail(403, 'Admins only.');
    switch (body.action) {
      case 'createCategory': {
        const name = forumText(body.name, 60, 'a name').replace(/\s+/g, ' ');
        const description = String(body.description ?? '').trim().slice(0, 200);
        const sort = ((await env.DB.prepare('SELECT MAX(sort) AS m FROM forum_categories').first())?.m ?? 0) + 1;
        const c = await env.DB.prepare('INSERT INTO forum_categories (name, description, sort, admin_topics, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
          .bind(name, description, sort, body.adminTopics ? 1 : 0, now).first();
        return json({ ok: true, category: c.id });
      }
      case 'deleteCategory': {
        // Only once nothing shows in it: its removed topics (and their posts) go with it.
        const id = Number(body.category);
        const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM forum_topics WHERE category_id = ? AND removed = 0').bind(id).first())?.n ?? 0;
        if (n) throw fail(400, 'Only an empty category can be deleted: remove its topics first.');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM forum_posts WHERE topic_id IN (SELECT id FROM forum_topics WHERE category_id = ?)').bind(id),
          env.DB.prepare('DELETE FROM forum_topics WHERE category_id = ?').bind(id),
          env.DB.prepare('DELETE FROM forum_categories WHERE id = ?').bind(id)]);
        return json({ ok: true });
      }
      case 'closeTopic':
        await env.DB.prepare('UPDATE forum_topics SET closed = ? WHERE id = ?').bind(body.closed === false ? 0 : 1, Number(body.topic)).run();
        return json({ ok: true });
      case 'removeTopic':
        await env.DB.prepare('UPDATE forum_topics SET removed = ? WHERE id = ?').bind(body.removed === false ? 0 : 1, Number(body.topic)).run();
        return json({ ok: true });
      case 'removePost':
        await env.DB.prepare('UPDATE forum_posts SET removed = ? WHERE id = ?').bind(body.removed === false ? 0 : 1, Number(body.post)).run();
        return json({ ok: true });
      default: throw fail(400, 'Unknown forum action');
    }
  }
  throw fail(404, 'Unknown forum request');
}

// ---------------------------------------------------------------------------------------------------------------
// Leaderboards: every account's characters (one entry per saved character) on a room leaderboard's record.
//
//   GET /api/leaderboard/:record -> { ok, top: [{ name, title, value, mine, slot? }], values: [all values, best first],
//                                     mine: [{ slot, value }], at }
// top is the best 10; values lets the game place the player's own character anywhere on the board; mine is this
// account's characters (so the game can swap its stored value for the live one). Names are each save's main character,
// titles the one its party wears (only if earned there). The list is worked out from the saves at most every 5 minutes
// per server instance; the game asks again every few minutes.

const BOARD_TTL = 5 * 60 * 1000;
const BOARD_ID = /^[a-z0-9_]{1,40}$/;
const boardCache = new Map(); // record -> { at, list: [{ user, slot, name, title, value }] }

function wornTitle(r) {
  const def = TITLE_IDS[r.t];
  if (!def) return null;
  let got = {};
  try { got = JSON.parse((def.achievement ? r.a : r.c) || '{}') ?? {}; } catch { return null; }
  return got[def.achievement ?? def.faction] ? def.title : null;
}

async function boardList(env, record) {
  const hit = boardCache.get(record);
  if (hit && Date.now() - hit.at < BOARD_TTL) return hit;
  const path = `$.records.${record}`;
  const rows = (await env.DB.prepare(`SELECT user_id, slot_id, json_extract(data, '$.player.name') AS n, CAST(json_extract(data, ?) AS REAL) AS v,
      json_extract(data, '$.title') AS t, json_extract(data, '$.achievements') AS a, json_extract(data, '$.champions') AS c
    FROM saves WHERE slot_id != ? AND CAST(json_extract(data, ?) AS REAL) > 0 ORDER BY v DESC, updated_at ASC LIMIT 5000`).bind(path, INDEX_SLOT, path).all()).results ?? [];
  const entry = { at: Date.now(), list: rows.map((r) => ({ user: r.user_id, slot: r.slot_id, name: String(r.n ?? 'Adventurer').slice(0, 40), title: wornTitle(r), value: Number(r.v) })) };
  boardCache.set(record, entry);
  return entry;
}

async function leaderboard(env, url, user) {
  const record = url.pathname.split('/')[3] ?? '';
  if (!BOARD_ID.test(record)) throw fail(400, 'Unknown leaderboard');
  const { at, list } = await boardList(env, record);
  return json({ ok: true, at,
    top: list.slice(0, 10).map((e) => ({ name: e.name, title: e.title, value: e.value, mine: e.user === user.id, ...(e.user === user.id ? { slot: e.slot } : {}) })),
    values: list.map((e) => e.value),
    mine: list.filter((e) => e.user === user.id).map((e) => ({ slot: e.slot, value: e.value })) });
}

// ---------------------------------------------------------------------------------------------------------------
// The Auction House: one Durable Object, so every change happens one at a time, on the server's clock.

export class AuctionHouse {
  constructor(state) { this.state = state; }

  async book() { return (await this.state.storage.get('book')) ?? { listings: {}, mail: {} }; }

  /** A character id belongs to the account that first used it; anyone else is refused. */
  async owns(pid, userId) {
    if (!pid) return false;
    const key = `pid:${pid}`;
    const owner = await this.state.storage.get(key);
    if (owner == null) { await this.state.storage.put(key, userId); return true; }
    return owner === userId;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const userId = String(request.headers.get('X-User') ?? '');
    const route = url.pathname.split('/').filter(Boolean)[2] ?? '';
    const now = Date.now();
    const book = await this.book();
    settleListings(book, now);
    if (request.method === 'GET') {
      if (url.searchParams.get('ping')) return json({ ok: true });
      const pid = String(url.searchParams.get('pid') ?? '');
      const mine = pid && (await this.owns(pid, userId));
      await this.state.storage.put('book', book);
      return json({ ok: true, now, listings: Object.values(book.listings).sort((a, b) => a.postedAt - b.postedAt), mail: mine ? mailFor(book, pid) : [] });
    }
    const body = JSON.parse((await request.text()) || '{}');
    const pid = route === 'post' ? body.seller?.pid : route === 'bid' ? body.bidder?.pid : body.pid;
    if (!(await this.owns(String(pid ?? ''), userId))) return json({ ok: false, error: 'That character belongs to another account.' }, 403);
    let r;
    if (route === 'post') r = postListing(book, body, now);
    else if (route === 'bid') r = placeBid(book, String(body.id), body.bidder, body.amount, body.have, now);
    else if (route === 'cancel') r = cancelListing(book, String(body.id), String(body.pid), now);
    else if (route === 'take') r = { mail: takeMail(book, String(body.pid), String(body.mailId)) };
    else return json({ ok: false, error: 'Unknown auction request' }, 404);
    await this.state.storage.put('book', book);
    return json(r.error ? { ok: false, error: r.error } : { ok: true, ...r });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The in-game editor on the live site: each save becomes a commit to the GitHub repository (GITHUB_REPO, GITHUB_BRANCH,
// secret GITHUB_TOKEN with Contents: read and write on that one repository). The push redeploys the site, so the
// repository stays the one source of truth.

const ENTRY_ID = /^[a-z0-9_]+$/;
const KIND = /^[A-Za-z0-9_-]+$/;
const FILE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.json$/;
const CONFIG_KEYS = ['startLocation', 'respawnLocation', 'gearModifiers'];
const strip = (entry) => Object.fromEntries(Object.entries(entry ?? {}).filter(([k]) => !k.startsWith('_')));
const toJson = (data) => JSON.stringify(data, null, 2) + '\n';

async function github(env, path, init = {}) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) throw fail(503, 'Saving edits on the live site needs the GITHUB_TOKEN secret (see the README).');
  const r = await fetch(`${env.GITHUB_API || 'https://api.github.com'}/repos/${env.GITHUB_REPO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'fantasyquest-playtest', 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers ?? {}) },
  });
  return r;
}
const branchOf = (env) => env.GITHUB_BRANCH || 'main';

async function readRepoFile(env, path) {
  const r = await github(env, `/contents/${path}?ref=${encodeURIComponent(branchOf(env))}`, { headers: { Accept: 'application/vnd.github.raw' } });
  if (r.status === 404) return null;
  if (!r.ok) throw fail(502, `GitHub: couldn't read ${path} (${r.status})`);
  return r.text();
}

/** One commit with every change: [{ path, text | null (delete) }]. Retries once if someone else pushed meanwhile. */
async function commitChanges(env, message, build) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ref = await github(env, `/git/ref/heads/${branchOf(env)}`);
    if (!ref.ok) throw fail(502, `GitHub: couldn't read the branch (${ref.status})`);
    const head = (await ref.json()).object.sha;
    const changes = await build(); // read files fresh on every attempt
    if (!changes.length) return [];
    const base = await (await github(env, `/git/commits/${head}`)).json();
    const tree = await github(env, '/git/trees', { method: 'POST', body: JSON.stringify({
      base_tree: base.tree.sha,
      tree: changes.map((c) => (c.text == null ? { path: c.path, mode: '100644', type: 'blob', sha: null } : { path: c.path, mode: '100644', type: 'blob', content: c.text })),
    }) });
    if (!tree.ok) throw fail(502, `GitHub: couldn't build the commit (${tree.status})`);
    const commit = await github(env, '/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: (await tree.json()).sha, parents: [head] }) });
    if (!commit.ok) throw fail(502, `GitHub: couldn't commit (${commit.status})`);
    const move = await github(env, `/git/refs/heads/${branchOf(env)}`, { method: 'PATCH', body: JSON.stringify({ sha: (await commit.json()).sha }) });
    if (move.ok) return changes.map((c) => c.path);
    if (move.status !== 422 || attempt) throw fail(502, `GitHub: couldn't update the branch (${move.status})`);
  }
  return [];
}

async function adminContent(request, env) {
  if (request.method !== 'POST') throw fail(404, 'Unknown request');
  const me = await currentUser(request, env);
  if (!(await isAdminAsync(env, me))) throw fail(403, 'Admins only.');
  const body = await readJson(request, 512 * 1024);
  const checkKind = (k) => { if (!KIND.test(k ?? '')) throw fail(400, `Bad content kind "${k}"`); };
  const pathOf = (kind, file) => {
    const f = String(file ?? '');
    if (!FILE.test(f) || f.includes('..')) throw fail(400, `Bad file name "${f}"`);
    return `content/${kind}/${f}`;
  };

  // Apply edits to files read from the repository: files = Map(path -> data | null)
  const applySave = async (files, { kind, entry, file }) => {
    checkKind(kind);
    if (!entry || !ENTRY_ID.test(entry.id ?? '')) throw fail(400, 'Entry needs a valid "id"');
    const path = pathOf(kind, file || `${entry.id}.json`);
    if (!files.has(path)) { const t = await readRepoFile(env, path); files.set(path, t == null ? undefined : JSON.parse(t)); }
    const data = files.get(path);
    const clean = strip(entry);
    if (data === undefined) files.set(path, clean);
    else {
      const list = Array.isArray(data) ? data : [data];
      const i = list.findIndex((e) => e?.id === entry.id);
      const next = i >= 0 ? list.map((e, k) => (k === i ? clean : e)) : [...list, clean];
      files.set(path, Array.isArray(data) || next.length > 1 ? next : next[0]);
    }
  };
  const applyDelete = async (files, { kind, id, file }) => {
    checkKind(kind);
    const path = pathOf(kind, file);
    if (!files.has(path)) { const t = await readRepoFile(env, path); files.set(path, t == null ? undefined : JSON.parse(t)); }
    const data = files.get(path);
    if (data === undefined) throw fail(404, `No ${kind} file ${file}`);
    const list = Array.isArray(data) ? data : [data];
    const left = list.filter((e) => e?.id !== id);
    if (left.length === list.length) throw fail(404, `No ${kind} entry "${id}" in ${file}`);
    files.set(path, left.length ? left : null);
  };
  const applyConfig = async (files, { changes = {} }) => {
    const path = 'content/game.json';
    const data = JSON.parse((await readRepoFile(env, path)) ?? '{}');
    for (const [k, v] of Object.entries(changes)) {
      if (!CONFIG_KEYS.includes(k)) throw fail(400, `Unknown setting "${k}"`);
      if (k === 'gearModifiers') {
        const okv = v === null || (v && typeof v === 'object' && !Array.isArray(v)
          && Object.entries(v).every(([kk, n]) => ['chance', 'secondChance', 'shopChance'].includes(kk) && typeof n === 'number' && n >= 0 && n <= 1));
        if (!okv) throw fail(400, 'Bad value for "gearModifiers"');
      } else if (v !== null && !ENTRY_ID.test(String(v))) throw fail(400, `Bad value for "${k}"`);
      if (v === null) delete data[k]; else data[k] = v;
    }
    files.set(path, data);
  };

  const action = body.action;
  const label = action === 'save' ? `${body.kind} "${body.entry?.id}"` : action === 'delete' ? `delete ${body.kind} "${body.id}"`
    : action === 'save-many' ? `${(body.items ?? []).length} entries` : 'game settings';
  const changed = await commitChanges(env, `Admin edit on the playtest server: ${label}`, async () => {
    const files = new Map();
    if (action === 'save') await applySave(files, body);
    else if (action === 'save-many') { if (!Array.isArray(body.items) || body.items.length > 200) throw fail(400, 'Bad items'); for (const it of body.items) await applySave(files, it); }
    else if (action === 'delete') await applyDelete(files, body);
    else if (action === 'save-config') await applyConfig(files, body);
    else throw fail(400, 'Unknown admin action');
    return [...files].map(([path, data]) => ({ path, text: data === null ? null : toJson(data) }));
  });
  return json({ ok: true, files: changed.map((p) => p.replace(/^content\//, '')) });
}
