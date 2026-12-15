import './style.css';
import { loadContent } from './engine/loadContent.js';
import { validate } from './engine/validate.js';
import { flushAll, initSaves, loadSave, watchSaves } from './engine/state.js';
import { askImport, checkAccount, showAuthScreen, showResetScreen } from './ui/account.js';
import { createGame } from './engine/game.js';
import { mountUI } from './ui/render.js';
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

// Expose for poking around in the browser console while developing,
// e.g. game.startEncounter('forest_wolf') or game.state
window.game = game;
}
