// Runs a battle using Action Points (AP):
//   1. Every creature starts with a random AP between 0 and its initiative.
//   2. The creature with the most AP acts; the action's cost is subtracted from its AP.
//   3. If any creature's AP is below zero after an action, the round ends:
//      every creature gains its "AP per round", then back to step 2.
// Monsters act automatically; the loop pauses whenever it's the turn of someone the player controls: a player
// character (the main one, uid "p", or a companion, "pc:<id>") or one of their pets ("pet:<id>", see party.js).
//
// The battle lives in state.battle (plain data, so a battle in progress is saved too).

import { classPerks } from '../classes.js';
import { applyEffects, giveDrops } from '../effects.js';
import { monsterLootCalls } from '../loot.js';
import { homecomingBlocker } from './homecoming.js';
import { activeBuffs, gearSheet, playerSheet, isDualWielding } from '../gear.js';
import { addBuff, grantedBuffs, isGranted, tickBuffs } from '../buffs.js';
import { actionTags, itemTags } from './actionTags.js';
import { refreshCombatant } from './combatant.js';
import { ACTIONS, isActive, isEngaged, performSpecial, specialTargets, whyUnavailable } from './actions.js';
import { behaviorsOf, chooseByBehaviors, companionBehaviorsOf, DEFAULT_BEHAVIORS } from './behaviors.js';
import { buildDeck, countList, creatureDeck, deckCounts, draw, DRAW_PER_ROUND, HAND_START, playCard } from './deck.js';
import { applyKillReputation, applyZoneKillReputation } from '../reputation.js';
import { recordRemains } from '../skills.js';
import { noteLuck, partyBest, partyLuck, rollLucky } from '../luck.js';
import { rollBreakage } from '../gearInstances.js';
import { assignStance, pickStartingStance, stanceFumble, stanceSources } from './stances.js';
import { followerDied, partyDefeated, recordKill, recordUse, recordWin } from '../quests.js';
import { equippedCharges, inventoryCharges, spendEquippedCharge, spendInventoryCharge, USE_COST, usableIn, useTarget } from '../itemUse.js';
import { applyUseEffects } from './useItem.js';
import { actionCost, creatureSheet, derive, mobTypeOf, rankOf, COMBAT_MP_REGEN_SHARE, DEFAULT_ATTACK, DEFEAT_HP_FRACTION, randAp } from './rules.js';
import { random } from '../rng.js';
import { awardBattleXp, characterOf } from './experience.js';
import { companionFalls, leaderOf, livingPcs, petIdsOf, memberByKey, mountOf, partyCompanions, partyPcs, partySize, pcKey, petMonster, reviveAll, homeLocation } from '../party.js';
import { companionBattleSpoils } from '../companions.js';
import { dismount, syncMounts } from './actions.js';
import { PROC_EFFECTS, triggerProcs } from './procs.js';
import { isFood, eatMeal } from '../foods.js';
import { roadSafetyOnWin } from '../caravans.js';
import { petLeftAbove, underwaterHere } from '../breath.js';

const round2 = (x) => Math.round(x * 100) / 100; // keeps fractional AP free of float noise

const MAX_STEPS = 2000; // safety net against endless loops

export const playerOf = (battle) => battle.combatants.find((c) => c.uid === 'p') ?? battle.combatants.find((c) => c.kind === 'player');
/** Is this combatant the player's to command (a PC or pet; not a companion, an escort or a summon)? */
export const isControlled = (c) => Boolean(c.controlled || (c.kind === 'player' && !c.npcCompanion));
/** Everyone the player controls (PCs and pets). Older saved battles: the player character. */
const controlledOf = (battle) => battle.combatants.filter(isControlled);
/** Party characters with save data (PCs, pets and NPC companions): they keep HP, MP and buffs after the fight. */
const charactersOf = (battle) => battle.combatants.filter((c) => c.side === 'player' && (isControlled(c) || c.npcCompanion));
/** NPCs fighting on the player's side (escorted quest NPCs). They act on their own. */
const alliesOf = (battle) => battle.combatants.filter((c) => c.side === 'player' && c.kind === 'npcs');
const companionsOf = (battle) => battle.combatants.filter((c) => c.companion);
const active = (battle) => battle.combatants.filter(isActive);

/** baseSheet: stats before buffs. buffs: active buffs (stored, gear-granted or innate). */
function combatant(db, uid, side, kind, id, baseSheet, name, buffs = []) {
  const c = {
    uid, side, kind, id, name,
    baseSheet,                                // stats before buffs; derived stats are recomputed from this + buffs
    buffs: structuredClone(buffs),
    levelGains: baseSheet.levelGains ?? null, // from creature levels (for the stats popup)
    ai: baseSheet.ai ?? {},
    behaviors: behaviorsOf(baseSheet),        // monsters/NPCs: their own (or null = the defaults); PCs/pets set below
    ap: 0,
    meleeTarget: null,                        // uid of the creature it advanced on (see actions.js)
    mobType: kind === 'player' ? null : mobTypeOf(baseSheet), // for Nemesis skills (partySkills.js); PCs set below
    ...(baseSheet.nemesis ? { nemesis: baseSheet.nemesis } : {}),
  };
  refreshCombatant(db, c); // sets derived, hp/maxHp, mp/maxMp, attack, procs (incl. buff procs)
  return c;
}

/** Tags a fighter counts as carrying (for cards with "requiresEquipped"): its equipped gear's tags, or a monster's/NPC's own. */
function gearTagsOf(db, who, entry = null) {
  const tags = new Set(entry?.tags ?? []);
  for (const id of Object.values(who?.equipment ?? {})) for (const t of db.items?.[id]?.tags ?? []) tags.add(t);
  if (who && isDualWielding(db, who)) tags.add('dual_wield'); // cards with "requiresEquipped": ["dual_wield"]
  return [...tags];
}

/** Give a combatant its shuffled deck and opening hand. */
function dealCards(c, counts, extra = 0) {
  c.deck = buildDeck(counts);
  c.hand = [];
  c.discard = [];
  draw(c, HAND_START + extra + (c.derived?.handSize ?? 0)); // elites and bosses start with extra cards; handSize bonuses too
}

/**
 * setup: { monsters: [id or { id, level }], foes: [{ kind, id, level? }] (e.g. a hostile NPC), encounterId, threat? }
 * A "level" spawns the creature at that level instead of its content level (threat-generated encounters).
 */
// SUMMON: { "type": "summon", "monster": "shambling_corpse", "count": 1, "max": 4 } (proc/card/item effect) adds monsters
// to the summoner's side mid-battle ("max": no more than that many of them alive on its side at once). They fight
// with their own behaviors, drop no loot and give no XP (they weren't there at the start).
PROC_EFFECTS.summon = {
  about: 'adds monsters to the user\'s side mid-battle: "monster", "count" (default 1), "max" alive at once',
  apply(ctx, battle, owner, other, e) {
    const m = ctx.db.monsters?.[e.monster];
    if (!battle || !owner || owner.hp <= 0 || !m) return;
    const alive = () => battle.combatants.filter((c) => c.side === owner.side && c.id === e.monster && c.hp > 0 && !c.fled).length;
    for (let i = 0; i < Math.max(1, Number(e.count ?? 1)); i++) {
      if (e.max != null && alive() >= e.max) break;
      battle.summoned = (battle.summoned ?? 0) + 1;
      const c = combatant(ctx.db, `z${battle.summoned}`, owner.side, 'monsters', e.monster, creatureSheet(m), m.name ?? e.monster, grantedBuffs(m, { innate: true }));
      c.gearTags = gearTagsOf(ctx.db, null, m);
      c.summoned = true;
      c.ap = 0;
      dealCards(c, creatureDeck(m));
      battle.combatants.push(c);
      ctx.log(`${m.name ?? e.monster} ${e.text ?? 'joins the fight'}${owner.side === 'enemy' ? '' : ' on the party\'s side'}!`, 'special');
    }
  },
};

/** A battle's enemy combatants from a list of spawns ([id or { id, level }], { kind, id } foes), uids prefix + index. */
function makeFoes(db, monsters, extra = [], prefix = 'm') {
  const list = [...monsters.map((m) => (typeof m === 'string' ? { kind: 'monsters', id: m } : { kind: 'monsters', ...m })), ...extra]
    .filter((f) => db[f.kind]?.[f.id]);
  const key = (f) => `${f.kind}:${f.id}`;
  const totals = {};
  for (const f of list) totals[key(f)] = (totals[key(f)] ?? 0) + 1;
  const counts = {};
  return list.map((f, i) => {
    const { kind, id, level } = f;
    const m = db[kind][id];
    const rank = rankOf(m);
    counts[key(f)] = (counts[key(f)] ?? 0) + 1;
    const name = totals[key(f)] > 1 ? `${m.name ?? id} ${String.fromCharCode(64 + counts[key(f)])}` : (m.name ?? id);
    // Each spawned monster rolls its own random level gains.
    const foe = combatant(db, `${prefix}${i}`, 'enemy', kind, id, creatureSheet(m, { rng: random, level }), name, grantedBuffs(m, { innate: true }));
    foe.gearTags = gearTagsOf(db, null, m);
    if (m.rank && rank !== rankOf(null)) foe.rank = m.rank; // elite / boss
    if (m.properName ?? (m.rank === 'boss' || m.unique)) foe.properName = true;  // "Old Greymaw attacks", not "The Old Greymaw"
    dealCards(foe, creatureDeck(m), rank.extraHand);
    // A monster that rides ("rides": "<monster id>": a clan rider's horse) comes with its mount, which carries it
    // like a player's: the rider starts Mounted and is thrown when the mount falls.
    const steed = m.rides && db.monsters?.[m.rides];
    if (!steed || !db.stances?.mounted) return [foe];
    const horse = combatant(db, `${prefix}${i}r`, 'enemy', 'monsters', m.rides, creatureSheet(steed, { rng: random, level }), `${name}'s ${steed.name ?? m.rides}`, grantedBuffs(steed, { innate: true }));
    horse.gearTags = gearTagsOf(db, null, steed);
    dealCards(horse, creatureDeck(steed));
    foe.mountUid = horse.uid; foe.mountBonuses = steed.mount?.bonuses ?? null; horse.riderUid = foe.uid;
    return [foe, horse];
  }).flat();
}

// WAVES (a battle encounter's "waves", encounters.js): when the last enemy falls and waves remain, the next wave joins
// at once. The party keeps its HP, MP and buffs, and gets a short breather: everyone on its side starts the wave with
// full AP. Wave foes give XP and loot like the first ones.
function nextWave(ctx, battle) {
  const { db } = ctx;
  const spawns = battle.waves.shift();
  battle.wave = (battle.wave ?? 1) + 1;
  const foes = makeFoes(db, spawns, [], `w${battle.wave}m`);
  for (const c of foes) {
    const src = stanceSourcesOf(db, ctx.state, c);
    c.knownStances = src.known;
    c.startStance = pickStartingStance(src);
    if (c.mountUid) { c.startStance = 'mounted'; c.knownStances = [...new Set([...c.knownStances, 'mounted'])]; }
    assignStance(db, c, c.startStance);
    refreshCombatant(db, c);
    c.ap = randAp(c.derived.initiative);
  }
  for (const c of battle.combatants) if (c.side === 'player' && c.hp > 0 && !c.fled) c.ap = Math.max(c.ap, c.derived.initiative);
  battle.combatants.push(...foes);
  ctx.log(`— Wave ${battle.wave} of ${battle.waveCount} —`, 'round');
  ctx.log(`${foes.map((f) => f.name).join(', ')} ${foes.length > 1 ? 'charge' : 'charges'} in!`, 'special');
  for (const c of foes) triggerProcs(ctx, battle, c, 'battleStart', null);
}

/** Does an item heal (or revive)? Such items are "outside healing", banned in a fight with "noOutsideHealing". */
export function itemHeals(item) {
  const walk = (n) => (Array.isArray(n) ? n.some(walk) : n && typeof n === 'object'
    ? ['heal', 'restoreHp', 'revive', 'regen'].includes(n.type) || Object.values(n).some(walk) : false);
  return walk(item?.use?.effects ?? []);
}

/**
 * Start a battle. "duel": a party key ('p' or 'pc:<id>'): a one-on-one fight: only that PC fights (no pets, NPC
 * companions, escorts, summoned or helping creatures); losing knocks them out (1 HP) instead of felling the party.
 * "noOutsideHealing": items that heal can't be used (the fighter's own abilities and gear still work).
 * "startBuffs": [{ "buff": "pit_chained", "side": "player" | "enemy" }]: buffs everyone on that side starts with.
 * "bannedTags": ["Ranged", "Spell"]: the party can't use cards or items with these tags (actionTags.js); "Ranged" also
 * stops a ranged weapon's basic attack.
 */
export function startBattle(ctx, { monsters = [], foes: extra = [], allies: helpers = [], encounterId, threat = null, challenge = false, waves = [], duel = null, noOutsideHealing = false, startBuffs = [], bannedTags = [], ruleOnVictory = null }) {
  const { state, db } = ctx;
  // A challenge battle (training bouts, arena matches, PvP): when it ends, every character is put back exactly as they
  // were before it started, so record the party now.
  const snapshot = challenge ? challengeSnapshot(state) : null;
  // A challenge match also revives the party's Dead for its duration, at full HP (the snapshot puts them back after).
  const revived = []; const revivedUids = new Set();
  if (challenge) {
    const keyOf = (pc) => (pc === state.player ? 'p' : `pc:${pc.id}`);
    for (const pc of partyPcs(state)) if (pc.dead) { delete pc.dead; pc.hp = 1; revived.push(pc.name); revivedUids.add(keyOf(pc)); }
    for (const pet of partyPcs(state).flatMap((pc) => petIdsOf(pc).map((id) => state.pets?.[id])).filter(Boolean)) {
      if (pet.dead) { delete pet.dead; pet.hp = 1; revived.push(pet.name); revivedUids.add(`pet:${pet.id}`); }
    }
  }
  // The party: every living PC, then the pets of the party's PCs (a dead PC's pet still fights).
  const pcs = livingPcs(state).filter((pc) => !duel || pcKey(pc) === duel).map((pc) => {
    const main = pc === state.player;
    const c = combatant(db, main ? 'p' : `pc:${pc.id}`, 'player', 'player', main ? 'player' : pc.id, gearSheet(db, pc), pc.name, activeBuffs(db, pc));
    c.controlled = true;
    c.behaviors = behaviorsOf(pc, { pc: true }); // for auto-battle
    c.gearTags = gearTagsOf(db, pc);
    c.properName = true; // PCs are named: "Ash hits the Wolf"
    c.mobType = db.races?.[pc.race]?.mobType ?? 'humanoid';
    dealCards(c, deckCounts(db, pc));
    c.hp = Math.min(pc.hp, c.maxHp);
    c.mp = Math.min(pc.mp, c.maxMp);
    return c;
  });
  const pets = duel ? [] : partyPcs(state).flatMap((pc) => petIdsOf(pc).map((id) => [pc, state.pets?.[id]])).flatMap(([pc, pet]) => {
    const m = pet && !pet.dead && !petLeftAbove(db, state, pet) && petMonster(db, pet); // underwater: pets without breath stay above (breath.js)
    if (!m) return [];
    const c = combatant(db, `pet:${pet.id}`, 'player', 'monsters', m.id, gearSheet(db, pet), pet.name, activeBuffs(db, pet));
    Object.assign(c, { controlled: true, properName: true, pet: pet.id, gearTags: gearTagsOf(db, pet, m), behaviors: behaviorsOf(pet, { pc: true }) });
    dealCards(c, deckCounts(db, pet));
    c.hp = Math.min(pet.hp, c.maxHp);
    c.mp = Math.min(pet.mp, c.maxMp);
    // A mount carries its PC: the rider starts Mounted and moves with it.
    const rider = pcs.find((r) => r.uid === (pc === state.player ? 'p' : `pc:${pc.id}`));
    if (rider && !rider.mountUid && mountOf(db, pet) && db.stances?.mounted) { // (one mount per rider: the first)
      rider.mountUid = c.uid;
      rider.mountBonuses = mountOf(db, pet).bonuses ?? null;
      rider.saddleBonuses = db.items?.[pet.equipment?.saddle]?.riderBonuses ?? null; // the saddle's bonuses for its rider
      c.riderUid = rider.uid;
    }
    return [c];
  });

  // NPC companions (party.js): party characters the game runs, on their own behaviors (the player can't change them).
  const npcCompanions = partyCompanions(state).filter((pc) => !pc.dead && !duel).map((pc) => {
    const c = combatant(db, `pc:${pc.id}`, 'player', 'player', pc.id, gearSheet(db, pc), pc.name, activeBuffs(db, pc));
    c.npcCompanion = true;
    c.mobType = db.races?.[pc.race]?.mobType ?? 'humanoid';
    c.behaviors = companionBehaviorsOf(pc, db.companions?.[pc.template]);
    c.gearTags = gearTagsOf(db, pc);
    c.properName = true;
    dealCards(c, deckCounts(db, pc));
    c.hp = Math.min(pc.hp, c.maxHp);
    c.mp = Math.min(pc.mp, c.maxMp);
    return c;
  });

  // Name duplicates "Wolf A", "Wolf B", ...
  const foes = makeFoes(db, monsters, extra);

  // NPCs travelling with the party (escort quests) fight beside you, controlled by the game. HP carries over between fights.
  const allies = (duel ? [] : state.party?.followers ?? []).filter((id) => db.npcs?.[id]).map((id, i) => {
    const npc = db.npcs[id];
    const ally = combatant(db, `a${i}`, 'player', 'npcs', id, creatureSheet(npc), npc.name ?? id, grantedBuffs(npc, { innate: true }));
    ally.gearTags = gearTagsOf(db, null, npc);
    dealCards(ally, creatureDeck(npc));
    const hp = state.party.followerHp?.[id];
    if (hp != null) ally.hp = Math.max(1, Math.min(hp, ally.maxHp));
    // Followers fight until they're hurt, then get out of melee and flee rather than fight to the death (at 50% HP,
    // unless their own behaviors set an Escape threshold). One who gets away is safe and still travels with the party.
    const own = ally.behaviors ?? DEFAULT_BEHAVIORS;
    ally.behaviors = own.some((b) => b?.type === 'escape') ? own : [{ type: 'escape', hp: 50 }, ...own];
    return ally;
  });

  // Called companions (the Call Companion skill): monsters fighting for the party for a few battles.
  const companions = (duel ? [] : state.party?.companions ?? []).filter((c) => db.monsters?.[c.id]).map((c, i) => {
    const m = db.monsters[c.id];
    const ally = combatant(db, `c${i}`, 'player', 'monsters', c.id, creatureSheet(m, { level: c.level }), `${m.name ?? c.id} (summoned)`, grantedBuffs(m, { innate: true }));
    ally.companion = true;
    dealCards(ally, creatureDeck(m));
    if (c.hp != null) ally.hp = Math.max(1, Math.min(c.hp, ally.maxHp));
    return ally;
  });

  // Monsters that fight beside the party in this one battle (a battle encounter's "allies"): the game controls them.
  const helping = (duel ? [] : helpers).filter((id) => db.monsters?.[id]).map((id, i) => {
    const m = db.monsters[id];
    const ally = combatant(db, `h${i}`, 'player', 'monsters', id, creatureSheet(m), `${m.name ?? id} (ally)`, grantedBuffs(m, { innate: true }));
    ally.gearTags = gearTagsOf(db, null, m);
    dealCards(ally, creatureDeck(m));
    return ally;
  });

  for (const c of [...pcs, ...pets]) if (revivedUids.has(c.uid)) c.hp = c.maxHp; // revived for the match: full HP
  const combatants = [...pcs, ...pets, ...npcCompanions, ...allies, ...companions, ...helping, ...foes];

  // Stances: everyone knows the basic ones plus what their gear/classes/nature teach; they start Balanced unless
  // something gives them an alternate starting stance.
  for (const c of combatants) {
    const src = stanceSourcesOf(db, state, c);
    c.knownStances = src.known;
    c.startStance = pickStartingStance(src);
    if (c.mountUid) { c.startStance = 'mounted'; c.knownStances = [...new Set([...c.knownStances, 'mounted'])]; } // overrides other starting stances
    assignStance(db, c, c.startStance);
    refreshCombatant(db, c);
  }
  noteStances(state, combatants);
  for (const c of combatants) c.ap = randAp(c.derived.initiative);
  state.battle = { round: 1, combatants, engaged: [], encounterId, turn: null, threat, ...(duel ? { duel } : {}), ...(noOutsideHealing ? { noOutsideHealing: true } : {}),
    ...(bannedTags.length ? { bannedTags: [...bannedTags] } : {}), ...(ruleOnVictory?.length ? { ruleOnVictory } : {}) };
  // Underwater (breath.js): fire burns weakly for everyone.
  if (underwaterHere(db, state) && db.buffs?.underwater_fighting) startBuffs = [...(startBuffs ?? []), { buff: 'underwater_fighting', side: 'player' }, { buff: 'underwater_fighting', side: 'enemy' }];
  for (const sb of startBuffs ?? []) for (const c of combatants) {
    if ((sb.side ?? 'player') !== c.side || !db.buffs?.[sb.buff]) continue;
    addBuff(db, c.buffs, sb.buff, 1);
    refreshCombatant(db, c);
  }
  if (duel) ctx.log(`🥊 One on one: ${pcs[0]?.name ?? 'the fighter'} fights alone${noOutsideHealing ? ', with no outside healing (no healing items)' : ''}.`, 'system');
  else if (noOutsideHealing) ctx.log("No outside healing: healing items can't be used in this fight.", 'system');
  if (waves.length) Object.assign(state.battle, { waves: waves.map((w) => [...w]), wave: 1, waveCount: waves.length + 1 });
  if (snapshot) {
    state.battle.challenge = snapshot;
    ctx.log('⚔️ A challenge match: when it ends, everyone is restored to how they were before it began.', 'system');
    if (revived.length) ctx.log(`✨ ${revived.join(', ')} ${revived.length > 1 ? 'rejoin' : 'rejoins'} the fight for this match.`, 'system');
  }
  if (threat) ctx.log(threat.text ?? `Threat level ${threat.level} (party level ${threat.party}).`, 'threat');
  ctx.log('— Round 1 —', 'round');
  for (const c of combatants) triggerProcs(ctx, state.battle, c, 'battleStart', null);
  run(ctx);
}

/** Stances seen in battle (anyone's) are listed in the Archive's Stances tab. */
function noteStances(state, combatants) {
  const seen = (state.discovered.stances ??= {});
  for (const c of combatants) if (c.stance) seen[c.stance] = true;
}

/** Stances a combatant knows and may start in: PCs and pets from their gear and classes (pets also their monster's). */
function stanceSourcesOf(db, state, c) {
  const who = characterOf(state, c);
  if (!who) return stanceSources(db, c.kind, db[c.kind]?.[c.id]);
  const mine = stanceSources(db, 'player', who);
  if (!c.pet) return mine;
  const nature = stanceSources(db, 'monsters', db.monsters?.[c.id]);
  return { known: [...new Set([...mine.known, ...nature.known])], starting: [...mine.starting, ...nature.starting] };
}

/**
 * What the player can do right now: [{ action, target, label, cost, card?, item?, slot?, stance?, name, icon, targetName }]
 * One option per action and target; `name`/`icon` are the action without its target (for grouping in the UI).
 */
export function playerOptions(battle, db, state = null, who = null) {
  if (!who && !battle?.turn) return [];
  const actor = who ?? battle.combatants.find((c) => c.uid === battle.turn); // who: any combatant (the behaviors AI)
  const out = [];
  // Cards in hand (special actions), then the basic actions. Duplicate cards show one button.
  // Usable items (PCs only, not pets): from the shared inventory (not gear), or the PC's own equipped gear.
  const pc = state && actor.kind === 'player' ? characterOf(state, actor) : null;
  if (pc) {
    const itemTargets = (item) => {
      const t = useTarget(item);
      if (t === 'self') return [null];
      return specialTargets(battle, actor, { type: 'attack', target: t === 'enemy' ? 'enemy' : 'engaged' });
    };
    for (const id of Object.keys(state.inventory ?? {})) {
      const item = db.items?.[id];
      if (!usableIn(item, true) || item.type === 'gear' || inventoryCharges(db, state, id).usable <= 0) continue;
      if (battle.noOutsideHealing && itemHeals(item)) continue; // no outside healing
      if (battle.bannedTags?.length && itemTags(db, item).some((t) => battle.bannedTags.includes(t))) continue;
      for (const t of itemTargets(item)) out.push({ action: `item:inv:${id}`, target: t?.uid ?? null, label: `${item.name ?? id}${t ? ` → ${t.name}` : ''}`, cost: item.use.cost ?? USE_COST, item: id, name: item.name ?? id, targetName: t?.name ?? null });
    }
    for (const [slotId, id] of Object.entries(pc.equipment ?? {})) {
      const item = db.items?.[id];
      if (!usableIn(item, true) || equippedCharges(db, pc, slotId) <= 0) continue;
      for (const t of itemTargets(item)) out.push({ action: `item:slot:${slotId}`, target: t?.uid ?? null, label: `${item.name ?? id}${t ? ` → ${t.name}` : ''}`, cost: item.use.cost ?? USE_COST, item: id, slot: slotId, name: item.name ?? id, targetName: t?.name ?? null });
    }
  }
  const seen = new Set();
  const banned = actor.side === 'player' ? battle.bannedTags ?? [] : [];
  (actor.hand ?? []).forEach((id, i) => {
    const def = db?.actions?.[id];
    if (!def || seen.has(id)) return;
    if (banned.length && actionTags(db, def).some((t) => banned.includes(t))) return; // a rule of this fight
    seen.add(id);
    const cost = actionCost({ cost: def.cost ?? 5, physical: def.physical }, actor.derived);
    for (const t of specialTargets(battle, actor, def)) {
      out.push({ action: `special:${i}`, target: t?.uid ?? null, label: `${def.name ?? id}${t ? ` ${t.name}` : ''}`, cost, mp: Number(def.mp ?? 0) || null, card: id, name: def.name ?? id, targetName: t?.name ?? null });
    }
  });
  for (const action of Object.values(ACTIONS)) {
    const cost = actionCost(action, actor.derived);
    if (action.available && !action.available(battle, actor)) continue;
    if (action.id === 'attack' && banned.includes('Ranged') && actor.attack?.ranged) continue; // no ranged attacks
    if (action.choices) {
      // Shift: one option per stance it can change into.
      for (const id of action.choices(battle, actor, db)) {
        const st = db.stances[id];
        out.push({ action: action.id, target: id, label: `${st.icon ?? action.icon} ${st.name ?? id}`, cost, stance: id, name: action.label, icon: action.icon, targetName: st.name ?? id });
      }
    } else if (action.targets) {
      for (const t of action.targets(battle, actor)) {
        out.push({ action: action.id, target: t.uid, label: `${action.icon} ${action.label} ${t.name}`, cost, name: action.label, icon: action.icon, targetName: t.name });
      }
    } else {
      const name = action.labelFor?.(battle, actor) ?? action.label;
      out.push({ action: action.id, target: null, label: `${action.icon} ${name}`, cost, name, icon: action.icon, targetName: null });
    }
  }
  // A pending Delay takes AP off everything but another Delay.
  if (actor.delayAp > 0) for (const o of out) if (o.action !== 'delay') o.cost = afterDelay(actor, o.cost);
  return out;
}

/** An action's AP cost after the creature's pending Delay (minimum 0). */
function afterDelay(actor, cost) {
  return Math.max(0, round2(Number(cost) - Number(actor.delayAp ?? 0)));
}

/** Pay an action's AP: a pending Delay comes off it (and is used up), except on another Delay. Returns what was paid. */
function payAp(actor, cost, actionId) {
  const paid = actionId === 'delay' ? cost : afterDelay(actor, cost);
  if (actionId !== 'delay') actor.delayAp = 0;
  actor.ap = round2(actor.ap - paid);
  return paid;
}

/**
 * Basic actions the creature whose turn it is can't use right now, with why: [{ action, name, icon, cost, reason }].
 * The UI shows them greyed out with the reason as a tooltip, instead of leaving them out.
 */
export function blockedBasics(battle, db) {
  const actor = battle?.turn && battle.combatants.find((c) => c.uid === battle.turn);
  if (!actor) return [];
  const out = [];
  for (const id of ['attack', 'advance', 'withdraw', 'flee', 'shift']) {
    const reason = whyUnavailable(battle, actor, db, id);
    if (!reason) continue;
    const a = ACTIONS[id];
    out.push({ action: id, name: id === 'shift' ? 'Shift stance' : a.label.replace(/ on$/, ''), icon: a.icon, cost: actionCost(a, actor.derived), reason });
  }
  return out;
}

/** Auto-battle: the party's behaviors take over until the battle ends or one of their "stop" behaviors hands control back. */
export function startAutoBattle(ctx) {
  const battle = ctx.state.battle;
  if (!battle || battle.auto) return false;
  battle.auto = true;
  ctx.log('▶ Auto-battle: the party follows its behaviors.', 'system');
  if (battle.turn) { battle.turn = null; run(ctx); }
  return true;
}

export function playerAct(ctx, actionId, targetUid = null) {
  const battle = ctx.state.battle;
  if (!battle?.turn) return false;
  const allowed = playerOptions(battle, ctx.db, ctx.state).some((o) => o.action === actionId && o.target === targetUid);
  if (!allowed) return false;
  const actor = battle.combatants.find((c) => c.uid === battle.turn);
  battle.turn = null;
  perform(ctx, actor, actionId, targetUid);
  run(ctx);
  return true;
}

/** Keep taking turns until it's the player's move or the battle is over. */
export function run(ctx) {
  for (let step = 0; step < MAX_STEPS; step++) {
    const battle = ctx.state.battle;
    if (!battle) return;
    const outcome = outcomeOf(battle);
    if (outcome === 'victory' && battle.waves?.length) { nextWave(ctx, battle); continue; }
    if (outcome) return finish(ctx, outcome);

    const actor = nextActor(battle);
    const mine = isControlled(actor);
    if (mine && !battle.auto) {
      battle.turn = actor.uid;
      return;
    }
    if (actor.windingUp) { landWindUp(ctx, battle, actor); continue; }
    // Monsters, NPCs, escorts, and the party on auto-battle: their behaviors pick the action (behaviors.js).
    let choice = chooseByBehaviors(battle, actor, ctx.db, ctx.state);
    if (choice.stop && !isControlled(actor)) choice = { action: 'wait', target: null }; // only the player's own hand back control
    if (choice.stop) {
      battle.auto = false;
      ctx.log(`⏸ Auto-battle stopped: ${choice.stop}. The party awaits orders.`, 'system');
      battle.turn = actor.uid;
      return;
    }
    if (mine && choice.action !== 'wait') battle.autoIdle = 0; // the party did something: the stalemate count starts over
    perform(ctx, actor, choice.action, typeof choice.target === 'string' ? choice.target : choice.target?.uid ?? null);
  }
  console.error('Battle stopped: too many steps');
  finish(ctx, 'escape');
}

const WIND_UP_LAND_AP = 3;
/** A wound-up attack lands (or fizzles: the user was Dazed or knocked down, or its target got out of reach). */
function landWindUp(ctx, battle, actor) {
  const w = actor.windingUp; actor.windingUp = null;
  const def = ctx.db.actions?.[w.action];
  actor.ap = round2(actor.ap - WIND_UP_LAND_AP);
  if (!def) return;
  const interrupted = actor.stance === 'prone' || (actor.buffs ?? []).some((b) => b.id === 'dazed');
  if (interrupted) { ctx.log(`💥 ${NAMES.subject(actor)} ${NAMES.verb(actor, 'lose', 'loses')} the moment: ${def.name} is broken off!`, 'special'); return; }
  const valid = specialTargets(battle, actor, def);
  let target = battle.combatants.find((c) => c.uid === w.target);
  if (target && !valid.includes(target)) {
    if (target === actor || target.hp > 0) { ctx.log(`${NAMES.subject(actor)}'s ${def.name} finds nothing in reach!`, 'special'); return; }
    target = null;
  }
  if (!target && valid.length && !valid.includes(null)) target = valid[Math.floor(random() * valid.length)];
  performSpecial(ctx, battle, actor, def, target ?? null);
}

// Wording for stance messages ("You stumble…", "The Grey Wolf stumbles…"). "You" is the main character.
// Named creatures (people, party members and pets, bosses, uniques) never take "the".
export const isNamed = (c) => Boolean(c && (c.kind === 'npcs' || c.properName || c.kind === 'player' || c.uid === 'p' || c.side === 'player'));
const NAMES = {
  subject: (c) => (isNamed(c) ? c.name : `The ${c.name}`),
  verb: (c, you, they) => they,
};

const WAIT_AP = 5;

function perform(ctx, actor, actionId, targetUid) {
  const battle = ctx.state.battle;
  const target = battle.combatants.find((c) => c.uid === targetUid);
  if (String(actionId).startsWith('item:')) {
    // Using an item: pay its AP cost, spend a charge, apply its effects.
    const [, where, key] = actionId.split(':');
    const pc = characterOf(ctx.state, actor) ?? leaderOf(ctx.state);
    const itemId = where === 'slot' ? pc.equipment?.[key] : key;
    const item = ctx.db.items?.[itemId];
    if (!item?.use) return;
    if ((item.use.effects ?? []).some((e) => e?.type === 'recall')) { // the Scroll of Homecoming: not against a boss
      const why = homecomingBlocker(battle);
      if (why) { ctx.log(why, 'system'); return; }
    }
    const cost = payAp(actor, item.use.cost ?? USE_COST, actionId);
    const spent = where === 'slot' ? spendEquippedCharge(ctx.db, ctx.state, key, pc) : spendInventoryCharge(ctx.db, ctx.state, itemId);
    if (!spent.ok) return;
    ctx.tagNextLog = { ap: cost, apLeft: actor.ap };
    const onWho = target && target !== actor ? ` on ${isNamed(target) ? '' : 'the '}${target.name}` : '';
    ctx.log(`${NAMES.subject(actor)} ${NAMES.verb(actor, 'use', 'uses')} the ${item.name ?? itemId}${onWho}.${useNote(item, spent)}`, 'special', { kind: 'items', id: itemId });
    ctx.tagNextLog = null;
    // A Potionmaker's potions work better in their hands (class perk "potionPotency"): heals and MP restores scale up.
    const potency = isFood(item) ? 0 : Number(classPerks(ctx.db, pc).potionPotency ?? 0);
    const scale = (a) => (Array.isArray(a) ? a.map((n) => Math.ceil(Number(n) * (1 + potency))) : Math.ceil(Number(a ?? 0) * (1 + potency)));
    const useEffects = potency > 0 ? item.use.effects.map((e) => (['heal', 'restoreMp'].includes(e?.type) ? { ...e, amount: scale(e.amount) } : e)) : item.use.effects;
    if (potency > 0 && useEffects.some((e, i) => e !== item.use.effects[i])) ctx.log(`🧪 ${pc.name}'s practised hand makes it go further.`, 'proc');
    if (!stanceFumble(ctx, actor, NAMES)) applyUseEffects(ctx, battle, actor, target ?? null, useEffects);
    if (isFood(item)) { // the Archive's Foods, and the eater's opinion of it the first time
      const onTarget = target?.side === 'player' && characterOf(ctx.state, target);
      const eater = onTarget || pc;
      eatMeal(ctx, itemId, eater, null, (fx) => applyUseEffects(ctx, battle, onTarget ? target : actor, null, fx));
    }
    recordUse(ctx.db, ctx.state, itemId);
    if (where === 'slot') refreshCombatant(ctx.db, actor); // gear may have broken
  } else if (String(actionId).startsWith('special:')) {
    // A card from the hand: pay its cost, discard it, apply its effects.
    const def = ctx.db.actions?.[actor.hand?.[Number(actionId.slice(8))]];
    if (!def) return;
    (ctx.state.discovered.actions ??= {})[def.id] = true; // seen in battle: listed in the Archive's Cards
    if (actor.side === 'player') (ctx.state.cardUses ??= {})[def.id] = (ctx.state.cardUses[def.id] ?? 0) + 1; // the party's uses, for the Archive
    const cost = payAp(actor, actionCost({ cost: def.cost ?? 5, physical: def.physical }, actor.derived), actionId);
    if (Number(def.mp ?? 0) > 0) actor.mp = Math.max(0, Number(actor.mp ?? 0) - Number(def.mp)); // spells cost MP too
    playCard(actor, Number(actionId.slice(8)));
    ctx.tagNextLog = { ap: cost, apLeft: actor.ap };
    if (def.windUp && !isControlled(actor) && actor.side !== 'player') {
      // A telegraphed attack: it winds up now and lands on the user's next turn, unless it's interrupted (Dazed,
      // knocked Prone) or the target gets out of its reach in the meantime.
      actor.windingUp = { action: def.id, target: target?.uid ?? null, round: battle.round };
      ctx.log(`⚠ ${NAMES.subject(actor)} ${typeof def.windUp === 'string' ? def.windUp : `gathers itself for ${def.name}`}${target && target !== actor ? ` (aimed at ${isNamed(target) ? target.name : `the ${target.name}`})` : ''}…`, 'special');
    } else if (!stanceFumble(ctx, actor, NAMES)) performSpecial(ctx, battle, actor, def, target);
    ctx.tagNextLog = null;
  } else if (actionId === 'wait') {
    // The AI's last resort when nothing it can do reaches anyone and it won't flee: it gives up some AP and waits.
    actor.ap = round2(actor.ap - WAIT_AP);
    ctx.tagNextLog = { ap: WAIT_AP, apLeft: actor.ap };
    ctx.log(`${NAMES.subject(actor)} ${NAMES.verb(actor, 'hold', 'holds')} back, waiting for an opening.`, 'system');
    ctx.tagNextLog = null;
  } else {
    const action = ACTIONS[actionId];
    const cost = payAp(actor, actionCost(action, actor.derived), actionId);
    // The action's first log line shows the AP it cost (and, on hover, the AP left).
    ctx.tagNextLog = { ap: cost, apLeft: actor.ap };
    if (!stanceFumble(ctx, actor, NAMES)) action.perform(ctx, battle, actor, action.choices ? targetUid : target); // Shift's target is a stance id
    ctx.tagNextLog = null;
  }

  syncMounts(ctx, battle); // riders follow their mounts (melee target, fleeing); a fallen mount throws its rider
  noteStances(ctx.state, battle.combatants);

  // Round ends when anyone is below zero AP (unless the battle just ended).
  const alive = active(battle);
  if (!outcomeOf(battle) && alive.some((c) => c.ap < 0)) {
    battle.round += 1;
    for (const c of alive) c.ap = round2(c.ap + c.derived.apPerRound);
    ctx.log(`— Round ${battle.round} —`, 'round');
    // Buff timers: rounds (and real time) tick down; then "round" procs (e.g. poison) fire.
    for (const c of alive) {
      const expired = [...tickBuffs(ctx.db, c.buffs, 'rounds'), ...tickBuffs(ctx.db, c.buffs, 'time')];
      for (const x of expired) logExpired(ctx, c, x);
      if (expired.length) refreshCombatant(ctx.db, c);
    }
    for (const c of active(battle)) triggerProcs(ctx, battle, c, 'round', null);
    // A little MP comes back every round (half the creature's normal MP regeneration, at least 1).
    for (const c of active(battle)) if ((c.maxMp ?? 0) > 0 && c.mp < c.maxMp) c.mp = Math.min(c.maxMp, c.mp + Math.max(1, Math.round((c.derived?.mpRegen ?? 0) * COMBAT_MP_REGEN_SHARE)));
    for (const c of active(battle)) draw(c, DRAW_PER_ROUND + (c.rank ? rankOf({ rank: c.rank }).extraDraw : 0)); // bosses draw extra
  }
}

/** " (2 charges left)", " It's used up.", " It's out of charges." */
export function useNote(item, spent) {
  if (spent.destroyed) return ' It\'s used up.';
  if (spent.left <= 0) return ' It\'s out of charges.';
  return (item.charges ?? 1) > 1 ? ` (${spent.left} charge${spent.left === 1 ? '' : 's'} left)` : '';
}

export function logExpired(ctx, c, x) {
  const name = ctx.db.buffs?.[x.id]?.name ?? x.id;
  const who = isNamed(c) ? `${c.name}'s` : `The ${c.name}'s`;
  ctx.log(x.gone ? `${who} ${name} wears off.` : `${who} ${name} weakens (−${x.lost} stack${x.lost === 1 ? '' : 's'}).`, 'buff');
}

function nextActor(battle) {
  return active(battle).sort((x, y) =>
    y.ap - x.ap
    || y.derived.initiative - x.derived.initiative
    || (x.controlled && !y.controlled ? -1 : y.controlled && !x.controlled ? 1 : 0))[0];
}

/**
 * The battle is lost when every PC is down, even if a pet or an NPC ally is still standing; escaped when the PCs
 * left standing all fled.
 */
function outcomeOf(battle) {
  const party = controlledOf(battle);
  const pcs = party.filter((c) => !c.pet);
  const who = pcs.length ? pcs : party;
  if (!who.some(isActive)) return who.some((c) => c.hp > 0 && c.fled) ? 'escape' : 'defeat';
  if (!active(battle).some((c) => c.side === 'enemy')) return 'victory';
  return null;
}

function finish(ctx, outcome) {
  const { state, db } = ctx;
  const battle = state.battle;
  state.battle = null;
  if (battle.challenge) return finishChallenge(ctx, battle, outcome);
  // Each PC and pet keeps their HP, MP and buffs from the fight (gear buffs come from the gear), then counts this combat.
  const fought = charactersOf(battle).map((c) => ({ c, who: characterOf(state, c) })).filter((x) => x.who);
  for (const { c, who } of fought) {
    who.hp = Math.max(0, c.hp);
    who.mp = c.mp;
    who.buffs = c.buffs.filter((b) => !isGranted(b));
    for (const x of tickBuffs(db, who.buffs, 'combats')) logExpired(ctx, c, x);
    const after = derive(playerSheet(db, who));
    who.hp = Math.min(who.hp, after.maxHp);
    who.mp = Math.min(who.mp, after.maxMp);
  }

  // Wear and tear: each piece of gear the party wore may break.
  rollBreakage(ctx, fought.map((x) => x.who));

  // A lost one-on-one bout: the fighter is knocked out and carried off (1 HP), not killed; the party isn't beaten.
  if (battle.duel && outcome === 'defeat') {
    for (const { who } of fought) if (!who.isPet) { who.hp = Math.max(1, who.hp); delete who.dead; ctx.log(`${who.name} is knocked out and carried off, battered but alive.`, 'hurt'); }
    awardBattleXp(ctx, battle);
    applyEffects(ctx, db.encounters[battle.encounterId]?.onDefeat);
    return;
  }

  // Surviving allies keep their HP for the next fight.
  for (const ally of alliesOf(battle)) if (ally.hp > 0) (state.party.followerHp ??= {})[ally.id] = ally.hp;

  // Every enemy that went down (whatever the outcome) counts for quest kill goals and changes reputation.
  for (const c of battle.combatants) {
    if (c.side !== 'enemy' || c.hp > 0) continue;
    if (c.kind === 'monsters') {
      recordKill(db, state, c.id);
      (state.kills ??= {})[c.id] = (state.kills[c.id] ?? 0) + 1; // the Archive's Bestiary
    }
    applyKillReputation(ctx, db[c.kind]?.[c.id]);
    applyZoneKillReputation(ctx, db[c.kind]?.[c.id]);
  }

  // Companions: one battle fewer; killed ones are gone.
  if (state.party?.companions?.length) {
    const fought = companionsOf(battle);
    state.party.companions = state.party.companions.flatMap((c, i) => {
      const f = fought[i];
      if (!f) return [c];
      if (f.hp <= 0) return [];
      const battles = c.battles - 1;
      if (battles <= 0) { ctx.log(`${f.name.replace(' (summoned)', '')} returns to the wild.`, 'system', { kind: 'monsters', id: c.id }); return []; }
      return [{ ...c, battles, hp: f.hp }];
    });
  }

  // Allies who were killed are gone: their escort quests fail.
  for (const ally of alliesOf(battle)) if (ally.hp <= 0) followerDied(ctx, ally.id);

  const luck = partyLuck(db, state);
  // Anyone who fell (the party fought on, or got away): Dead until revived; companions go back to their own home.
  // Settled before any rewards, so the fallen get no share of the encounter's or monsters' XP and other party rewards.
  const settleFallen = () => {
    for (const { c, who } of fought) {
      if (c.hp > 0) continue;
      if (!who.isPet && who.npc) { companionFalls(ctx, who); continue; }
      who.dead = true;
      who.hp = 0;
      ctx.log(`💀 ${who.name} is Dead until revived.`, 'hurt');
    }
  };
  if (outcome === 'victory') {
    ctx.log('Victory!', 'victory');
    recordRemains(state, battle); // for combat-gathering skills (Skinning, Butchering…)
    awardBattleXp(ctx, battle);
    settleFallen();
    const location = db.locations[state.location];
    const bossGold = partyBest(db, state, 'bossGold');
    for (const c of battle.combatants) {
      if (c.side !== 'enemy' || c.hp > 0 || c.summoned) continue; // summoned mid-battle: no loot
      const monster = db[c.kind]?.[c.id];
      applyEffects(ctx, monster?.rewards);
      // Loot: its own table, its mob type's table, and the zone's table (each with its own chance).
      for (const call of monsterLootCalls(db, monster, location, state, c.baseSheet?.level ?? monster?.level)) {
        const drops = rollLucky(db, call, luck, state); // the party's best Luck
        if (c.rank === 'boss' && bossGold > 0) for (const d of drops) if (d.item === 'gold') d.count = Math.round(d.count * (1 + bossGold)); // "bossGold" bonus
        noteLuck(ctx, drops.lucky);
        giveDrops(ctx, drops);
      }
    }
    recordWin(db, state, battle.encounterId); // quest "win" goals
    roadSafetyOnWin(state, state.location); // caravans.js: a fight won on a trade road makes it safer
    applyEffects(ctx, db.encounters[battle.encounterId]?.onVictory);
    applyEffects(ctx, battle.ruleOnVictory); // the day's rule's own reward (encounters.js "dailyRules")
    companionBattleSpoils(ctx, fought.filter((x) => x.c.hp > 0).map((x) => x.who)); // companions may find gear (companions.js)
  } else if (outcome === 'escape') {
    ctx.log(partySize(state) > 1 ? 'The party gets away.' : `${leaderOf(state).name} gets away.`, 'system');
    awardBattleXp(ctx, battle); // party members who stayed still earn XP for kills
    settleFallen();
  } else {
    awardBattleXp(ctx, battle);
    ctx.log(partySize(state) > 1 ? 'The whole party has fallen…' : `${leaderOf(state).name} has been defeated…`, 'hurt');
    partyDefeated(ctx); // escorts fail (before waking up somewhere else)
    for (const { c, who } of fought) if (c.hp <= 0 && who.npc) companionFalls(ctx, who); // fallen companions go to their own home
    applyEffects(ctx, db.encounters[battle.encounterId]?.onDefeat);
    reviveAll(ctx, DEFEAT_HP_FRACTION); // everyone wakes up at Home, the Dead too
    ctx.log(partySize(state) > 1 ? 'Some time later the party wakes up at Home, battered but alive.' : `Some time later ${leaderOf(state).name} wakes up, battered but alive.`, 'system');
    ctx.enterLocation(homeLocation(db, state));
    return;
  }
  // Escaped by a Scroll of Homecoming: everyone lands at Home, Exhausted.
  if (outcome === 'escape' && battle.recallHome) {
    for (const pc of [...partyPcs(state), ...partyCompanions(state)]) addBuff(db, (pc.buffs ??= []), 'exhausted');
    state.lostIn = null;
    const home = homeLocation(db, state);
    if (state.location !== home) ctx.enterLocation(home);
    ctx.log('{Party} tumbles out of the air at Home, Exhausted.', 'system');
  }
}

/** Every party character's HP, MP, buffs and Dead flag, plus escorts' and summoned creatures' state, for a challenge battle. */
function challengeSnapshot(state) {
  const keep = (who) => structuredClone({ hp: who.hp, mp: who.mp, buffs: who.buffs ?? [], dead: Boolean(who.dead) });
  const chars = {};
  for (const pc of [...partyPcs(state), ...partyCompanions(state)]) chars[pc === state.player ? 'p' : `pc:${pc.id}`] = keep(pc);
  for (const pet of Object.values(state.pets ?? {})) chars[`pet:${pet.id}`] = keep(pet);
  return {
    chars,
    followerHp: structuredClone(state.party?.followerHp ?? null),
    companions: structuredClone(state.party?.companions ?? null),
  };
}

/**
 * The end of a challenge battle: like any battle it gives XP and the encounter's "onVictory" (or "onDefeat"), but nobody is
 * hurt, killed, drained or debuffed by it: every character goes back to the state they were in before. Nothing counts as
 * a kill (no loot, quest kills, reputation or remains), gear doesn't wear, and losing doesn't send the party Home.
 * Items used up in the match stay used.
 */
function finishChallenge(ctx, battle, outcome) {
  const { state, db } = ctx;
  const snap = battle.challenge;
  for (const [key, saved] of Object.entries(snap.chars)) {
    const who = memberByKey(state, key)?.who;
    if (!who) continue;
    Object.assign(who, structuredClone({ hp: saved.hp, mp: saved.mp, buffs: saved.buffs }));
    if (saved.dead) who.dead = true; else delete who.dead;
  }
  if (state.party) {
    if (snap.followerHp) state.party.followerHp = snap.followerHp; else delete state.party.followerHp;
    if (snap.companions) state.party.companions = snap.companions;
  }
  const enc = db.encounters[battle.encounterId];
  if (outcome === 'victory') ctx.log(partySize(state) > 1 ? '🏆 The party wins the match!' : `🏆 ${leaderOf(state).name} wins the match!`, 'victory');
  else if (outcome === 'escape') ctx.log(partySize(state) > 1 ? 'The party withdraws from the match.' : `${leaderOf(state).name} withdraws from the match.`, 'system');
  else ctx.log(partySize(state) > 1 ? 'The party loses the match.' : `${leaderOf(state).name} loses the match.`, 'hurt');
  ctx.log('Everyone is restored to how they were before the match.', 'system');
  awardBattleXp(ctx, battle);
  if (outcome === 'victory') recordWin(db, state, battle.encounterId); // quest "win" goals (a challenge win still counts)
  applyEffects(ctx, outcome === 'victory' ? enc?.onVictory : outcome === 'defeat' ? enc?.onDefeat : null);
}

/** Sidebar data for everyone in the battle. */
export function battleRoster(battle) {
  return battle.combatants.map((c) => ({
    key: c.uid,
    kind: c.kind,
    id: c.id,
    name: c.name,
    side: c.side,
    level: c.level,
    hp: c.hp, maxHp: c.maxHp,
    mp: c.mp, maxMp: c.maxMp,
    deckCards: [...new Set([...(c.deck ?? []), ...(c.hand ?? []), ...(c.discard ?? [])])], // for the sidebar's MP bar
    ap: c.ap,
    turn: battle.turn === c.uid,
    // Melee: who this creature is targeting, and who is targeting it.
    meleeTarget: (() => { const t = battle.combatants.find((o) => o.uid === c.meleeTarget && isActive(o)); return t ? t.name : null; })(),
    targetedBy: battle.combatants.filter((o) => o.meleeTarget === c.uid && isActive(o)).map((o) => o.name),
    engagedWith: battle.combatants.filter((o) => o !== c && isActive(o) && isEngaged(battle, c, o)).map((o) => o.name),
    status: c.hp <= 0 ? 'defeated' : c.fled ? 'fled' : null,
    ally: c.side === 'player' && !isControlled(c),
    controlled: isControlled(c),
    companionNpc: Boolean(c.npcCompanion),
    pet: c.pet ?? null,
    mounted: Boolean(c.stanceRules?.mounted),
    rank: c.rank ?? null,
    stance: c.stance ?? null,
    buffs: c.buffs ?? [],
    cards: c.hand ? { hand: c.hand.length, deck: c.deck.length, discard: c.discard.length } : null,
  }));
}
