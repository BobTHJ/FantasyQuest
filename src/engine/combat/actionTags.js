// Action tags: what a card (or a usable item) does, worked out from its effects, so behaviors and the player can find
// "a card that heals" or "something that debuffs an enemy" without anyone tagging content by hand.
//
//   Attack   deals damage (strike or damage)            Melee    an attack on an enemy you're engaged with
//   Ranged   an attack that reaches any enemy           Advance  moves the user into melee (Lunge, Dive)
//   Heal     restores HP                                Buff     gives a beneficial buff (to self or an ally)
//   Debuff   puts a harmful buff on an enemy            Control  knocks an enemy into a stance (Bowl Over) or taunts
//   Support  used on an ally                            Self     used on yourself
//   Spell    costs MP
// A card can add its own with "tags": ["Fire"]; those are kept too.

import { actionType, defaultTarget } from './deck.js';
import { buffKind } from '../buffs.js';

export const ACTION_TAGS = {
  Attack: 'Deals damage', Melee: 'An attack on an enemy in melee with the user', Ranged: 'An attack that reaches any enemy',
  Advance: 'Moves into melee with its target', Heal: 'Restores HP', Buff: 'Gives a beneficial buff',
  Debuff: 'Puts a harmful buff on an enemy', Control: 'Knocks down, taunts or otherwise controls an enemy',
  Support: 'Used on an ally', Self: 'Used on the user', Spell: 'Costs MP',
  Attunement: 'Spends Elemental Attunement for a stronger effect', Area: 'Can hit every enemy',
};

/** Tags for something with effects and a target ("self" | "ally" | "enemy" | "engaged"). */
export function tagsFor(db, { effects = [], target = 'self', mp = 0, tags = [] } = {}) {
  const out = new Set(tags ?? []);
  // Elemental Attunement branches count too (an attack is an attack whether or not you're attuned).
  const flat = (list) => (list ?? []).flatMap((e) => (e?.type === 'attuned' ? [...flat(e.then), ...flat(e.else)] : [e]));
  const fx = flat(effects);
  if ((effects ?? []).some((e) => e?.type === 'attuned')) out.add('Attunement');
  if (fx.some((e) => e?.target === 'enemies')) out.add('Area');
  const damaging = fx.some((e) => e?.type === 'strike' || e?.type === 'damage');
  if (damaging) out.add('Attack');
  if (damaging && target === 'engaged') out.add('Melee');
  if (damaging && target === 'enemy' && !fx.some((e) => e?.type === 'advance')) out.add('Ranged');
  if (fx.some((e) => e?.type === 'advance')) out.add('Advance');
  if (fx.some((e) => e?.type === 'heal')) out.add('Heal');
  for (const e of fx) {
    if (e?.type !== 'addBuff') continue;
    const kind = buffKind(db?.buffs?.[e.buff]);
    const onEnemy = e.target === 'other' || ((target === 'enemy' || target === 'engaged') && !e.target);
    if (kind === 'debuff' && onEnemy) out.add('Debuff');
    else if (kind === 'buff' && !onEnemy) out.add('Buff');
  }
  if (fx.some((e) => (e?.type === 'setStance' && e.target === 'other') || e?.type === 'taunt')) out.add('Control');
  if (target === 'ally') out.add('Support');
  if (target === 'self') out.add('Self');
  if (Number(mp) > 0) out.add('Spell');
  return [...out];
}

/** A card's tags. */
export function actionTags(db, def) {
  if (!def) return [];
  return tagsFor(db, { effects: def.effects, target: defaultTarget(def), mp: def.mp, tags: def.tags });
}

/** A usable item's tags (from its "use" block). */
export function itemTags(db, item) {
  const use = item?.use;
  if (!use) return [];
  const target = use.target === 'enemy' ? 'enemy' : use.target === 'ally' ? 'ally' : 'self';
  return tagsFor(db, { effects: use.effects, target, tags: item.useTags });
}

export { actionType };
