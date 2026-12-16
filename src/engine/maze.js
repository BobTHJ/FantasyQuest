// ============================================================================
//  MAZES — places where a party can get Lost (the Undercroft's catacombs).
// ============================================================================
//
// A location with "maze": { "lostChance": 0.2, "findChance": 0.4, "guides": [{ "item": "greyhelm_chalk", "less": 0.08 }],
//                           "skill": "archaeology", "perLevel": 0.015, "lostText": "…", "stillLostText": "…", "foundText": "…" }
// On each Explore there, a party that isn't Lost may get Lost (lostChance, less the party's guides and skill). While Lost
// (state.lostIn), it can't travel anywhere from that place: each Explore is spent finding the way, with findChance (plus
// the same help) of finding it. Guides are items the party carries; "less" is taken off lostChance and added to findChance.
// The skill is the party's best level in it. Leaving by any other means (a path found, an effect) ends being Lost.

import { random } from './rng.js';
import { partyPcs } from './party.js';
import { skillLevel } from './skills.js';

export const isLost = (state) => Boolean(state.lostIn && state.lostIn === state.location);

/** How much the party's guides and skill help: a chance taken off getting Lost and added to finding the way. */
export function mazeHelp(db, state, maze) {
  let help = 0;
  for (const g of maze.guides ?? []) if ((state.inventory?.[g.item] ?? 0) > 0) help += Number(g.less ?? 0);
  if (maze.skill) {
    const best = Math.max(0, ...partyPcs(state).map((pc) => Number(skillLevel(db, pc, maze.skill)?.total ?? 0)));
    help += best * Number(maze.perLevel ?? 0);
  }
  return help;
}

/**
 * One Explore in a maze. Returns true if the Explore was spent on the maze (finding the way while Lost), false if the
 * Explore goes on as normal (it may have just got the party Lost: then exits are hidden until it finds the way).
 */
export function mazeStep(ctx) {
  const { db, state } = ctx;
  const loc = db.locations?.[state.location];
  const maze = loc?.maze;
  if (!maze) return false;
  const help = mazeHelp(db, state, maze);
  if (isLost(state)) {
    if (random() < Math.min(0.95, Number(maze.findChance ?? 0.4) + help)) {
      state.lostIn = null;
      ctx.log(maze.foundText ?? '{Party} finds familiar marks on the wall at last, and knows the way out again.', 'system');
      return false; // found the way: this Explore goes on
    }
    ctx.log(maze.stillLostText ?? 'Passage after passage, and none of them familiar. {Party} is still lost.', 'system');
    return false; // still lost, but the dark has its encounters anyway
  }
  if (random() < Math.max(0, Number(maze.lostChance ?? 0) - help)) {
    state.lostIn = state.location;
    ctx.log(maze.lostText ?? 'The passages twist and branch and double back, and the marks are gone. {Party} is lost.', 'hurt');
  }
  return false;
}
