// ============================================================================
//  PROCS — a chance for a special effect when something happens in battle.
// ============================================================================
//
// Gear (while equipped) and monsters/NPCs can have procs:
//   "procs": [
//     { "name": "Ember Burst", "on": "hit", "chance": 0.2,
//       "effects": [{ "type": "damage", "amount": [2, 3] }] },
//     { "name": "Thorns", "on": "damaged", "chance": 0.25,
//       "effects": [{ "type": "damage", "amount": 1 }] }        hurts whoever hit you
//   ]
// "on" is a trigger below; "chance" is 0–1 (default 1). Effects use "amount" (a number or [min, max])
// and "target": "other" (the creature on the other side of the event), "self", or in battle "enemies" (every
// enemy of the owner) / "allies" (the owner's whole side, the owner included).
//
// ELEMENTAL ATTUNEMENT: a buff per magical damage type ("attuned_fire" … "attuned_force", up to 5 stacks, lasting
// the battle; each stack gives a little resistance to and damage with its type). Gain stacks with addBuff. Spend
// them with "attuned": if the user has the stacks, they're used up and "then" happens instead of "else":
//   { "type": "attuned", "element": "shock", "stacks": 1,
//     "then": [{ "type": "damage", "amount": [4, 10], "damageType": "shock", "target": "enemies" }],
//     "else": [{ "type": "damage", "amount": [4, 10], "damageType": "shock" }] }
// It works in cards (where "then"/"else" can also hold strike/advance), procs and item uses.
// Procs never trigger other procs, so they can't chain forever.

import { changeLight, lightHere } from '../light.js';
import { DAMAGE_TYPES, damageLabel, EFFECT_DAMAGE_TYPE, typedDamage } from './damageTypes.js';
import { random } from '../rng.js';
import { changeReputation } from '../reputation.js';
import { disengageAll } from './actions.js';
import { addBuff, buffKind, isGranted, removeBuff, resistChance } from '../buffs.js';
import { refreshCombatant } from './combatant.js';
import { checkAll } from '../conditions.js';
import { changeStance } from './stances.js';
import { changeFactionStat } from '../factionStats.js';
import { applyEffects } from '../effects.js';
import { nemesisMultiplier } from '../partySkills.js';

export const PROC_TRIGGERS = {
  battleStart: 'at the start of a battle',
  round:       'at the start of each new round (e.g. poison, regeneration)',
  attack:      'when making an attack (hit or miss)',
  hit:         'when hitting with an attack',
  miss:        'when missing with an attack',
  damaged:     'when taking damage from an attack',
  dodge:       'when an attack misses them',
  kill:        'when defeating a creature',
  crit:        'when landing a critical hit',
  bloodied:    'the first time it drops to half HP or less in a battle (e.g. a boss enrages)',
  hpBelow:     'the first time it drops to a share of its HP or less in a battle ("hp": 0.25 = a quarter): a boss\'s next phase',
  death:       'as it is defeated (bursting spores, a pack losing its nerve, bones pulling themselves together)',
};

const SHORT_TRIGGER = { death: 'on death', crit: 'on a crit', bloodied: 'at half HP', hpBelow: 'at low HP', round: 'each round', battleStart: 'at battle start', attack: 'on attack', hit: 'on hit', miss: 'on miss', damaged: 'when hit', dodge: 'on dodge', kill: 'on kill' };

const round2 = (x) => Math.round(x * 100) / 100;
const isPlayer = (c) => c.uid === 'p' || (!c.kind && c.side === 'player'); // the main character ("you")
const named = (c) => c.kind === 'npcs' || c.properName || isPlayer(c) || c?.side === 'player';
const theName = (c) => (named(c) ? c.name : `the ${c.name}`);
const TheName = (c) => (named(c) ? c.name : `The ${c.name}`);
const verb = (c, you, they) => they;

function rollAmount(amount) {
  if (Array.isArray(amount)) {
    const [min, max] = amount.map(Number);
    return Math.max(0, min + Math.floor(random() * (Math.max(min, max) - min + 1)));
  }
  return Math.max(0, Number(amount ?? 0) || 0);
}

// "perLevel": extra amount per level of the effect's owner (so a monster's area attack or heal grows with it).
const levelOf = (c) => Number(c?.derived?.level ?? c?.level ?? 0) || 0;
const scaled = (e, owner) => rollAmount(e.amount) + Math.round(Number(e.perLevel ?? 0) * levelOf(owner));

const pick = (e, owner, other, defaultTarget) => ((e.target ?? defaultTarget) === 'self' ? owner : other);

/**
 * DAMAGE-TYPE REACTIONS: a monster (or NPC) can react to being hit by a damage type:
 *   "onDamagedBy": { "fire": [{ "type": "addBuff", "buff": "scorched", "target": "self" }] }
 * (a sub-type, its supertype "physical"/"magical", or "all"). Effects run like procs, owner = the creature hit,
 * other = whoever hit it. Used by Grimbark: fire scorches his bark and stops him regenerating for a round.
 */
export function reactToDamage(ctx, battle, victim, source, type) {
  if (!victim || victim.hp <= 0 || !type) return;
  const def = ctx.db[victim.kind]?.[victim.id];
  const map = def?.onDamagedBy;
  if (!map) return;
  const keys = [type, DAMAGE_TYPES_SUPER[type], 'all'].filter(Boolean);
  for (const k of keys) for (const e of map[k] ?? []) PROC_EFFECTS[e?.type]?.apply(ctx, battle, victim, source, e);
}
const DAMAGE_TYPES_SUPER = { slashing: 'physical', bludgeoning: 'physical', piercing: 'physical', poison: 'physical', fire: 'magical', frost: 'magical', shock: 'magical', wind: 'magical', earth: 'magical', light: 'magical', dark: 'magical', force: 'magical' };

/** The magical damage types that have an Elemental Attunement buff ("attuned_<type>"). */
export const ATTUNEMENT_ELEMENTS = ['fire', 'frost', 'shock', 'wind', 'earth', 'light', 'dark', 'force'];
export const attunementBuff = (element) => `attuned_${element}`;
/** Stacks of an element's attunement a creature has right now. */
export const attunementOf = (c, element) => (c?.buffs ?? []).filter((b) => b.id === attunementBuff(element)).reduce((n, b) => n + (b.stacks ?? 1), 0);

/**
 * Spend attunement: if `owner` has the stacks, use them up and return the "then" effects; otherwise the "else" ones.
 * Logs the spending. Used by the "attuned" effect here and by cards (actions.js), which run the branch themselves.
 */
export function attunedBranch(ctx, owner, e) {
  const n = Math.max(1, Math.floor(Number(e.stacks ?? 1)));
  const id = attunementBuff(e.element);
  if (!owner || attunementOf(owner, e.element) < n) return e.else ?? [];
  removeBuff(owner.buffs, id, n);
  refreshCombatant(ctx.db, owner);
  const name = ctx.db.buffs?.[id]?.name ?? id;
  ctx.log(`${TheName(owner)} ${verb(owner, 'draw', 'draws')} on ${n > 1 ? `${n} stacks of ` : ''}${name}!`, 'special');
  return e.then ?? [];
}

export const PROC_EFFECTS = {
  oneOf: {
    about: 'one of several outcomes, by weight: "outcomes": [{ "weight", "text", "effects" }] (a battle-safe "random")',
    apply(ctx, battle, owner, other, e) {
      const opts = (e.outcomes ?? []).filter((o) => Number(o?.weight ?? 1) > 0);
      const total = opts.reduce((n, o) => n + Number(o.weight ?? 1), 0);
      if (!total) return;
      let r = random() * total;
      const pick = opts.find((o) => (r -= Number(o.weight ?? 1)) < 0) ?? opts[opts.length - 1];
      if (pick.text) ctx.log(pick.text, 'proc');
      for (const x of pick.effects ?? []) PROC_EFFECTS[x?.type]?.apply(ctx, battle, owner, other, x);
    },
  },
  attuned: {
    about: 'spends Elemental Attunement: "element", "stacks" (default 1); "then" effects if the user has them, else "else"',
    apply(ctx, battle, owner, other, e) {
      for (const x of attunedBranch(ctx, owner, e)) PROC_EFFECTS[x?.type]?.apply(ctx, battle, owner, other, x);
    },
  },
  damage: {
    about: 'deals damage of a "damageType" (default force; target default: other)',
    apply(ctx, battle, owner, other, e) {
      const victim = pick(e, owner, other, 'other');
      if (!victim || victim.hp <= 0) return;
      // Damage from someone else uses their damage bonuses; damage a creature's own effect does to it (a poison
      // ticking) has no source. The victim's resistance/reduction always apply.
      const source = victim === owner ? null : owner;
      // Spells and card damage scale with their source like weapons do: INT for magical types, STR for physical
      // ones (a poison ticking on its victim has no source and isn't scaled).
      const dtype = e.damageType ?? EFFECT_DAMAGE_TYPE;
      const power = source ? Number((DAMAGE_TYPES[dtype]?.super === 'magical' ? source.derived?.spellMultiplier : source.derived?.damageMultiplier) ?? 1) : 1;
      const hit = typedDamage(Math.round(scaled(e, owner) * power * (source ? nemesisMultiplier(source, victim) : 1)), dtype, source?.derived?.damageTypes, victim.derived?.damageTypes); // Nemesis skills
      const n = hit.amount;
      victim.hp = Math.max(0, victim.hp - n);
      if (n > 0) reactToDamage(ctx, battle, victim, source, hit.type);
      ctx.log(n > 0
        ? `${TheName(victim)} ${verb(victim, 'take', 'takes')} ${n} ${damageLabel(hit.type).toLowerCase()} damage.`
        : `${TheName(victim)} ${verb(victim, 'shrug', 'shrugs')} off the ${damageLabel(hit.type).toLowerCase()} damage.`, victim.side === 'player' ? 'hurt' : 'combat');
      if (victim.hp <= 0) {
        disengageAll(battle, victim);
        ctx.log(`${TheName(victim)} ${victim.controlled ? 'falls!' : 'is defeated!'}`, victim.side === 'player' ? 'hurt' : 'victory');
        if (source) triggerProcs(ctx, battle, source, 'kill', victim); // spells and card damage count as kills too
        triggerDeath(ctx, battle, victim, source);
      } else checkBloodied(ctx, battle, victim, victim === owner ? other : owner);
    },
  },
  // Lift some coin off the target (the party's side only): { "type": "stealGold", "amount": [1, 3] }. Shadow.
  stealGold: {
    about: 'the party pockets a few gold from the target',
    apply(ctx, battle, owner, other, e) {
      if (owner?.side !== 'player' || !other || other.side === owner.side) return;
      const [lo, hi] = Array.isArray(e.amount) ? e.amount : [e.amount ?? 1, e.amount ?? 1];
      const n = Math.max(1, Math.floor(Number(lo) + random() * (Number(hi) - Number(lo) + 1)));
      ctx.state.inventory.gold = (ctx.state.inventory.gold ?? 0) + n;
      ctx.log(`🪙 ${TheName(owner)} lifts ${n} gold from ${theName(other)}.`, 'reward');
    },
  },
  heal: {
    about: 'restores HP (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0) return;
      const n = Math.min(Math.max(0, Math.round(scaled(e, owner) * Math.max(0, 1 + Number(ctx.healingBy ?? owner?.derived?.healing ?? 0) + Number(who?.derived?.healingAbsorption ?? 0)))), who.maxHp - who.hp);
      who.hp += n;
      ctx.log(`${TheName(who)} ${verb(who, 'recover', 'recovers')} ${n} HP.`, 'proc');
    },
  },
  // The party's Light in a dark zone (light.js): { "type": "partyLight", "amount": 2 } (a Lanternwright's lamp) or -3
  // (a Gleamseeker snuffing it). Outside a Light zone it does nothing.
  partyLight: {
    about: "changes the party's Light in a dark zone",
    apply(ctx, battle, owner, other, e) {
      if (!ctx?.state || !ctx.db || !lightHere(ctx.db, ctx.state)) return;
      changeLight(ctx, { amount: Number(e.amount ?? 0), set: e.set ?? null, why: e.why ?? '' });
    },
  },
  restoreMp: {
    about: 'restores MP (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0 || !who.maxMp) return;
      const n = Math.min(rollAmount(e.amount), who.maxMp - who.mp);
      who.mp += n;
      ctx.log(`${TheName(who)} ${verb(who, 'recover', 'recovers')} ${n} MP.`, 'proc');
    },
  },
  gainAp: {
    about: 'gives Action Points (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0) return;
      const n = rollAmount(e.amount);
      who.ap = round2(who.ap + n);
      ctx.log(`${TheName(who)} ${verb(who, 'gain', 'gains')} ${n} AP.`, 'proc');
    },
  },
  // Put a creature in a stance, known or not (knock it Prone, make an attacker Overextended…).
  // { "type": "setStance", "stance": "prone", "target": "other" } (default target: other)
  setStance: {
    about: 'puts a creature in a stance, e.g. knocks it Prone (target default: other)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'other');
      if (!ctx.state.battle || !battle || !who || who.hp <= 0) return; // stances only exist in battle
      changeStance(ctx, battle, who, e.stance, { voluntary: false, names: { subject: TheName, verb }, refresh: (c) => refreshCombatant(ctx.db, c) });
    },
  },
  addBuff: {
    about: 'adds stacks of a buff/debuff: "buff", "stacks", "perEnemy" (stacks × living enemies) (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0) return;
      const def = ctx.db.buffs?.[e.buff];
      if (random() < resistChance(def, who.derived)) {
        ctx.log(`${TheName(who)} ${verb(who, 'resist', 'resists')} ${def?.name ?? e.buff}!`, 'resist');
        return;
      }
      // "perEnemy": true → stacks × the living enemies of the owner (feats: "+1 STR for each enemy")
      const foes = e.perEnemy ? battle.combatants.filter((c) => c.side !== owner.side && c.hp > 0 && !c.fled).length : 1;
      if (!foes) return;
      const r = addBuff(ctx.db, (who.buffs ??= []), e.buff, Math.max(1, Number(e.stacks ?? 1) * foes), { durationScale: e.durationScale ?? 1 });
      if (!r.stacks) return;
      refreshCombatant(ctx.db, who);
      const name = ctx.db.buffs?.[e.buff]?.name ?? e.buff;
      ctx.log(`${TheName(who)} ${verb(who, 'are', 'is')} affected by ${name}${r.stacks > 1 ? ` (×${r.stacks})` : ''}.`, 'buff');
    },
  },
  removeBuff: {
    about: 'removes a buff: "buff", "stacks" (blank = all) (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0) return;
      if (!removeBuff(who.buffs ?? [], e.buff, e.stacks ?? null)) return;
      refreshCombatant(ctx.db, who);
      ctx.log(`${TheName(who)} ${verb(who, 'are', 'is')} no longer affected by ${ctx.db.buffs?.[e.buff]?.name ?? e.buff}.`, 'buff');
    },
  },
  // Strip buffs (from a foe) or debuffs (from a friend): { "type": "dispel", "kind": "buff" | "debuff", "count": 1 | "all" }.
  // Newest first; never gear/race/class-granted buffs, and never a buff marked "dispellable": false. Default target: self.
  dispel: {
    about: 'removes buffs of a "kind" (buff from enemies, debuff from allies), newest first: "count" (default 1, or "all") (default target: self)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'self');
      if (!who || who.hp <= 0) return;
      const kind = e.kind === 'buff' ? 'buff' : 'debuff';
      let left = e.count === 'all' ? Infinity : Math.max(1, Math.floor(Number(e.count ?? 1)));
      const gone = [];
      for (let i = (who.buffs ?? []).length - 1; i >= 0 && left > 0; i--) {
        const b = who.buffs[i];
        const def = ctx.db.buffs?.[b.id];
        if (isGranted(b) || !def || buffKind(def) !== kind || def.dispellable === false) continue;
        who.buffs.splice(i, 1);
        gone.push(def.name ?? b.id);
        left--;
      }
      if (!gone.length) { if (e.quiet !== true) ctx.log(`${TheName(who)} ${verb(who, 'have', 'has')} nothing to ${kind === 'buff' ? 'strip away' : 'cleanse'}.`, 'buff'); return; }
      refreshCombatant(ctx.db, who);
      ctx.log(`${kind === 'buff' ? '🫧' : '💧'} ${TheName(who)} ${verb(who, 'are', 'is')} ${kind === 'buff' ? 'stripped of' : 'cleansed of'} ${gone.join(', ')}.`, 'buff');
    },
  },
  // Shuffle cards into a creature's deck for the rest of the battle (curses…): { "type": "addCards", "card": "curse",
  // "count": 2, "into": "deck" | "hand" | "discard" } (default target: other). Only for this battle: decks are rebuilt
  // from the character's saved deck next time.
  addCards: {
    about: 'puts copies of a "card" into a creature\'s deck for this battle: "count", "into": deck | hand | discard (default target: other)',
    apply(ctx, battle, owner, other, e) {
      const who = pick(e, owner, other, 'other');
      const def = ctx.db.actions?.[e.card];
      if (!battle || !who || who.hp <= 0 || !def) return;
      const n = Math.max(1, Math.floor(rollAmount(e.count ?? 1)));
      const into = ['hand', 'discard'].includes(e.into) ? e.into : 'deck';
      const pile = (who[into] ??= []);
      for (let i = 0; i < n; i++) pile.splice(into === 'deck' ? Math.floor(random() * (pile.length + 1)) : pile.length, 0, e.card);
      const where = into === 'deck' ? 'shuffled into' : into === 'hand' ? 'added to' : 'put in';
      ctx.log(`${n > 1 ? `${n} ${def.name ?? e.card} cards are` : `A ${def.name ?? e.card} card is`} ${where} ${theName(who)}${theName(who).endsWith("s") ? "'" : "'s"} ${into === "deck" ? "deck" : into}.`, 'proc');
    },
  },
  reputation: {
    about: 'changes the party\'s standing with a "faction" by "amount" (only for the party\'s side, e.g. a weapon\'s on-kill proc)',
    apply(ctx, battle, owner, other, e) {
      if (owner?.side !== 'player' || !e.faction) return;
      changeReputation(ctx, e.faction, Number(e.amount ?? 1));
    },
  },
  factionStat: {
    about: 'changes a faction\'s tracked stat ("faction", "stat", "amount"), only for the party\'s side (e.g. a blade that feeds the Necromancer\'s Dread)',
    apply(ctx, battle, owner, other, e) {
      if (owner?.side !== 'player' || !e.faction || !e.stat) return;
      changeFactionStat(ctx, e.faction, e.stat, { amount: Number(e.amount ?? 1) }, (effs) => applyEffects(ctx, effs));
    },
  },
  // Only from a "death" proc: the creature gets back up with a share of its HP ("fraction", default 0.25), once a battle.
  standUp: {
    about: 'from a "death" proc: the creature stands back up with a "fraction" of its HP (default 0.25), once per battle',
    apply(ctx, battle, owner, other, e) {
      if (!battle || !owner || owner.hp > 0 || owner.revived) return;
      owner.revived = true;
      owner.hp = Math.max(1, Math.round(owner.maxHp * Number(e.fraction ?? 0.25)));
      ctx.log(e.text ?? `${TheName(owner)} ${verb(owner, 'get', 'gets')} back up!`, 'special');
    },
  },
  // Some of the owner's side lose their nerve and run (a pack leader falls): each non-boss ally flees on a "chance".
  rout: {
    about: 'each standing ally of the owner (not a boss, not the party\'s side) flees on a "chance" (default 0.5)',
    apply(ctx, battle, owner, other, e) {
      if (!battle || !owner || owner.side === 'player') return;
      const ran = [];
      for (const c of battle.combatants) {
        if (c === owner || c.side !== owner.side || c.hp <= 0 || c.fled || c.rank === 'boss' || c.controlled) continue;
        if (random() >= Number(e.chance ?? 0.5)) continue;
        disengageAll(battle, c); c.fled = true; ran.push(c);
      }
      if (ran.length) ctx.log(`${ran.map((c) => TheName(c)).join(', ')} ${ran.length > 1 ? 'lose their nerve and run' : 'loses its nerve and runs'}!`, 'special');
    },
  },
  text: {
    about: 'shows a message',
    apply: (ctx, battle, owner, other, e) => ctx.log(e.text, 'proc'),
  },
};

// "target": "enemies" / "allies": in battle, apply the effect once to each of them.
for (const [type, fx] of Object.entries(PROC_EFFECTS)) {
  if (type === 'attuned' || type === 'oneOf') continue;
  const one0 = fx.apply;
  // "chance": 0–1 on any effect: it only happens that often (rolled for each target of an "enemies"/"allies" effect).
  const one = (ctx, battle, owner, other, e) => { if (e?.chance != null && random() >= Number(e.chance)) return; return one0(ctx, battle, owner, other, e); };
  fx.apply = (ctx, battle, owner, other, e) => {
    const t = e?.target;
    if ((t === 'enemies' || t === 'allies') && battle && owner) {
      const group = battle.combatants.filter((c) => c.hp > 0 && !c.fled && (t === 'enemies' ? c.side !== owner.side : c.side === owner.side));
      for (const c of group) one(ctx, battle, owner, c, { ...e, target: c === owner ? 'self' : 'other' });
      return;
    }
    return one(ctx, battle, owner, other, t === 'allies' ? { ...e, target: 'self' } : e);
  };
}

/** The first time a creature is at half HP or less (and still standing) in a battle: its "bloodied" procs fire. */
export function checkBloodied(ctx, battle, c, other) {
  if (c.hp <= 0) return;
  // "hpBelow" procs: each fires once, the first time HP is at its "hp" share or less (a boss's phases).
  (c.procs ?? []).forEach((proc, i) => {
    if (proc.on !== 'hpBelow' || (c.phasesFired ??= []).includes(i) || c.hp > c.maxHp * Number(proc.hp ?? 0.5)) return;
    c.phasesFired.push(i);
    triggerProcs(ctx, battle, c, 'hpBelow', other, (p) => p === proc);
  });
  if (c.bloodied || c.hp > c.maxHp / 2) return;
  c.bloodied = true;
  triggerProcs(ctx, battle, c, 'bloodied', other);
}

/** A creature has just been defeated: its "death" procs fire (once), even though it is down. `killer` may be null. */
export function triggerDeath(ctx, battle, victim, killer = null) {
  if (!victim || victim.hp > 0 || victim.deathDone) return;
  victim.deathDone = true;
  for (const proc of victim.procs ?? []) {
    if (proc.on !== 'death') continue;
    if (proc.conditions?.length && !checkAll(ctx.state, proc.conditions, { db: ctx.db, self: victim, other: killer })) continue;
    if (random() >= (proc.chance ?? 1)) continue;
    ctx.log(`${TheName(victim)}'s ${proc.name ?? 'last act'} triggers!`, 'proc');
    for (const e of proc.effects ?? []) {
      const fx = PROC_EFFECTS[e?.type]; if (!fx) continue;
      // Effects on others still work from a fallen creature; "standUp" is the one that acts on the fallen owner.
      if (e.type === 'standUp') { fx.apply(ctx, battle, victim, killer, e); continue; }
      const proxy = { ...victim, hp: 1 }; // a stand-in, so "is the owner standing" checks pass
      fx.apply(ctx, battle, proxy, killer, e);
    }
  }
  if (victim.hp > 0) victim.deathDone = false; // revived: it can fall (and trigger) again, but revive won't repeat
}

/** Fire the owner's procs for an event. `other` is the creature on the other side (may be null). */
export function triggerProcs(ctx, battle, owner, event, other = null, only = null) {
  if (!owner || owner.hp <= 0 || owner.fled) return;
  for (const proc of owner.procs ?? []) {
    if (proc.on !== event || (only && !only(proc))) continue;
    // Optional conditions, e.g. [{ "type": "locationTag", "tag": "outdoor" }] (self = the proc's owner).
    if (proc.conditions?.length && !checkAll(ctx.state, proc.conditions, { db: ctx.db, self: owner, other })) continue;
    if (random() >= (proc.chance ?? 1)) continue;
    if (proc.fromBuff) {
      // A buff's proc: "Venom (Poisoned) triggers on the Wolf!"
      const label = proc.name && proc.name !== proc.source ? `${proc.name} (${proc.source})` : proc.source;
      ctx.log(`${label} triggers on ${theName(owner)}!`, 'proc');
    } else {
      const whose = `${TheName(owner)}'s`;
      ctx.log(`${whose} ${proc.source ? `${proc.source}'s ` : ''}${proc.name ?? 'special effect'} triggers!`, 'proc');
    }
    for (const e of proc.effects ?? []) PROC_EFFECTS[e?.type]?.apply(ctx, battle, owner, other, e);
  }
}

/** "if Shock Attuned (uses 1): 4–10 shock damage to each enemy; otherwise 4–10 shock damage" */
export function describeAttuned(e, db, describeList) {
  const name = db?.buffs?.[attunementBuff(e.element)]?.name ?? `${e.element} attunement`;
  const n = Math.max(1, Math.floor(Number(e.stacks ?? 1)));
  const yes = describeList(e.then ?? []) || 'an extra effect';
  const no = describeList(e.else ?? []);
  return `with ${name} (uses ${n} stack${n > 1 ? 's' : ''}): ${yes}${no ? `; otherwise ${no}` : ''}`;
}

/** "20% on hit: Ember Burst (2–3 damage)" */
export function describeProc(proc, db = null) {
  const buffName = (id) => db?.buffs?.[id]?.name ?? id;
  const chance = proc.chance == null ? '' : `${Math.round(proc.chance * 1000) / 10}% `;
  const text = (e) => {
    const amt = Array.isArray(e.amount) ? e.amount.join('–') : e.amount;
    const self = e.target === 'self';
    const other = e.target === 'other';
    if (e.type === 'attuned') return describeAttuned(e, db, (x) => x.map(text).filter(Boolean).join(', '));
    if (e.type === 'oneOf') { const total = (e.outcomes ?? []).reduce((n, o) => n + Number(o.weight ?? 1), 0) || 1; return `one of: ${(e.outcomes ?? []).map((o) => `${Math.round(Number(o.weight ?? 1) / total * 100)}% ${(o.effects ?? []).map(text).filter(Boolean).join(', ') || 'nothing'}`).join('; ')}`; }
    if (e.type === 'damage') return `${amt} ${damageLabel(e.damageType ?? EFFECT_DAMAGE_TYPE).toLowerCase()} damage${self ? ' to self' : e.target === 'enemies' ? ' to each enemy' : ''}`;
    if (e.type === 'heal') return `heal ${amt}${other ? ' (to foe)' : ''}`;
    if (e.type === 'restoreMp') return `+${amt} MP`;
    if (e.type === 'partyLight') return e.set != null ? `the party's Light set to ${e.set}` : `${Number(e.amount) >= 0 ? '+' : ''}${e.amount} party Light (in the dark)`;
    if (e.type === 'gainAp') return `+${amt} AP`;
    if (e.type === 'setStance') return `${e.target === 'self' ? 'enters' : 'puts the target in'} the ${db?.stances?.[e.stance]?.name ?? e.stance} stance`;
    if (e.type === 'addBuff') return `${e.target === 'other' ? 'inflicts' : 'gains'} ${buffName(e.buff)}${e.stacks > 1 ? ` ×${e.stacks}` : ''}`;
    if (e.type === 'removeBuff') return `removes ${buffName(e.buff)}`;
    if (e.type === 'dispel') { const n = e.count === 'all' ? 'all' : Number(e.count ?? 1); return e.kind === 'buff' ? `strips ${n === 'all' ? 'every buff' : n === 1 ? 'a buff' : `${n} buffs`}${e.target === 'enemies' ? ' from each enemy' : ''}` : `cleanses ${n === 'all' ? 'every debuff' : n === 1 ? 'a debuff' : `${n} debuffs`}${e.target === 'allies' ? ' from each ally' : ''}`; }
    if (e.type === 'reputation') return `${Number(e.amount ?? 1) >= 0 ? '+' : ''}${e.amount ?? 1} ${db?.factions?.[e.faction]?.name ?? e.faction} reputation`;
    if (e.type === 'factionStat') { const st = (db?.factions?.[e.faction]?.stats ?? []).find((x) => x.id === e.stat); return `${Number(e.amount ?? 1) >= 0 ? '+' : ''}${e.amount ?? 1} ${st?.name ?? e.stat}`; }
    return null;
  };
  const parts = (proc.effects ?? []).map(text).filter(Boolean);
  return `${chance}${SHORT_TRIGGER[proc.on] ?? proc.on}: ${proc.name ?? 'special effect'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}
