// Admin mode on/off, which backend saves edits, and where to return after a save
// (saving reloads the page so the game runs on the fresh content).
//
// FUTURE: replace `available` with a check that the logged-in user is the administrator.

import { fileBackend, browserBackend, loadOverrides } from './backend.js';

const MODE_KEY = 'text-rpg-admin-mode';
const PENDING_KEY = 'text-rpg-admin-pending';

export function createAdminSession() {
  const backend = import.meta.env.DEV ? fileBackend : browserBackend;
  let enabled = read(() => localStorage.getItem(MODE_KEY) === '1', false);

  return {
    // A playtest build (`npm run build:playtest`, VITE_PLAYTEST=1) has no admin mode at all: no editor, no admin tools.
    available: !import.meta.env.VITE_PLAYTEST,
    backend,
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = Boolean(value);
      read(() => localStorage.setItem(MODE_KEY, enabled ? '1' : ''));
    },
    /** Browser-saved edits to layer over the bundled content (built game only). */
    overrides: () => (backend.local && !import.meta.env.VITE_PLAYTEST ? loadOverrides() : {}),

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
