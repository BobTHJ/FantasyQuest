import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { adminPlugin } from './scripts/admin-plugin.js';
import { savePlugin } from './scripts/save-plugin.js';
import { auctionPlugin } from './scripts/auction-plugin.js';

export default ({ mode }) => {
  // Reads .env and .env.local. Only the dev server sees these values; they are
  // never bundled into the game (Vite only exposes variables starting with VITE_).
  const env = loadEnv(mode, process.cwd(), '');

  return {
    // Relative asset paths so the built game works from any folder,
    // a static host, or inside a mobile wrapper (Capacitor) later.
    base: './',
    // `npm run build:playtest` (mode "playtest"): a public build for playtesters, with no admin mode or editor.
    define: { 'import.meta.env.VITE_BUILD_TIME': JSON.stringify(String(Date.now())), ...(mode === 'playtest' ? { 'import.meta.env.VITE_PLAYTEST': JSON.stringify('1') } : {}) },
    plugins: [
      // Lets admin mode save edits into /content and use AI generation while running `npm run dev`.
      adminPlugin({ contentDir: fileURLToPath(new URL('./content', import.meta.url)), env }),
      // The game server's save storage: one JSON file per character in /saves.
      savePlugin({ savesDir: fileURLToPath(new URL('./saves', import.meta.url)) }),
      // The game server's Auction House: every character on this server trades together (saves/auction.json).
      auctionPlugin({ file: fileURLToPath(new URL('./saves/auction.json', import.meta.url)) }),
    ],
    // Saves and sync files change while you play; they are not part of the game's code.
    server: { watch: { ignored: ['**/saves/**', '**/.claude-sync/**'] } },
  };
};
