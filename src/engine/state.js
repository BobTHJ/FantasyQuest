// The player's save data. Everything here must stay plain JSON
// (no functions, no class instances) so it can be saved and loaded.

import { newParty } from './time.js';
import { newPlayer } from './combat/player.js';

// Saving and loading (characters, the game server) live in saves.js; re-exported here.
export * from './saves.js';
import { SAVE_VERSION } from './saves.js';

export function newState(db, choices = {}) {
  return {
    version: SAVE_VERSION,
    xpWithinLevel: true, // XP counts within the current level (game.js repairState converts older saves)
    location: db.config.startLocation,
    player: newPlayer(db, choices), // stats + current HP/MP (choices: name, gender, race)
    party: newParty(db),   // shared party data: members (companions in the party), followers, explores (TU live on each character)
    companions: {},        // companion PCs the party has (in the party or at Home), see party.js
    pets: {},              // the party's pets, see party.js
    battle: null,          // the fight in progress, or null
    reputation: {},   // faction id -> -10000…10000 (see reputation.js)
    quests: {},
    shops: {},        // npc id -> { item id: number bought } (limited shop stock, see shop.js)       // quest id -> { status: 'active' | 'done', progress, times } (see quests.js)
    flags: {},        // story switches: { met_elder: true }
    inventory: {},    // item id -> count
    discovered: {},   // kind -> { id: true }, e.g. { monsters: { wolf: true } }
    seen: {},         // encounter id -> times seen
    scene: null,      // the encounter in progress (its choices), or null
    log: [],          // story feed: [{ text, style }]
    tutorial: { seen: {} }, // tutorial tips already shown (ui/tutorial.js); { off: true } turns them off
  };
}

export function isDiscovered(state, kind, id) {
  return Boolean(state.discovered[kind]?.[id]);
}

export function markDiscovered(state, kind, id) {
  (state.discovered[kind] ??= {})[id] = true;
}

export function discoveredIds(state, kind) {
  return Object.keys(state.discovered[kind] ?? {});
}
