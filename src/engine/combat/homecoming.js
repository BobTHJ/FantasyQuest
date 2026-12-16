// The Scroll of Homecoming: a "recall" effect used in battle. The whole party escapes the fight (not a boss fight or a
// challenge match) and, once the battle ends, lands at Home with the Exhausted debuff (battle.js finish()).
export const isBossFight = (battle) => battle.combatants.some((c) => c.side === 'enemy' && c.hp > 0 && c.rank === 'boss');

/** Why a recall item can't be used in this battle, or null. */
export function homecomingBlocker(battle) {
  if (battle.challenge) return 'The magic won\'t take hold in a challenge match.';
  if (isBossFight(battle)) return 'The boss\'s presence holds the magic down: there is no escaping this fight.';
  return null;
}

export function homecoming(ctx, e) {
  const battle = ctx.state.battle;
  const why = homecomingBlocker(battle);
  if (why) { ctx.log(why, 'system'); return; }
  for (const c of battle.combatants) if (c.side === 'player' && c.hp > 0) c.fled = true;
  battle.recallHome = true;
  ctx.log(e.text ?? '📜 The scroll burns away in a rush of light and wind, and the battle is somewhere else.', 'special');
}
