// ============================================================================
//  PLAYER ACCOUNTS — the log-in screens and account menu for the public playtest server (server/worker.js).
// ============================================================================
//
// checkAccount() asks the server who is logged in. With no account server (npm run dev, the published preview,
// tests) it answers { mode: 'none' } and the game starts as before, saving to the dev server or this browser.
// On the playtest server a visitor who isn't logged in gets the log-in screen first; once logged in, the page
// reloads and the game loads that account's characters from any device.

const call = async (path, body) => {
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await r.json(); } catch { /* not the account server */ }
  return { status: r.status, data };
};

/** { mode: 'none' } (no account server) | { mode: 'out', mail } | { mode: 'in', user: { email, admin }, mail }. */
export async function checkAccount() {
  if (typeof fetch === 'undefined') return { mode: 'none' };
  try {
    const { status, data } = await call('/api/auth/me');
    if (data?.ok && data.user) return { mode: 'in', user: data.user, mail: Boolean(data.mail) };
    if (status === 401 && data?.auth) return { mode: 'out', mail: Boolean(data.mail) };
  } catch { /* offline, or no server */ }
  return { mode: 'none' };
}

// ---- Small DOM helper (this screen runs before the game's UI exists) ----
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return node;
}

/** The log-in / create-account / forgot-password screen. Resolves when logged in. */
export function showAuthScreen(root, { title = 'FantasyQuest', mail = false } = {}) {
  return new Promise((resolve) => {
    let tab = 'login';
    const draw = (message = null, tone = 'error') => {
      const email = h('input', { type: 'email', id: 'acct-email', autocomplete: 'email', required: true, placeholder: 'you@example.com' });
      const pass = h('input', { type: 'password', id: 'acct-pass', autocomplete: tab === 'register' ? 'new-password' : 'current-password', required: true, minlength: '8' });
      const pass2 = tab === 'register' && h('input', { type: 'password', id: 'acct-pass2', autocomplete: 'new-password', required: true, minlength: '8' });
      const busy = (on) => { for (const b of form.querySelectorAll('button')) b.disabled = on; };
      const submit = async (e) => {
        e.preventDefault();
        if (tab === 'forgot') {
          busy(true);
          const { data } = await call('/api/auth/forgot', { email: email.value });
          busy(false);
          if (data?.emailDisabled) return draw('Password-reset email isn\'t set up on this playtest yet. Please ask the game\'s admin for a reset link.', 'info');
          return draw(data?.ok ? 'If that email has an account, a reset link is on its way. It works for an hour.' : (data?.error ?? 'Something went wrong. Try again.'), data?.ok ? 'info' : 'error');
        }
        if (tab === 'register' && pass.value !== pass2.value) return draw('The two passwords don\'t match.');
        busy(true);
        const { data } = await call(`/api/auth/${tab === 'register' ? 'register' : 'login'}`, { email: email.value, password: pass.value });
        busy(false);
        if (data?.ok) { root.replaceChildren(); resolve(data.user); return; }
        draw(data?.error ?? 'Couldn\'t reach the server. Check your connection and try again.');
      };
      const tabBtn = (id, text) => h('button', { type: 'button', class: tab === id ? 'tab active' : 'tab', onclick: () => { tab = id; draw(); } }, text);
      const form = h('form', { class: 'auth-form', onsubmit: submit },
        h('label', { for: 'acct-email' }, 'Email'), email,
        tab !== 'forgot' && [h('label', { for: 'acct-pass' }, 'Password'), pass],
        pass2 && [h('label', { for: 'acct-pass2' }, 'Password again'), pass2],
        tab === 'register' && h('p', { class: 'muted small-text' }, 'At least 8 characters. Your characters are saved to this account, so you can play from any device.'),
        message && h('p', { class: tone === 'info' ? 'auth-info' : 'auth-error', role: 'alert' }, message),
        h('button', { type: 'submit', class: 'primary' }, tab === 'register' ? 'Create account' : tab === 'forgot' ? 'Send reset link' : 'Log in'),
        tab === 'login' && h('button', { type: 'button', class: 'link-btn small-text', onclick: () => { tab = 'forgot'; draw(); } }, 'Forgot your password?'),
        tab === 'forgot' && h('button', { type: 'button', class: 'link-btn small-text', onclick: () => { tab = 'login'; draw(); } }, 'Back to log in'));
      root.replaceChildren(h('div', { class: 'auth-screen' },
        h('div', { class: 'auth-card' },
          h('h1', {}, title),
          h('p', { class: 'muted' }, 'Playtest server. Log in to play, or create an account.'),
          tab !== 'forgot' && h('div', { class: 'tabs auth-tabs', role: 'tablist' }, tabBtn('login', 'Log in'), tabBtn('register', 'Create account')),
          tab === 'forgot' && h('h2', {}, 'Reset your password'),
          form)));
      (tab === 'forgot' || !email.value) && email.focus();
    };
    draw();
  });
}

/** The page opened from a reset link (#reset=<token>): choose a new password. Resolves when done (logged in). */
export function showResetScreen(root, token, { title = 'FantasyQuest' } = {}) {
  return new Promise((resolve) => {
    const draw = (message = null) => {
      const pass = h('input', { type: 'password', id: 'reset-pass', autocomplete: 'new-password', required: true, minlength: '8' });
      const pass2 = h('input', { type: 'password', id: 'reset-pass2', autocomplete: 'new-password', required: true, minlength: '8' });
      const form = h('form', { class: 'auth-form', onsubmit: async (e) => {
        e.preventDefault();
        if (pass.value !== pass2.value) return draw('The two passwords don\'t match.');
        const { data } = await call('/api/auth/reset', { token, password: pass.value });
        if (data?.ok) { history.replaceState(null, '', location.pathname); root.replaceChildren(); resolve(data.user); return; }
        draw(data?.error ?? 'Couldn\'t reach the server. Try again.');
      } },
        h('label', { for: 'reset-pass' }, 'New password'), pass,
        h('label', { for: 'reset-pass2' }, 'New password again'), pass2,
        message && h('p', { class: 'auth-error', role: 'alert' }, message),
        h('button', { type: 'submit', class: 'primary' }, 'Set new password'));
      root.replaceChildren(h('div', { class: 'auth-screen' }, h('div', { class: 'auth-card' }, h('h1', {}, title), h('h2', {}, 'Choose a new password'), form)));
      pass.focus();
    };
    draw();
  });
}

/** Asks whether to bring this browser's characters into the account. Resolves true (import) or false (start fresh). */
export function askImport(count) {
  return new Promise((resolve) => {
    const done = (yes) => { overlay.remove(); resolve(yes); };
    const overlay = h('div', { class: 'modal-backdrop' },
      h('div', { class: 'modal auth-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Import characters' },
        h('h2', {}, 'Bring your characters along?'),
        h('p', {}, `This browser has ${count} character${count === 1 ? '' : 's'} saved from before you had an account. Import ${count === 1 ? 'it' : 'them'} into your account, so you can play ${count === 1 ? 'it' : 'them'} from any device?`),
        h('p', { class: 'muted small-text' }, 'Either way, the copies in this browser are kept as a backup.'),
        h('div', { class: 'auth-actions' },
          h('button', { class: 'primary', onclick: () => done(true) }, `Import ${count === 1 ? 'it' : `all ${count}`}`),
          h('button', { onclick: () => done(false) }, 'Start fresh'))));
    document.body.append(overlay);
    overlay.querySelector('button.primary').focus();
  });
}

/** A small dialog (change password, admin reset link). */
function dialog(titleText, build) {
  const overlay = h('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === overlay) overlay.remove(); } });
  const close = () => overlay.remove();
  overlay.append(h('div', { class: 'modal auth-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': titleText },
    h('div', { class: 'bar' }, h('h2', {}, titleText), h('button', { class: 'small modal-close', onclick: close }, '✕ Close')),
    build(close)));
  document.body.append(overlay);
  overlay.querySelector('input')?.focus();
}

export function changePasswordDialog() {
  dialog('Change password', (close) => {
    const cur = h('input', { type: 'password', autocomplete: 'current-password', id: 'cp-cur' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', id: 'cp-new', minlength: '8' });
    const msg = h('p', { role: 'alert' });
    return h('form', { class: 'auth-form', onsubmit: async (e) => {
      e.preventDefault();
      const { data } = await call('/api/auth/password', { current: cur.value, password: pw.value });
      if (data?.ok) { msg.className = 'auth-info'; msg.textContent = 'Password changed. Other devices will need to log in again.'; setTimeout(close, 1800); }
      else { msg.className = 'auth-error'; msg.textContent = data?.error ?? 'Couldn\'t reach the server.'; }
    } }, h('label', { for: 'cp-cur' }, 'Current password'), cur, h('label', { for: 'cp-new' }, 'New password (8+ characters)'), pw, msg,
      h('button', { type: 'submit', class: 'primary' }, 'Change password'));
  });
}

export function adminResetDialog() {
  dialog('Reset link for a player', () => {
    const email = h('input', { type: 'email', id: 'ar-email', placeholder: 'player@example.com' });
    const out = h('div', {});
    return h('form', { class: 'auth-form', onsubmit: async (e) => {
      e.preventDefault();
      const { data } = await call('/api/admin/reset-link', { email: email.value });
      out.replaceChildren(data?.ok
        ? h('div', {}, h('p', { class: 'auth-info' }, `Send this link to the player. It works once, for ${data.minutes} minutes:`), h('input', { type: 'text', readonly: true, value: data.link, class: 'reset-link', onclick: (ev) => ev.target.select() }))
        : h('p', { class: 'auth-error' }, data?.error ?? 'Couldn\'t reach the server.'));
    } }, h('label', { for: 'ar-email' }, 'The player\'s account email'), email, h('button', { type: 'submit', class: 'primary' }, 'Make a reset link'), out);
  });
}

/**
 * Player statistics (admins only): accounts, characters and where they are, from GET /api/admin/stats.
 * `nameOf(kind, id)` turns content ids (races, locations) into names. Download buttons save CSVs for keeping records.
 */
export function adminStatsDialog(nameOf = (kind, id) => id) {
  dialog('Player statistics', () => {
    const out = h('div', { class: 'stats-body' }, h('p', { class: 'auth-info' }, 'Loading…'));
    const date = (t) => (t ? new Date(t).toLocaleDateString() : '—');
    const ago = (t) => { if (!t) return 'never'; const d = (Date.now() - t) / 86400000; return d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)} days ago`; };
    const table = (head, rows) => h('table', { class: 'stats-table' }, h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((x) => h('td', {}, String(x ?? '—')))))));
    const csv = (name, head, rows) => {
      const q = (x) => `"${String(x ?? '').replaceAll('"', '""')}"`;
      const blob = new Blob([[head, ...rows].map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `${name}-${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.append(a); a.click(); a.remove();
    };
    (async () => {
      const { data } = await call('/api/admin/stats');
      if (!data?.ok) { out.replaceChildren(h('p', { class: 'auth-error' }, data?.error ?? 'Couldn\'t reach the server.')); return; }
      const s = data.summary;
      const accHead = ['Account', 'Email', 'Joined', 'Characters', 'Highest level', 'Highest character', 'Last played'];
      const accRows = data.accounts.map((a) => [a.id, a.email, date(a.created), a.characters, a.highestLevel ?? '—', a.highestCharacter ?? '—', ago(a.lastPlayed)]);
      const chHead = ['Account', 'Character', 'Level', 'Race', 'Location', 'Companions', 'Last played'];
      const chRows = [...data.characters].sort((x, y) => y.level - x.level).map((c) => [c.account, c.name, c.level, nameOf('races', c.race), nameOf('locations', c.location), c.companions, ago(c.lastPlayed)]);
      out.replaceChildren(
        h('p', { class: 'auth-info' }, `As of ${new Date(data.at).toLocaleString()}`),
        table(['Accounts', 'Characters', 'New (7 / 30 days)', 'Active (1 / 7 / 30 days)', 'Never played', 'Highest level', 'Average level'],
          [[s.accounts, s.characters, `${s.newAccounts7d} / ${s.newAccounts30d}`, `${s.active1d} / ${s.active7d} / ${s.active30d}`, s.neverPlayed, s.highestLevel ?? '—', s.averageLevel ?? '—']]),
        h('h3', {}, 'Accounts'), table(accHead, accRows),
        h('h3', {}, 'Characters by level'), table(['Level', 'Characters'], data.levels.map((x) => [x.key, x.count])),
        h('h3', {}, 'Races'), table(['Race', 'Characters'], data.races.map((x) => [nameOf('races', x.key), x.count])),
        h('h3', {}, 'Where characters are (top 25)'), table(['Location', 'Characters'], data.locations.map((x) => [nameOf('locations', x.key), x.count])),
        h('h3', {}, 'All characters'), table(chHead, chRows),
        h('div', { class: 'stats-actions' },
          h('button', { type: 'button', onclick: () => csv('accounts', accHead, data.accounts.map((a) => [a.id, a.email, date(a.created), a.characters, a.highestLevel ?? '', a.highestCharacter ?? '', a.lastPlayed ? new Date(a.lastPlayed).toISOString() : ''])) }, '⬇️ Accounts CSV'),
          h('button', { type: 'button', onclick: () => csv('characters', chHead, data.characters.map((c) => [c.account, c.name, c.level, c.race, c.location, c.companions, c.lastPlayed ? new Date(c.lastPlayed).toISOString() : ''])) }, '⬇️ Characters CSV')));
    })();
    return out;
  });
}

/** Log out, after sending any saves still waiting (flush: the save module's flushAll). */
export async function logOut(flush = null) {
  flush?.();
  await new Promise((r) => setTimeout(r, 600));
  await call('/api/auth/logout', {});
  location.reload();
}
