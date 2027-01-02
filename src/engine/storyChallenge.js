// Story Challenges: a run of steps, each an attribute check (5d20 + an attribute, meet or beat the target number),
// that succeeds or fails as a whole. Content: an encounter of type "storyChallenge":
//
//   {
//     "id": "target_practice", "type": "storyChallenge", "name": "Target Practice", "icon": "🎯",
//     "text": "Shown when it starts.",
//     "npc": "drill_instructor",                       optional: an NPC present (shown in the sidebar)
//     "goal": { "successes": 4, "failures": 3,         reach 4 successes before 3 failures (either part optional)
//               "successLabel": "Hits", "failureLabel": "Misses",   what the tracker calls them
//               "track": { "name": "Distance", "icon": "🏃", "start": 5,     a counter instead / as well (chases…):
//                          "success": { "atMost": 0 }, "failure": { "atLeast": 10 } },
//               "whenStepsRunOut": "failure" },        default: failure if there's a success target, else success
//     "shuffle": false, "draw": 0,                     shuffle the steps / use only this many of them (0 = all)
//     "steps": [
//       { "id": "first_throw", "name": "Warm-up throw", "label": "Throw", "text": "Shown before the roll.",
//         "attribute": "dexterity", "difficulty": "easy" | 45,
//         "who": "leader" | "choose" | "highest" | "lowest" | "same",   default leader (the party leader, party.js);
//                                                      "same": whoever did the previous step (a climber who goes on climbing)
//         "different": true | ["step_id"],             must be a PC who didn't do earlier (or these) steps
//         "uncounted": true,                           doesn't count as a success/failure (a set-up step)
//         "conditions": [...],                         the step is skipped unless these pass
//         "nextStep": …,                               where to go next (see below; default: the next step in the list)
//         "onSuccess": { …outcome }, "onFailure": { …outcome } },
//       { "id": "within_reach", "type": "decision", "name": "Within reach", "text": "…",   a choice instead of a roll:
//         "options": [{ "label": "Tackle him!", "text": "…", "nextStep": "tackle", "if"?: [shown only when these pass], …outcome fields },
//                     { "label": "Keep running", "nextStep": "chase" }] }
//     ],
//
// "nextStep" (on a step, on a step outcome, or on a decision option; the most specific wins):
//   "step_id" | "end" (no more steps) | ["a", "b"] (one at random) |
//   [{ "step": "within_reach", "if": [{ "type": "track", "atMost": 2 }] }, { "step": ["a", "b"] }]  (the first whose
//   "if" passes). "if" can use any condition, plus the challenge's own: { "type": "track" | "successes" | "failures" |
//   "stepsTaken", "atLeast"?, "atMost"? } and { "type": "stepResult", "step": "id", "success": true }.
// A challenge that loops ends as if its steps ran out after "goal.maxSteps" steps (default 60).
//     "onSuccess": { "text", "effects", "next" }, "onFailure": { "text", "effects", "next" },
//     "difficultyByStat": { "faction": "necromancer", "stat": "clues", "above": 16, "per": -2, "most": -40,
//                           "text": "The evidence helps" }   every step is easier (per < 0) or harder for each point
//                           of a faction stat above "above", up to "most" in all (e.g. more clues, an easier case)
//   }
//
// A step outcome: { "text", "effects" (applied to the PC who rolled: buffs, items, XP…), "count" (successes/failures
// it adds, default 1), "track" (added to the track counter), "nextDifficulty" (± on the next step), "difficulty"
// (± on every later step), "skip" (skip the next N steps), "skipTo" (a step id), "end": "success" | "failure"
// (ends the challenge now), "next" (an encounter id: ends the challenge without its own outcome and goes there) }.

import { featSum } from './feats.js';
import { applyEffects, describeEffects } from './effects.js';
import { checkAll } from './conditions.js';
import { playerSheet } from './gear.js';
import { derive, ATTRIBUTES } from './combat/rules.js';
import { random } from './rng.js';
import { keyOf, leaderOf, livingPcs, memberByKey } from './party.js';
import { recordWin } from './quests.js';
import { statValue } from './factionStats.js';
import { inDungeon } from './dungeon.js';

export const DICE = 5;
export const SIDES = 20;

// Named difficulties: the band of target numbers, and the number a named difficulty uses.
export const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', min: 20, max: 50, value: 35 },
  { id: 'average', name: 'Average', min: 51, max: 70, value: 60 },
  { id: 'difficult', name: 'Difficult', min: 71, max: 90, value: 80 },
  { id: 'extreme', name: 'Extremely Difficult', min: 91, max: 110, value: 100 },
  { id: 'heroic', name: 'Heroically Difficult', min: 111, max: 130, value: 120 },
  { id: 'insane', name: 'Insanely Difficult', min: 131, max: 150, value: 140 },
];

/** "Average" for 63; below 20 counts as Easy and above 150 as Insanely Difficult. */
export function difficultyName(n) {
  return (DIFFICULTIES.find((d) => n <= d.max) ?? DIFFICULTIES[DIFFICULTIES.length - 1]).name;
}

/** A step's base target number ("easy" → 35, or a number). */
export function baseTarget(step) {
  const d = step?.difficulty;
  if (typeof d === 'number') return d;
  if (typeof d === 'string' && d.trim() !== '' && !Number.isNaN(Number(d))) return Number(d); // "45" from the editor
  return DIFFICULTIES.find((x) => x.id === d)?.value ?? DIFFICULTIES[1].value;
}

// P(5d20 ≥ n) for every n, worked out once.
const atLeast = (() => {
  let dist = [1];
  for (let d = 0; d < DICE; d++) {
    const next = new Array(dist.length + SIDES).fill(0);
    dist.forEach((p, s) => { for (let f = 1; f <= SIDES; f++) next[s + f] += p / SIDES; });
    dist = next;
  }
  const out = new Array(dist.length + 1).fill(0);
  for (let s = dist.length - 1; s >= 0; s--) out[s] = out[s + 1] + dist[s];
  return out;
})();

/** Chance (0–1) that 5d20 + bonus meets or beats the target. */
export function successChance(bonus, target) {
  const need = Math.ceil(target - bonus);
  if (need <= DICE) return 1;
  if (need > DICE * SIDES) return 0;
  return atLeast[need];
}

/** A character's attribute right now (gear, buffs and class bonuses included). */
export function attributeOf(db, who, attribute) {
  // Feats that help only in Story Challenges ("challengeAttributes", feats.js)
  return (derive(playerSheet(db, who)).attributes[attribute] ?? 0) + featSum(db, who, 'challengeAttributes', attribute);
}

/** How many points this character's gear, buffs, class and talents take off Story Challenge targets ("challengeEase"). */
export function challengeEaseOf(db, who) {
  return Math.max(0, Number(derive(playerSheet(db, who)).challengeEase ?? 0));
}

const stepsOf = (enc) => enc?.steps ?? [];
const goalOf = (enc) => enc?.goal ?? {};

/** A new run of a story challenge encounter (kept in state.scene.challenge). */
/** The change to every step's difficulty from a challenge's "difficultyByStat" (0 without one). */
export function statDifficulty(db, state, enc) {
  return byStat(db, state, enc) + dungeonDifficulty(db, state);
}

/** The Endless Dungeon: every check is 1 harder per floor below the first (DUNGEON_CHECK_PER_FLOOR). */
export const DUNGEON_CHECK_PER_FLOOR = 1;
export function dungeonDifficulty(db, state) {
  if (!db || !state || !inDungeon(db, state)) return 0;
  return Math.max(0, (Number(state.dungeon?.floor ?? 1) - 1) * DUNGEON_CHECK_PER_FLOOR);
}

function byStat(db, state, enc) {
  const d = enc?.difficultyByStat;
  if (!d || !db || !state) return 0;
  const v = statValue(db, state, d.faction, d.stat);
  const over = Math.max(0, v - Number(d.above ?? 0));
  let n = over * Number(d.per ?? 0);
  if (d.most != null) n = Number(d.most) < 0 ? Math.max(Number(d.most), n) : Math.min(Number(d.most), n);
  return Math.round(n);
}

export function newChallenge(enc, rng = random, ctx = null) {
  let order = stepsOf(enc).map((_, i) => i);
  if (enc.shuffle) order = shuffled(order, rng);
  if (enc.draw > 0) order = order.slice(0, enc.draw);
  const track = goalOf(enc).track;
  return {
    id: enc.id,
    order,          // the default sequence (step indexes)
    cur: order[0] ?? null, // the step being attempted (index into steps), null = no more steps
    successes: 0,
    failures: 0,
    track: track ? Number(track.start ?? 0) : null,
    mods: { next: 0, rest: statDifficulty(ctx?.db, ctx?.state, enc) },
    used: {},       // step id → key of the PC who did it
    results: [],
    outcome: null,  // 'success' | 'failure' | 'branch' once it's over
  };
}

function shuffled(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const MAX_STEPS = 60;
const indexOfStep = (enc, id) => stepsOf(enc).findIndex((s) => s?.id === id);
const isDecision = (step) => step?.type === 'decision';

/** The step after `idx` in the default sequence (the shuffled/drawn order, else the list), or null. */
function defaultNext(enc, run, idx) {
  const p = run.order.indexOf(idx);
  if (p >= 0) return run.order[p + 1] ?? null;
  return idx + 1 < stepsOf(enc).length ? idx + 1 : null;
}

/** Saves from before step-by-step flow kept a position in the order instead. */
function migrate(run) {
  if (run.cur === undefined) { run.cur = run.order[run.pos ?? 0] ?? null; delete run.pos; }
}

/** The step being attempted now (skipping steps whose conditions fail), or null when there are no more. */
export function currentStep(ctx, run) {
  migrate(run);
  const enc = ctx.db.encounters[run.id];
  if (run.results.length >= (goalOf(enc).maxSteps ?? MAX_STEPS)) return null;
  for (let guard = 0; guard < 200 && run.cur != null; guard++) {
    const step = stepsOf(enc)[run.cur];
    if (!step) { run.cur = null; break; }
    if (checkAll(ctx.state, step.conditions, { db: ctx.db })) return step;
    run.cur = defaultNext(enc, run, run.cur);
  }
  return null;
}

/** A challenge-aware condition check for "nextStep" … "if" lists. */
function runCheck(ctx, run, conds = []) {
  return (conds ?? []).every((c) => {
    const n = (v) => (c.atLeast == null || v >= c.atLeast) && (c.atMost == null || v <= c.atMost);
    switch (c?.type) {
      case 'track': return run.track != null && n(run.track);
      case 'successes': return n(run.successes);
      case 'failures': return n(run.failures);
      case 'stepsTaken': return n(run.results.filter((r) => !r.skipped).length);
      case 'stepResult': {
        const r = [...run.results].reverse().find((x) => x.step === c.step && !x.skipped);
        return Boolean(r) && (c.success == null || Boolean(r.success) === Boolean(c.success));
      }
      default: return checkAll(ctx.state, [c], { db: ctx.db });
    }
  });
}

/** Where a "nextStep" spec leads from step `idx`: a step index, or null for no more steps. */
export function resolveNext(ctx, run, idx, spec, rng = random) {
  const enc = ctx.db.encounters[run.id];
  const pickId = (x) => {
    if (Array.isArray(x)) x = x.length ? x[Math.floor(rng() * x.length)] : 'end';
    if (x === 'end' || x == null) return null;
    const i = indexOfStep(enc, x);
    return i >= 0 ? i : null;
  };
  if (spec === undefined) return defaultNext(enc, run, idx);
  if (Array.isArray(spec) && spec.some((x) => x && typeof x === 'object')) {
    for (const row of spec) {
      if (typeof row === 'string') return pickId(row);
      if (runCheck(ctx, run, row?.if)) return row.step === undefined ? defaultNext(enc, run, idx) : pickId(row.step);
    }
    return defaultNext(enc, run, idx);
  }
  return pickId(spec);
}

/** The step's target number after earlier steps' modifiers. */
export function targetOf(run, step) {
  return Math.max(0, baseTarget(step) + run.mods.next + run.mods.rest);
}

/**
 * The current step and how it can be done. A check: who may attempt it ([{ key, name, value, chance }]) and how they're
 * picked. A decision: its options ([{ index, label }]).
 */
export function stepOptions(ctx, run) {
  const { db, state } = ctx;
  const step = currentStep(ctx, run);
  if (!step || run.outcome) return { step: null, who: [], mode: null };
  if (isDecision(step)) {
    const enc = db.encounters[run.id];
    const options = (step.options ?? []).map((o, index) => ({ index, label: o.label ?? `Option ${index + 1}`, o }))
      .filter(({ o }) => runCheck(ctx, run, o.if))
      .map(({ index, label, o }) => {
        // An option that leads straight to one check: preview it (attribute and the leader's chance).
        const next = stepsOf(enc)[indexOfStep(enc, o.nextStep)];
        if (typeof o.nextStep !== 'string' || !next || isDecision(next) || o.end || o.next) return { index, label };
        const target = Math.max(0, baseTarget(next) + Number(o.nextDifficulty ?? 0) + run.mods.rest + Number(o.difficulty ?? 0));
        const value = attributeOf(db, leaderOf(state), next.attribute ?? 'strength');
        return { index, label, preview: { attribute: next.attribute ?? 'strength', target, chance: successChance(value, target) } };
      });
    return { step, decision: true, options, who: [], mode: 'decision' };
  }
  const attr = step.attribute ?? 'strength';
  const target = targetOf(run, step);
  let pcs = livingPcs(state);
  if (step.different) {
    const ids = Array.isArray(step.different) ? step.different : Object.keys(run.used);
    const taken = new Set(ids.map((id) => run.used[id]).filter(Boolean));
    pcs = pcs.filter((pc) => !taken.has(keyOf(state, pc)));
  }
  let who = pcs.map((pc) => {
    const value = attributeOf(db, pc, attr);
    const ease = challengeEaseOf(db, pc);
    const mine = Math.max(0, target - ease); // their own target, after their challengeEase
    return { key: keyOf(state, pc), name: pc.name, value, ease, target: mine, chance: successChance(value, mine) };
  });
  const mode = step.who ?? 'leader';
  if (mode === 'highest' || mode === 'lowest') {
    const best = who.reduce((b, w) => (!b || (mode === 'highest' ? w.value > b.value : w.value < b.value) ? w : b), null);
    who = best ? [best] : [];
  } else if (mode === 'same') {
    // Whoever did the last rolled step (if they still can); otherwise like "choose".
    const last = Object.values(run.used).at(-1);
    const same = who.find((w) => w.key === last);
    if (same) who = [same];
  } else if (mode === 'leader') {
    // The party leader (the main character); if they can't (Dead, or already used), the player picks someone else.
    const lead = who.find((w) => w.key === keyOf(state, leaderOf(state))) ?? who.find((w) => w.key === keyOf(state, state.player));
    if (lead) who = [lead];
  }
  return { step, who, mode, attribute: attr, target };
}

/**
 * Attempt the current step with the PC `key` (or null when nobody can: the step fails automatically).
 * Returns true if anything happened.
 */
export function attemptStep(ctx, run, key = null) {
  const { state } = ctx;
  const opts = stepOptions(ctx, run);
  const { step } = opts;
  if (!step || opts.decision) return false;
  const pick = opts.who.find((w) => w.key === key) ?? (opts.who.length === 1 ? opts.who[0] : null);
  if (!pick && opts.who.length) return false; // has to choose someone
  const short = ATTRIBUTES[opts.attribute]?.short ?? opts.attribute;
  const target = pick?.target ?? opts.target; // the picked character's own target (their challengeEase taken off)
  const result = { step: step.id ?? null, name: step.name ?? 'Step', attribute: opts.attribute, target, difficulty: difficultyName(target) };

  if (!pick) {
    Object.assign(result, { who: null, whoName: 'Nobody', auto: true, success: false });
    ctx.log(`${step.name ?? 'Step'}: there's nobody else who can do this. It fails.`, 'challenge-fail');
  } else {
    const rolls = Array.from({ length: DICE }, () => 1 + Math.floor(random() * SIDES));
    const total = rolls.reduce((s, r) => s + r, 0) + pick.value;
    Object.assign(result, { who: pick.key, whoName: pick.name, rolls, bonus: pick.value, total, success: total >= target });
    if (step.id) run.used[step.id] = pick.key;
    ctx.log(`${step.name ?? 'Step'}: ${pick.name} (${short} ${pick.value}) rolls ${rolls.join('+')} + ${pick.value} = ${total} vs ${target}${pick.ease ? ` (${opts.target} − ${pick.ease})` : ''} (${result.difficulty}): ${result.success ? 'success!' : 'failure.'}`,
      result.success ? 'challenge-success' : 'challenge-fail');
  }
  const out = (result.success ? step.onSuccess : step.onFailure) ?? {};
  const count = step.uncounted ? 0 : Number(out.count ?? 1);
  if (result.success) run.successes += count; else run.failures += count;
  result.counted = count;
  const who = pick ? memberByKey(state, pick.key)?.who : null;
  return applyOutcome(ctx, run, step, out, result, who);
}

/** Pick option `index` of the current decision step. Returns true if anything happened. */
export function chooseOption(ctx, run, index) {
  const opts = stepOptions(ctx, run);
  if (!opts.decision || !opts.options.some((o) => o.index === index)) return false;
  const { step } = opts;
  const o = step.options[index];
  const label = o.label ?? `Option ${index + 1}`;
  ctx.log(`${step.name ?? 'Decision'}: {leader} chooses "${label}".`, 'choice');
  const result = { step: step.id ?? null, name: step.name ?? 'Decision', decision: true, choice: label, counted: 0 };
  return applyOutcome(ctx, run, step, o, result, null);
}

/** Everything after a check or decision: text, effects, the track, difficulty changes, then the next step or the end. */
function applyOutcome(ctx, run, step, out, result, who) {
  const { state } = ctx;
  const enc = ctx.db.encounters[run.id];
  result.text = out.text ?? null;
  result.consequences = consequences(ctx.db, run, out, state); // shown under the step in the tracker
  ctx.log(out.text);
  // A step's effects belong to whoever attempted it (their XP, their bruises); the outcome's effects are the party's.
  applyEffects(who ? Object.create(ctx, { pc: { value: who } }) : ctx, out.effects);
  if (out.track != null && run.track != null) run.track += Number(out.track);
  run.mods.next = Number(out.nextDifficulty ?? 0);
  run.mods.rest += Number(out.difficulty ?? 0);
  run.results.push(result);

  // Where next: the outcome's (or option's) "nextStep", else the step's, else the next in order. "skip"/"skipTo" too.
  const idx = run.cur;
  if (out.skipTo) run.cur = indexOfStep(enc, out.skipTo) >= 0 ? indexOfStep(enc, out.skipTo) : null;
  else run.cur = resolveNext(ctx, run, idx, out.nextStep !== undefined ? out.nextStep : step.nextStep);
  if (out.skip > 0) skipSteps(enc, run, Math.floor(out.skip));

  if (out.next) return end(ctx, run, 'branch', out.next), true;
  if (out.end === 'success' || out.end === 'failure') return end(ctx, run, out.end), true;
  const over = verdict(enc, run, !currentStep(ctx, run));
  if (over) end(ctx, run, over);
  return true;
}

/** Does this challenge just run through its steps in order? (Then the tracker can say "Step 3 of 7".) */
export function isLinear(enc) {
  return !stepsOf(enc).some((s) => isDecision(s) || s?.nextStep !== undefined || s?.onSuccess?.nextStep !== undefined
    || s?.onFailure?.nextStep !== undefined || s?.onSuccess?.skipTo || s?.onFailure?.skipTo);
}

/** For the tracker: the current step's number, and (for linear challenges) how many there are and how many are left. */
export function progressOf(enc, run) {
  migrate(run);
  const number = run.results.length + (run.outcome ? 0 : 1);
  if (!isLinear(enc)) return { number, total: null, left: null };
  const p = run.cur == null ? run.order.length : run.order.indexOf(run.cur);
  return { number, total: run.order.length, left: run.outcome || p < 0 ? 0 : Math.max(0, run.order.length - p - 1) };
}

/**
 * What a step outcome did, for the tracker: its effects (summarised) and its effect on the challenge itself
 * (later difficulty, skipped steps, tracks, ending or branching). [{ text, icon?, tone? }]
 */
export function consequences(db, run, out, state = null) {
  const list = describeEffects(db, out.effects, { state });
  const enc = db.encounters[run.id];
  const signed = (x) => (x > 0 ? `+${x}` : `${x}`);
  if (Number(out.count ?? 1) > 1) list.push({ text: `Counts ×${out.count}`, tone: null });
  if (out.nextDifficulty) list.push({ text: `Next step ${out.nextDifficulty < 0 ? 'easier' : 'harder'} (${signed(out.nextDifficulty)})`, tone: out.nextDifficulty < 0 ? 'good' : 'bad' });
  if (out.difficulty) list.push({ text: `Later steps ${out.difficulty < 0 ? 'easier' : 'harder'} (${signed(out.difficulty)})`, tone: out.difficulty < 0 ? 'good' : 'bad' });
  if (out.track && enc?.goal?.track) list.push({ text: `${enc?.goal?.track?.name ?? 'Track'} ${signed(out.track)}`, tone: null });
  if (out.skip > 0) list.push({ text: `Skips ${out.skip} step${out.skip === 1 ? '' : 's'}`, tone: null });
  if (out.skipTo) list.push({ text: `Skips ahead to ${stepsOf(enc).find((s) => s.id === out.skipTo)?.name ?? out.skipTo}`, tone: null });
  if (out.end) list.push({ text: out.end === 'success' ? 'Wins the challenge outright' : 'Ends the challenge in failure', tone: out.end === 'success' ? 'good' : 'bad' });
  if (out.next) list.push({ text: 'The story takes a turn…', tone: null });
  return list;
}

function skipSteps(enc, run, n) {
  for (let k = 0; k < n && run.cur != null; k++) {
    const step = stepsOf(enc)[run.cur];
    run.results.push({ step: step?.id ?? null, name: step?.name ?? 'Step', skipped: true });
    run.cur = defaultNext(enc, run, run.cur);
  }
}

const reached = (value, rule) => rule != null && value != null && (
  (rule.atMost != null && value <= rule.atMost) || (rule.atLeast != null && value >= rule.atLeast));

/** 'success' / 'failure' once the goal is decided, else null. */
export function verdict(enc, run, outOfSteps = false) {
  const goal = goalOf(enc);
  if ((goal.successes > 0 && run.successes >= goal.successes) || reached(run.track, goal.track?.success)) return 'success';
  if ((goal.failures > 0 && run.failures >= goal.failures) || reached(run.track, goal.track?.failure)) return 'failure';
  if (!outOfSteps) return null;
  if (goal.whenStepsRunOut === 'success' || goal.whenStepsRunOut === 'failure') return goal.whenStepsRunOut;
  return goal.successes > 0 || goal.track?.success ? 'failure' : 'success';
}

function end(ctx, run, outcome, branchTo = null) {
  const enc = ctx.db.encounters[run.id];
  run.outcome = outcome;
  if (outcome === 'branch') {
    run.next = branchTo;
    return;
  }
  const out = (outcome === 'success' ? enc.onSuccess : enc.onFailure) ?? {};
  ctx.log(outcome === 'success' ? `✅ ${enc.name ?? 'Challenge'}: success!` : `❌ ${enc.name ?? 'Challenge'}: failed.`, outcome === 'success' ? 'victory' : 'hurt');
  ctx.log(out.text);
  if (outcome === 'success') recordWin(ctx.db, ctx.state, run.id); // quest "win" goals
  run.endText = out.text ?? null;
  run.endConsequences = describeEffects(ctx.db, out.effects, { state: ctx.state });
  applyEffects(ctx, out.effects);
  run.next = out.next ?? null;
}
