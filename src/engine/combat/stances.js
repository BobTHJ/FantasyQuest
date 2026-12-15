// ============================================================================
//  STANCES — how a creature is fighting right now. One stance at a time.
// ============================================================================
//
// A stance (content/stances/):
//   { "id": "offensive", "name": "Offensive", "icon": "🗡️", "basic": true, "description": "…",
//     "bonuses": { "accuracy": 0.1, "critChance": 0.05, "dodge": -0.1, "damageTypes": { … } },   // like gear bonuses
//     "procs": [ … ],                                                                           // optional
//     "rules": { "noMove": true, "failChance": 0.2, "flying": true, "rangedDodge": 0.4, "magicAccuracy": 0.2 } }
//   rules:  noMove        can't Advance or Flee (or leap in with "advance" card effects)
//           failChance    chance that any action the creature takes fails (its AP/card/charge is still spent)
//           flying        out of melee with anyone not flying, except the creature it has targeted itself;
//                         creatures that aren't flying can't Advance on it
//           rangedDodge   added to dodge against ranged attacks
//           magicAccuracy added to hit chance with magical-damage attacks
//
// Every creature knows the "basic" stances (Balanced, Offensive, Defensive) and starts battles Balanced, unless it
// has an alternate starting stance: "startingStance" on a monster/NPC, on equipped gear, or on a class ability
// (one is picked at random if there are several). More stances are learned from gear / class abilities ("stances":
// [...]) or are innate to monsters/NPCs ("stances": [...]). The Shift action (SHIFT_COST AP) changes into a known
// stance. The "setStance" effect forces a stance on anyone (known or not), e.g. a card that knocks a target Prone.

import { random } from '../rng.js';
import { classLevel, timesReceived } from '../classes.js';

export const DEFAULT_STANCE = 'balanced';
export const SHIFT_COST = 5;

export const stanceDef = (db, id) => db.stances?.[id] ?? null;
export const rulesOf = (c) => c?.stanceRules ?? {};
export const canMove = (c) => !rulesOf(c).noMove;
export const isFlying = (c) => Boolean(rulesOf(c).flying);

/** Stances everyone knows. */
export const basicStances = (db) => Object.values(db.stances ?? {}).filter((s) => s.basic).map((s) => s.id);

/**
 * What a creature brings to a battle: { known: [stance ids], starting: [alternate starting stances] }.
 * kind 'player' reads equipped gear and class abilities; monsters/NPCs read their own entry.
 */
export function stanceSources(db, kind, who) {
  const known = new Set(basicStances(db));
  const starting = [];
  const take = (src, times = 1) => {
    if (!src || times <= 0) return;
    for (const id of src.stances ?? []) known.add(id);
    if (src.startingStance) { starting.push(src.startingStance); known.add(src.startingStance); }
  };
  if (kind === 'player') {
    for (const id of Object.values(who?.equipment ?? {})) take(db.items?.[id]);
    for (const classId of Object.keys(who?.classes ?? {})) {
      for (const ability of db.classes?.[classId]?.abilities ?? []) take(ability, timesReceived(ability, classLevel(who, classId)));
    }
  } else take(who);
  return { known: [...known].filter((id) => db.stances?.[id]), starting: starting.filter((id) => db.stances?.[id]) };
}

/** Pick a battle's starting stance: an alternate one at random, else Balanced. */
export function pickStartingStance(sources, rng = random) {
  if (sources.starting.length) return sources.starting[Math.floor(rng() * sources.starting.length)];
  return DEFAULT_STANCE;
}

/** Put a creature in a stance without any side effects (battle start). refresh() recalculates its stats. */
export function assignStance(db, c, id) {
  const def = stanceDef(db, id) ?? stanceDef(db, DEFAULT_STANCE);
  c.stance = def?.id ?? null;
  c.stanceRules = def?.rules ?? {};
}

/**
 * Change a creature's stance in battle. voluntary = it shifted itself (vs being knocked Prone, etc.).
 * Entering Flying takes it out of melee with every creature on the ground that had targeted it.
 * refresh(c) recalculates its stats with the new stance's bonuses. Returns true if the stance changed.
 */
export function changeStance(ctx, battle, c, id, { voluntary = false, names, refresh }) {
  const def = stanceDef(ctx.db, id);
  if (!def || c.hp <= 0 || c.fled || c.stance === id) return false;
  assignStance(ctx.db, c, id);
  refresh(c);
  const name = def.name ?? id;
  if (voluntary) ctx.log(`${names.subject(c)} ${names.verb(c, 'shift', 'shifts')} into the ${name} stance.`, 'stance', { kind: 'stances', id });
  else ctx.log(def.enterText ? def.enterText.replace('{who}', names.subject(c)) : `${names.subject(c)} ${names.verb(c, 'are', 'is')} now ${name}!`, 'stance', { kind: 'stances', id });
  if (isFlying(c)) {
    const grounded = battle.combatants.filter((o) => o.meleeTarget === c.uid && !isFlying(o));
    for (const o of grounded) o.meleeTarget = null; // (a flyer keeps its own target: it swoops on it)
  }
  return true;
}

/** Does an action fail because of the stance (Overextended)? Logs the stumble. */
export function stanceFumble(ctx, c, names) {
  const chance = Number(rulesOf(c).failChance ?? 0);
  if (!(chance > 0) || random() >= chance) return false;
  ctx.log(`${names.subject(c)} ${names.verb(c, 'stumble', 'stumbles')}, and the action fails!`, 'combat');
  return true;
}
