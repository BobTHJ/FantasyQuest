// Combatants recompute their stats from base stats + active buffs whenever buffs change.

import { applyBuffs } from '../buffs.js';
import { addBonuses } from '../bonuses.js';
import { DEFAULT_ATTACK, derive } from './rules.js';

/** Recalculate a combatant's stats after its buffs change. A higher max HP/MP also raises current HP/MP by the gain. */
export function refreshCombatant(db, c) {
  const sheet = applyBuffs(db, c.baseSheet, c.buffs ?? []);
  // The current stance's bonuses (and procs) on top: Offensive, Defensive, Prone…
  const stance = c.stance ? db.stances?.[c.stance] : null;
  if (stance?.bonuses) addBonuses(sheet, stance.bonuses);
  if (c.stanceRules?.mounted && c.mountBonuses) addBonuses(sheet, c.mountBonuses); // the mount's bonuses for its rider
  if (c.stanceRules?.mounted && c.saddleBonuses) addBonuses(sheet, c.saddleBonuses); // and its saddle's
  if (stance?.procs?.length) sheet.procs = [...(sheet.procs ?? []), ...stance.procs.map((p) => ({ ...p, source: stance.name ?? stance.id }))];
  const d = derive(sheet);
  if (c.maxHp != null && d.maxHp > c.maxHp && c.hp > 0) c.hp += d.maxHp - c.maxHp;
  if (c.maxMp != null && d.maxMp > c.maxMp) c.mp += d.maxMp - c.maxMp;
  c.derived = d;
  c.level = d.level;
  c.maxHp = d.maxHp;
  c.maxMp = d.maxMp;
  c.hp = Math.min(c.hp ?? d.maxHp, d.maxHp);
  c.mp = Math.min(c.mp ?? d.maxMp, d.maxMp);
  c.attack = { ...DEFAULT_ATTACK, ...(sheet.attack ?? {}) };
  c.offhandAttack = sheet.offhandAttack ? { ...DEFAULT_ATTACK, ...sheet.offhandAttack } : null; // dual wielding (gear.js)
  c.procs = sheet.procs ?? [];
}
