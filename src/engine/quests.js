// Quests: tasks the whole party takes on from an NPC, with goals to complete and rewards to collect.
//
// Content (content/quests/*.json):
//   { "id": "wolf_cull", "name": "Wolf Cull", "description": "…",
//     "goals": [ { "type": "kill", "monster": "wolf", "count": 3 } ],
//     "rewards": [ { "type": "giveXp", "scale": 1 }, { "type": "giveItem", "item": "herb", "count": 2 } ],
//     "offerText": "…", "completeText": "…", "conditions": [...], "onAccept": [...], "repeatable": "daily",
//     "timeLimit": { "amount": 30, "unit": "minutes" } }   (optional; unit: minutes | hours | explores)
//
// "repeatable" (when it can be taken again after it's turned in):
//   absent / "never" — once only.   "immediately" — again straight away.
//   "daily" — again the next day (local time).   "weekly" — again from next Monday.
//   "flag" — turning it in sets the flag "repeatFlag"; it's offered again once something clears that flag
//            (a clearFlag effect in an encounter, a hook, another quest's rewards…).
//   (true, from older content, means "immediately".)
//
// NPCs link to quests: "offersQuests": ["wolf_cull"] (they hand it out) and "completesQuests": [...]
// (you turn it in to them). If no NPC lists a quest under completesQuests, whoever offered it completes it.
//
// Goal types (all tracked at once, in any order):
//   kill    { monster | mobType and/or race, count } — defeat X of a monster, or of any monster of a mob type and/or race
//   gather  { item, count, keep? }                — have X of an item; handed over on turn-in unless keep
//   escort  { npc, to, joinLater? }               — the NPC joins the party (and fights) until you reach location "to"
//           (joinLater, in an "inOrder" quest: joins only once the goals before it are done)
//   deliver { item, location, count?, button?, deliverText?, effects? } — hand items over at a place: arriving
//           there with the item shows a button ("🎒 Drop off the satchel") that takes it and completes the goal
//   use     { item, location?, count }            — use an item X times (optionally at one location)
//   win     { encounter, count }                  — win a battle encounter, or succeed at a Story Challenge, X times
//           or { encounters: [ids], count, distinct? } — any of those; with distinct, each one counts only once
//           ("succeed at 4 different exercises"; the ones done are kept in state.quests[id].won[goal index])
//   encounter { encounter, withNpc?, count }      — have an encounter X times (with withNpc in the party, if set)
//   classLevel { class?, count }                  — the main character has a class (that class, or any) at level count;
//           worked out from the character, so a class trained before the quest was taken counts too
//
// Quest options: "inOrder": true — each goal only counts once every goal before it is complete (e.g. gather
// herbs, then bring the escort home). "stayInZone": "zone id" — the quest fails if the party travels to a
// location outside that zone.
//
// A quest FAILS if its time limit runs out before it is turned in, or (escort quests) if the escorted NPC is
// killed or the party is defeated. A failed quest can be accepted again from its giver.
//
// Save data: state.quests[id] = { status: 'active', progress: [n per goal], ready, deadline? }
//                             or { status: 'done' | 'failed', times }
//            state.party.followers = [npc ids travelling with the party (escorts)]; followerHp = { npc id: hp }
//            state.party.explores = total Explores (for time limits counted in explores)

import { dropFinishedQuestItems } from './questItems.js';
import { endRun } from './dungeon.js';
import { applyEffects, describeEffects, discover, label } from './effects.js';
import { checkAll } from './conditions.js';
import { statValue } from './factionStats.js';
import { trimCharges } from './itemUse.js';
import { dayKey, weekKey } from './time.js';
import { weekKeyOfDayKey } from './calendar.js';
import { dailyQuestsOf } from './roomObjects.js';
import { destroyPiece } from './gearInstances.js';

/** Pieces of gear ("rusty_sword#3") in the bag made from this base item: a gather goal for gear counts them. */
const piecesOf = (state, item) => Object.keys(state.inventory ?? {}).filter((k) => state.gear?.[k]?.base === item && state.inventory[k] > 0);
/** How many of an item the party carries, gear pieces included. */
const carried = (state, item) => (state.inventory[item] ?? 0) + piecesOf(state, item).reduce((n, k) => n + Number(state.inventory[k] ?? 0), 0);

export const TIME_UNITS = { minutes: 'minutes (real time)', hours: 'hours (real time)', explores: 'Explores' };

export const GOAL_TYPES = {
  kill:   { label: 'Defeat', refs: (g) => g.monster ? [['monsters', g.monster]] : [...(g.mobType ? [['mobTypes', g.mobType]] : []), ...(g.race ? [['races', g.race]] : []), ...(g.faction ? [['factions', g.faction]] : []), ...(!g.mobType && !g.race && !g.faction ? [['mobTypes', undefined]] : [])] },
  gather: { label: 'Gather', refs: (g) => [['items', g.item]] },
  escort: { label: 'Escort', refs: (g) => [['npcs', g.npc], ['locations', g.to]] },
  deliver: { label: 'Deliver', refs: (g) => [['items', g.item], ['locations', g.location]] },
  use:    { label: 'Use',    refs: (g) => [['items', g.item], ...(g.location ? [['locations', g.location]] : [])] },
  win:    { label: 'Win',    refs: (g) => (g.encounters ?? [g.encounter]).map((e) => ['encounters', e]) },
  encounter: { label: 'Encounter', refs: (g) => [['encounters', g.encounter], ...(g.withNpc ? [['npcs', g.withNpc]] : [])] },
  classLevel: { label: 'Class level', refs: (g) => (g.class ? [['classes', g.class]] : []) },
  // A faction stat's current value (factionStats.js), counted live like a gather goal, so what the party already has counts:
  // { "type": "factionStat", "faction": "necromancer", "stat": "clues", "count": 16, "text"? }
  factionStat: { label: 'Faction stat', refs: (g) => [['factions', g.faction]] },
  // Advanced only by a { "type": "questProgress", "quest": … } effect (e.g. a choice in an encounter). Give it a "text".
  progress: { label: 'Progress', refs: () => [] },
};

/** How many a goal needs (escorts need 1: arriving). */
export const goalTarget = (goal) => (goal?.type === 'escort' ? 1 : Math.max(1, Number(goal?.count ?? 1)));

export const questState = (state, id) => state.quests?.[id] ?? null;
export const isActive = (state, id) => questState(state, id)?.status === 'active';
export const isDone = (state, id) => (questState(state, id)?.times ?? 0) > 0 && !isActive(state, id);

/** The main character's level in a class, or in their best class (no class given). */
const classLevelOf = (pc, cls) => (cls ? Number(pc?.classes?.[cls]?.level ?? 0) : Math.max(0, ...Object.values(pc?.classes ?? {}).map((c) => Number(c?.level ?? 0))));

/** Current count for each goal: stored counters, or the live inventory for gather goals. */
export function goalProgress(db, state, id) {
  const quest = db.quests?.[id];
  const q = questState(state, id);
  if (!quest || q?.status !== 'active') return [];
  const out = [];
  (quest.goals ?? []).forEach((g, i) => {
    // In an "inOrder" quest a gather goal only shows what you carry once the goals before it are done.
    const blocked = quest.inOrder && out.some((n, j) => n < goalTarget(quest.goals[j]));
    const have = g.type === 'gather' ? (blocked ? 0 : carried(state, g.item))
      : g.type === 'classLevel' ? (blocked ? 0 : classLevelOf(state.player, g.class))
        : g.type === 'factionStat' ? (blocked ? 0 : statValue(db, state, g.faction, g.stat))
          : (q.progress?.[i] ?? 0);
    out.push(Math.min(have, goalTarget(g)));
  });
  return out;
}

/** Are all goals of an active quest complete? */
export function isReady(db, state, id) {
  const quest = db.quests?.[id];
  if (!quest || !isActive(state, id)) return false;
  const progress = goalProgress(db, state, id);
  return (quest.goals ?? []).every((g, i) => progress[i] >= goalTarget(g));
}

/** "Wolves defeated", "Wolf Pelt", "Escort Ottilie to Greenwood Forest" … */
export function describeGoal(db, goal) {
  if (goal.text) return goal.text;
  const name = (kind, id) => label(db[kind]?.[id], id);
  switch (goal.type) {
    case 'kill': return `Defeat ${goal.monster ? name('monsters', goal.monster) : `any ${[goal.faction && `${name('factions', goal.faction)} member`, goal.race && name('races', goal.race), goal.mobType && name('mobTypes', goal.mobType)].filter(Boolean).join(' ')}`}`;
    case 'gather': return `Gather ${name('items', goal.item)}`;
    case 'escort': return `Escort ${name('npcs', goal.npc)} to ${name('locations', goal.to)}`;
    case 'encounter': return `${name('encounters', goal.encounter)}${goal.withNpc ? ` with ${name('npcs', goal.withNpc)}` : ''}`;
    case 'deliver': return `Deliver ${name('items', goal.item)}${goalTarget(goal) > 1 ? ` ×${goalTarget(goal)}` : ''} to ${name('locations', goal.location)}`;
    case 'use': return `Use ${name('items', goal.item)}${goal.location ? ` at ${name('locations', goal.location)}` : ''}`;
    case 'win': return goal.encounters ? `Complete ${goal.distinct ? `${goalTarget(goal)} different ones of: ` : ''}${goal.encounters.map((e) => name('encounters', e)).join(', ')}` : `Complete ${name('encounters', goal.encounter)}`;
    case 'classLevel': return goal.class ? `Train ${name('classes', goal.class)} to level ${goalTarget(goal)}` : `Train a class${goalTarget(goal) > 1 ? ` to level ${goalTarget(goal)}` : ''}`;
    case 'factionStat': { const st = (db.factions?.[goal.faction]?.stats ?? []).find((x) => x.id === goal.stat); return `${st?.icon ? `${st.icon} ` : ''}${st?.name ?? goal.stat}: ${goalTarget(goal)}`; }
    case 'progress': return 'Make progress';
    default: return `(unknown goal "${goal.type}")`;
  }
}

/** Rewards as display rows: [{ text, icon? }]. Hidden effects (flags, text…) are left out. */
export function describeRewards(db, effects = [], state = null) {
  // The same summary as everywhere else (effects.js), minus the "Gain " in front of items: "Herb ×2". With the state,
  // XP shows as what it would give the party now.
  return describeEffects(db, effects, { state, quest: true }).map(({ text, icon }) => ({ text: text.replace(/^Gain /, ''), ...(icon ? { icon } : {}) }));
}

/** NPC ids that turn this quest in: listed under completesQuests, or else whoever offers it. */
export function turnInNpcs(db, questId) {
  const all = Object.values(db.npcs ?? {});
  const alt = Object.keys(db.quests?.[questId]?.turnIns ?? {}); // NPCs with their own ending for it
  const completers = all.filter((n) => (n.completesQuests ?? []).includes(questId) || alt.includes(n.id));
  return (completers.length ? completers : all.filter((n) => (n.offersQuests ?? []).includes(questId))).map((n) => n.id);
}

export const REPEAT_MODES = { never: 'Never', immediately: 'Immediately', daily: 'Daily', weekly: 'Weekly', flag: 'When flag reset' };

/** The quest's repeat mode: never | immediately | daily | weekly | flag (old "repeatable": true = immediately). */
export function repeatMode(quest) {
  const r = quest?.repeatable;
  if (r === true) return 'immediately';
  return REPEAT_MODES[r] ? r : 'never';
}

/** Has a turned-in quest come round again? (Quests never turned in are always "due".) */
export function repeatDue(db, state, id, now = Date.now()) {
  const quest = db.quests?.[id];
  const q = questState(state, id);
  if (!isDone(state, id)) return true;
  switch (repeatMode(quest)) {
    case 'immediately': return true;
    case 'daily': return !q.doneOn || q.doneOn !== dayKey(now);
    case 'weekly': return !q.doneOn || weekKeyOfDayKey(q.doneOn) !== weekKey(now);
    case 'flag': return Boolean(quest.repeatFlag) && !state.flags?.[quest.repeatFlag];
    default: return false;
  }
}

/** For the quest log: when a turned-in repeatable quest comes back, or null. */
export function repeatNote(db, state, id, now = Date.now()) {
  const mode = repeatMode(db.quests?.[id]);
  if (!isDone(state, id) || mode === 'never') return null;
  if (repeatDue(db, state, id, now)) return '🔁 Available again';
  return { daily: '🔁 Repeats daily: available again tomorrow', weekly: '🔁 Repeats weekly: available again from Monday',
    flag: '🔁 Repeatable: not available again yet' }[mode] ?? null;
}

/** Can this quest be offered right now? (not taken, or done and come round again; its conditions pass) */
export function isAvailable(db, state, id) {
  const quest = db.quests?.[id];
  if (!quest || isActive(state, id)) return false;
  if (!repeatDue(db, state, id)) return false;
  return checkAll(state, quest.conditions, { db });
}

/**
 * What an NPC has for the party: quests to accept, quests to hand in (ready or not yet),
 * and active quests they gave out. Each list holds quest ids.
 */
export function npcQuests(db, state, npcId) {
  const npc = db.npcs?.[npcId];
  if (!npc) return { offers: [], turnIns: [], given: [] };
  // "dailyQuests": { "quests": [...], "count": 1 } offers `count` of these a day, picked at random (like a room object's board).
  const pool = [...new Set([...(npc.offersQuests ?? []), ...(npc.dailyQuests?.quests ?? [])])];
  const offers = [...new Set([...(npc.offersQuests ?? []), ...(npc.dailyQuests ? dailyQuestsOf(db, state, npc) : [])])].filter((id) => isAvailable(db, state, id));
  const turnIns = Object.keys(db.quests ?? {}).filter((id) => isActive(state, id) && turnInNpcs(db, id).includes(npcId));
  const given = pool.filter((id) => isActive(state, id) && !turnIns.includes(id));
  return { offers, turnIns, given };
}

// ---- Changing quest state (ctx = the game's ctx: db, state, log) ----

export function acceptQuest(ctx, id) {
  const { db, state } = ctx;
  const quest = db.quests?.[id];
  if (!isAvailable(db, state, id)) return 'That quest is not available.';
  const prev = questState(state, id);
  const times = prev?.times ?? 0;
  (state.quests ??= {})[id] = { status: 'active', progress: (quest.goals ?? []).map(() => 0), times, ...(prev?.doneOn ? { doneOn: prev.doneOn } : {}) };
  const deadline = deadlineFor(state, quest.timeLimit);
  if (deadline) state.quests[id].deadline = deadline;
  discover(ctx, 'quests', id, { quiet: true });
  ctx.log(`New quest: ${label(quest, id)}`, 'quest', { kind: 'quests', id });
  if (quest.offerText) { ctx.tagNextLog = { flavor: true }; ctx.log(quest.offerText); } // flavor: the log only, not the action popups
  if (quest.timeLimit) ctx.log(`Time limit: ${describeTimeLimit(quest.timeLimit)}.`, 'quest');
  joinEscorts(ctx, id);
  applyEffects(ctx, quest.onAccept);
  checkEscorts(ctx); // already standing at an escort's destination
  noteProgress(ctx);
  return null;
}

/** Turn in a finished quest to an NPC who completes it. Returns an error message or null. */
export function completeQuest(ctx, id, npcId) {
  const { db, state } = ctx;
  const quest = db.quests?.[id];
  if (!isReady(db, state, id)) return 'The quest is not finished yet.';
  if (!(quest.autoComplete && npcId == null) && !turnInNpcs(db, id).includes(npcId)) return `${label(db.npcs?.[npcId], npcId)} can't complete this quest.`;
  // Hand over gathered items.
  for (const g of quest.goals ?? []) {
    if (g.type !== 'gather' || g.keep) continue;
    let need = goalTarget(g);
    const plain = Math.min(need, state.inventory[g.item] ?? 0);
    if (plain > 0) {
      const left = state.inventory[g.item] - plain; need -= plain;
      if (left > 0) state.inventory[g.item] = left; else delete state.inventory[g.item];
      trimCharges(state, g.item);
    }
    // Gear pieces: plainest first (fewest gems), so a socketed favourite isn't the one handed over.
    const pieces = piecesOf(state, g.item).sort((a, b) => (state.gear[a].sockets ?? []).filter((x) => x.gem).length - (state.gear[b].sockets ?? []).filter((x) => x.gem).length);
    for (const k of pieces) { if (need <= 0) break; destroyPiece(ctx, k); need -= 1; }
  }
  const times = (questState(state, id)?.times ?? 0) + 1;
  state.quests[id] = { status: 'done', times, doneOn: dayKey() };
  if (repeatMode(quest) === 'flag' && quest.repeatFlag) state.flags[quest.repeatFlag] = true; // cleared later = offered again
  // A quest can end differently depending on who it's turned in to: "turnIns": { npcId: { completeText, rewards } }.
  const ending = npcId != null ? quest.turnIns?.[npcId] : null;
  ctx.log(`Quest complete: ${label(quest, id)}`, 'victory', { kind: 'quests', id });
  const doneText = ending?.completeText ?? quest.completeText;
  if (doneText) { ctx.tagNextLog = { flavor: true }; ctx.log(doneText); } // flavor: the log only, not the action popups
  dropFinishedQuestItems(ctx, id); // its quest items go, unless another open quest still needs them (questItems.js)
  const before = ctx.xpBase; ctx.xpBase = 'quest'; // giveXp in a quest's rewards uses the quest baseline (×4)
  try { applyEffects(ctx, ending?.rewards ?? quest.rewards); } finally { ctx.xpBase = before; }
  return null;
}

/** Give up an active quest: progress is lost and escorts leave. It can be accepted again. */
export function abandonQuest(ctx, id) {
  const { db, state } = ctx;
  if (!isActive(state, id)) return 'That quest is not active.';
  const quest = db.quests[id];
  const { times = 0, doneOn } = state.quests[id];
  if (times) state.quests[id] = { status: 'done', times, ...(doneOn ? { doneOn } : {}) };
  else delete state.quests[id];
  for (const g of quest?.goals ?? []) {
    if (g.type === 'escort' && !stillEscorted(db, state, g.npc)) dropFollower(ctx, g.npc, `${label(db.npcs?.[g.npc], g.npc)} leaves the party.`);
  }
  ctx.log(`Quest abandoned: ${label(quest, id)}`, 'system', { kind: 'quests', id });
  return null;
}

/** Fail an active quest (out of time, escort killed…). Escorts leave. It can be accepted again later. */
export function failQuest(ctx, id, reason) {
  const { db, state } = ctx;
  if (!isActive(state, id)) return;
  const quest = db.quests[id];
  state.quests[id] = { status: 'failed', times: state.quests[id].times ?? 0, ...(state.quests[id].doneOn ? { doneOn: state.quests[id].doneOn } : {}) };
  ctx.log(`Quest failed: ${label(quest, id)}${reason ? ` (${reason})` : ''}.`, 'hurt', { kind: 'quests', id });
  for (const g of quest?.goals ?? []) {
    if (g.type === 'escort' && !stillEscorted(db, state, g.npc)) dropFollower(ctx, g.npc, `${label(db.npcs?.[g.npc], g.npc)} leaves the party.`);
  }
}

/** An escorted NPC died: their escort quests fail and they leave the party. */
export function followerDied(ctx, npcId) {
  const { db, state } = ctx;
  const name = label(db.npcs?.[npcId], npcId);
  const quests = escortQuests(db, state, npcId);
  state.party.followers = (state.party.followers ?? []).filter((x) => x !== npcId); // gone (no "leaves the party")
  delete state.party.followerHp?.[npcId];
  for (const id of quests) failQuest(ctx, id, `${name} was killed`);
}

/** The party was defeated: every unfinished escort fails. */
export function partyDefeated(ctx) {
  const { db, state } = ctx;
  if (state.dungeon) endRun(ctx, 'defeat'); // an Endless Dungeon run ends (they wake at Home)
  for (const npcId of [...(state.party.followers ?? [])]) {
    for (const id of escortQuests(db, state, npcId)) failQuest(ctx, id, 'the party was defeated');
  }
}

/** Active quests with an unfinished escort goal for this NPC. */
function escortQuests(db, state, npcId) {
  const ids = new Set();
  eachActiveGoal(db, state, 'escort', (g, i, q, id) => { if (g.npc === npcId && (q.progress[i] ?? 0) < 1) ids.add(id); }, { ignoreOrder: true });
  return [...ids];
}

// ---- Time limits ----

function deadlineFor(state, limit) {
  const amount = Number(limit?.amount);
  if (!(amount > 0)) return null;
  if (limit.unit === 'explores') return { explores: (state.party.explores ?? 0) + amount };
  return { at: Date.now() + amount * (limit.unit === 'hours' ? 3600e3 : 60e3) };
}

export function describeTimeLimit(limit) {
  const n = Number(limit?.amount);
  if (limit?.unit === 'explores') return `${n} Explore${n === 1 ? '' : 's'}`;
  const unit = limit?.unit === 'hours' ? 'hour' : 'minute';
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** Time left on an active quest: { explores } or { ms }, or null if it has no limit. */
export function timeLeft(state, id) {
  const d = questState(state, id)?.deadline;
  if (!d) return null;
  if (d.explores != null) return { explores: Math.max(0, d.explores - (state.party.explores ?? 0)) };
  return { ms: Math.max(0, d.at - Date.now()) };
}

/** Fail quests whose time ran out. Returns true if any failed. (Not during battle: it waits until the fight ends.) */
export function checkTimers(ctx) {
  const { state } = ctx;
  if (state.battle) return false;
  let any = false;
  for (const id of Object.keys(state.quests ?? {})) {
    const left = isActive(state, id) && timeLeft(state, id);
    if (left && (left.explores ?? left.ms) <= 0) { failQuest(ctx, id, 'out of time'); any = true; }
  }
  return any;
}

// ---- Goal events (called by the game; they only update counters — noteProgress logs) ----

function eachActiveGoal(db, state, type, fn, { ignoreOrder = false } = {}) {
  for (const [id, q] of Object.entries(state.quests ?? {})) {
    if (q.status !== 'active') continue;
    const quest = db.quests?.[id];
    (quest?.goals ?? []).forEach((g, i) => { if (g.type === type && (ignoreOrder || goalOpen(db, state, quest, id, i))) fn(g, i, q, id); });
  }
}

/**
 * Escorted NPCs join the party when the quest is accepted; an escort goal with "joinLater": true in an "inOrder" quest
 * joins only once every goal before it is done (find the apprentice, then she joins and is walked home).
 */
function joinEscorts(ctx, id) {
  const { db, state } = ctx;
  const quest = db.quests?.[id];
  const q = state.quests?.[id];
  if (!quest || q?.status !== 'active') return;
  const progress = goalProgress(db, state, id);
  (quest.goals ?? []).forEach((g, i) => {
    if (g.type !== 'escort' || (progress[i] ?? 0) >= 1 || (g.joinLater && !goalOpen(db, state, quest, id, i))) return;
    const followers = (state.party.followers ??= []);
    if (followers.includes(g.npc)) return;
    followers.push(g.npc);
    delete (state.party.followerHp ??= {})[g.npc]; // joins at full health
    discover(ctx, 'npcs', g.npc, { quiet: true });
    ctx.log(`${label(db.npcs?.[g.npc], g.npc)} joins the party. Keep them alive!`, 'reward', { kind: 'npcs', id: g.npc });
  });
}

/** Can this goal make progress yet? Always, unless the quest is "inOrder" and an earlier goal isn't done. */
function goalOpen(db, state, quest, id, i) {
  if (!quest?.inOrder || i === 0) return true;
  const progress = goalProgress(db, state, id);
  return quest.goals.slice(0, i).every((g, j) => progress[j] >= goalTarget(g));
}

const bump = (q, i, goal) => { q.progress[i] = Math.min(goalTarget(goal), (q.progress[i] ?? 0) + 1); };

/** Does defeating this monster count for a kill goal? A named monster must match exactly; otherwise the mob type
 *  and the race (whichever are set, both if both) must match. A goal with neither never counts. */
export function killMatches(g, monsterId, monster) {
  if (g.monster) return g.monster === monsterId;
  if (!g.mobType && !g.race && !g.faction) return false;
  if (g.faction && monster?.faction !== g.faction) return false;
  if (g.mobType && (monster?.type ?? monster?._raceType) !== g.mobType) return false;
  if (g.race && monster?.race !== g.race) return false;
  return true;
}

/** A monster was defeated in battle. */
export function recordKill(db, state, monsterId) {
  const monster = db.monsters?.[monsterId];
  eachActiveGoal(db, state, 'kill', (g, i, q) => {
    if (killMatches(g, monsterId, monster)) bump(q, i, g);
  });
}

/** The party won a battle encounter or succeeded at a Story Challenge (after the quest was accepted). */
export function recordWin(db, state, encounterId) {
  if (encounterId) (state.wins ??= {})[encounterId] = (state.wins[encounterId] ?? 0) + 1; // all-time, for achievements
  eachActiveGoal(db, state, 'win', (g, i, q) => {
    if (g.encounter ? g.encounter !== encounterId : !(g.encounters ?? []).includes(encounterId)) return;
    if (g.distinct) { // each encounter counts once
      const won = ((q.won ??= {})[i] ??= []);
      if (won.includes(encounterId)) return;
      won.push(encounterId);
    }
    bump(q, i, g);
  });
}

/** An encounter started (story, battle, challenge…): "encounter" goals for it, with their NPC in the party. */
export function recordEncounter(db, state, encounterId) {
  eachActiveGoal(db, state, 'encounter', (g, i, q) => {
    if (g.encounter === encounterId && (!g.withNpc || (state.party?.followers ?? []).includes(g.withNpc))) bump(q, i, g);
  });
}

/**
 * A questProgress effect: advance a "progress" goal of an active quest by `amount` (default 1). `goal` is the goal's
 * number (1 = first); without it, the first open progress goal. Returns true if anything changed.
 */
export function advanceQuest(db, state, questId, goalNo = null, amount = 1) {
  const q = state.quests?.[questId];
  const quest = db.quests?.[questId];
  if (q?.status !== 'active' || !quest) return false;
  const goals = quest.goals ?? [];
  const i = goalNo != null ? Number(goalNo) - 1
    : goals.findIndex((g, j) => g.type === 'progress' && goalOpen(db, state, quest, questId, j) && (q.progress?.[j] ?? 0) < goalTarget(g));
  const g = goals[i];
  if (!g || g.type !== 'progress' || !goalOpen(db, state, quest, questId, i)) return false;
  q.progress ??= goals.map(() => 0);
  const before = q.progress[i] ?? 0;
  q.progress[i] = Math.max(0, Math.min(goalTarget(g), before + Math.round(Number(amount ?? 1))));
  return q.progress[i] !== before;
}

/** After arriving somewhere: quests with "stayInZone" fail if this location is outside that zone. */
export function checkQuestZones(ctx) {
  const { db, state } = ctx;
  const zone = db.locations?.[state.location]?.zone;
  for (const [id, q] of Object.entries(state.quests ?? {})) {
    const quest = db.quests?.[id];
    if (q.status !== 'active' || !quest?.stayInZone || zone === quest.stayInZone) continue;
    failQuest(ctx, id, `the party left ${label(db.zones?.[quest.stayInZone], quest.stayInZone)}`);
  }
}

/** The party used an item (from the inventory, gear, in or out of battle). */
export function recordUse(db, state, itemId) {
  eachActiveGoal(db, state, 'use', (g, i, q) => {
    if (g.item === itemId && (!g.location || g.location === state.location)) bump(q, i, g);
  });
}

/**
 * Deliveries the party can make here: one per unfinished "deliver" goal whose location is this one.
 * [{ quest, goal, item, label, have, need, deliverable }] — "have" is what the party carries.
 */
export function deliveriesHere(db, state) {
  const out = [];
  eachActiveGoal(db, state, 'deliver', (g, i, q, id) => {
    const need = goalTarget(g) - (q.progress[i] ?? 0);
    if (g.location !== state.location || need <= 0) return;
    const have = state.inventory[g.item] ?? 0;
    out.push({ quest: id, goal: i, item: g.item, need, have, deliverable: have > 0,
      label: g.button || `Deliver the ${label(db.items?.[g.item], g.item)}` });
  });
  return out;
}

/** Hand over a delivery: takes up to what the goal still needs, then runs the goal's text and effects. */
export function deliver(ctx, questId, goalNo) {
  const { db, state } = ctx;
  const d = deliveriesHere(db, state).find((x) => x.quest === questId && x.goal === goalNo);
  if (!d) return 'Nothing to deliver here.';
  if (!d.deliverable) return `The party doesn't have the ${label(db.items?.[d.item], d.item)}.`;
  const g = db.quests[questId].goals[goalNo];
  const n = Math.min(d.have, d.need);
  state.inventory[d.item] -= n;
  if (state.inventory[d.item] <= 0) delete state.inventory[d.item];
  const q = state.quests[questId];
  q.progress[goalNo] = (q.progress[goalNo] ?? 0) + n;
  ctx.log(g.deliverText || `{Leader} hands over the ${label(db.items?.[d.item], d.item)}${n > 1 ? ` ×${n}` : ''}.`, 'special', { kind: 'items', id: d.item });
  if (g.effects?.length) applyEffects(ctx, g.effects);
  return null;
}

/** After arriving somewhere: escorts whose destination this is have arrived. */
export function checkEscorts(ctx) {
  const { db, state } = ctx;
  eachActiveGoal(db, state, 'escort', (g, i, q) => {
    if (q.progress[i] >= 1 || g.to !== state.location || !(state.party.followers ?? []).includes(g.npc)) return;
    q.progress[i] = 1;
    if (!stillEscorted(db, state, g.npc)) dropFollower(ctx, g.npc, `${label(db.npcs?.[g.npc], g.npc)} has arrived safely and leaves the party.`);
  });
}

/**
 * An escort handed over early ({ "type": "endEscort", "quest", "npc", "text"? }): someone else takes the NPC on (a GLC
 * crew sees the Archmage home). Their escort goals in that quest count as done and they leave the party, so nothing
 * that happens afterwards can fail the quest.
 */
export function endEscort(ctx, questId, npcId, message) {
  const { db, state } = ctx;
  const q = state.quests?.[questId];
  const quest = db.quests?.[questId];
  if (!q || q.status !== 'active' || !quest) return;
  (quest.goals ?? []).forEach((g, i) => { if (g.type === 'escort' && (!npcId || g.npc === npcId)) q.progress[i] = 1; });
  for (const g of quest.goals ?? []) {
    if (g.type === 'escort' && (!npcId || g.npc === npcId) && !stillEscorted(db, state, g.npc)) {
      dropFollower(ctx, g.npc, message ?? `${label(db.npcs?.[g.npc], g.npc)} leaves the party in safe hands.`);
    }
  }
}

/** Is the NPC still needed by an unfinished escort goal? */
function stillEscorted(db, state, npcId) {
  let needed = false;
  eachActiveGoal(db, state, 'escort', (g, i, q) => { if (g.npc === npcId && (q.progress[i] ?? 0) < 1) needed = true; }, { ignoreOrder: true });
  return needed;
}

function dropFollower(ctx, npcId, message) {
  const f = ctx.state.party.followers ?? [];
  if (!f.includes(npcId)) return;
  ctx.state.party.followers = f.filter((x) => x !== npcId);
  delete ctx.state.party.followerHp?.[npcId];
  ctx.log(message, 'system', { kind: 'npcs', id: npcId });
}

/**
 * Log goal progress since last time ("Wolf Cull: Defeat Wolf 2/3") and quests that became ready to turn in.
 * The game calls this after every action, so every way of making progress (kills, picking items up,
 * using items, arriving) is reported the same way.
 */
export function noteProgress(ctx) {
  const { db, state } = ctx;
  checkTimers(ctx);
  for (const [id, q] of Object.entries(state.quests ?? {})) {
    if (q.status !== 'active') continue;
    const quest = db.quests?.[id];
    if (!quest) continue;
    const now = goalProgress(db, state, id);
    const before = q.seen ?? now.map(() => 0);
    (quest.goals ?? []).forEach((g, i) => {
      if (now[i] > (before[i] ?? 0) && g.type !== 'escort') {
        ctx.log(`${label(quest, id)}: ${describeGoal(db, g)} ${now[i]}/${goalTarget(g)}`, 'quest');
      }
    });
    q.seen = now;
    joinEscorts(ctx, id); // an "inOrder" escort whose turn has come
    const ready = isReady(db, state, id);
    if (ready && !q.ready) {
      const who = turnInNpcs(db, id).map((n) => label(db.npcs?.[n], n));
      ctx.log(`${label(quest, id)} is ready to turn in${who.length ? ` to ${who.join(' or ')}` : ''}.`, 'quest', { kind: 'quests', id });
    }
    q.ready = ready;
  }
}

/**
 * Save repairs for quests whose content changed so they can no longer fail late. The Archmage's Escort used to need
 * the party to walk Quist home after the counterspell, and failed if she fell on the way; now a GLC crew takes her
 * once the Verge is open. A save where the Verge is open but the quest failed (or is still waiting on the walk home)
 * gets it back, ready to turn in at the GLC office.
 */
export function repairQuests(db, state) {
  // The Empty Throne quests became three-quest chains (the party goes out to each step instead of choosing it in an
  // audience room). A save with one of the old three-goal quests still active starts that chain again from the top.
  for (const f of ['gilded_chamber', 'azure_conclave', 'radiant_order']) {
    const tid = `throne_${f}`;
    const tq = state.quests?.[tid];
    if (tq?.status === 'active' && (tq.progress?.length ?? 0) !== (db.quests?.[tid]?.goals?.length ?? 0)) {
      delete state.quests[tid];
      for (const n of [1, 2, 3]) delete state.flags?.[`${tid}_step${n}`];
    }
  }
  // Halward's Well is reached through the Dust Gate now (no more road ↔ well): a save that found the well from the road
  // knows the gate too.
  if ((state.seen?.sunward_path_well ?? 0) > 0 && !(state.seen?.sunward_path_dust_gate > 0) && db.encounters?.sunward_path_dust_gate) {
    state.seen.sunward_path_dust_gate = 1;
  }
  // Basic Training went from four named exercises to "any 4 different ones": an active save keeps what it had done.
  const bt = state.quests?.basic_training;
  if (bt?.status === 'active' && (bt.progress?.length ?? 0) === 4 && db.quests?.basic_training?.goals?.length === 1) {
    const old = ['obstacle_course', 'target_practice', 'sparring_bout', 'banner_chase'];
    const won = old.filter((e, i) => (bt.progress[i] ?? 0) > 0);
    state.quests.basic_training = { ...bt, progress: [won.length], won: { 0: won } };
    delete state.quests.basic_training.seen;
  }
  const id = 'ew_archmage_escort';
  const quest = db.quests?.[id];
  const q = state.quests?.[id];
  if (!quest || !q || !state.flags?.ew_elderwild_open) return;
  if (q.status !== 'failed' && !(q.status === 'active' && (quest.goals ?? []).some((g, i) => (q.progress?.[i] ?? 0) < goalTarget(g)))) return;
  state.quests[id] = { ...q, status: 'active', progress: (quest.goals ?? []).map((g) => goalTarget(g)), ready: true };
  delete state.quests[id].seen;
  const f = state.party?.followers ?? [];
  if (f.includes('archmage_quist')) { state.party.followers = f.filter((x) => x !== 'archmage_quist'); delete state.party.followerHp?.archmage_quist; }
}
