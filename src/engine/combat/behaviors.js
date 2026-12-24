// Behaviors: how a creature picks its action in battle (monsters, NPCs, escorts, and PCs and pets on auto-battle).
//
// A creature's "behaviors" is a ranked list. Each turn the list is read top to bottom; the first behavior that comes up
// (its "chance", default 100%) AND finds something to do decides the action. If none does, the fallback runs: advance on
// a random enemy if it isn't in melee, then a special attack card, then a basic attack (and, for creatures with no list
// at all, flee at 20% HP first).
//
//   "behaviors": [
//     { "type": "fleeBelowHp", "hp": 25 },                     // flee (or withdraw from melee) under 25% HP
//     { "type": "healAlly", "hp": 60, "chance": 80 },          // 80% of the time: heal an ally under 60% HP
//     { "type": "useTag", "tag": "Debuff", "target": "lowestHp", "chance": 50 },
//     { "type": "engage", "target": "lowestHp" }               // go for the weakest enemy
//   ]
//
// Behaviors cover three things: self-preservation (flee, heal, defensive stance, avoid melee; a list without a flee behavior never flees), which
// action to use (card tags: Attack, Heal, Buff, Debuff, Control…, see actionTags.js) and which target (random, lowest
// HP, highest HP, weakest, strongest, whoever is fighting it…). PCs on auto-battle can also have "stop" behaviors that
// hand control back to the player (low HP, an ally down, a boss).

import { actionTags, itemTags } from './actionTags.js';
import { ACTIONS, canMelee, isActive, meleeAttackers, opponents, allies } from './actions.js';
import { isFlying, canMove, stanceDef } from './stances.js';
import { actionType } from './deck.js';
import { playerOptions } from './battle.js';
import { random } from '../rng.js';

// ---- Targets ----
export const TARGET_RULES = {
  random: 'A random one',
  lowestHp: 'Lowest HP',
  highestHp: 'Highest HP',
  lowestHpShare: 'Most hurt (lowest HP %)',
  weakest: 'Lowest level',
  strongest: 'Highest level',
  myTarget: 'Current melee target',
  attackers: 'Whoever is fighting it in melee',
};
const share = (c) => (c.maxHp ? c.hp / c.maxHp : 1);
/** Pick one of `list` by a target rule. */
export function pickTarget(list, rule = 'random', actor = null) {
  const xs = list.filter(Boolean);
  if (!xs.length) return null;
  const by = (f) => [...xs].sort((x, y) => f(x) - f(y))[0];
  switch (rule) {
    case 'lowestHp': return by((c) => c.hp);
    case 'highestHp': return by((c) => -c.hp);
    case 'lowestHpShare': return by(share);
    case 'weakest': return by((c) => c.level ?? 0);
    case 'strongest': return by((c) => -(c.level ?? 0));
    case 'myTarget': return xs.find((c) => c.uid === actor?.meleeTarget) ?? xs.find((c) => c.meleeTarget === actor?.uid) ?? null;
    case 'attackers': return xs.find((c) => c.meleeTarget === actor?.uid) ?? null;
    default: return xs[Math.floor(random() * xs.length)];
  }
}

// ---- The behaviors ----
// group: survival | action | target | auto (PCs on auto-battle only). params: shown in the editors.
const hpParam = (dflt, label = 'At or below HP %') => ({ key: 'hp', label, type: 'number', default: dflt });
const targetParam = (dflt = 'random') => ({ key: 'target', label: 'Target', type: 'select', options: Object.keys(TARGET_RULES), default: dflt });

export const BEHAVIORS = {
  // -- Self-preservation --
  fleeBelowHp: { group: 'survival', label: 'Flee when hurt', params: [hpParam(20)],
    about: (p) => `At ${p.hp ?? 20}% HP or less, flee the battle (withdrawing from melee first if it has a melee target).`,
    run: (dc, p) => (hpPct(dc.actor) > num(p.hp, 20) ? null : dc.basic('flee') ?? (dc.actor.meleeTarget ? dc.basic('withdraw') : null)) },
  healSelf: { group: 'survival', label: 'Heal itself when hurt', params: [hpParam(40)],
    about: (p) => `At ${p.hp ?? 40}% HP or less, use a healing card or item on itself.`,
    run: (dc, p) => (hpPct(dc.actor) > num(p.hp, 40) ? null : dc.tagged('Heal').find((o) => o.target == null || o.target === dc.actor.uid) ?? null) },
  avoidMelee: { group: 'survival', label: 'Avoid melee', params: [],
    about: () => 'Never advances; if it is in melee (fighting someone, or closed in on) and has ranged attacks, it withdraws (once a round). It never leaves the battle this way.',
    run: (dc) => {
      dc.flags.noAdvance = true;
      const engaged = meleeAttackers(dc.battle, dc.actor).length > 0 || Boolean(dc.actor.meleeTarget);
      const ranged = dc.actor.attack?.ranged || dc.tagged('Ranged').length > 0;
      if (!engaged || !ranged || dc.actor.withdrewRound === dc.battle.round) return null;
      const out = dc.basic('withdraw');
      if (out) dc.actor.withdrewRound = dc.battle.round; // then it fights back until next round
      return out;
    } },
  escape: { group: 'survival', label: 'Escape the battle when hurt', params: [hpParam(50)],
    about: (p) => `At ${p.hp ?? 50}% HP or less, stops fighting: withdraws from melee if it has a melee target, then flees the battle (trying again if it fails).`,
    run: (dc, p) => {
      if (hpPct(dc.actor) > num(p.hp, 50)) return null;
      if (dc.actor.meleeTarget) return dc.basic('withdraw') ?? { action: 'wait', target: null };
      return dc.basic('flee') ?? dc.basic('withdraw') ?? { action: 'wait', target: null }; // can't leave (a challenge match): step back
    } },
  stanceWhenHurt: { group: 'survival', label: 'Change stance when hurt', params: [hpParam(50), { key: 'stance', label: 'Stance', type: 'stance', default: 'defensive' }],
    about: (p) => `At ${p.hp ?? 50}% HP or less, shift into ${p.stance ?? 'defensive'}.`,
    run: (dc, p) => (hpPct(dc.actor) > num(p.hp, 50) || dc.actor.stance === (p.stance ?? 'defensive') ? null : dc.stance(p.stance ?? 'defensive')) },
  keepStance: { group: 'survival', label: 'Stay in a stance', params: [{ key: 'stance', label: 'Stance', type: 'stance', default: 'flying' }],
    about: (p) => `If it isn't in ${p.stance ?? 'flying'} (and knows it), shift back into it.`,
    run: (dc, p) => (dc.actor.stance === (p.stance ?? 'flying') ? null : dc.stance(p.stance ?? 'flying')) },

  // -- Which action --
  healAlly: { group: 'action', label: 'Heal an ally', params: [hpParam(60, 'Ally at or below HP %'), targetParam('lowestHpShare')],
    about: (p) => `Heal an ally (or itself) at ${p.hp ?? 60}% HP or less.`,
    run: (dc, p) => dc.useOn('Heal', allies(dc.battle, dc.actor).filter((c) => hpPct(c) <= num(p.hp, 60)), p.target ?? 'lowestHpShare') },
  buffAllies: { group: 'action', label: 'Buff allies', params: [targetParam('random')],
    about: () => 'Use a buff card on an ally (or itself) that doesn\'t have that buff yet.',
    run: (dc, p) => dc.useOn('Buff', allies(dc.battle, dc.actor), p.target ?? 'random', { skipIfHas: true }) },
  debuffEnemy: { group: 'action', label: 'Debuff an enemy', params: [targetParam('random')],
    about: () => 'Use a card that puts a debuff on an enemy who doesn\'t have it yet.',
    run: (dc, p) => dc.useOn('Debuff', opponents(dc.battle, dc.actor), p.target ?? 'random', { skipIfHas: true }) },
  useTag: { group: 'action', label: 'Use a card with a tag', params: [{ key: 'tag', label: 'Tag', type: 'tag', default: 'Control' }, targetParam('random')],
    about: (p) => `Use a "${p.tag ?? 'Control'}" card (or item) if it has one.`,
    run: (dc, p) => {
      const tag = p.tag ?? 'Control';
      const list = dc.tagged(tag);
      if (!list.length) return null;
      const self = list.find((o) => o.target == null);
      if (self) return self;
      const pool = [...new Set(list.map((o) => o.target))].map((uid) => dc.byUid(uid)).filter(Boolean);
      const t = pickTarget(pool, p.target ?? 'random', dc.actor);
      return t ? list.find((o) => o.target === t.uid) : null;
    } },
  buffSelf: { group: 'action', label: 'Buff itself', params: [],
    about: () => 'Use a buff card (or item) on itself, if it doesn\'t have that buff yet.',
    run: (dc) => dc.useOn('Buff', [dc.actor], 'random', { skipIfHas: true }) },
  useDefense: { group: 'action', label: 'Use defensive cards', params: [hpParam(100), targetParam('lowestHpShare')],
    about: (p) => `Play a defensive card${num(p.hp, 100) < 100 ? ` at ${p.hp}% HP or less` : ''} (not one whose buff is already up).`,
    run: (dc, p) => (hpPct(dc.actor) > num(p.hp, 100) ? null : dc.playCard((def) => actionType(def) === 'defense', p.target ?? 'lowestHpShare', { skipIfHas: true })) },
  useUtility: { group: 'action', label: 'Use utility cards', params: [targetParam('random')],
    about: () => 'Play a utility card (not one whose buff is already up).',
    run: (dc, p) => dc.playCard((def) => actionType(def) === 'utility', p.target ?? 'random', { skipIfHas: true }) },
  useCard: { group: 'action', label: 'Use a specific card', params: [{ key: 'card', label: 'Card', type: 'card', default: '' }, targetParam('random')],
    about: (p) => (p.card ? `Play "${p.cardName ?? p.card}" whenever it's in hand and has a target.` : 'Play a chosen card whenever it\'s in hand (pick one).'),
    run: (dc, p) => (p.card ? dc.playCard((def, id) => id === p.card, p.target ?? 'random') : null) },
  specialAttack: { group: 'action', label: 'Use attack cards', params: [targetParam('myTarget')],
    about: () => 'Play an attack card if one can hit someone.',
    run: (dc, p) => dc.useOn('Attack', opponents(dc.battle, dc.actor), p.target ?? 'myTarget', { fallbackAny: true }) },
  basicAttack: { group: 'action', label: 'Basic attack', params: [targetParam('myTarget')],
    about: () => 'Make a basic attack on someone in reach.',
    run: (dc, p) => {
      const opts = dc.options.filter((o) => o.action === 'attack');
      const t = pickTarget(opts.map((o) => dc.byUid(o.target)), p.target ?? 'myTarget', dc.actor) ?? dc.byUid(opts[0]?.target);
      return t ? opts.find((o) => o.target === t.uid) : null;
    } },

  // -- Which target --
  engage: { group: 'target', label: 'Engage an enemy', params: [targetParam('random'), { key: 'switch', label: 'Switch targets', type: 'bool', default: false }],
    about: (p) => `Advance on an enemy (${TARGET_RULES[p.target ?? 'random']?.toLowerCase()})${p.switch ? ', switching to a better one even when already in melee' : ' when it isn\'t in melee yet'}.`,
    run: (dc, p) => {
      if (dc.flags.noAdvance) return null;
      const inMelee = opponents(dc.battle, dc.actor).some((t) => canMelee(dc.battle, dc.actor, t));
      const adv = dc.options.filter((o) => o.action === 'advance');
      if (!adv.length) return null;
      const want = pickTarget(opponents(dc.battle, dc.actor).filter((t) => adv.some((o) => o.target === t.uid) || t.uid === dc.actor.meleeTarget), p.target ?? 'random', dc.actor);
      if (!want || want.uid === dc.actor.meleeTarget) return null;
      if (inMelee && !p.switch) return null;
      return adv.find((o) => o.target === want.uid) ?? null;
    } },

  // -- Auto-battle (PCs and pets): hand control back to the player --
  stopBelowHp: { group: 'auto', label: 'Stop auto-battle when hurt', params: [hpParam(30)],
    about: (p) => `Hand control back to the player when this character is at ${p.hp ?? 30}% HP or less.`,
    run: (dc, p) => (hpPct(dc.actor) <= num(p.hp, 30) ? { stop: `${dc.actor.name} is at ${Math.round(hpPct(dc.actor))}% HP` } : null) },
  stopAllyDown: { group: 'auto', label: 'Stop auto-battle if an ally falls', params: [],
    about: () => 'Hand control back to the player as soon as anyone in the party is defeated.',
    run: (dc) => { const down = dc.battle.combatants.find((c) => c.side === dc.actor.side && c.hp <= 0); return down ? { stop: `${down.name} has fallen` } : null; } },
  stopTough: { group: 'auto', label: 'Stop auto-battle against tough enemies', params: [{ key: 'rank', label: 'Elite or boss', type: 'select', options: ['elite', 'boss'], default: 'boss' }],
    about: (p) => `Hand control back to the player if ${p.rank === 'elite' ? 'an elite or a boss' : 'a boss'} is in the fight.`,
    run: (dc, p) => {
      const ranks = p.rank === 'elite' ? ['elite', 'boss'] : ['boss'];
      const foe = opponents(dc.battle, dc.actor).find((c) => ranks.includes(c.rank));
      return foe ? { stop: `${foe.name} is ${foe.rank === 'boss' ? 'a boss' : 'an elite'}` } : null;
    } },
};

export const BEHAVIOR_GROUPS = { survival: 'Self-preservation', action: 'Choosing an action', target: 'Choosing a target', auto: 'Auto-battle (stop and hand back control)' };

/** What creatures do when they have no behaviors of their own. */
export const DEFAULT_BEHAVIORS = [{ type: 'fleeBelowHp', hp: 20 }, { type: 'engage', target: 'random' }, { type: 'specialAttack', target: 'myTarget' }, { type: 'basicAttack', target: 'myTarget' }];
/** A PC's or pet's starting list for auto-battle. */
export const DEFAULT_PC_BEHAVIORS = [
  { type: 'stopBelowHp', hp: 30 }, { type: 'stopAllyDown' }, { type: 'healSelf', hp: 40 },
  { type: 'engage', target: 'random' }, { type: 'specialAttack', target: 'myTarget' }, { type: 'basicAttack', target: 'myTarget' },
];

/** An NPC companion's list when it has none of its own (no auto-battle stops: the game always runs it). */
export const DEFAULT_COMPANION_BEHAVIORS = [
  { type: 'healSelf', hp: 40 }, { type: 'engage', target: 'random' }, { type: 'specialAttack', target: 'myTarget' }, { type: 'basicAttack', target: 'myTarget' },
];

const num = (x, d) => (x == null || x === '' || Number.isNaN(Number(x)) ? d : Number(x));
const hpPct = (c) => 100 * share(c);

/** "Flee when hurt (20%)" */
export function describeBehavior(b, db = null) {
  const def = BEHAVIORS[b?.type];
  if (!def) return `Unknown behavior "${b?.type}"`;
  const chance = b.chance != null && Number(b.chance) < 100 ? ` (${Number(b.chance)}% of the time)` : '';
  const cardName = b.card ? db?.actions?.[b.card]?.name : null; // "Use a specific card" names the card when it can
  return `${def.about({ ...defaultsOf(b.type), ...b, ...(cardName ? { cardName } : {}) })}${chance}`;
}
export const defaultsOf = (type) => Object.fromEntries((BEHAVIORS[type]?.params ?? []).map((p) => [p.key, p.default]));

// ---- Deciding ----

/** The decision context for one turn: the actor's options (cards, items, basic actions) with their tags. */
function contextFor(battle, actor, db, state) {
  // Curse cards (a hex's dead weight) are never chosen by a behavior: playing one only puts it back in the deck.
  const options = playerOptions(battle, db, state, actor).filter((o) => o.action !== 'delay' && !(o.card && db.actions?.[o.card]?.curse)).map((o) => ({
    ...o,
    tags: o.card ? actionTags(db, db.actions?.[o.card]) : o.item ? itemTags(db, db.items?.[o.item])
      : o.action === 'attack' ? ['Attack', 'Basic', actor.attack?.ranged ? 'Ranged' : 'Melee'] : o.action === 'advance' ? ['Advance', 'Basic'] : [],
  }));
  const byUid = (uid) => battle.combatants.find((c) => c.uid === uid) ?? null;
  const dc = {
    battle, actor, db, options, flags: {}, byUid,
    basic: (id) => options.find((o) => o.action === id && !(id === 'advance' && dc.flags.noAdvance)) ?? null,
    stance: (id) => options.find((o) => o.action === 'shift' && o.target === id) ?? null,
    tagged: (tag) => options.filter((o) => (o.card || o.item) && o.tags.includes(tag) && !(dc.flags.noAdvance && o.tags.includes('Advance'))),
    /** A card from the hand that `pick(def, id)` accepts, on a target chosen by the rule (self-targeted ones need none). */
    playCard(pick, rule, { skipIfHas = false } = {}) {
      const list = options.filter((o) => o.card && pick(db.actions?.[o.card], o.card))
        .filter((o) => !skipIfHas || !alreadyHas(db, o, o.target == null ? actor : byUid(o.target)));
      if (!list.length) return null;
      const self = list.find((o) => o.target == null);
      if (self) return self;
      const t = pickTarget([...new Set(list.map((o) => o.target))].map(byUid).filter(Boolean), rule, actor)
        ?? pickTarget([...new Set(list.map((o) => o.target))].map(byUid).filter(Boolean), 'random', actor);
      return t ? list.find((o) => o.target === t.uid) : null;
    },
    /** A card/item with this tag used on one of `pool` (by the target rule); self-targeted ones count for the actor. */
    useOn(tag, pool, rule, { skipIfHas = false, fallbackAny = false } = {}) {
      const list = dc.tagged(tag).filter((o) => !skipIfHas || !alreadyHas(db, o, o.target == null ? actor : byUid(o.target)));
      if (!list.length) return null;
      const self = list.filter((o) => o.target == null);
      const candidates = pool.filter((c) => list.some((o) => o.target === c.uid) || (c === actor && self.length));
      let t = pickTarget(candidates, rule, actor);
      if (!t && fallbackAny) t = pickTarget(candidates, 'random', actor);
      if (!t) return null;
      return list.find((o) => o.target === t.uid) ?? (t === actor ? self[0] : null) ?? null;
    },
  };
  return dc;
}

/** Does the target already have every buff this card/item would give? (so Buff/Debuff behaviors don't repeat themselves) */
function alreadyHas(db, o, target) {
  const def = o.card ? db.actions?.[o.card] : db.items?.[o.item]?.use;
  const buffs = (def?.effects ?? []).filter((e) => e?.type === 'addBuff').map((e) => e.buff);
  return Boolean(target) && buffs.length > 0 && buffs.every((id) => (target.buffs ?? []).some((b) => b.id === id));
}

/**
 * Choose an action for `actor`: { action, target } (target: a uid, a stance id or null), or { stop: reason } when a PC's
 * auto-battle should hand back control. `list` defaults to the actor's own behaviors.
 */
export function chooseByBehaviors(battle, actor, db, state = null, list = actor.behaviors) {
  const dc = contextFor(battle, actor, db, state);
  const pick = (o) => ({ action: o.action, target: o.target ?? null, behavior: o.behavior ?? null });
  // A bad stance it was knocked into (Prone…): get back up first.
  const usual = actor.startStance ?? 'balanced';
  if (stanceDef(db, actor.stance)?.rules?.bad && actor.stance !== usual) { const s = dc.stance(usual); if (s) return pick(s); }

  const own = Array.isArray(list) && list.length ? list : null;
  // A challenge match is non-lethal, so nobody runs: flee behaviors are skipped.
  const FLEEING = ['fleeBelowHp']; // (Escape stays: in a challenge it only withdraws)
  for (const b of (own ?? DEFAULT_BEHAVIORS).filter((x) => !(battle.challenge && FLEEING.includes(x?.type)))) {
    const def = BEHAVIORS[b?.type];
    if (!def) continue;
    const stopKey = `${actor.uid}:${b.type}`;
    if (def.group === 'auto' && battle.autoStopped?.[stopKey]) continue; // each stop hands back control once per battle
    if (b.chance != null && random() * 100 >= Number(b.chance)) continue; // didn't come up this time: next one
    const got = def.run(dc, { ...defaultsOf(b.type), ...b });
    if (got?.stop) { (battle.autoStopped ??= {})[stopKey] = true; return { stop: got.stop }; }
    if (got) return { ...pick(got), behavior: b.type };
  }
  // Fallback: engage, attack card, basic attack (no flee here: lists choose for themselves).
  for (const b of DEFAULT_BEHAVIORS.slice(1)) {
    const got = BEHAVIORS[b.type].run(dc, { ...defaultsOf(b.type), ...b });
    if (got) return { ...pick(got), behavior: 'fallback' };
  }
  // Stuck (nothing in reach): a self card, a stance that helps (flyers take to the air, Planted gets up), or leave.
  const selfCard = dc.options.find((o) => o.card && o.target == null);
  if (selfCard) return pick(selfCard);
  const known = actor.knownStances ?? [];
  if (!canMove(actor) && known.includes('balanced') && actor.stance !== 'balanced' && dc.stance('balanced')) return pick(dc.stance('balanced'));
  if (known.includes('flying') && actor.stance !== 'flying' && opponents(battle, actor).some(isFlying) && dc.stance('flying')) return pick(dc.stance('flying'));
  if (actor.controlled || (actor.kind === 'player' && !actor.npcCompanion)) {
    // Out of reach (e.g. every enemy is flying) but someone in the party can still get at them, or draw one down with
    // a Taunt: wait for the turn and let them, rather than stopping auto-battle. A long stalemate still stops it.
    if (partyCanReach(battle, actor, db, state) && (battle.autoIdle = (battle.autoIdle ?? 0) + 1) <= 6 * allies(battle, actor).length) {
      return { action: 'wait', target: null, behavior: 'waitForOpening' };
    }
    return { stop: 'nothing it can do reaches the enemy' };
  }
  // Only a creature whose list includes fleeing gives up and leaves, and only once it's hurt down to that behavior's
  // threshold: a healthy support caster with nothing in reach waits for an opening (new cards next turn) instead.
  const fleeRule = (own ?? DEFAULT_BEHAVIORS).find((b) => b?.type === 'fleeBelowHp');
  const mayFlee = !battle.challenge && fleeRule && hpPct(actor) <= num(fleeRule.hp, 20);
  if (mayFlee && dc.basic('flee')) return pick(dc.basic('flee'));
  const any = dc.options.find((o) => o.action !== 'flee' && o.action !== 'withdraw' && o.action !== 'dismount'); // a rider waits for its mount to carry it in
  return any ? pick(any) : { action: 'wait', target: null };
}

/**
 * Can anyone in the actor's party act on an enemy, now or soon? Another member with an option that targets an enemy
 * (a card, item, ranged or melee attack in reach), anyone holding a Taunt card in hand, deck or discard (it turns a
 * flyer onto them), or a flyer already diving on one of them (so they can hit back next turn).
 */
function partyCanReach(battle, actor, db, state) {
  const foes = new Set(opponents(battle, actor).map((c) => c.uid));
  const party = allies(battle, actor);
  if (opponents(battle, actor).some((e) => party.some((a) => e.meleeTarget === a.uid))) return true;
  const taunts = (id) => (db.actions?.[id]?.effects ?? []).some((e) => e?.type === 'taunt');
  if (party.some((a) => [...(a.hand ?? []), ...(a.deck ?? []), ...(a.discard ?? [])].some(taunts))) return true;
  return party.some((a) => a !== actor && playerOptions(battle, db, state, a).some((o) => o.target && foes.has(o.target) && o.action !== 'advance'));
}

/** The behaviors a combatant uses: its own list, else (for PCs/pets) the auto-battle defaults. */
export function behaviorsOf(entryOrCharacter, { pc = false } = {}) {
  const own = Array.isArray(entryOrCharacter?.behaviors) ? entryOrCharacter.behaviors.filter((b) => BEHAVIORS[b?.type]) : []; // (retired types drop out)
  if (own.length) return own;
  // Older content: "ai": { "fleeBelow": 0.25 } becomes a Flee behavior in front of the defaults.
  const flee = Number(entryOrCharacter?.ai?.fleeBelow ?? 0);
  if (!pc && flee > 0) return [{ type: 'fleeBelowHp', hp: Math.round(flee * 100) }, ...DEFAULT_BEHAVIORS.slice(1)];
  return pc ? DEFAULT_PC_BEHAVIORS : null;
}

/** An NPC companion's behaviors: its own (or its template's) without the auto-battle stops, else the companion defaults. */
export function companionBehaviorsOf(pc, tpl = null) {
  const src = Array.isArray(pc?.behaviors) && pc.behaviors.length ? pc.behaviors : tpl?.behaviors;
  const own = (Array.isArray(src) ? src : []).filter((b) => BEHAVIORS[b?.type] && BEHAVIORS[b.type].group !== 'auto');
  return own.length ? own : DEFAULT_COMPANION_BEHAVIORS;
}

export { ACTIONS, isActive };
