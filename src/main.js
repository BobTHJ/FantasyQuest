import './style.css';
import { loadContent } from './engine/loadContent.js';
import { validate } from './engine/validate.js';
import { checkSync, flushAll, initSaves, loadSave, resync, saveMode, watchConflicts, watchSaves } from './engine/state.js';
import { askImport, checkAccount, showAuthScreen, showResetScreen } from './ui/account.js';
import { createGame } from './engine/game.js';
import { mountUI } from './ui/render.js';
import { installTipPlacement } from './ui/tipPlacement.js';
import { createAdminSession } from './admin/session.js';

// Saves live on the game server when there is one (see engine/saves.js); a warning shows if sending fails.
watchSaves((status) => { document.body.dataset.save = status; });
start();

async function start() {
let render = () => {};
// On the public playtest server (server/worker.js) players log in first; their characters live in their account.
const root = document.getElementById('app');
let account = await checkAccount();
const resetToken = (location.hash.match(/^#reset=([a-f0-9]{64})$/) ?? [])[1];
if (account.mode !== 'none' && resetToken) account = { ...account, mode: 'in', user: await showResetScreen(root, resetToken, { title: document.title }) };
if (account.mode === 'out') account = { ...account, mode: 'in', user: await showAuthScreen(root, { title: document.title, mail: account.mail }) };
await initSaves(account.mode === 'in' ? { sendDelay: 15000, askImport } : {});
const admin = createAdminSession(account.mode === 'in' ? account.user : null);
const { db, errors: loadErrors } = loadContent(admin.overrides());
const { errors, warnings } = validate(db);
const problems = { errors: [...loadErrors, ...errors], warnings };
for (const e of problems.errors) console.error('[content]', e);
for (const w of problems.warnings) console.warn('[content]', w);

document.title = db.config.title ?? 'Text RPG';

// After an admin save the page reloads; this says where to return and what to announce.
const pending = admin.takePending();

const saved = loadSave();
const game = createGame(db, saved ?? { log: [] }, { onChange: () => render() });
render = mountUI(root, game, {
  account: account.mode === 'in' ? { ...account.user, flush: () => flushAll(false) } : null,
  problems,
  admin,
  initialView: pending?.view,
  flash: pending?.message,
});

if (saved) {
  game.repairState();
  render();
} else {
  game.newGame({ create: true }); // character creation first
}

// Several devices, one account: a tab left open must catch up before play goes on (see engine/saves.js).
if (saveMode() === 'server') keepInSync(game);

// Leaderboards across every account (server/worker.js "Leaderboards"): asked for now and every 5 minutes while the
// page is open; a failed request leaves the board as it was.
if (account.mode === 'in') {
  const refreshBoards = () => Promise.all(game.leaderboardRecords().map(async (record) => {
    try {
      const r = await fetch(`/api/leaderboard/${encodeURIComponent(record)}`, { credentials: 'same-origin', cache: 'no-store' });
      const data = r.ok ? await r.json() : null;
      if (data?.ok) game.setOnlineBoard(record, data);
    } catch { /* offline: keep what we had */ }
  }));
  refreshBoards();
  setInterval(() => { if (document.visibilityState === 'visible') refreshBoards(); }, 5 * 60 * 1000);
}

// Expose for poking around in the browser console while developing,
// e.g. game.startEncounter('forest_wolf') or game.state
window.game = game;
}

// ---- Keeping a tab in step with other devices ----
// Whenever the tab comes back (shown again, focused, woken) the game is covered by a "Syncing…" screen until the server
// confirms this copy of the character is the latest. If another device has saved since, the fresh save is loaded
// first. The server also refuses a save made on an old copy; that too triggers a sync instead of overwriting.
function keepInSync(game) {
  let busy = null;
  let lastCheck = Date.now();
  let hiddenAt = null;
  const cover = document.createElement('div');
  cover.className = 'sync-cover';
  cover.innerHTML = '<div class="sync-box">🔄 Syncing your game…</div>';
  const notice = (text) => {
    const n = document.createElement('div');
    n.className = 'sync-toast';
    n.textContent = text;
    document.body.append(n);
    setTimeout(() => n.remove(), 6000);
  };
  async function sync({ block = true, force = false } = {}) {
    if (busy) return busy;
    busy = (async () => {
      if (block) document.body.append(cover);
      try {
        const stale = force || (await checkSync());
        lastCheck = Date.now();
        if (!stale) return false;
        if (await resync()) {
          const fresh = loadSave();
          if (fresh) {
            const msg = '🔄 This character was played on another device, so the game has caught up with that save.';
            game.replaceState(fresh, msg);
            notice(msg);
          }
        }
        return true;
      } finally {
        cover.remove();
        busy = null;
      }
    })();
    return busy;
  }
  watchConflicts(() => sync({ force: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt != null) { hiddenAt = null; sync(); }
  });
  window.addEventListener('focus', () => { if (Date.now() - lastCheck > 5000) sync(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) sync(); }); // back from the browser's page cache
  // A window left visible but unused (another window on top, a second screen): check every half minute, quietly.
  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 30000) sync({ block: false }); }, 10000);
  // The first touch after a quiet spell waits for a check, so a stale tab never takes an action.
  let replaying = false;
  const gate = (e) => {
    if (replaying) return;
    if (busy) { e.preventDefault(); e.stopPropagation(); return; } // mid-sync: nothing gets through
    if (Date.now() - lastCheck < 30000 || e.target.closest?.('.sync-cover')) return;
    e.preventDefault(); e.stopPropagation(); // hold the click until the check is done
    const target = e.target;
    sync().then((stale) => { // nothing changed elsewhere: the click goes ahead; else it was meant for an old screen
      if (stale || !target?.isConnected) return;
      replaying = true;
      try { target.click(); } finally { replaying = false; }
    });
  };
  document.addEventListener('click', gate, true);
}
installTipPlacement();
