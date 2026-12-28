// Combat actions. Every creature can use these; spells, skills and items will be added
// here later in the same shape:
//   id, label, icon, physical (DEX lowers its cost), targets(battle, actor) -> list or null,
//   perform(ctx, battle, actor, target)
// Costs live in rules.js (ACTION_COSTS).

import { damageLabel, typedDamage, UNARMED_DAMAGE_TYPE } from './damageTypes.js';
import { random } from '../rng.js';
import { critOdds, DELAY_DISCOUNT, hitChance, MAX_HIT, MIN_HIT, rollDamage } from './rules.js';
import { attunedBranch, attunementOf, checkBloodied, PROC_EFFECTS, reactToDamage, triggerDeath, triggerProcs } from './procs.js';
import { actionType, defaultTarget } from './deck.js';
import { DAMAGE_TYPES } from './damageTypes.js';
import { assignStance, canMove, changeStance, DEFAULT_STANCE, isFlying, rulesOf, SHIFT_COST, stanceDef } from './stances.js';
import { refreshCombatant } from './combatant.js';
import { nemesisMultiplier } from '../partySkills.js';

// ---- Melee targets ----
// Each creature has at most ONE melee target (c.meleeTarget = a uid, or null), set with Advance.
// A melee attack (unarmed, a melee weapon, or a card that targets "engaged") is only allowed against
//   - the attacker's own melee target, or
//   - a creature whose melee target is the attacker.
// Ranged attacks (a weapon with "ranged": true, cards/items that target "enemy") can hit anyone.

// Flying (a stance): a flyer and a creature on the ground can only fight in melee when the FLYER has targeted
// the other one (it swoops on it). Two flyers follow the normal rules.

// Fleeing a battle: the chance with no melee target of your own.
export const FLEE_BASE_CHANCE = 0.7;
export const FLEE_PER_ATTACKER = 0.1;
/** Chance (0–1) that `a` gets away when it flees: 70%, −10% per enemy whose melee target it is, + its fleeChance bonus. */
export function fleeChance(battle, a) {
  const attackers = battle.combatants.filter((c) => c.meleeTarget === a.uid && c.side !== a.side && isActive(c)).length;
  return Math.max(0, Math.min(1, FLEE_BASE_CHANCE - FLEE_PER_ATTACKER * attackers + Number(a.derived?.fleeChance ?? 0)));
}

/** Can `a` make a melee attack on `t`? */
export const canMelee = (battle, a, t) => {
  if (!a || !t || a === t) return false;
  const af = isFlying(a);
  const tf = isFlying(t);
  if (tf && !af) return t.meleeTarget === a.uid;
  if (af && !tf) return a.meleeTarget === t.uid;
  return a.meleeTarget === t.uid || t.meleeTarget === a.uid;
};
export const isEngaged = canMelee; // older name

// Being closed in on doesn't give the defender a melee target: it can still strike back (melee reach works both
// ways, see canMelee), but it hasn't committed to the fight. So its Flee tries to leave the battle (harder for each
// enemy on it), while a creature that advanced itself withdraws from melee instead.

/** Make `t` the melee target of `a` (Advance, cards that advance). `t`'s own melee target is left alone. */
export function setMeleeTarget(battle, a, t) {
  a.meleeTarget = t.uid;
}

/** Creatures (still fighting) whose melee target is `a`. */
export const meleeAttackers = (battle, a) => battle.combatants.filter((c) => c.meleeTarget === a.uid && isActive(c));
export const isEngagedWithAnyone = (battle, a) => meleeAttackers(battle, a).length > 0;

/** `a` leaves melee (defeated, or gone): nobody targets it any more, and it targets nobody. */
export const disengageAll = (battle, a) => {
  for (const c of battle.combatants) if (c.meleeTarget === a.uid) c.meleeTarget = null;
  a.meleeTarget = null;
};

export const isActive = (c) => c.hp > 0 && !c.fled;
export const opponents = (battle, a) => battle.combatants.filter((c) => c.side !== a.side && isActive(c));
/** The user's side, the user included (for "target": "ally" cards: heals, blessings). */
export const allies = (battle, a) => battle.combatants.filter((c) => c.side === a.side && isActive(c) && !c.fled);
/** Fighting two or more melee opponents at once (a Backstab's "flanked" bonus). */
export const isFlanked = (battle, t) => meleeAttackers(battle, t).length >= 2;

// ---- Wording: "You attack the Wolf" / "The Wolf attacks you" ----

// Everyone is named in the third person: PCs, pets and named NPCs need no article ("Ash hits the Wolf A").
const onPartySide = (c) => c.side === 'player';
const the = (c, cap) => (c.kind === 'npcs' || c.properName || c.uid === 'p' || c.kind === 'player' || c.side === 'player' ? c.name : `${cap ? 'The' : 'the'} ${c.name}`);
const subject = (c) => the(c, true);
const object = (c) => the(c);
const possessive = (c) => `${the(c, true)}'s`;
const verb = (c, you, they) => they;

/**
 * One weapon attack: hit roll, damage, defeat, and procs. Used by Attack and by the "strike" effect of special actions.
 * opts: { name (shown in the log), multiplier (damage ×, default 1), accuracy (extra hit chance), bonus (flat damage),
 *         damage ([min, max] instead of the weapon's: thrown items), damageType, ranged }
 */
export function resolveAttack(ctx, battle, a, t, { name, multiplier = 1, accuracy = 0, bonus = 0, damageType = null, ranged = null, damage: ownDamage = null } = {}) {
  if (!t || t.hp <= 0) return;
  // Stances: Prone dodges ranged attacks better; Focused hits more often with magic.
  const type = damageType ?? a.attack?.damageType ?? UNARMED_DAMAGE_TYPE;
  const isRanged = ranged ?? Boolean(a.attack?.ranged);
  let stanceHit = 0;
  if (isRanged) stanceHit -= Number(rulesOf(t).rangedDodge ?? 0);
  if (DAMAGE_TYPES[type]?.super === 'magical') stanceHit += Number(rulesOf(a).magicAccuracy ?? 0);
  const chance = Math.min(MAX_HIT, Math.max(MIN_HIT, hitChance(a, t) + Number(accuracy || 0) + stanceHit));
  if (random() >= chance) {
    ctx.log(`${possessive(a)} ${name} misses ${object(t)}.`, 'combat');
    triggerProcs(ctx, battle, a, 'attack', t);
    triggerProcs(ctx, battle, a, 'miss', t);
    triggerProcs(ctx, battle, t, 'dodge', a);
    return;
  }
  // Weapon roll (× Strength), then the damage type: the attacker's bonus/multiplier, the target's resistance/reduction.
  const rolled = ownDamage ? rollDamage({ attack: { damage: ownDamage }, derived: a.derived }) : rollDamage(a);
  let base = Math.max(1, Math.round(rolled * Number(multiplier ?? 1)) + Number(bonus || 0));
  // Critical hit: the attacker's crit chance − the target's crit avoidance; damage × (crit damage − crit resist).
  const odds = critOdds(a.derived, t.derived);
  const crit = random() < odds.chance;
  if (crit) base = Math.round(base * odds.multiplier);
  const hit = typedDamage(Math.round(base * nemesisMultiplier(a, t)), type, a.derived?.damageTypes, t.derived?.damageTypes); // Nemesis skills
  const damage = hit.amount;
  t.hp = Math.max(0, t.hp - damage);
  if (damage > 0) reactToDamage(ctx, battle, t, a, hit.type);
  ctx.log((crit ? 'Critical hit! ' : '') + (damage > 0
    ? `${possessive(a)} ${name} hits ${object(t)} for ${damage} ${damageLabel(hit.type).toLowerCase()} damage.`
    : `${possessive(a)} ${name} hits ${object(t)}, but ${object(t)} ${verb(t, 'shrug', 'shrugs')} off the ${damageLabel(hit.type).toLowerCase()} damage.`),
  crit ? 'crit' : onPartySide(t) ? 'hurt' : 'combat');
  if (t.hp <= 0) {
    disengageAll(battle, t);
    ctx.log(`${the(t, true)} ${t.controlled ? 'falls!' : 'is defeated!'}`, t.side === 'player' ? 'hurt' : 'victory');
  }
  // Procs: the attacker's on-attack / on-hit (and on-kill), then the target's when-hit.
  triggerProcs(ctx, battle, a, 'attack', t);
  triggerProcs(ctx, battle, a, 'hit', t);
  if (crit) triggerProcs(ctx, battle, a, 'crit', t);
  if (t.hp <= 0) { triggerProcs(ctx, battle, a, 'kill', t); triggerDeath(ctx, battle, t, a); }
  else {
    triggerProcs(ctx, battle, t, 'damaged', a);
    checkBloodied(ctx, battle, t, a);
  }
}

/** The off-hand weapon's strike while dual wielding: "off-hand stab". Options as for resolveAttack. */
export function offhandStrike(ctx, battle, a, t, opts = {}) {
  const off = a.offhandAttack;
  if (!off) return;
  resolveAttack(ctx, battle, a, t, {
    ...opts,
    name: opts.name ?? `off-hand ${String(off.name ?? 'strike').toLowerCase()}`,
    damage: off.damage, damageType: opts.damageType ?? off.damageType ?? null, ranged: Boolean(off.ranged),
  });
}

// ---- Special actions (cards) ----

/** Does the creature have the gear this card needs ("requiresEquipped": tags, any one of them)? */
export function meetsEquipped(a, def) {
  const need = def?.requiresEquipped ?? [];
  return !need.length || need.some((tag) => (a.gearTags ?? []).includes(tag));
}

// Effects that land on the chosen target unless they say otherwise; every other effect defaults to the user.
const TARGETED_BY_DEFAULT = new Set(['damage', 'setStance', 'addCards', 'stealGold']);
const ALWAYS_TARGETED = new Set(['strike', 'advance', 'taunt', 'petStrike']);

/**
 * Does playing this card need its target picked? Not when everything it does lands on the user, on every enemy or on
 * the whole side ("target": "enemies" / "allies"), e.g. Grave Drain while Dark Attuned. For an attunement effect it
 * looks at the branch the user would get now (has the stacks: "then", else "else").
 */
export function needsTarget(def, actor) {
  const t = defaultTarget(def);
  if (t === 'self') return false;
  const walk = (list) => (list ?? []).some((e) => {
    if (!e?.type) return false;
    if (e.type === 'attuned') return walk(attunementOf(actor, e.element) >= Number(e.stacks ?? 1) ? e.then : e.else);
    if (e.type === 'oneOf') return (e.outcomes ?? []).some((o) => walk(o.effects));
    if (ALWAYS_TARGETED.has(e.type)) return true;
    const target = e.target ?? (t === 'ally' || TARGETED_BY_DEFAULT.has(e.type) ? 'other' : 'self');
    return target === 'other';
  });
  return walk(def?.effects);
}

/** Who a special action can target: [creatures], or [null] for self-targeted actions. */
export function specialTargets(battle, a, def) {
  const target = defaultTarget(def);
  // Some cards need a stance (e.g. spells that need Focused): "requiresStance": ["focused"].
  if (def?.requiresStance?.length && !def.requiresStance.includes(a.stance)) return [];
  // Some need gear: "requiresEquipped": ["shield"] = equipped gear (or, for monsters and NPCs, the creature itself)
  // has at least one of these tags.
  if (!meetsEquipped(a, def)) return [];
  // Spells cost MP as well as AP: "mp": 5. Without enough MP the card can't be played.
  if (Number(def?.mp ?? 0) > 0 && Number(a.mp ?? 0) < Number(def.mp)) return [];
  if (target === 'self') return [null];
  if (target === 'ally') return allies(battle, a);
  // A card that leaps into melee ("advance", e.g. Lunge) can't reach a flying enemy unless the user flies too.
  const leaps = (def?.effects ?? []).some((e) => e?.type === 'advance');
  if (target === 'enemy') return opponents(battle, a).filter((t) => !leaps || !isFlying(t) || isFlying(a));
  return opponents(battle, a).filter((t) => canMelee(battle, a, t)); // engaged = melee
}

/** Use a special action: announce it, then apply its effects in order. */
export function performSpecial(ctx, battle, a, def, t) {
  const self = defaultTarget(def) === 'self';
  const ally = defaultTarget(def) === 'ally'; // effects without their own "target" land on the chosen ally
  // A card that moves its user (Lunge, Charge…) makes a rider dismount first.
  if (rulesOf(a).mounted && (def.effects ?? []).some((e) => e?.type === 'advance')) dismount(ctx, battle, a);
  ctx.log(`${subject(a)} ${verb(a, 'use', 'uses')} ${def.name ?? def.id}${!self && t && needsTarget(def, a) ? ` on ${object(t)}` : ''}.`, 'special'); // a card that hits everyone names no target
  const run = (list) => { for (const e of list ?? []) {
    if (e?.type === 'attuned') { run(attunedBranch(ctx, a, e)); continue; } // Elemental Attunement: spend stacks for the "then" effects
    // "advance": the target becomes the user's melee target (e.g. Lunge leaps into melee with whoever it hits).
    // (Not if the user's stance keeps it in place, or the target is flying and the user isn't.)
    if (e?.type === 'advance') { if (t && t.hp > 0 && !t.fled && canMove(a) && (!isFlying(t) || isFlying(a))) setMeleeTarget(battle, a, t); }
    else if (e?.type === 'taunt') taunt(ctx, battle, a, t);
    // "petStrike": the user's pet attacks the target ({ "multiplier", "buff" }: a buff on the target if it hits). Houndmaster.
    else if (e?.type === 'petStrike') petStrike(ctx, battle, a, t, e);
    // "petHeel": the user's pet leaves melee and heals ({ "amount": [min, max] }).
    else if (e?.type === 'petHeel') petHeel(ctx, battle, a, e);
    // "withdraw": the user slips out of melee: nobody is fighting them and they fight nobody (Vanish).
    else if (e?.type === 'withdraw') { disengageAll(battle, a); ctx.log(`${subject(a)} melts out of melee.`, 'combat'); }
    else if (e?.type === 'strike') {
      // "flanked": { "multiplier": 2.5 } = more damage against a target fighting two or more melee opponents (Backstab).
      const flank = e.flanked && t && isFlanked(battle, t);
      if (flank) ctx.log(`${subject(t, true)} ${verb(t, 'are', 'is')} surrounded: an opening!`, 'special');
      const opts = {
        name: (def.name ?? 'strike').toLowerCase(), accuracy: (e.accuracy ?? 0) + (flank ? Number(e.flanked.accuracy ?? 0) : 0),
        multiplier: Number(e.multiplier ?? 1) * (flank ? Number(e.flanked.multiplier ?? 2) : 1),
        bonus: e.bonus, damageType: e.damageType, ranged: defaultTarget(def) === 'enemy',
      };
      // "hand": "off" = the off-hand weapon strikes (dual wielding cards); skipped without one.
      if (e.hand === 'off') { if (a.offhandAttack && t?.hp > 0) offhandStrike(ctx, battle, a, t, { ...opts, name: `${opts.name} (off hand)` }); }
      else if (t?.hp > 0 || !t) resolveAttack(ctx, battle, a, t, opts);
    }
    else PROC_EFFECTS[e?.type]?.apply(ctx, battle, a, self ? null : t, ally && !e?.target ? { ...e, target: 'other' } : e);
  } };
  run(def.effects);
}

/**
 * "taunt": the target's melee target becomes the user (it turns to fight them), e.g. a warrior drawing an enemy off
 * a weaker ally. Same movement rules as Advance: a target that can't move (stance) stays put, and a grounded target
 * can't turn on a flying user.
 */
function taunt(ctx, battle, a, t) {
  if (!t || !isActive(t) || t.fled) return;
  if (t.meleeTarget === a.uid) { ctx.log(`${the(t, true)} is already fighting ${object(a)}.`, 'combat'); return; }
  if (!canMove(t) || (isFlying(a) && !isFlying(t))) { ctx.log(`${the(t, true)} can't get to ${object(a)}.`, 'combat'); return; }
  t.meleeTarget = a.uid;
  ctx.log(`${the(t, true)} turns to fight ${object(a)}!`, 'special');
}

export const ACTIONS = {
  attack: {
    id: 'attack',
    label: 'Attack',
    icon: '⚔️',
    physical: true,
    // Melee: your melee target, or anyone whose melee target is you. A ranged weapon can hit anyone.
    targets: (battle, a) => opponents(battle, a).filter((t) => a.attack?.ranged || canMelee(battle, a, t)),
    // "hits": 2 on an attack (a two-headed rat, a flurry weapon…) makes that many separate attack rolls per Attack.
    // Dual wielding (gear.js): then the off-hand weapon strikes too, with its own damage and type.
    perform: (ctx, battle, a, t) => {
      const hits = Math.max(1, Math.floor(Number(a.attack?.hits ?? 1)));
      for (let i = 0; i < hits && t.hp > 0 && a.hp > 0; i++) resolveAttack(ctx, battle, a, t, { name: a.attack.name.toLowerCase() });
      if (a.offhandAttack && t.hp > 0 && a.hp > 0) offhandStrike(ctx, battle, a, t);
    },
  },

  advance: {
    id: 'advance',
    label: 'Advance on',
    icon: '➡️',
    physical: true,
    // Pick a new melee target (any enemy that isn't already yours). Replaces your old one.
    // Not while a stance keeps you in place (Planted, Focused); and only flyers can advance on a flyer.
    targets: (battle, a) => (canMove(a) ? opponents(battle, a).filter((t) => a.meleeTarget !== t.uid && (!isFlying(t) || isFlying(a))) : []),
    perform(ctx, battle, a, t) {
      setMeleeTarget(battle, a, t);
      ctx.log(`${subject(a)} ${verb(a, 'close in on', 'closes in on')} ${object(t)}.`, 'combat');
    },
  },

  flee: {
    id: 'flee',
    label: 'Flee',
    icon: '🏃',
    physical: true,
    targets: null,
    // Leave the battle. Only with no melee target of its own (Withdraw first), never in a challenge match (not to the
    // death), and not while Planted, Focused… Chance: FLEE_BASE_CHANCE, minus FLEE_PER_ATTACKER for each enemy whose
    // melee target it is, plus the creature's "fleeChance" bonus.
    available: (battle, a) => canMove(a) && !battle.challenge && !a.meleeTarget,
    labelFor: (battle, a) => `Flee (leave battle, ${Math.round(fleeChance(battle, a) * 100)}%)`,
    perform(ctx, battle, a) {
      const attackers = meleeAttackers(battle, a);
      // A mount takes its rider along.
      const rider = battle.combatants.find((c) => c.uid === a.riderUid && c.mountUid === a.uid && rulesOf(c).mounted && isActive(c));
      const chance = fleeChance(battle, a);
      if (random() >= chance) {
        ctx.log(`${subject(a)} ${verb(a, 'try', 'tries')} to flee, but can't get away${attackers.length ? ` from ${attackers.map(object).join(' and ')}` : ''}! (${Math.round(chance * 100)}%)`, 'combat');
        return;
      }
      disengageAll(battle, a);
      a.fled = true;
      ctx.log(`${subject(a)} ${verb(a, 'flee', 'flees')} the battle.`, 'combat');
      if (rider) {
        disengageAll(battle, rider);
        rider.fled = true;
        ctx.log(`${subject(rider)} ${verb(rider, 'ride', 'rides')} away too.`, 'combat');
      }
    },
  },

  // Step out of melee (always works): it drops its own melee target, and everyone fighting it loses it as theirs.
  // Possible whenever it has a melee target or something has it as one; allowed in challenge matches too.
  withdraw: {
    id: 'withdraw',
    label: 'Withdraw',
    icon: '↩️',
    physical: true,
    targets: null,
    available: (battle, a) => canMove(a) && (Boolean(a.meleeTarget) || meleeAttackers(battle, a).length > 0),
    perform(ctx, battle, a) {
      const foes = [...new Set([...meleeAttackers(battle, a), ...battle.combatants.filter((c) => c.uid === a.meleeTarget)])];
      disengageAll(battle, a);
      ctx.log(`${subject(a)} ${verb(a, 'withdraw', 'withdraws')} from melee${foes.length ? ` with ${foes.map(object).join(' and ')}` : ''}.`, 'combat');
      // A mount carries its rider out with it.
      const rider = battle.combatants.find((c) => c.uid === a.riderUid && c.mountUid === a.uid && rulesOf(c).mounted && isActive(c));
      if (rider && (rider.meleeTarget || meleeAttackers(battle, rider).length)) {
        disengageAll(battle, rider);
        ctx.log(`${subject(rider)} ${verb(rider, 'are', 'is')} carried out of melee.`, 'combat');
      }
    },
  },

  // Hold back for a moment: costs DELAY's AP now, and the next action that isn't a Delay costs DELAY_DISCOUNT less
  // (minimum 0). Shifts AP from now to later, to let others act first. Always available; never picked by the AI.
  delay: {
    id: 'delay',
    label: 'Delay',
    icon: '⏳',
    physical: false,
    targets: null,
    perform(ctx, battle, a) {
      a.delayAp = (a.delayAp ?? 0) + DELAY_DISCOUNT;
      ctx.log(`${subject(a)} ${verb(a, 'delay', 'delays')}, biding for the right moment (next action −${a.delayAp} AP).`, 'combat');
    },
  },

  // Riders only: get off the mount (into Balanced). They move on their own again.
  dismount: {
    id: 'dismount',
    label: 'Dismount',
    icon: '🐴',
    physical: false,
    cost: 5,
    targets: null,
    available: (battle, a) => Boolean(rulesOf(a).mounted),
    perform: (ctx, battle, a) => dismount(ctx, battle, a),
  },

  // Change into another stance you know (always available). The target is the stance id.
  shift: {
    id: 'shift',
    label: 'Shift',
    icon: '🔀',
    physical: false,
    cost: SHIFT_COST,
    // Not while riding (Dismount first); Mounted itself only comes from starting a battle on a mount.
    choices: (battle, a, db) => (rulesOf(a).mounted ? [] : (a.knownStances ?? []).filter((id) => id !== a.stance && !stanceDef(db, id)?.rules?.mounted && stanceDef(db, id))),
    perform(ctx, battle, a, stanceId) {
      changeStance(ctx, battle, a, stanceId, { voluntary: true, names: { subject, verb }, refresh: (c) => refreshCombatant(ctx.db, c) });
    },
  },
};

// ---- Mounts (see party.js) ----
// A rider (mountUid) in the Mounted stance moves with its mount (riderUid): it can't Advance or Flee by itself,
// takes the mount's melee target, and leaves the battle when the mount does. Dismount (or a card that moves it)
// puts it in Balanced. A mount that falls throws its rider.

/** Get off the mount: Balanced stance, on foot (keeps its current melee target). */
export function dismount(ctx, battle, a, { thrown = false } = {}) {
  if (!rulesOf(a).mounted) return;
  const mount = battle.combatants.find((c) => c.uid === a.mountUid);
  assignStance(ctx.db, a, DEFAULT_STANCE);
  refreshCombatant(ctx.db, a);
  ctx.log(thrown
    ? `${subject(a)} ${verb(a, 'are', 'is')} thrown from ${mount ? object(mount) : 'the saddle'}!`
    : `${subject(a)} ${verb(a, 'dismount', 'dismounts')}${mount ? ` from ${object(mount)}` : ''}.`, 'stance', { kind: 'stances', id: DEFAULT_STANCE });
}

/** After every action: riders follow their mounts. */
export function syncMounts(ctx, battle) {
  for (const r of battle.combatants) {
    if (!r.mountUid || !rulesOf(r).mounted || !isActive(r)) continue;
    const m = battle.combatants.find((c) => c.uid === r.mountUid);
    if (!m || m.hp <= 0) { dismount(ctx, battle, r, { thrown: true }); continue; }
    if (m.fled) { r.fled = true; r.meleeTarget = null; continue; }
    const target = battle.combatants.find((c) => c.uid === m.meleeTarget);
    r.meleeTarget = target && isActive(target) ? target.uid : null;
  }
}

/** Force a stance on a creature (cards/procs: "setStance"), with the battle log wording. */
export function forceStance(ctx, battle, c, stanceId) {
  return changeStance(ctx, battle, c, stanceId, { voluntary: false, names: { subject, verb }, refresh: (x) => refreshCombatant(ctx.db, x) });
}

/**
 * Monster / NPC decision-making. Simple for now:
 *  1. flee if HP is below its "ai.fleeBelow" share (e.g. 0.25)
 *  2. below half HP: play a defense/utility card on itself, if it has one
 *  3. usually (70%) play an attack card if one has a target; sometimes (25%) a self utility card
 *  4. attack the weakest enemy it's engaged with
 *  5. otherwise advance on someone
 * Cards are returned as { action: "special:<hand index>", target }.
 */
export function chooseAction(battle, actor, db) {
  // A bad stance it was forced into (Prone, Overextended): shift back to its usual one first.
  const usual = actor.startStance ?? 'balanced';
  const stance = stanceDef(db, actor.stance);
  if (stance?.rules?.bad && (actor.knownStances ?? []).includes(usual) && actor.stance !== usual) return { action: 'shift', target: usual };
  const fleeBelow = actor.ai?.fleeBelow ?? 0;
  if (fleeBelow > 0 && actor.hp / actor.maxHp < fleeBelow && canMove(actor) && !battle.challenge) return { action: actor.meleeTarget ? 'withdraw' : 'flee' };

  const hand = (actor.hand ?? []).map((id, i) => ({ i, def: db?.actions?.[id] })).filter((x) => x.def && meetsEquipped(actor, x.def));
  const selfCards = hand.filter((x) => defaultTarget(x.def) === 'self' && actionType(x.def) !== 'attack');
  if (actor.hp / actor.maxHp < 0.5 && selfCards.length) {
    const pick = selfCards.find((x) => actionType(x.def) === 'defense') ?? selfCards[0];
    return { action: `special:${pick.i}`, target: null };
  }
  // Support casters: heal the most-hurt ally, or bless one who lacks the blessing.
  const allyCards = hand.filter((x) => defaultTarget(x.def) === 'ally').map((x) => ({ ...x, targets: specialTargets(battle, actor, x.def).filter(Boolean) })).filter((x) => x.targets.length);
  const heal = allyCards.find((x) => (x.def.effects ?? []).some((e) => e?.type === 'heal'));
  if (heal) {
    const hurt = heal.targets.filter((t) => t.hp / t.maxHp < 0.7).sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
    if (hurt) return { action: `special:${heal.i}`, target: hurt };
  }
  const bless = allyCards.find((x) => (x.def.effects ?? []).some((e) => e?.type === 'addBuff'));
  if (bless && random() < 0.6) {
    const buffIds = bless.def.effects.filter((e) => e?.type === 'addBuff').map((e) => e.buff);
    const need = bless.targets.filter((t) => !(t.buffs ?? []).some((b) => buffIds.includes(b.id)));
    const engaged = need.filter((t) => t.meleeTarget || meleeAttackers(battle, t).length);
    const pool = engaged.length ? engaged : need;
    if (pool.length) return { action: `special:${bless.i}`, target: pool[Math.floor(random() * pool.length)] };
  }
  const attacks = hand.filter((x) => actionType(x.def) === 'attack')
    .map((x) => ({ ...x, targets: specialTargets(battle, actor, x.def).filter(Boolean) }))
    .filter((x) => x.targets.length);
  if (attacks.length && random() < 0.7) {
    const pick = attacks[Math.floor(random() * attacks.length)];
    // Cards with a flanking bonus go for someone who's surrounded, if anyone is.
    const flankers = (pick.def.effects ?? []).some((e) => e?.flanked) ? pick.targets.filter((t) => isFlanked(battle, t)) : [];
    return { action: `special:${pick.i}`, target: [...(flankers.length ? flankers : pick.targets)].sort((x, y) => x.hp - y.hp)[0] };
  }
  if (selfCards.length && random() < 0.25) return { action: `special:${selfCards[0].i}`, target: null };

  const inReach = ACTIONS.attack.targets(battle, actor);
  if (inReach.length) return { action: 'attack', target: [...inReach].sort((x, y) => x.hp - y.hp)[0] };

  const approachable = ACTIONS.advance.targets(battle, actor);
  if (approachable.length) return { action: 'advance', target: approachable[Math.floor(random() * approachable.length)] };

  // Stuck: a stance that can't move (Planted) with nobody in reach, or a flyer out of reach — change stance.
  const known = actor.knownStances ?? [];
  if (!canMove(actor) && known.includes('balanced') && actor.stance !== 'balanced') return { action: 'shift', target: 'balanced' };
  if (known.includes('flying') && actor.stance !== 'flying' && opponents(battle, actor).some(isFlying)) return { action: 'shift', target: 'flying' };
  if (!canMove(actor)) return { action: 'shift', target: known.find((id) => id !== actor.stance) ?? 'balanced' };
  return ACTIONS.flee.available(battle, actor) ? { action: 'flee' } : ACTIONS.withdraw.available(battle, actor) ? { action: 'withdraw' } : { action: 'wait' };
}

// ---- Why a basic action can't be used right now (shown on its greyed-out card) ----

const listNames = (cs) => {
  const names = [...new Set(cs.map((c) => c.name.replace(/ [A-Z]$/, '')))];
  const plural = cs.length > 1 && names.length === 1 ? `${names[0]}s` : names.join(', ');
  return { text: `the ${plural}`, many: cs.length > 1 };
};

/**
 * Why `actionId` (attack, advance, withdraw, flee, shift) has nothing to offer `a` right now, in plain words, or null if it can be
 * used (or isn't something this creature would ever have: Dismount when not riding).
 */
export function whyUnavailable(battle, a, db, actionId) {
  const action = ACTIONS[actionId];
  if (!action || !a) return null;
  const foes = opponents(battle, a);
  const stance = stanceDef(db, a.stance);
  const stanceName = stance?.name ?? a.stance;
  const mounted = Boolean(rulesOf(a).mounted);
  if (actionId === 'attack') {
    if (action.targets(battle, a).length || !foes.length) return null;
    const flyers = !isFlying(a) ? foes.filter(isFlying) : [];
    if (flyers.length === foes.length) {
      const f = listNames(flyers);
      return `Out of reach: ${f.text} ${f.many ? 'are' : 'is'} flying. Only ranged attacks (a bow, or a card or item that targets an enemy) reach a flyer, until it dives on ${a.name}.`;
    }
    const tail = flyers.length ? ' Flying enemies can only be reached with ranged attacks, until they dive on someone.' : '';
    return mounted
      ? `No enemy in melee reach. ${a.name}'s mount picks the fight: ride it at an enemy, or wait for one to close in.${tail}`
      : `No enemy in melee reach. Advance on an enemy first, or wait for one to close in on ${a.name}.${tail}`;
  }
  if (actionId === 'advance') {
    if (action.targets(battle, a).length || !foes.length) return null;
    if (mounted) return `${a.name} is riding: the mount does the moving. Dismount to move on foot.`;
    if (!canMove(a)) return `${a.name}'s ${stanceName} stance keeps them in place. Shift to another stance to move.`;
    const flyers = !isFlying(a) ? foes.filter(isFlying) : [];
    const ground = foes.filter((t) => !flyers.includes(t));
    if (!ground.length || ground.every((t) => a.meleeTarget === t.uid)) {
      if (flyers.length && !ground.length) { const f = listNames(flyers); return `${f.text[0].toUpperCase()}${f.text.slice(1)} ${f.many ? 'are' : 'is'} flying: only flyers can advance on a flyer. Wait for ${f.many ? 'them' : 'it'} to dive on someone, or use a ranged attack.`; }
      return `${a.name} is already fighting the only enemy in reach${flyers.length ? ' (the others are flying)' : ''}.`;
    }
    return null;
  }
  if (actionId === 'flee') {
    if (!action.available || action.available(battle, a)) return null;
    if (battle.challenge && canMove(a)) return 'A challenge match isn\'t to the death: nobody leaves until it\'s won or lost. (Withdraw can still step out of melee.)';
    if (mounted) return `${a.name} is riding: the mount decides when to leave.`;
    if (!canMove(a)) return `${a.name}'s ${stanceName} stance keeps them in place. Shift to another stance first.`;
    return `${a.name} is fighting someone in melee. Withdraw first, then flee.`;
  }
  if (actionId === 'withdraw') {
    // Not in melee at all: nothing to withdraw from (the card isn't shown).
    if (!a.meleeTarget && !meleeAttackers(battle, a).length) return null;
    if (action.available(battle, a)) return null;
    return mounted ? `${a.name} is riding: the mount decides when to pull back.` : `${a.name}'s ${stanceName} stance keeps them in place. Shift to another stance first.`;
  }
  if (actionId === 'shift') {
    if (action.choices(battle, a, db).length) return null;
    return mounted ? `${a.name} can't change stance while riding. Dismount first.` : `${a.name} doesn't know any other stances yet.`;
  }
  return null;
}


/** The battle combatant of `a`'s pet (a PC's chosen pet), or null. */
function petOf(ctx, battle, a) {
  const pc = a.uid === 'p' ? ctx.state.player : String(a.uid ?? '').startsWith('pc:') ? ctx.state.companions?.[a.uid.slice(3)] : null;
  const ids = [pc?.petId, ...(pc?.extraPets ?? [])].filter(Boolean); // the first pet still standing
  return battle.combatants.find((c) => ids.includes(c.pet) && isActive(c)) ?? null;
}

/** "petStrike": the pet lunges at the target (it needn't be in melee: the pet is sent in) and attacks it. */
function petStrike(ctx, battle, a, t, e) {
  const pet = petOf(ctx, battle, a);
  if (!pet) { ctx.log(`${subject(a)} has no pet ready to command.`, 'combat'); return; }
  if (!t || !isActive(t)) return;
  if (canMove(pet) && (!isFlying(t) || isFlying(pet))) setMeleeTarget(battle, pet, t);
  const hpBefore = t.hp;
  resolveAttack(ctx, battle, pet, t, { name: e.name ?? 'attack', multiplier: Number(e.multiplier ?? 1) });
  if (e.buff && t.hp < hpBefore && isActive(t)) PROC_EFFECTS.addBuff?.apply(ctx, battle, pet, t, { type: 'addBuff', buff: e.buff, target: 'other' });
}

/** "petHeel": the pet drops back out of melee and recovers. */
function petHeel(ctx, battle, a, e) {
  const pet = petOf(ctx, battle, a);
  if (!pet) { ctx.log(`${subject(a)} has no pet to call back.`, 'combat'); return; }
  disengageAll(battle, pet);
  ctx.log(`${subject(pet)} drops back to ${object(a)}'s side.`, 'combat');
  if (e.amount) PROC_EFFECTS.heal?.apply(ctx, battle, pet, null, { type: 'heal', amount: e.amount, target: 'self' });
}
