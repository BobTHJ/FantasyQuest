// Luck: a character stat (Charisma ±0.1% per point from 20, plus bonuses: gear, buffs, class abilities; never below 0),
// the chance of one extra roll each time a
// loot table is rolled. Loot from a skill (gathering, skinning…) uses the Luck of the character using the skill;
// every other loot roll (battle drops, encounters, quests) uses the highest Luck among the party's characters.

import { derive } from './combat/rules.js';
import { playerSheet } from './gear.js';
import { rollLootCall } from './loot.js';
import { livingPcs } from './party.js';
import { random } from './rng.js';

/** A character's Luck (0.05 = 5% chance of an extra roll). */
export function luckOf(db, pc) {
  return Math.max(0, Number(derive(playerSheet(db, pc)).luck ?? 0));
}

/** The party's best Luck, for loot that isn't from a skill. */
export function partyLuck(db, state) {
  const pcs = state.companions ? livingPcs(state) : [state.player]; // every living PC in the party
  return Math.max(0, ...pcs.map((pc) => luckOf(db, pc)));
}

/** The party's best value of a derived bonus (bossGold, guildDiscount…), among its living characters. */
export function partyBest(db, state, key) {
  const pcs = state.companions ? livingPcs(state) : [state.player];
  return Math.max(0, ...pcs.map((pc) => Number(derive(playerSheet(db, pc))[key] ?? 0)));
}

/** Roll a loot call with luck; drops.lucky is set when luck gave the extra roll. */
export function rollLucky(db, call, luck, state = null) {
  return rollLootCall(db, call, random, luck, state);
}

/** Log a line when luck paid off ("🍀 Lucky! An extra roll."). */
export function noteLuck(ctx, lucky, who = null) {
  if (!lucky) return;
  const n = lucky === true ? 1 : lucky;
  ctx.log(`🍀 ${who ? `${who}'s luck` : 'Luck'} pays off: ${n === 1 ? 'an extra roll' : `${n} extra rolls`} on the loot!`, 'luck');
}
