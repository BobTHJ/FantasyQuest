// Test helpers: load the content, make a game, play scenes, fights and challenges through,
// and drive a quest from accepted to turned in using only the content that advances it.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.localStorage ??= { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); }, removeItem(k) { delete this._s[k]; } };
const engine = (f) => import(path.join(ROOT, 'src/engine', f));
const { buildDatabase } = await engine('content.js');
const { createGame } = await engine('game.js');
const { newState } = await engine('state.js');
export const Q = await engine('quests.js');
export const EV = await engine('events.js');
const { checkCondition } = await engine('conditions.js');

async function list(d) { const o = []; for (const e of await readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) o.push(...await list(f)); else if (f.endsWith('.json')) o.push(f); } return o; }
const files = [];
for (const f of await list(path.join(ROOT, 'content'))) files.push({ path: path.relative(path.join(ROOT, 'content'), f), data: JSON.parse(await readFile(f, 'utf8')) });
export const { db } = buildDatabase(files);

// ---- Reporting ----
let fails = 0, passes = 0;
export const ok = (c, m) => { if (c) { passes++; if (process.env.VERBOSE) console.log('✓', m); } else { fails++; console.log('✗ FAIL', m); } return c; };
export const done = () => { console.log(fails ? `${fails} FAIL, ${passes} passed` : `ALL OK (${passes} checks)`); process.exit(fails ? 1 : 0); };

// ---- Games ----
const ATTRS = ['strength', 'constitution', 'dexterity', 'agility', 'perception', 'intelligence', 'wisdom', 'charisma'];
/** A new game with a single human PC whose eight attributes are all `attr`. */
export function mk(attr = 20) {
  const g = createGame(db, newState(db, { name: 'Ash', race: 'human', gender: 'male' }));
  for (const k of ATTRS) g.state.player.stats.attributes[k] = attr;
  g.heal?.();
  return g;
}
/** A strong party standing at a location, with nothing open. */
export function at2(loc, attr = 400) { const g = mk(attr); g.state.location = loc; g.state.scene = null; g.state.battle = null; return g; }
export const inv = (g, id) => g.state.inventory[id] ?? 0;
/** The ctx the engine's own modules take (quests.js, events.js). */
export const ctxOf = (g) => ({ db, get state() { return g.state; }, log() {} });

const LEAVE = /^(Leave|Not yet|Move on|Walk on|Leave it|Back|Let (her|him|it|them) be|Walk away|Decline|No\b)/i;
/**
 * Play whatever is open (fights, Story Challenges, scenes) until nothing is.
 * `prefer`: a RegExp on choice labels, or a function (choice) => boolean, tried before the default
 * (the first choice that doesn't walk away).
 */
export function settle(g, prefer = null, max = 400) {
  for (let i = 0; i < max; i++) {
    if (g.state.battle) {
      const o = g.battleOptions?.() ?? []; const a = o.find((x) => x.action === 'attack') ?? o[0];
      if (!a) { g.state.battle = null; break; }
      g.act(a.action, a.target); continue;
    }
    const c = g.challenge?.();
    if (c && !c.run?.outcome) {
      if (c.who?.length) { const best = [...c.who].sort((a, b) => (b.chance ?? 0) - (a.chance ?? 0))[0]; g.attemptChallenge(best.key); }
      else if (c.step?.options?.length) { // a decision: the first option the party can take
        const was = JSON.stringify(c.run);
        let k = 0; for (; k < c.step.options.length; k++) { g.chooseChallengeOption(k); if (JSON.stringify(g.challenge()?.run) !== was) break; }
        if (k === c.step.options.length) break;
      } else break;
      continue;
    }
    if (c?.run?.outcome) { g.finishChallenge(); continue; }
    const s = g.state.scene; if (!s?.choices?.length) break;
    const test = typeof prefer === 'function' ? prefer : prefer ? (x) => prefer.test(x.label) : null;
    let k = test ? s.choices.findIndex((x) => !x.disabled && test(x)) : -1;
    if (k < 0) k = s.choices.findIndex((x) => !x.disabled && !LEAVE.test(x.label));
    if (k < 0) break; // only ways out left
    g.choose(k);
  }
  return g;
}
/** Is anything still open (a fight, a scene with choices, a challenge)? */
export const busy = (g) => Boolean(g.state.battle || g.challenge?.() || g.state.scene?.choices?.some((c) => !LEAVE.test(c.label)));

// ---- Where content lives ----
const walk = (x, fn) => { if (Array.isArray(x)) x.forEach((y) => walk(y, fn)); else if (x && typeof x === 'object') { fn(x); Object.values(x).forEach((y) => walk(y, fn)); } };
/** Every { kind, id } (encounter, object, npc, monster, item) whose content holds an effect matching `test`. */
export function sources(test) {
  const out = [];
  for (const kind of ['encounters', 'objects', 'npcs', 'monsters', 'items', 'locations', 'factions', 'zones', 'events']) for (const [id, def] of Object.entries(db[kind] ?? {})) {
    let hit = false; walk(def, (o) => { if (!hit && test(o)) hit = true; }); if (hit) out.push({ kind, id });
  }
  return out;
}
const placeIndex = (() => {
  const m = {};
  const add = (kind, id, loc) => { ((m[kind] ??= {})[id] ??= []).includes(loc) || m[kind][id].push(loc); };
  for (const [loc, l] of Object.entries(db.locations)) {
    const s = JSON.stringify(l);
    for (const r of l.encounters ?? []) add('encounters', r.id ?? r, loc);
    for (const kind of ['objects', 'npcs']) for (const id of Object.keys(db[kind])) if (s.includes(`"${id}"`)) add(kind, id, loc);
  }
  for (const ev of Object.values(db.events ?? {})) for (const [loc, p] of Object.entries(ev.places ?? {})) for (const r of p.encounters ?? []) add('encounters', r.id ?? r, loc);
  for (const z of Object.values(db.zones ?? {})) walk(z.states ?? z, (o) => { for (const [loc, p] of Object.entries(o.places ?? {})) for (const r of p?.encounters ?? []) add('encounters', r.id ?? r, loc); });
  for (const [id, o] of Object.entries(db.objects)) for (const loc of [o.location, ...(o.locations ?? [])].filter(Boolean)) add('objects', id, loc);
  for (const [id, n] of Object.entries(db.npcs)) for (const loc of [n.location, ...(n.locations ?? [])].filter(Boolean)) add('npcs', id, loc);
  return m;
})();
/** Locations an encounter / object / NPC is found at (from the content). */
export const placesOf = (kind, id) => placeIndex[kind]?.[id] ?? [];
/** A location for an encounter: one that lists it, else any location of the same zone as `near`. */
export const placeFor = (kind, id, near = null) => placesOf(kind, id)[0] ?? near ?? Object.keys(db.locations)[0];


// ---- Meeting a step's conditions the way a real player would have ----
/** The conditions on the way to every effect matching `test` inside a piece of content (its own, a choice's, an "if"'s). */
export function pathConditions(def, test) {
  const out = [];
  const walk = (x, conds) => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, conds));
    if (!x || typeof x !== 'object') return;
    const here = [...conds, ...(Array.isArray(x.conditions) ? x.conditions : []), ...(Array.isArray(x.if) ? x.if : [])];
    if (test(x)) out.push(here);
    for (const [k, v] of Object.entries(x)) if (k !== 'conditions' && k !== 'if' && k !== 'else') walk(v, here);
  };
  walk(def, []);
  return out;
}
const BIG = 1e9;
/** Set the party up so each condition holds: items in the bag, flags, standing, quest states, zone states, a new day. */
export function meet(g, conds = []) {
  const s = g.state; const env = { db };
  for (const c of conds) {
    if (!c || checkCondition(s, c, env)) continue;
    switch (c.type) {
      case 'hasItem': s.inventory[c.item] = (s.inventory[c.item] ?? 0) + Number(c.count ?? 1); break;
      case 'lacksItem': delete s.inventory[c.item]; break;
      case 'flag': s.flags[c.flag] = true; break;
      case 'notFlag': delete s.flags[c.flag]; break;
      case 'reputation': (s.reputation ??= {})[c.faction] = c.min != null ? BIG : -BIG; break;
      case 'quest': if ((c.status ?? 'done') === 'done') s.quests[c.quest] = { status: 'done', times: 1 }; else if (c.status === 'none') delete s.quests[c.quest]; else if (c.status === 'active') s.quests[c.quest] = { status: 'active', progress: (db.quests[c.quest]?.goals ?? []).map(() => 0), times: 0 }; break;
      case 'factionStat': ((s.factionStats ??= {})[c.faction] ??= {})[c.stat] = { value: Number(c.min ?? c.max ?? 0), at: Date.now() }; break;
      case 'zoneState': (s.zoneStates ??= {})[c.zone ?? db.locations[s.location]?.zone] = { id: c.states[0], at: Date.now() }; break;
      case 'notSeenToday': delete s.seenOn?.[c.encounter]; break;
      case 'notDoneToday': delete s.today?.[c.key]; break;
      case 'visited': (s.visits ??= {})[c.location] = Number(c.count ?? 1); break;
      case 'seen': s.seen[c.encounter] = Number(c.count ?? 1); break;
      case 'hasFollower': (s.party.followers ??= []).includes(c.npc) || s.party.followers.push(c.npc); break;
      case 'atLocation': s.location = c.location; break;
      case 'all': meet(g, c.conditions); break;
      case 'any': for (const x of c.conditions ?? []) { meet(g, [x]); if (checkCondition(s, c, env)) break; } break;
      default: break; // time of day, the moon, "not" … left as they are
    }
  }
}
/** A new game day: once-a-day encounters and choices can be done again. */
export const nextDay = (g) => { g.state.seenOn = {}; g.state.today = {}; };

// ---- Driving a quest ----
// goal numbers in questProgress effects count from 1; without one, the first open progress goal
const mentions = (q, goal) => (o) => o.type === 'questProgress' && o.quest === q && (o.goal == null || goal == null || Number(o.goal) === goal + 1);

/** Run one encounter (or object, or NPC) at its place and play it through, preferring choices that touch quest `q`. */
export function runSource(g, src, q = null, target = null) {
  // target: the effect being aimed for (default: a questProgress for q); its conditions are met first, and choices
  // that lead to it are preferred
  target ??= q ? (o) => o.type === 'questProgress' && o.quest === q : null;
  if (target && src.kind !== 'factions') for (const conds of pathConditions(db[src.kind][src.id], target)) meet(g, conds.filter((c) => !(c.type === 'questGoal' && c.quest === q)));
  const loc = placeFor(src.kind, src.id, g.state.location);
  g.state.location = loc; g.state.scene = null; g.state.battle = null;
  if (src.kind === 'encounters') g.startEncounter(src.id);
  else if (src.kind === 'objects') { if (!g.objectsHere().includes(src.id)) return false; g.interact(src.id); }
  else if (src.kind === 'npcs') { if (!g.npcsHere().some((n) => (n.id ?? n) === src.id)) return false; g.talkTo(src.id); }
  else if (src.kind === 'locations') { g.goTo(src.id); }
  else if (src.kind === 'monsters') { for (const e of encountersWith(src.id).slice(0, 2)) runSource(g, { kind: 'encounters', id: e }, q); return true; }
  else if (src.kind === 'items') { g.state.inventory[src.id] = (g.state.inventory[src.id] ?? 0) + 1; g.useItem?.(src.id); }
  else if (src.kind === 'factions') { // a faction stat's onGain: raise the stat the way the content does
    for (const st of db.factions[src.id].stats ?? []) if (JSON.stringify(st.onGain ?? '').includes(`"${q}"`))
      { const raise = (o) => o.type === 'factionStat' && o.faction === src.id && o.stat === st.id && Number(o.amount) > 0;
        for (const x of sources(raise).filter((x) => x.kind !== 'factions').slice(0, 12)) runSource(g, x, q, raise); }
    return true;
  }
  else return false;
  settle(g, target ? (choice) => pathConditions(choice, target).length > 0 : null);
  return true;
}
/** Battle encounters that field a monster (by its mob tables or a fixed line-up). */
export function encountersWith(monster) {
  const tables = Object.entries(db.mobTables ?? {}).filter(([, t]) => JSON.stringify(t).includes(`"${monster}"`)).map(([id]) => id);
  return Object.values(db.encounters).filter((e) => { if (e.type !== 'battle') return false; const j = JSON.stringify(e); return j.includes(`"${monster}"`) || tables.some((t) => j.includes(`"${t}"`)); }).map((e) => e.id);
}

/**
 * Take quest `id` (its conditions are not checked: earlier links of a chain are tested on their own), work every goal
 * through the content that advances it, and turn it in. Returns null, or why it couldn't be finished.
 */
export function driveQuest(id, { attr = 400 } = {}) {
  const quest = db.quests[id]; if (!quest) return 'no such quest';
  const g = mk(attr); const ctx = ctxOf(g);
  g.state.quests[id] = { status: 'active', progress: (quest.goals ?? []).map(() => 0), times: 0 };
  const left = () => { const p = Q.goalProgress(db, g.state, id); return (quest.goals ?? []).map((x, i) => i).filter((i) => p[i] < Q.goalTarget(quest.goals[i])); };
  const home = placesOf('npcs', Q.turnInNpcs(db, id)[0])[0] ?? Object.keys(db.locations)[0];
  for (const goal of quest.goals ?? []) if (goal.type === 'escort') (g.state.party.followers ??= []).includes(goal.npc) || g.state.party.followers.push(goal.npc); // as accepting it does
  for (let round = 0; round < 60 && left().length && g.state.quests[id]?.status === 'active'; round++) {
    const i = quest.inOrder ? left()[0] : left()[round % left().length]; const goal = quest.goals[i];
    const before = JSON.stringify(Q.goalProgress(db, g.state, id));
    g.state.location = home; if (round) nextDay(g);
    switch (goal.type) {
      case 'progress': { const s = sources(mentions(id, i)); if (!s.length) return `goal ${i + 1} (progress): nothing in the content advances it`; for (const x of s) { runSource(g, x, id); if (g.state.quests[id]?.status !== 'active' || JSON.stringify(Q.goalProgress(db, g.state, id)) !== before) break; } break; }
      case 'gather': g.state.inventory[goal.item] = (g.state.inventory[goal.item] ?? 0) + Q.goalTarget(goal); break;
      case 'kill': {
        const es = goal.monster ? encountersWith(goal.monster) : [];
        if (goal.monster && !es.length && !sources((o) => o.monster === goal.monster || o.monsters?.includes?.(goal.monster)).length) return `goal ${i + 1} (kill ${goal.monster}): no encounter fields it`;
        for (const e of es.slice(0, 3)) runSource(g, { kind: 'encounters', id: e }, id);
        if (JSON.stringify(Q.goalProgress(db, g.state, id)) === before) for (let k = 0; k < Q.goalTarget(goal); k++) Q.recordKill(db, g.state, goal.monster ?? Object.keys(db.monsters).find((m) => Q.killMatches(goal, m, db.monsters[m])));
        break; }
      case 'win': case 'encounter': {
        if (goal.encounters) { // any of several (distinct: each once): run them in turn
          const missing = goal.encounters.find((e) => !db.encounters[e]); if (missing) return `goal ${i + 1}: encounter ${missing} is missing`;
          for (const e of goal.encounters) { if ((Q.goalProgress(db, g.state, id)[i] ?? 0) >= Q.goalTarget(goal)) break; runSource(g, { kind: 'encounters', id: e }, id); g.state.scene = null; g.state.battle = null; }
          break; }
        if (!db.encounters[goal.encounter]) return `goal ${i + 1}: encounter ${goal.encounter} is missing`;
        if (goal.withNpc) (g.state.party.followers ??= []).includes(goal.withNpc) || g.state.party.followers.push(goal.withNpc);
        runSource(g, { kind: 'encounters', id: goal.encounter }, id); break; }
      case 'deliver': g.state.inventory[goal.item] = (g.state.inventory[goal.item] ?? 0) + Q.goalTarget(goal); g.state.location = goal.location; Q.deliver(ctx, id, i); break;
      case 'use': g.state.inventory[goal.item] = (g.state.inventory[goal.item] ?? 0) + Q.goalTarget(goal); if (goal.location) g.state.location = goal.location; g.useItem?.(goal.item); if (JSON.stringify(Q.goalProgress(db, g.state, id)) === before) Q.recordUse(db, g.state, goal.item); break;
      case 'escort': g.goTo(goal.to); Q.checkEscorts(ctx); break;
      case 'classLevel': { const c = goal.class ?? Object.keys(db.classes)[0]; ((g.state.player.classes ??= {})[c] ??= { level: 0, attributes: {} }).level = Math.max(g.state.player.classes[c].level, Q.goalTarget(goal)); Q.noteProgress(ctx); break; }
      case 'factionStat': (((g.state.factionStats ??= {})[goal.faction] ??= {})[goal.stat] = { value: Q.goalTarget(goal), at: Date.now() }); break;
      default: return `goal ${i + 1}: unknown type ${goal.type}`;
    }
    g.state.scene = null; g.state.battle = null;
  }
  if (g.state.quests[id]?.status === 'done') return null; // autoComplete, or a scene turned it in
  if (g.state.quests[id]?.status !== 'active') return `the quest ended up ${g.state.quests[id]?.status}`;
  const stuck = left(); if (stuck.length) return `stuck on goal ${stuck.map((i) => `${i + 1} (${quest.goals[i].type}${quest.goals[i].text ? `: ${quest.goals[i].text}` : ''})`).join(', ')}`;
  const npc = Q.turnInNpcs(db, id)[0];
  const err = Q.completeQuest(ctx, id, quest.autoComplete && !npc ? null : npc);
  if (err) return err;
  if (g.state.quests[id]?.status === 'done') return null;
  // a storyline that starts over when it ends (resetStoryline) clears its own quests
  return JSON.stringify(quest.rewards ?? '').includes('"resetStoryline"') ? null : 'turned in but not done';
}

/** Compare results with a stored baseline: things that worked must keep working. `update` rewrites it. */
export async function baseline(name, results, update = process.argv.includes('--update')) {
  const { writeFile } = await import('node:fs/promises');
  const file = path.join(ROOT, 'tests/baseline', `${name}.json`);
  const good = Object.keys(results).filter((k) => results[k] == null).sort();
  let prev = null; try { prev = JSON.parse(await readFile(file, 'utf8')); } catch {}
  if (update || !prev) { await writeFile(file, JSON.stringify(good, null, 1) + '\n'); console.log(`baseline ${name}: ${good.length} of ${Object.keys(results).length} recorded`); return; }
  const broke = prev.filter((k) => k in results && results[k] != null);
  for (const k of broke) ok(false, `${name}: ${k} worked before and now doesn't: ${results[k]}`);
  ok(broke.length === 0, `${name}: everything that worked still works (${good.length} of ${Object.keys(results).length})`);
  const fresh = good.filter((k) => !prev.includes(k)); if (fresh.length) console.log(`${name}: ${fresh.length} newly working (npm test -- --update to record them)`);
}
