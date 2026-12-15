// Runs an item's Use effects. Battle-style effects (heal, damage, buffs…) act on creatures: self = the user,
// other = the target. Any other effect is a story effect (giveItem, setFlag, giveXp…).

//
// "attack" makes a real attack with the item (hit roll, Strength, crits, procs), like a weapon's Basic Attack:
//   { "type": "attack", "name": "throw", "damage": [1, 3], "damageType": "piercing", "ranged": true,
//     "accuracy": 0.05, "multiplier": 1, "bonus": 0 }   (ranged: hits any enemy; else melee rules apply)

import { PROC_EFFECTS } from './procs.js';
import { applyEffects } from '../effects.js';
import { resolveAttack } from './actions.js';

export function applyUseEffects(ctx, battle, user, target, effects = []) {
  for (const e of effects) {
    if (e?.type === 'attack') {
      if (battle && target) resolveAttack(ctx, battle, user, target, {
        name: e.name ?? 'attack', damage: e.damage ?? [1, 2], damageType: e.damageType ?? null, ranged: e.ranged !== false,
        accuracy: e.accuracy ?? 0, multiplier: e.multiplier ?? 1, bonus: e.bonus ?? 0,
      });
      continue;
    }
    if (PROC_EFFECTS[e?.type]) PROC_EFFECTS[e.type].apply(ctx, battle, user, target, e);
    else applyEffects(ctx, [e]);
  }
}
