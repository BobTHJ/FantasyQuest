// Admin mode on/off, which backend saves edits, and where to return after a save
// (saving reloads the page so the game runs on the fresh content).
//

import { fileBackend, browserBackend, serverBackend, loadOverrides, pendingServerOverrides } from './backend.js';

const MODE_KEY = 'text-rpg-admin-mode';
const PENDING_KEY = 'text-rpg-admin-pending';

/** account: the logged-in player on the public playtest server ({ email, admin }), or null. */
export function createAdminSession(account = null) {
  const onServer = Boolean(account?.admin) && !import.meta.env.DEV;
  const backend = import.meta.env.DEV ? fileBackend : onServer ? serverBackend : browserBackend;
  let enabled = read(() => localStorage.getItem(MODE_KEY) === '1', false);

  return {
    // A playtest build (`npm run build:playtest`, VITE_PLAYTEST=1) has no admin mode, except for an admin account
    // logged in on the public playtest server (the server checks again on every save).
    available: !import.meta.env.VITE_PLAYTEST || onServer,
    backend,
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = Boolean(value);
      read(() => localStorage.setItem(MODE_KEY, enabled ? '1' : ''));
    },
    /** Browser-saved edits to layer over the bundled content (built game only). */
    overrides: () => (onServer ? pendingServerOverrides() : backend.local && !import.meta.env.VITE_PLAYTEST ? loadOverrides() : {}),

    /** Remember where to go after the reload that follows a save. */
    setPending: (info) => read(() => sessionStorage.setItem(PENDING_KEY, JSON.stringify(info))),
    clearPending: () => read(() => sessionStorage.removeItem(PENDING_KEY)),
    takePending() {
      const info = read(() => JSON.parse(sessionStorage.getItem(PENDING_KEY)), null);
      this.clearPending();
      return info;
    },
  };
}

function read(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
