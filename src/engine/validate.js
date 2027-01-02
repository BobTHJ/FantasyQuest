// Checks content for mistakes: broken references, unknown types, missing fields.
// Runs in the browser at startup (shown in a banner) and via `npm run validate`.

import { itemQuests } from './questItems.js';
import { isSellOnly } from './shop.js';
import { encounterTable } from './mobTables.js';
import { BEHAVIORS, TARGET_RULES } from './combat/behaviors.js';
import { ACTION_TAGS } from './combat/actionTags.js';
import { ACTION_TARGETS, ACTION_TYPES } from './combat/deck.js';
import { BUFF_KINDS, DURATION_TYPES } from './buffs.js';
import { ATTUNEMENT_ELEMENTS, PROC_EFFECTS, PROC_TRIGGERS } from './combat/procs.js';
import { ITEM_TYPES, SLOT_TYPES } from './gear.js';
import { connectionsOf, discoveryEncounters } from './travel.js';
import { effectTypes } from './effects.js';
import { conditionTypes } from './conditions.js';
import { encounterTypes } from './encounters.js';
import { CLIMATES, WEATHER } from './calendar.js';
import { RARITIES } from './rarity.js';
import { boundValue } from './reputation.js';
import { ATTRIBUTES, MONSTER_RANKS } from './combat/rules.js';
import { monsterList } from './encounters.js';
import { DIFFICULTIES } from './storyChallenge.js';
import { HOOK_EVENTS } from './hooks.js';
import { GOAL_TYPES, TIME_UNITS, turnInNpcs } from './quests.js';
import { FLAVORS } from './foods.js';
import { ACH_CATEGORIES, ACH_DIFFICULTIES, ACH_GOAL_TYPES } from './achievements.js';
import { THEMES } from './talents.js';
import { objectQuestPool } from './roomObjects.js';
import { isRank, RANK_VALUES, REP_MAX, REP_MIN } from './reputation.js';
import { GEM_CUTS, SKILL_TYPES, stonesFor } from './skills.js';
import { STORY_RATIO, STORY_RATIO_MAX, STORY_RATIO_MIN, storyWeighting } from './encounterKinds.js';
import { GEM_COLORS } from './gearInstances.js';
import { DAMAGE_KEYS, DAMAGE_STATS, DAMAGE_TYPES } from './combat/damageTypes.js';
import { MATERIALS } from './gearLevel.js';
import { setPieceSlots } from './itemSets.js';

// Any field with one of these names, anywhere in an entry, is treated as an effect list.
const EFFECT_KEYS = new Set(['effects', 'onEnter', 'onGain', 'rewards', 'onVictory', 'onDefeat', 'onAccept']);

export function validate(db, { onRef = null } = {}) {
  const errors = [];
  // The whole content as text, made once (searched for effects like openPath and startQuest; stringifying it per check took seconds).
  let dbTextCache = null;
  const dbText = () => (dbTextCache ??= JSON.stringify(db));
  let openPathsCache = null; // every "openPath" effect's from>to, for the connection checks
  const openPaths = () => (openPathsCache ??= new Set([...dbText().matchAll(/"type":"openPath","from":"([^"]+)","to":"([^"]+)"/g)].map((m) => `${m[1]}>${m[2]}`)));
  const warnings = [];
  const where = (e) => `${e._file} (${e.id})`;

  function ref(at, kind, id) {
    onRef?.(at, kind, id); // e.g. the editor's References list (admin/references.js)
    if (!db[kind] || kind === 'config') errors.push(`${at}: unknown content kind "${kind}"`);
    else if (!db[kind][id]) errors.push(`${at}: points to ${kind} "${id}", which doesn't exist`);
  }

  // Elemental Attunement: an "attuned" effect's branches are checked like the list it's in.
  const flatFx = (list) => (Array.isArray(list) ? list : []).flatMap((e) => (e?.type === 'attuned' ? [e, ...flatFx(e.then), ...flatFx(e.else)] : e?.type === 'oneOf' ? [e, ...(e.outcomes ?? []).flatMap((o) => flatFx(o?.effects))] : [e]));
  const attunedOk = (at, e) => {
    if (e?.type !== 'attuned') return;
    if (!ATTUNEMENT_ELEMENTS.includes(e.element)) errors.push(`${at}: attuned "element" should be one of ${ATTUNEMENT_ELEMENTS.join(', ')}`);
    else if (!db.buffs?.[`attuned_${e.element}`]) errors.push(`${at}: there's no "attuned_${e.element}" buff for this attunement`);
    if (!Array.isArray(e.then) || !e.then.length) errors.push(`${at}: attuned needs "then" effects (what spending the attunement does)`);
    if (e.else !== undefined && !Array.isArray(e.else)) errors.push(`${at}: attuned "else" should be a list`);
  };

  function checkList(list, at, types, noun) {
    if (!Array.isArray(list)) {
      errors.push(`${at}: should be a list [ ... ]`);
      return;
    }
    for (const item of list) {
      const def = types[item?.type];
      if (!def) {
        errors.push(`${at}: unknown ${noun} type "${item?.type}"`);
        continue;
      }
      for (const [kind, id] of def.refs?.(item) ?? []) ref(at, kind, id);
      if (item.type === 'giveXp' && !(Number(item.scale ?? item.amount) > 0)) errors.push(`${at}: giveXp needs a positive "scale" (or a fixed "amount")`);
      if (item.type === 'random' && noun === 'effect') {
        if (!Array.isArray(item.outcomes) || !item.outcomes.length) errors.push(`${at}: random needs a list of "outcomes"`);
        for (const [i, o] of (Array.isArray(item.outcomes) ? item.outcomes : []).entries()) {
          if (!(Number(o?.weight ?? 1) >= 0)) errors.push(`${at} › outcome ${i + 1}: "weight" should be a number`);
          if (o?.effects !== undefined) checkList(o.effects, `${at} › outcome ${i + 1}`, types, noun);
          if (o?.conditions !== undefined) checkList(o.conditions, `${at} › outcome ${i + 1} › conditions`, conditionTypes, 'condition');
        }
      }
      if (item.type === 'if' && noun === 'effect') {
        checkList(item.conditions ?? [], `${at} › if`, conditionTypes, 'condition');
        for (const k of ['then', 'else']) if (item[k] !== undefined) checkList(item[k], `${at} › ${k}`, types, noun);
      }
      if (['markToday', 'doneToday', 'notDoneToday'].includes(item.type) && !item.key) errors.push(`${at}: ${item.type} needs a "key"`);
      if (item.type === 'record' && !item.record) errors.push(`${at}: record needs a "record" id (e.g. "arena_wins")`);
      if (item.type === 'reputation' && noun === 'effect' && !Number(item.amount)) errors.push(`${at}: reputation needs a non-zero "amount"`);
      if (item.type === 'reputation') {
        for (const k of ['min', 'max']) {
          if (item[k] !== undefined && !(typeof item[k] === 'number' || isRank(item[k]))) errors.push(`${at}: reputation "${k}" should be a number or a rank (arch_nemesis, enemy, hated, disliked, neutral, friendly, honored, close_ally, champion)`);
        }
        if (noun === 'condition' && item.min === undefined && item.max === undefined) errors.push(`${at}: a reputation condition needs "min" and/or "max"`);
      }
    }
  }

  // Story Challenges: steps, difficulties, who rules and step references.
  function checkStoryChallenge(enc, at) {
    const steps = enc.steps;
    if (!Array.isArray(steps) || !steps.length) { errors.push(`${at}: a story challenge needs "steps"`); return; }
    const goal = enc.goal ?? {};
    if (!(goal.successes > 0) && !(goal.failures > 0) && !goal.track) warnings.push(`${at}: no "goal" (successes, failures or a track), so it only ends when the steps run out`);
    if (goal.successes > 0 && !steps.some((s) => !s?.uncounted) && !goal.track) warnings.push(`${at}: every step is uncounted, so the success goal can never be reached`);
    if (goal.track && (typeof goal.track !== 'object' || (!goal.track.success && !goal.track.failure))) errors.push(`${at}: goal "track" needs "success" and/or "failure" rules ({ "atMost": n } or { "atLeast": n })`);
    if (goal.whenStepsRunOut !== undefined && !['success', 'failure'].includes(goal.whenStepsRunOut)) errors.push(`${at}: goal "whenStepsRunOut" should be success or failure`);
    if (steps.length > 10 && !(enc.draw > 0)) warnings.push(`${at}: ${steps.length} steps; simple challenges have 3–10 (fine for a complex one)`);
    const ids = new Set();
    steps.forEach((step, i) => {
      const sat = `${at} › step ${i + 1}${step?.id ? ` (${step.id})` : ''}`;
      if (!step || typeof step !== 'object') { errors.push(`${sat}: should be an object`); return; }
      if (!step.id) errors.push(`${sat}: missing "id"`);
      else if (ids.has(step.id)) errors.push(`${sat}: duplicate step id`);
      else ids.add(step.id);
      if (!step.name) warnings.push(`${sat}: has no "name"`);
      if (step.type !== undefined && !['check', 'decision'].includes(step.type)) errors.push(`${sat}: "type" should be check (default) or decision`);
      if (step.type === 'decision') {
        if (!Array.isArray(step.options) || step.options.length < 2) errors.push(`${sat}: a decision needs at least two "options"`);
        (Array.isArray(step.options) ? step.options : []).forEach((o, k) => {
          if (!o?.label) errors.push(`${sat} › option ${k + 1}: missing "label"`);
          if (o?.end !== undefined && !['success', 'failure'].includes(o.end)) errors.push(`${sat} › option ${k + 1}: "end" should be success or failure`);
        });
        return; // no roll: attribute, difficulty and who don't apply
      }
      if (!ATTRIBUTES[step.attribute]) errors.push(`${sat}: "attribute" should be one of ${Object.keys(ATTRIBUTES).join(', ')}`);
      const d = step.difficulty;
      if (d !== undefined && !(typeof d === 'number' || (typeof d === 'string' && (DIFFICULTIES.some((x) => x.id === d) || (d.trim() !== '' && !Number.isNaN(Number(d))))))) {
        errors.push(`${sat}: "difficulty" should be a number or ${DIFFICULTIES.map((x) => x.id).join(', ')}`);
      }
      if (step.who !== undefined && !['leader', 'choose', 'highest', 'lowest', 'same'].includes(step.who)) errors.push(`${sat}: "who" should be leader, choose, highest, lowest or same`);
      if (step.different !== undefined && step.different !== true && step.different !== false && !Array.isArray(step.different)) errors.push(`${sat}: "different" should be true or a list of step ids`);
      for (const k of ['onSuccess', 'onFailure']) {
        const o = step[k];
        if (o === undefined) continue;
        if (!o || typeof o !== 'object' || Array.isArray(o)) { errors.push(`${sat} › ${k}: should be an object ({ "text", "effects", … })`); continue; }
        if (o.end !== undefined && !['success', 'failure'].includes(o.end)) errors.push(`${sat} › ${k}: "end" should be success or failure`);
        for (const n of ['count', 'track', 'nextDifficulty', 'difficulty', 'skip']) if (o[n] !== undefined && typeof o[n] !== 'number') errors.push(`${sat} › ${k}: "${n}" should be a number`);
      }
    });
    // "nextStep": a step id, "end", a list of ids (random), or a list of { step, if } rows.
    const RUN_CONDS = new Set(['track', 'successes', 'failures', 'stepsTaken', 'stepResult']);
    const checkNext = (spec, nat) => {
      if (spec === undefined) return;
      const id = (x) => { if (x !== 'end' && !ids.has(x)) errors.push(`${nat}: "nextStep" names an unknown step "${x}"`); };
      if (typeof spec === 'string') return id(spec);
      if (!Array.isArray(spec) || !spec.length) return errors.push(`${nat}: "nextStep" should be a step id, "end", or a list`);
      for (const row of spec) {
        if (typeof row === 'string') { id(row); continue; }
        if (!row || typeof row !== 'object') { errors.push(`${nat}: "nextStep" entries should be step ids or { "step", "if" }`); continue; }
        if (row.step !== undefined) (Array.isArray(row.step) ? row.step : [row.step]).forEach(id);
        for (const c of row.if ?? []) {
          if (!RUN_CONDS.has(c?.type) && !conditionTypes[c?.type]) errors.push(`${nat}: unknown condition "${c?.type}" in "if" (challenge ones: ${[...RUN_CONDS].join(', ')})`);
          if (c?.type === 'stepResult' && !ids.has(c.step)) errors.push(`${nat}: "stepResult" names an unknown step "${c.step}"`);
        }
      }
    };
    steps.forEach((step, i) => {
      const sat = `${at} › step ${i + 1}${step?.id ? ` (${step.id})` : ''}`;
      checkNext(step?.nextStep, sat);
      for (const k of ['onSuccess', 'onFailure']) checkNext(step?.[k]?.nextStep, `${sat} › ${k}`);
      (Array.isArray(step?.options) ? step.options : []).forEach((o, k) => checkNext(o?.nextStep, `${sat} › option ${k + 1}`));
      for (const id of Array.isArray(step?.different) ? step.different : []) if (!ids.has(id)) errors.push(`${sat}: "different" names an unknown step "${id}"`);
      for (const k of ['onSuccess', 'onFailure']) if (step?.[k]?.skipTo && !ids.has(step[k].skipTo)) errors.push(`${sat} › ${k}: "skipTo" names an unknown step "${step[k].skipTo}"`);
    });
    for (const k of ['onSuccess', 'onFailure']) if (enc[k] !== undefined && (typeof enc[k] !== 'object' || Array.isArray(enc[k]))) errors.push(`${at} › ${k}: should be an object ({ "text", "effects", "next" })`);
  }

  // Walk the whole entry and check every effects/conditions list it contains.
  function walk(value, at) {
    if (Array.isArray(value)) return value.forEach((v) => walk(v, at));
    if (!value || typeof value !== 'object') return;
    for (const [key, v] of Object.entries(value)) {
      if (key === 'procs' || key === 'use') continue; // proc/item-use effects can be combat effects, checked separately below
      if (EFFECT_KEYS.has(key)) checkList(v, `${at} › ${key}`, effectTypes, 'effect');
      else if (key === 'conditions') checkList(v, `${at} › conditions`, conditionTypes, 'condition');
      walk(v, at);
    }
  }

  // Game settings
  if (!db.config.startLocation) errors.push('game.json: missing "startLocation"');
  else ref('game.json', 'locations', db.config.startLocation);
  if (db.config.respawnLocation) ref('game.json (respawn location)', 'locations', db.config.respawnLocation);
  for (const t of db.config.player?.tags ?? []) ref('game.json › player.tags', 'tags', t);

  // Every entry of every kind
  for (const [kind, entries] of Object.entries(db)) {
    if (kind === 'config') continue;
    for (const entry of Object.values(entries)) {
      if (kind !== 'encounters' && !entry.name) warnings.push(`${where(entry)}: has no "name"`);
      // Special actions' effects are combat effects (strike, heal…), checked in their own section below.
      walk(kind === 'actions' ? Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'effects')) : entry, where(entry));
      if (entry.tags !== undefined) {
        if (!Array.isArray(entry.tags)) errors.push(`${where(entry)}: "tags" should be a list of tag ids`);
        else for (const t of entry.tags) ref(`${where(entry)} › tags`, 'tags', t);
      }
    }
  }

  // Items
  // Quest items belong to a quest (questItems.js): "startsQuest", "quests", or a quest that mentions them
  for (const item of Object.values(db.items)) {
    for (const [skill, odds] of Object.entries(item.craft ?? {})) {
      if (skill !== 'all' && !db.skills?.[skill]) errors.push(`${where(item)} › craft: unknown skill "${skill}" (a crafting skill's id, or "all")`);
      for (const k of Object.keys(odds ?? {})) if (!['success', 'masterwork', 'loss', 'extra'].includes(k)) errors.push(`${where(item)} › craft › ${skill}: unknown "${k}" (success, masterwork, loss or extra)`);
    }
    if (item.startsQuest) ref(`${where(item)} › startsQuest`, 'quests', item.startsQuest);
    for (const q of item.quests ?? []) ref(`${where(item)} › quests`, 'quests', q);
    if ((item.type ?? 'misc') === 'misc' && !item.use && Object.values(db.items).some((p) => [...(p.pattern?.components ?? []), ...(p.pattern?.optional ?? [])].some((c) => c.item === item.id)))
      warnings.push(`${where(item)}: a crafting pattern uses this, so make it type "crafting" (it shows under Other)`);
    if (item.type === 'quest' && !itemQuests(db, item.id).length) warnings.push(`${where(item)}: a quest item that no quest uses (add "quests" or "startsQuest", or make it type "misc"); it shows under Other`);
  }
  for (const item of Object.values(db.items)) {
    if (item.rarity && !RARITIES[item.rarity]) {
      errors.push(`${where(item)}: unknown rarity "${item.rarity}" (use: ${Object.keys(RARITIES).join(', ')})`);
    }
  }

  // Creatures
  for (const kind of ['monsters', 'npcs']) {
    for (const c of Object.values(db[kind] ?? {})) {
      for (const key of Object.keys(c.attributes ?? {})) {
        if (!ATTRIBUTES[key]) errors.push(`${where(c)}: unknown attribute "${key}" (use: ${Object.keys(ATTRIBUTES).join(', ')})`);
      }
      if (c.level !== undefined && !(Number.isInteger(c.level) && c.level >= 0)) errors.push(`${where(c)}: "level" should be a whole number, 0 or more`);
      for (const key of c.primaryAttributes ?? []) {
        if (!ATTRIBUTES[key]) errors.push(`${where(c)}: primaryAttributes has unknown attribute "${key}"`);
      }
      const dmg = c.attack?.damage;
      if (dmg && !(Array.isArray(dmg) && dmg.length === 2 && dmg[0] <= dmg[1])) errors.push(`${where(c)}: attack damage should be [min, max]`);
      if (c.hpMultiplier !== undefined && !(Number(c.hpMultiplier) > 0)) errors.push(`${where(c)}: "hpMultiplier" should be a number above 0 (it replaces the rank's ×1 / ×2 / ×5 HP)`);
      if (c.rank !== undefined && !MONSTER_RANKS[c.rank]) errors.push(`${where(c)}: unknown rank "${c.rank}" (use: ${Object.keys(MONSTER_RANKS).join(', ')})`);
      if (c.hp !== undefined) warnings.push(`${where(c)}: "hp" is no longer used (Max HP = Constitution); set "constitution" instead`);
    }
  }

  // ---- Loot ----
  const chanceOk = (x) => x === undefined || (typeof x === 'number' && x >= 0 && x <= 1);
  function checkEntries(at, entries) {
    if (!Array.isArray(entries)) { errors.push(`${at}: "entries" should be a list`); return; }
    if (!entries.length) warnings.push(`${at}: loot table has no entries`);
    entries.forEach((e, i) => {
      const where2 = `${at} › entry ${i + 1}`;
      const kinds = ['item', 'table', 'nothing'].filter((k) => e?.[k]);
      if (kinds.length !== 1) errors.push(`${where2}: needs exactly one of "item", "table" or "nothing"`);
      if (e?.item) ref(where2, 'items', e.item);
      if (e?.table) ref(where2, 'lootTables', e.table);
      if (e?.weight !== undefined && !(typeof e.weight === 'number' && e.weight >= 0)) errors.push(`${where2}: weight should be a number, 0 or more`);
      const c = e?.count;
      if (c !== undefined && !(Number.isInteger(c) && c >= 1) && !(Array.isArray(c) && c.length === 2 && c.every(Number.isInteger) && c[0] <= c[1] && c[0] >= 0)) {
        errors.push(`${where2}: count should be a whole number or [min, max]`);
      }
    });
  }
  function checkCall(at, call) {
    if (!call || typeof call !== 'object') { errors.push(`${at}: loot should be an object`); return; }
    if (call.table) ref(at, 'lootTables', call.table);
    else if (call.entries) checkEntries(at, call.entries);
    else warnings.push(`${at}: loot has no "table" or "entries", so it drops nothing`);
    if (!chanceOk(call.chance)) errors.push(`${at}: loot "chance" should be between 0 and 1`);
    if (!chanceOk(call.extraRollChance)) errors.push(`${at}: "extraRollChance" should be between 0 and 1`);
    if (call.rolls !== undefined && !(Number.isInteger(call.rolls) && call.rolls >= 0)) errors.push(`${at}: "rolls" should be a whole number`);
  }
  for (const t of Object.values(db.lootTables ?? {})) checkEntries(where(t), t.entries);
  // Sub-table loops (a table that eventually rolls on itself) would never finish.
  const visiting = new Set();
  const done = new Set();
  const loops = new Set();
  function visit(id, path) {
    if (done.has(id) || !db.lootTables?.[id]) return;
    if (visiting.has(id)) { loops.add([...path.slice(path.indexOf(id)), id].join(' → ')); return; }
    visiting.add(id);
    for (const e of db.lootTables[id].entries ?? []) if (e?.table) visit(e.table, [...path, id]);
    visiting.delete(id);
    done.add(id);
  }
  for (const id of Object.keys(db.lootTables ?? {})) visit(id, []);
  for (const loop of loops) errors.push(`lootTables: sub-tables loop back on themselves: ${loop}`);
  for (const kind of ['mobTypes', 'races', 'zones']) {
    for (const x of Object.values(db[kind] ?? {})) if (x.loot) checkCall(`${where(x)} › loot`, x.loot);
  }
  // ---- Quest steps that keep coming back ----
  // An Explore-table encounter that needs a quest to be active and advances it should stop once its step is done:
  // give it { "type": "questGoal", "quest": … } instead of the plain "active" check (or a flag it sets).
  {
    const walkAll = (o, fn) => { if (Array.isArray(o)) o.forEach((x) => walkAll(x, fn)); else if (o && typeof o === 'object') { fn(o); Object.values(o).forEach((v) => walkAll(v, fn)); } };
    const seenRow = new Set();
    for (const l of Object.values(db.locations ?? {})) for (const r of l.encounters ?? []) {
      const enc = db.encounters?.[r?.id]; if (!enc || enc.type === 'path' || seenRow.has(enc.id)) continue; seenRow.add(enc.id); // paths vanish once found
      const conds = []; walkAll([...(enc.conditions ?? []), ...(r.conditions ?? [])], (c) => { if (c.type) conds.push(c); });
      const active = conds.filter((c) => c.type === 'quest' && c.status === 'active').map((c) => c.quest);
      if (!active.length) continue;
      const effs = []; walkAll(enc, (o) => { if (o.type === 'questProgress' || o.type === 'setFlag') effs.push(o); });
      const flagsSet = new Set(effs.filter((e) => e.type === 'setFlag').map((e) => e.flag));
      for (const q of active) {
        const winGoal = (db.quests?.[q]?.goals ?? []).some((g) => ['win', 'encounter'].includes(g.type) && (g.encounter === enc.id || g.encounters?.includes(enc.id)));
        if (!winGoal && !effs.some((e) => e.type === 'questProgress' && e.quest === q)) continue;
        const guarded = conds.some((c) => (c.type === 'questGoal' && c.quest === q) || (c.type === 'notFlag' && flagsSet.has(c.flag)) || c.type === 'notSeen');
        if (!guarded) warnings.push(`${where(enc)}: advances quest ${q} but can still turn up after that step is done (use a "questGoal" condition)`);
      }
    }
  }
  // ---- World events (events.js) ----
  for (const ev of Object.values(db.events ?? {})) {
    const at = where(ev);
    if ((!Array.isArray(ev.triggers) || !ev.triggers.length) && !dbText().includes(`"type":"startEvent","event":"${ev.id}"`)) warnings.push(`${at}: no "triggers" and no startEvent effect starts it, so it never happens`);
    for (const t of ev.triggers ?? []) if (!['season', 'conditions', 'random', 'schedule'].includes(t?.type)) errors.push(`${at}: unknown trigger type "${t?.type}"`);
    for (const z of ev.zones ?? []) ref(`${at} › zones`, 'zones', z);
    if (ev.noticeConditions !== undefined && !Array.isArray(ev.noticeConditions)) errors.push(`${at}: "noticeConditions" should be a list of conditions`);
    if (ev.noticeGroup !== undefined && typeof ev.noticeGroup !== 'string') errors.push(`${at}: "noticeGroup" should be a name shared by events that take turns`);
    for (const [z, list] of [...Object.entries(ev.onlyInStates ?? {}), ...Object.entries(ev.notInStates ?? {})]) { ref(`${at} › states`, 'zones', z); for (const st of list ?? []) if (!(db.zones?.[z]?.states ?? []).some((x) => x.id === st)) errors.push(`${at}: "${st}" isn't a state of ${z}`); }
    for (const [loc, pl] of Object.entries(ev.places ?? {})) {
      ref(`${at} › places`, 'locations', loc);
      for (const r of pl?.encounters ?? []) ref(`${at} › places › ${loc}`, 'encounters', r?.id);
      for (const id of [...(pl?.hideEncounters ?? [])]) ref(`${at} › places › ${loc}`, 'encounters', id);
      for (const id of [...(pl?.npcs ?? []), ...(pl?.hideNpcs ?? [])]) ref(`${at} › places › ${loc}`, 'npcs', id);
      for (const id of [...(pl?.objects ?? []), ...(pl?.hideObjects ?? [])]) ref(`${at} › places › ${loc}`, 'objects', id);
    }
    for (const c of ev.connections ?? []) { ref(`${at} › connections`, 'locations', c?.from); ref(`${at} › connections`, 'locations', c?.to); }
  }
  // ---- Zone states (zoneStates.js) ----
  for (const z of Object.values(db.zones ?? {})) {
    if (z.states === undefined) continue;
    if (!Array.isArray(z.states)) { errors.push(`${where(z)}: "states" should be a list`); continue; }
    for (const ss of z.seasonalStates ?? []) if (!z.states.some((st) => st?.id === ss?.state)) errors.push(`${where(z)} › seasonalStates: "${ss?.state}" isn't one of its states`);
    if (z.climate != null && !CLIMATES.includes(z.climate)) errors.push(`${where(z)}: unknown climate "${z.climate}" (${CLIMATES.join(', ')})`);
    for (const hz of z.hazards ?? []) {
      for (const w of hz?.weather ?? []) if (!WEATHER[w]) errors.push(`${where(z)} › hazards: unknown weather "${w}"`);
      if (hz?.buff) ref(`${where(z)} › hazards`, 'buffs', hz.buff);
      if (hz?.protectedBy) ref(`${where(z)} › hazards`, 'items', hz.protectedBy);
      if (hz?.encounter) ref(`${where(z)} › hazards`, 'encounters', hz.encounter);
      for (const l of hz?.locations ?? []) ref(`${where(z)} › hazards`, 'locations', l);
      if (hz?.wornTag) ref(`${where(z)} › hazards`, 'tags', hz.wornTag);
    }
    for (const ss of z.seasonalStates ?? []) for (const w of Object.keys(ss?.trigger?.weather ?? {})) if (!Object.keys(WEATHER).filter((x) => x !== 'indoors').includes(w)) errors.push(`${where(z)} › seasonalStates › trigger: unknown weather "${w}"`);
    const ids = new Set();
    z.states.forEach((st, i) => {
      const at = `${where(z)} › states › ${st?.id ?? i + 1}`;
      if (!st?.id) { errors.push(`${at}: a state needs an "id"`); return; }
      if (ids.has(st.id)) errors.push(`${at}: duplicate state id`); ids.add(st.id);
      for (const [loc, rows] of Object.entries(st.encounters ?? {})) { ref(`${at} › encounters`, 'locations', loc); for (const r of rows ?? []) ref(`${at} › encounters › ${loc}`, 'encounters', r?.id); }
      for (const [loc, list] of Object.entries(st.npcs ?? {})) { ref(`${at} › npcs`, 'locations', loc); for (const n of list ?? []) ref(`${at} › npcs › ${loc}`, 'npcs', n); }
      for (const [loc, list] of Object.entries(st.objects ?? {})) { ref(`${at} › objects`, 'locations', loc); for (const o of list ?? []) ref(`${at} › objects › ${loc}`, 'objects', o); }
      for (const loc of Object.keys(st.descriptions ?? {})) ref(`${at} › descriptions`, 'locations', loc);
      for (const e of st.hideEncounters ?? []) ref(`${at} › hideEncounters`, 'encounters', e);
      for (const n of st.hideNpcs ?? []) ref(`${at} › hideNpcs`, 'npcs', n);
      for (const o of st.hideObjects ?? []) ref(`${at} › hideObjects`, 'objects', o);
    });
  }
  for (const t of Object.values(db.mobTypes ?? {})) {
    if (t.extraLoot !== undefined && !Array.isArray(t.extraLoot)) errors.push(`${where(t)}: "extraLoot" should be a list of loot calls`);
    (Array.isArray(t.extraLoot) ? t.extraLoot : []).forEach((c, i) => checkCall(`${where(t)} › extraLoot ${i + 1}`, c));
  }
  // ---- Procs (gear, monsters, NPCs) ----
  const amountOk = (a) => a === undefined || (typeof a === 'number' && a >= 0) || (Array.isArray(a) && a.length === 2 && a.every((n) => typeof n === 'number') && a[0] <= a[1]);
  // Class abilities' procs are checked like any other procs (as pseudo-entries).
  const abilityHolders = Object.values(db.classes ?? {}).flatMap((cls) => (cls.abilities ?? []).map((a, i) => ({ ...a, _file: cls._file, id: `${cls.id} › ability ${i + 1}` })));
  const setTierHolders = Object.values(db.itemSets ?? {}).flatMap((st) => (Array.isArray(st.tiers) ? st.tiers : []).map((t, i) => ({ ...t, _file: st._file, id: `${st.id} › tier ${i + 1}` })));
  for (const kind of ['items', 'monsters', 'npcs', 'buffs', 'gearModifiers', '_abilities', '_setTiers']) {
    for (const x of kind === '_abilities' ? abilityHolders : kind === '_setTiers' ? setTierHolders : Object.values(db[kind] ?? {})) {
      if (x.procs === undefined) continue;
      const at = where(x);
      if (!Array.isArray(x.procs)) { errors.push(`${at}: "procs" should be a list`); continue; }
      if (kind === 'items' && x.type !== 'gear') warnings.push(`${at}: has procs but isn't gear, so they never trigger`);
      x.procs.forEach((proc, i) => {
        const pat = `${at} › proc ${i + 1}${proc?.name ? ` (${proc.name})` : ''}`;
        if (!PROC_TRIGGERS[proc?.on]) errors.push(`${pat}: "on" should be one of ${Object.keys(PROC_TRIGGERS).join(', ')}`);
        if (!chanceOk(proc?.chance)) errors.push(`${pat}: "chance" should be between 0 and 1`);
        if (!Array.isArray(proc?.effects) || !proc.effects.length) errors.push(`${pat}: needs a list of "effects"`);
        if (proc?.conditions !== undefined) checkList(proc.conditions, `${pat} › conditions`, conditionTypes, 'condition');
        for (const e of flatFx(proc?.effects)) {
          if (!PROC_EFFECTS[e?.type]) errors.push(`${pat}: unknown proc effect "${e?.type}" (use: ${Object.keys(PROC_EFFECTS).join(', ')})`);
          attunedOk(pat, e);
          if (!amountOk(e?.amount)) errors.push(`${pat}: "amount" should be a number or [min, max]`);
          if (e?.target && !['self', 'other', 'enemies', 'allies'].includes(e.target)) errors.push(`${pat}: "target" should be "self", "other", "enemies" or "allies"`);
          if (e?.type === 'addBuff' || e?.type === 'removeBuff') ref(pat, 'buffs', e.buff);
          if (e?.type === 'reputation') ref(pat, 'factions', e.faction);
          if (proc?.on === 'battleStart' && (e?.target ?? (e?.type === 'damage' ? 'other' : 'self')) === 'other') warnings.push(`${pat}: battle-start procs have no "other" creature; use "target": "self"`);
        }
      });
    }
  }
  for (const t of Object.values(db.lootTables ?? {})) {
    if (t.global === undefined) continue;
    if (!t.global || typeof t.global !== 'object') errors.push(`${where(t)}: "global" should look like { "chance": 0.01 }`);
    else {
      if (!chanceOk(t.global.chance)) errors.push(`${where(t)}: global "chance" should be between 0 and 1`);
      if (t.global.chance == null) warnings.push(`${where(t)}: "global" has no "chance", so it isn't rolled`);
      if (!chanceOk(t.global.extraRollChance)) errors.push(`${where(t)}: global "extraRollChance" should be between 0 and 1`);
      for (const k of ['minLevel', 'maxLevel']) if (t.global[k] != null && !(Number.isFinite(t.global[k]) && t.global[k] >= 0)) errors.push(`${where(t)}: global "${k}" should be a level, 0 or more`);
    }
  }

  // ---- Special actions & decks ----
  const actionEffectOk = (t) => t === 'strike' || t === 'advance' || t === 'taunt' || t === 'petStrike' || t === 'petHeel' || t === 'withdraw' || Boolean(PROC_EFFECTS[t]);
  for (const a of Object.values(db.actions ?? {})) {
    const at = where(a);
    if (!ACTION_TYPES[a.type]) errors.push(`${at}: "type" should be one of ${Object.keys(ACTION_TYPES).join(', ')}`);
    if (a.cost !== undefined && !(typeof a.cost === 'number' && a.cost >= 0)) errors.push(`${at}: "cost" should be a number, 0 or more`);
    if (a.mp !== undefined && !(typeof a.mp === 'number' && a.mp >= 0)) errors.push(`${at}: "mp" should be a number, 0 or more`);
    if (a.target !== undefined && !ACTION_TARGETS[a.target]) errors.push(`${at}: "target" should be one of ${Object.keys(ACTION_TARGETS).join(', ')}`);
    if (!Array.isArray(a.effects) || !a.effects.length) errors.push(`${at}: needs a list of "effects"`);
    for (const e of flatFx(a.effects)) {
      attunedOk(at, e);
      if (e?.target && !['self', 'other', 'enemies', 'allies'].includes(e.target)) errors.push(`${at}: an effect's "target" should be "self", "other", "enemies" or "allies"`);
      if (!actionEffectOk(e?.type)) errors.push(`${at}: unknown effect "${e?.type}" (use: strike, advance, ${Object.keys(PROC_EFFECTS).join(', ')})`);
      if (e?.type === 'addBuff' || e?.type === 'removeBuff') ref(at, 'buffs', e.buff);
      if (e?.type === 'taunt' && (a.target ?? (a.type === 'attack' ? 'engaged' : 'self')) === 'self') warnings.push(`${at}: "taunt" needs an enemy target, but this action targets self`);
      if (e?.type === 'advance' && (a.target ?? (a.type === 'attack' ? 'engaged' : 'self')) === 'self') warnings.push(`${at}: "advance" needs an enemy target, but this action targets self`);
      if (e?.type === 'strike' && (a.target ?? (a.type === 'attack' ? 'engaged' : 'self')) === 'self') warnings.push(`${at}: a strike needs an enemy target, but this action targets self`);
    }
  }
  function checkCards(at, list) {
    if (list === undefined) return;
    if (!Array.isArray(list)) { errors.push(`${at}: should be a list of special actions`); return; }
    for (const x of list) {
      const id = typeof x === 'string' ? x : x?.action;
      ref(at, 'actions', id);
      if (typeof x === 'object' && x?.count !== undefined && !(Number.isInteger(x.count) && x.count >= 1)) errors.push(`${at}: copies of "${id}" should be 1 or more`);
    }
  }
  for (const kind of ['monsters', 'npcs']) for (const x of Object.values(db[kind] ?? {})) checkCards(`${where(x)} › deck`, x.deck);
  for (const x of Object.values(db.items ?? {})) checkCards(`${where(x)} › actions`, x.actions);
  for (const cls of Object.values(db.classes ?? {})) (cls.abilities ?? []).forEach((ab, i) => checkCards(`${where(cls)} › ability ${i + 1} › actions`, ab.actions));

  // ---- Two-handed weapons ----
  for (const item of Object.values(db.items ?? {})) {
    if (item.twoHanded === undefined || item._piece || item._crafted) continue;
    if (typeof item.twoHanded !== 'boolean') errors.push(`${where(item)}: "twoHanded" should be true or false`);
    else if (item.twoHanded && item.slot !== 'main_hand') errors.push(`${where(item)}: only main-hand weapons can be "twoHanded"`);
  }

  // ---- Usable items ----
  for (const item of Object.values(db.items ?? {})) {
    const at = where(item);
    if (item.charges !== undefined && item.charges !== 'unlimited' && !(Number.isInteger(item.charges) && item.charges >= 1)) errors.push(`${at}: "charges" should be a whole number, 1 or more, or "unlimited"`);
    if (item.consumable !== undefined && typeof item.consumable !== 'boolean') errors.push(`${at}: "consumable" should be true or false`);
    const u = item.use;
    if (u === undefined) continue;
    if (!u || typeof u !== 'object') { errors.push(`${at}: "use" should be an object`); continue; }
    if (u.when !== undefined && !['anywhere', 'battle', 'outside'].includes(u.when)) errors.push(`${at}: use "when" should be anywhere, battle or outside`);
    if (u.target !== undefined && !['self', 'enemy', 'engaged'].includes(u.target)) errors.push(`${at}: use "target" should be self, enemy or engaged`);
    if (u.target && u.target !== 'self' && u.when === 'outside') errors.push(`${at}: an item used on enemies can't be "outside battle only"`);
    if (u.cost !== undefined && !(typeof u.cost === 'number' && u.cost >= 0)) errors.push(`${at}: use "cost" should be a number, 0 or more`);
    if (!Array.isArray(u.effects) || !u.effects.length) errors.push(`${at}: use needs a list of "effects"`);
    for (const e of u.effects ?? []) {
      if (e?.type === 'attack') { // a real attack with the item (thrown knives…)
        if (!u.target || u.target === 'self') errors.push(`${at} › use: an "attack" needs "target": "enemy" or "engaged"`);
        if (e.damage !== undefined && !(Array.isArray(e.damage) && e.damage.length === 2 && e.damage.every((n) => typeof n === 'number') && e.damage[0] <= e.damage[1])) errors.push(`${at} › use: attack "damage" should be [min, max]`);
      } else if (PROC_EFFECTS[e?.type]) {
        if (e.type === 'addBuff' || e.type === 'removeBuff') ref(`${at} › use`, 'buffs', e.buff);
      } else if (effectTypes[e?.type]) {
        for (const [kind, id] of effectTypes[e.type].refs?.(e) ?? []) ref(`${at} › use`, kind, id);
      } else errors.push(`${at} › use: unknown effect "${e?.type}"`);
    }
  }

  // ---- Damage types (anywhere in content: attacks, strike/damage effects, bonuses, creatures, mob types) ----
  const typeList = Object.keys(DAMAGE_TYPES).join(', ');
  const checkDamage = (at, node) => {
    if (Array.isArray(node)) { node.forEach((x) => checkDamage(at, x)); return; }
    if (!node || typeof node !== 'object') return;
    if (node.damageType !== undefined && !DAMAGE_TYPES[node.damageType]) errors.push(`${at}: unknown damageType "${node.damageType}" (use: ${typeList})`);
    if (node.damageTypes !== undefined) {
      if (typeof node.damageTypes !== 'object' || Array.isArray(node.damageTypes)) errors.push(`${at}: "damageTypes" should be { "<type>": { "resistance": 0.25 } }`);
      else for (const [key, stats] of Object.entries(node.damageTypes)) {
        if (!DAMAGE_KEYS[key]) errors.push(`${at}: damageTypes "${key}" isn't a damage type (use: all, physical, magical, ${typeList})`);
        for (const [stat, v] of Object.entries(stats ?? {})) {
          if (!DAMAGE_STATS[stat]) errors.push(`${at}: damageTypes › ${key}: unknown stat "${stat}" (use: ${Object.keys(DAMAGE_STATS).join(', ')})`);
          else if (typeof v !== 'number') errors.push(`${at}: damageTypes › ${key} › ${stat} should be a number`);
        }
        if (stats?.resistance > 1 || stats?.resistance < -1) warnings.push(`${at}: damageTypes › ${key} › resistance ${stats.resistance} is outside −1…1 (0.25 = 25%)`);
      }
    }
    for (const v of Object.values(node)) if (v && typeof v === 'object') checkDamage(at, v);
  };
  for (const [kind, entries] of Object.entries(db)) {
    if (kind === 'config' || !entries || typeof entries !== 'object') continue;
    for (const e of Object.values(entries)) if (e && typeof e === 'object' && !e._crafted) checkDamage(where(e), e);
  }

  // ---- Stances ----
  const STANCE_RULES = ['noMove', 'failChance', 'flying', 'rangedDodge', 'magicAccuracy', 'bad', 'mounted'];
  for (const st of Object.values(db.stances ?? {})) {
    for (const k of Object.keys(st.rules ?? {})) if (!STANCE_RULES.includes(k)) warnings.push(`${where(st)}: unknown stance rule "${k}" (known: ${STANCE_RULES.join(', ')})`);
    if (st.rules?.failChance !== undefined && !(st.rules.failChance >= 0 && st.rules.failChance <= 1)) errors.push(`${where(st)}: failChance should be from 0 to 1`);
  }
  if (Object.keys(db.stances ?? {}).length && !db.stances.balanced) errors.push('stances: there must be a "balanced" stance (everyone\'s default)');
  const checkStances = (at, node) => {
    if (Array.isArray(node)) { node.forEach((x) => checkStances(at, x)); return; }
    if (!node || typeof node !== 'object') return;
    if (node.startingStance !== undefined) ref(`${at} › startingStance`, 'stances', node.startingStance);
    if (Array.isArray(node.stances)) for (const id of node.stances) ref(`${at} › stances`, 'stances', id);
    if (Array.isArray(node.requiresStance)) for (const id of node.requiresStance) ref(`${at} › requiresStance`, 'stances', id);
    if (Array.isArray(node.requiresEquipped)) for (const id of node.requiresEquipped) ref(`${at} › requiresEquipped`, 'tags', id);
    if (node.type === 'setStance') ref(`${at} › setStance`, 'stances', node.stance);
    for (const v of Object.values(node)) if (v && typeof v === 'object') checkStances(at, v);
  };
  for (const [kind, entries] of Object.entries(db)) {
    if (kind === 'config' || kind === 'stances' || !entries || typeof entries !== 'object') continue;
    for (const e of Object.values(entries)) if (e && typeof e === 'object' && !e._crafted) checkStances(where(e), e);
  }

  // ---- Skills ----
  const skillOfType = (at, id, type) => {
    const s = db.skills?.[id];
    if (!s) { errors.push(`${at}: points to skill "${id}", which doesn't exist`); return; }
    // A lock skill ("check": "lock", Lockpicking) works at gathering points too: a lock in an encounter (skills.js).
    if (type && (s.type ?? 'other') !== type && !(type === 'gathering' && s.check === 'lock')) errors.push(`${at}: "${id}" is a ${s.type ?? 'other'} skill, not ${type}`);
  };
  const lootCallOk = (at, call) => {
    if (!call || typeof call !== 'object') { errors.push(`${at}: should be { "table": … } or { "entries": [...] }`); return; }
    if (call.table) ref(at, 'lootTables', call.table);
    else if (!Array.isArray(call.entries)) errors.push(`${at}: needs a "table" (or "entries")`);
    else checkEntries(at, call.entries);
  };
  for (const s of Object.values(db.skills ?? {})) {
    const at = where(s);
    if (s.type !== undefined && !SKILL_TYPES[s.type]) errors.push(`${at}: unknown skill type "${s.type}" (use: ${Object.keys(SKILL_TYPES).join(', ')})`);
    if (s.tu !== undefined && !(typeof s.tu === 'number' && s.tu >= 0)) errors.push(`${at}: "tu" should be a number, 0 or more`);
    if (s.maxLevel) warnings.push(`${at}: "maxLevel" is no longer used (skills have no level cap)`);
    if ((s.type ?? 'other') === 'other') {
      if (!s.use?.effects?.length && !s.check) warnings.push(`${at}: an "other" skill needs "use": { "effects": [...] } (or a "check", e.g. "lock") to do anything`);
      for (const e of s.use?.effects ?? []) {
        if (PROC_EFFECTS[e?.type]) { if (e.type === 'addBuff' || e.type === 'removeBuff') ref(`${at} › use`, 'buffs', e.buff); }
        else if (effectTypes[e?.type]) for (const [kind, id] of effectTypes[e.type].refs?.(e) ?? []) ref(`${at} › use`, kind, id);
        else errors.push(`${at} › use: unknown effect "${e?.type}"`);
      }
    }
  }
  for (const kind of ['locations', 'encounters']) {
    for (const x of Object.values(db[kind] ?? {})) {
      if (x.maze) { for (const g of x.maze.guides ?? []) ref(`${where(x)} › maze`, 'items', g?.item); if (x.maze.skill && !db.skills?.[x.maze.skill]) errors.push(`${where(x)} › maze: unknown skill "${x.maze.skill}"`); }
      if (x.gathering === undefined) continue;
      // Explorable places gather through encounters ("<loc>_gather_…", a story encounter with "gathering"), not directly.
      if (kind === 'locations' && x.explorable !== false) errors.push(`${where(x)}: an explorable location can't have "gathering" itself: put it in a gathering encounter in its table (like forest_gather_forage), or mark the place "explorable": false`);
      if (!Array.isArray(x.gathering)) { errors.push(`${where(x)}: "gathering" should be a list`); continue; }
      x.gathering.forEach((g, i) => {
        const at = `${where(x)} › gathering ${i + 1}`;
        skillOfType(at, g?.skill, 'gathering');
        lootCallOk(at, g);
      });
      if (kind === 'encounters' && x.type !== 'story') warnings.push(`${where(x)}: only story encounters can be gathering points`);
    }
  }
  for (const kind of ['mobTypes', 'races', 'monsters']) {
    for (const x of Object.values(db[kind] ?? {})) {
      for (const [skill, call] of Object.entries(x.skillLoot ?? {})) {
        skillOfType(`${where(x)} › skillLoot`, skill, 'combatGathering');
        if (call === false) continue; // ruled out for this race or monster
        lootCallOk(`${where(x)} › skillLoot › ${skill}`, call);
      }
    }
  }
  for (const item of Object.values(db.items ?? {})) {
    for (const [key, block] of [['skillBonuses', item.skillBonuses], ['trainedSkillBonuses', item.trainedSkillBonuses]]) for (const [skill, n] of Object.entries(block ?? {})) {
      skillOfType(`${where(item)} › ${key}`, skill);
      if (typeof n !== 'number') errors.push(`${where(item)} › ${key}: "${skill}" should be a number`);
    }
    const p = item.pattern;
    if (p === undefined) continue;
    const at = `${where(item)} › pattern`;
    if (item.type !== 'pattern') warnings.push(`${where(item)}: has a "pattern" but its type isn't "pattern"`);
    skillOfType(at, p.skill, 'crafting');
    if (p.enchant) { if (!db.gearModifiers?.[p.enchant]) errors.push(`${at} › enchant: no gear modifier "${p.enchant}"`); } // an enchanting pattern
    else if (p.cut !== undefined) { // a gem-cut pattern: the stone is the component
      if (!GEM_CUTS.includes(p.cut)) errors.push(`${at} › cut: "${p.cut}" isn't a cut (${GEM_CUTS.join(', ')})`);
      if (![1, 2, 3].includes(Number(p.tier ?? 1))) errors.push(`${at} › tier: should be 1, 2 or 3`);
      if (!stonesFor(db, p).length) warnings.push(`${at}: no tier-${p.tier ?? 1} stone has a "${p.cut}" cut`);
    } else ref(`${at} › result`, 'items', p.result);
    if (!(p.components ?? []).length && p.cut === undefined) errors.push(`${at}: needs at least one component`);
    for (const c of [...(p.components ?? []), ...(p.optional ?? [])]) {
      ref(`${at} › components`, 'items', c?.item);
      if (c?.count !== undefined && !(Number.isInteger(c.count) && c.count >= 1)) errors.push(`${at}: component counts should be whole numbers, 1 or more`);
    }
    for (const o of p.optional ?? []) {
      for (const k of ['success', 'masterwork', 'loss', 'extra']) if (o?.[k] !== undefined && !(typeof o[k] === 'number' && Math.abs(o[k]) <= 1)) errors.push(`${at} › optional "${o.item}": "${k}" should be a number from −1 to 1 (0.1 = 10%)`);
      if (!o?.name && !o?.bonuses && !o?.charges && !o?.modifier && !o?.sockets && !o?.useCost && !o?.potency && !o?.buffDuration && !o?.extraCount && !o?.breakResist && !o?.taintResist && !o?.randomModifier && !['success', 'masterwork', 'loss', 'extra'].some((k) => o?.[k])) warnings.push(`${at} › optional "${o?.item}": it does nothing (give it bonuses, charges, a modifier, sockets, a lower AP cost or better odds)`);
      if (o?.sockets !== undefined && !(Number.isInteger(o.sockets) && o.sockets >= 1 && o.sockets <= 2)) errors.push(`${at} › optional "${o.item}": "sockets" should be 1 or 2`);
      if (o?.sockets && db.items?.[p.result] && db.items[p.result].type !== 'gear') warnings.push(`${at}: optional "${o.item}" adds sockets, but the result isn't gear`);
      if (o?.useCost !== undefined && !(Number.isInteger(o.useCost) && o.useCost < 0)) errors.push(`${at} › optional "${o.item}": "useCost" should be a negative whole number (AP saved)`);
      for (const [k, lo, hi, what] of [['buffDuration', 0, 2, '0.5 = buffs last 50% longer'], ['breakResist', 0, 1, '0.5 = half as likely to break']])
        if (o?.[k] !== undefined && !(typeof o[k] === 'number' && o[k] > lo && o[k] <= hi)) errors.push(`${at} › optional "${o.item}": "${k}" should be a number above ${lo}, up to ${hi} (${what})`);
      for (const k of ['extraCount', 'taintResist']) if (o?.[k] !== undefined && !(Number.isInteger(o[k]) && o[k] >= 1 && o[k] <= 3)) errors.push(`${at} › optional "${o.item}": "${k}" should be a whole number from 1 to 3`);
      if (o?.randomModifier !== undefined && o.randomModifier !== true) errors.push(`${at} › optional "${o.item}": "randomModifier" should be true`);
      const res = db.items?.[p.result];
      if (res && (o?.breakResist || o?.taintResist || o?.randomModifier) && res.type !== 'gear') warnings.push(`${at}: optional "${o.item}" is for gear, but the result isn't gear`);
      if (res && o?.buffDuration && !(res.use?.effects ?? []).some((e) => e?.type === 'addBuff') && !res.food) warnings.push(`${at}: optional "${o.item}" makes buffs last longer, but the result gives no buff`);
      if (o?.potency !== undefined && !(typeof o.potency === 'number' && o.potency > 0 && o.potency <= 1)) errors.push(`${at} › optional "${o.item}": "potency" should be a number from 0 to 1 (0.25 = 25% more healing)`);
      if (o?.potency && db.items?.[p.result] && !(db.items[p.result].use?.effects ?? []).some((e) => ['heal', 'restoreMp'].includes(e?.type))) warnings.push(`${at}: optional "${o.item}" adds potency, but the result doesn't heal or restore MP`);
      if (o?.useCost && db.items?.[p.result] && !db.items[p.result].use) warnings.push(`${at}: optional "${o.item}" lowers the AP cost, but the result has no use`);
      if (!o?.modifier) continue;
      ref(`${at} › optional › modifier`, 'gearModifiers', o.modifier);
      if (db.items?.[p.result] && db.items[p.result].type !== 'gear') warnings.push(`${at}: optional "${o.item}" gives a gear modifier, but the result isn't gear`);
      const mod = db.gearModifiers?.[o.modifier];
      if (mod?.slots?.length && db.items?.[p.result]?.slot && !mod.slots.includes(db.items[p.result].slot)) warnings.push(`${at}: modifier "${o.modifier}" is only for ${mod.slots.join(', ')} gear, but it's given here anyway`);
    }
    if (p.successChance !== undefined && !(p.successChance >= 0 && p.successChance <= 1)) errors.push(`${at}: "successChance" should be from 0 to 1`);
  }
  for (const cls of Object.values(db.classes ?? {})) {
    (cls.abilities ?? []).forEach((ab, i) => (ab.skills ?? []).forEach((s) => skillOfType(`${where(cls)} › ability ${i + 1} › skills`, s?.skill)));
  }

  // ---- Gear pieces: sockets, gems, repair ----
  const colorList = Object.keys(GEM_COLORS).join(', ');
  for (const item of Object.values(db.items ?? {})) {
    if (item._crafted) continue;
    const at = where(item);
    if (item.sockets !== undefined) {
      if (!Array.isArray(item.sockets)) errors.push(`${at}: "sockets" should be a list of colors (${colorList})`);
      else for (const c of item.sockets) if (!GEM_COLORS[c]) errors.push(`${at}: unknown socket color "${c}" (use: ${colorList})`);
      if (item.type !== 'gear') warnings.push(`${at}: has "sockets" but isn't gear`);
    }
    if (item.repairSkill !== undefined) skillOfType(`${at} › repairSkill`, item.repairSkill, 'crafting');
    if (item.breakChance !== undefined && !(item.breakChance >= 0 && item.breakChance <= 1)) errors.push(`${at}: "breakChance" should be from 0 to 1 (0.005 = 0.5%)`);
    if (item.type === 'gem' || item.gem) {
      const g = item.gem;
      if (!g) { errors.push(`${at}: a gem needs "gem": { "color": … }`); continue; }
      if (item.type !== 'gem') warnings.push(`${at}: has "gem" but its type isn't "gem"`);
      if (!GEM_COLORS[g.color]) errors.push(`${at}: unknown gem color "${g.color}" (use: ${colorList})`);
      if (g.cutsInto !== undefined) errors.push(`${at}: "cutsInto" is the old form: give an uncut stone "tier" and "cuts": { "brilliant": "<cut gem>", … }`);
      for (const [cut, gid] of Object.entries(g.cuts ?? {})) {
        if (!GEM_CUTS.includes(cut)) errors.push(`${at} › cuts: "${cut}" isn't a cut (${GEM_CUTS.join(', ')})`);
        ref(`${at} › cuts › ${cut}`, 'items', gid);
        if (db.items?.[gid] && !db.items[gid].gem) errors.push(`${at} › cuts › ${cut}: "${gid}" isn't a gem`);
        if (!Object.values(db.items).some((i) => i?.pattern?.cut === cut && Number(i.pattern.tier ?? 1) === Number(g.tier ?? 1))) warnings.push(`${at}: no pattern teaches the tier-${g.tier ?? 1} ${cut} cut`);
      }
      for (const k of ['weaponDamage', 'procChance', 'taintReduction']) if (g[k] !== undefined && typeof g[k] !== 'number') errors.push(`${at}: gem "${k}" should be a number`);
    }
  }

  // ---- Races (see content.js linkRaces) ----
  for (const r of Object.values(db.races ?? {})) {
    const at = where(r);
    if (!r.name) warnings.push(`${at}: has no "name"`);
    if (r.mobType) ref(`${at} › mobType`, 'mobTypes', r.mobType);
    else warnings.push(`${at}: has no "mobType"`);
    for (const [k, v] of Object.entries(r.attributes ?? {})) {
      if (!ATTRIBUTES[k]) errors.push(`${at}: unknown attribute "${k}"`);
      else if (typeof v !== 'number') errors.push(`${at}: attribute "${k}" should be a number`);
      // A race's attributes are its members' base values (20 = average), not +/- modifiers.
      else if (v < 2) warnings.push(`${at}: attribute "${k}" is ${v}. Race attributes are base values (20 is average), not modifiers`);
    }
    if (r.unlock != null) {
      if (!r.unlock.faction || !db.factions?.[r.unlock.faction]) errors.push(`${at} › unlock: unknown faction "${r.unlock.faction}"`);
      if (r.unlock.rank != null && typeof r.unlock.rank !== 'number' && RANK_VALUES[r.unlock.rank] == null) errors.push(`${at} › unlock: unknown rank "${r.unlock.rank}"`);
      if (r.playable) warnings.push(`${at}: playable already, so "unlock" does nothing`);
    }
    checkCards(`${at} › deck`, r.deck);
  }
  for (const kind of ['monsters', 'npcs', 'companions']) {
    for (const e of Object.values(db[kind] ?? {})) {
      if (e.race) ref(`${where(e)} › race`, 'races', e.race);
      else if (Object.keys(db.races ?? {}).length) warnings.push(`${where(e)}: has no "race"`);
    }
  }
  for (const r of Object.values(db.races ?? {})) if (r.genderless !== undefined && typeof r.genderless !== 'boolean') errors.push(`${where(r)}: "genderless" should be true or false`);
  // Food flavors (foods.js): on food items, eatFood meals and races' food leanings.
  const badFlavors = (list) => (Array.isArray(list) ? list : [list]).filter((f) => !FLAVORS[f]);
  for (const i of Object.values(db.items ?? {})) if (i.flavors) { const bad = badFlavors(i.flavors); if (bad.length) errors.push(`${where(i)}: unknown flavor(s) ${bad.join(', ')} (use: ${Object.keys(FLAVORS).join(', ')})`); }
  for (const r of Object.values(db.races ?? {})) for (const k of ['likes', 'dislikes']) { const bad = badFlavors(r.foodLeanings?.[k] ?? []); if (bad.length) errors.push(`${where(r)}: foodLeanings.${k} has unknown flavor(s) ${bad.join(', ')}`); }
  for (const kind of ['encounters', 'objects', 'npcs', 'quests', 'items']) for (const x of Object.values(db[kind] ?? {})) {
    const walk = (n) => { if (Array.isArray(n)) { n.forEach(walk); return; } if (!n || typeof n !== 'object') return;
      if (n.type === 'eatFood') { if (!n.food) errors.push(`${where(x)}: an eatFood effect needs a "food" id`); const bad = badFlavors(n.flavors ?? []); if (bad.length) errors.push(`${where(x)}: eatFood ${n.food} has unknown flavor(s) ${bad.join(', ')}`); if (!db.items?.[n.food] && !n.name) warnings.push(`${where(x)}: eatFood ${n.food} needs a "name"`); }
      for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v); };
    walk(x);
  }
  if (Object.keys(db.races ?? {}).length && !Object.values(db.races).some((r) => r.playable)) warnings.push('races: none is "playable", so new characters skip choosing a race');

  // ---- Party: companions, pets, body types, taverns (see party.js) ----
  const isRankOrNumber = (v) => typeof v === 'number' || isRank(v);
  for (const c of Object.values(db.companions ?? {})) {
    const at = where(c);
    if (!c.name) warnings.push(`${at}: has no "name"`);
    if (c.level !== undefined && !(Number.isInteger(c.level) && c.level >= 0)) errors.push(`${at}: "level" should be a whole number, 0 or more`);
    for (const k of Object.keys(c.attributes ?? {})) if (!ATTRIBUTES[k]) errors.push(`${at}: unknown attribute "${k}"`);
    if (c.primaryAttributes !== undefined) {
      if (!Array.isArray(c.primaryAttributes)) errors.push(`${at}: "primaryAttributes" should be a list of attributes`);
      else {
        for (const k of c.primaryAttributes) if (!ATTRIBUTES[k]) errors.push(`${at} › primaryAttributes: unknown attribute "${k}"`);
        if (c.primaryAttributes.length !== 3) warnings.push(`${at}: companions should have three "primaryAttributes" (this has ${c.primaryAttributes.length})`);
      }
    } else warnings.push(`${at}: no "primaryAttributes": its three highest attributes are used`);
    if (c.home) ref(`${at} › home`, 'locations', c.home);
    for (const [cls, n] of Object.entries(c.classes ?? {})) { ref(`${at} › classes`, 'classes', cls); if (!(Number.isInteger(n) && n >= 0)) errors.push(`${at} › classes: "${cls}" level should be a whole number`); }
    for (const [sk, n] of Object.entries(c.skills ?? {})) { ref(`${at} › skills`, 'skills', sk); if (!(Number.isInteger(n) && n >= 0)) errors.push(`${at} › skills: "${sk}" level should be a whole number`); }
    for (const id of c.equipment ?? []) {
      ref(`${at} › equipment`, 'items', id);
      if (db.items?.[id] && db.items[id].type !== 'gear') errors.push(`${at} › equipment: "${id}" isn't gear`);
    }
    if (c.faction) ref(`${at} › faction`, 'factions', c.faction);
    if (c.freeAt !== undefined && !isRankOrNumber(c.freeAt)) errors.push(`${at}: "freeAt" should be a number or a rank (friendly, honored, close_ally, champion…)`);
    if (c.freeAt !== undefined && !c.faction) warnings.push(`${at}: "freeAt" does nothing without a "faction"`);
    const h = c.hire;
    if (h !== undefined) {
      if (!h || typeof h !== 'object') errors.push(`${at}: "hire" should be an object`);
      else {
        if (h.price !== undefined && !(typeof h.price === 'number' && h.price >= 0)) errors.push(`${at} › hire: "price" should be a number, 0 or more`);
        if (h.days !== undefined && !(typeof h.days === 'number' && h.days > 0)) errors.push(`${at} › hire: "days" should be more than 0`);
        if (h.currency) ref(`${at} › hire`, 'items', h.currency);
      }
    }
  }
  for (const b of Object.values(db.bodyTypes ?? {})) {
    if (!Array.isArray(b.slots)) { errors.push(`${where(b)}: "slots" should be a list of slot types`); continue; }
    for (const spec of b.slots) {
      const type = typeof spec === 'string' ? spec : spec?.type;
      if (!type) errors.push(`${where(b)}: each slot needs a type`);
      else if (!SLOT_TYPES[type]) warnings.push(`${where(b)}: slot "${type}" isn't a standard slot`);
    }
  }
  for (const pet of Object.values(db.pets ?? {})) {
    const at = where(pet);
    if (!pet.monster) errors.push(`${at}: a pet needs a "monster" (its stats, attack and cards)`);
    else ref(`${at} › monster`, 'monsters', pet.monster);
    if (pet.bodyType) ref(`${at} › bodyType`, 'bodyTypes', pet.bodyType);
    else warnings.push(`${at}: has no "bodyType", so it can't wear any gear`);
    if (pet.level !== undefined && !(Number.isInteger(pet.level) && pet.level >= 0)) errors.push(`${at}: "level" should be a whole number, 0 or more`);
    if (pet.mount !== undefined) {
      if (!(Number(pet.mount?.capacity) >= 1)) errors.push(`${at} › mount: "capacity" should be 1 or more (how many it carries)`);
      for (const k of Object.keys(pet.mount?.bonuses?.attributes ?? {})) if (!ATTRIBUTES[k]) errors.push(`${at} › mount bonuses: unknown attribute "${k}"`);
    }
  }
  for (const loc of Object.values(db.locations ?? {})) { // loot for every monster killed there (loot.js)
    if (loc.extraLoot !== undefined && !Array.isArray(loc.extraLoot)) errors.push(`${where(loc)}: "extraLoot" should be a list of loot calls`);
    (Array.isArray(loc.extraLoot) ? loc.extraLoot : []).forEach((c, i) => checkCall(`${where(loc)} › extraLoot ${i + 1}`, c));
  }
  for (const loc of Object.values(db.locations ?? {})) {
    if (loc.tavern === undefined) continue;
    const at = `${where(loc)} › tavern`;
    if (!loc.tavern || typeof loc.tavern !== 'object') { errors.push(`${at}: should be { "companions": [...] }`); continue; }
    if (!(loc.tavern.companions ?? []).length) warnings.push(`${at}: has no companions to hire`);
    for (const id of loc.tavern.companions ?? []) ref(at, 'companions', id);
  }
  if (Object.keys(db.companions ?? {}).length && !db.buffs?.disorganized) warnings.push('buffs: there is no "disorganized" buff, so Leadership has no effect');
  if (Object.values(db.pets ?? {}).some((p) => p.mount) && !db.stances?.mounted) warnings.push('stances: there is no "mounted" stance, so riders fight on foot');
  for (const item of Object.values(db.items ?? {})) {
    // Items used at one particular place belong on a button there (an object, NPC choice or encounter), not in the inventory.
    if (JSON.stringify(item.use?.conditions ?? []).includes('"atLocation"')) warnings.push(`${where(item)}: used only at one location; give that location (or an encounter or NPC there) a button that uses it instead, so players needn't remember it's in their inventory`);
    if ((item.use?.effects ?? []).some((e) => e?.type === 'revive') && item.use.when !== 'outside') warnings.push(`${where(item)}: revive works outside battle only; set use "when" to "outside"`);
  }

  // ---- Classes ----
  const attrOk = (k) => Boolean(ATTRIBUTES[k]);
  for (const cls of Object.values(db.classes ?? {})) {
    const at = where(cls);
    if (cls.maxLevel !== undefined && !(Number.isInteger(cls.maxLevel) && cls.maxLevel >= 0)) errors.push(`${at}: "maxLevel" should be a whole number (0 = unlimited)`);
    (cls.attributePoints ?? []).forEach((g, i) => {
      const gat = `${at} › attribute grant ${i + 1}`;
      const modes = [g?.attribute, g?.from?.length, g?.random].filter(Boolean).length;
      if (modes !== 1) errors.push(`${gat}: needs exactly one of "attribute", "from" or "random"`);
      if (g?.attribute && !attrOk(g.attribute)) errors.push(`${gat}: unknown attribute "${g.attribute}"`);
      for (const k of g?.from ?? []) if (!attrOk(k)) errors.push(`${gat}: unknown attribute "${k}"`);
      if (g?.points !== undefined && !(Number.isInteger(g.points) && g.points >= 0)) errors.push(`${gat}: "points" should be a whole number`);
    });
    (cls.abilities ?? []).forEach((a, i) => {
      const aat = `${at} › ability ${i + 1}${a?.name ? ` (${a.name})` : ''}`;
      if (!a?.name) warnings.push(`${aat}: has no "name"`);
      if (a?.level !== undefined && !(Number.isInteger(a.level) && a.level >= 1)) errors.push(`${aat}: "level" should be 1 or more`);
      if (a?.every !== undefined && !(Number.isInteger(a.every) && a.every >= 0)) errors.push(`${aat}: "every" should be a whole number`);
      if (cls.maxLevel && a?.level > cls.maxLevel) warnings.push(`${aat}: comes at level ${a.level}, above the class's max level ${cls.maxLevel}`);
      for (const k of Object.keys(a?.bonuses?.attributes ?? {})) if (!attrOk(k)) errors.push(`${aat}: unknown attribute "${k}"`);
      for (const b of a?.buffs ?? []) ref(aat, 'buffs', typeof b === 'string' ? b : b?.id);
      if (a?.conditions?.some((c) => c?.type === 'locationTag')) warnings.push(`${aat}: location conditions don't apply to stat boosts; use a proc with conditions instead`);
    });
  }
  for (const npc of Object.values(db.npcs ?? {})) for (const c of npc.trains ?? []) ref(`${where(npc)} › trains`, 'classes', c);
  for (const npc of Object.values(db.npcs ?? {})) if (npc.trainsConditions !== undefined && !npc.trains?.length) warnings.push(`${where(npc)}: has "trainsConditions" but trains no classes`);

  // ---- Currency & shops ----
  for (const item of Object.values(db.items ?? {})) {
    if (item.value !== undefined && !(typeof item.value === 'number' && item.value >= 0)) errors.push(`${where(item)}: "value" should be a number, 0 or more`);
  }
  const main = db.config.currency ?? 'gold';
  if (db.config.currency && !db.items?.[main]) errors.push(`game.json: "currency" points to item "${main}", which doesn't exist`);
  for (const npc of Object.values(db.npcs ?? {})) {
    if (npc.hostileEncounter !== undefined) {
      ref(`${where(npc)} › hostileEncounter`, 'encounters', npc.hostileEncounter);
      const t = db.encounters?.[npc.hostileEncounter]?.type;
      if (t && t !== 'battle') errors.push(`${where(npc)} › hostileEncounter: "${npc.hostileEncounter}" is a ${t} encounter; it should be a battle`);
    }
    if (npc.teachesSkills !== undefined) {
      const t = npc.teachesSkills;
      const tat = `${where(npc)} › teachesSkills`;
      if (!Array.isArray(t?.skills) || !t.skills.length) errors.push(`${tat}: needs a list of "skills"`);
      for (const id of Array.isArray(t?.skills) ? t.skills : []) ref(tat, 'skills', id);
      for (const k of ['goldPerLevel']) if (t?.[k] !== undefined && !(typeof t[k] === 'number' && t[k] >= 0)) errors.push(`${tat}: "${k}" should be a number`);
    }
    const shop = npc.shop;
    if (shop === undefined) continue;
    const at = `${where(npc)} › shop`;
    const cur = shop.currency ?? main;
    if (!db.items?.[cur]) errors.push(`${at}: currency "${cur}" doesn't exist${shop.currency ? '' : ' (add a Gold item, or set "currency")'}`);
    else if (db.items[cur].type !== 'currency') warnings.push(`${at}: currency "${cur}" is not an item of type "currency"`);
    if (shop.buys !== undefined && typeof shop.buys !== 'boolean') errors.push(`${at}: "buys" should be true or false`);
    if (shop.sellRate !== undefined && !(typeof shop.sellRate === 'number' && shop.sellRate >= 0)) errors.push(`${at}: "sellRate" should be a number, 0 or more`);
    if (shop.rotating !== undefined) {
      if (!shop.rotating?.table) errors.push(`${at} › rotating: needs a loot "table"`);
      else ref(`${at} › rotating`, 'lootTables', shop.rotating.table);
      if (shop.rotating?.rolls !== undefined && !(Number.isInteger(shop.rotating.rolls) && shop.rotating.rolls >= 0)) errors.push(`${at} › rotating: "rolls" should be a whole number`);
    }
    (shop.items ?? []).forEach((e, i) => {
      const eat = `${at} › item ${i + 1}`;
      ref(eat, 'items', e?.item);
      const item = db.items?.[e?.item];
      if (e?.price !== undefined && !(typeof e.price === 'number' && e.price >= 0)) errors.push(`${eat}: "price" should be a number, 0 or more`);
      if (item && e.price === undefined && !(Number(item.value) > 0)) warnings.push(`${eat}: "${e.item}" has no price or value, so it's free`);
      if (e?.stock !== undefined && !(Number.isInteger(e.stock) && e.stock >= 0)) errors.push(`${eat}: "stock" should be a whole number`);
    });
  }

  // ---- Factions & reputation ----
  for (const f of Object.values(db.factions ?? {})) {
    if (f.zone !== undefined) ref(`${where(f)} › zone`, 'zones', f.zone);
    const v = f.startingReputation;
    if (v !== undefined && !(typeof v === 'number' && v >= REP_MIN && v <= REP_MAX)) errors.push(`${where(f)}: startingReputation should be a number from ${REP_MIN} to ${REP_MAX}`);
    if (f.peacefulAt !== undefined && !['neutral', 'friendly', 'honored', 'close_ally', 'champion'].includes(f.peacefulAt)) errors.push(`${where(f)}: "peacefulAt" should be neutral, friendly, honored, close_ally or champion`);
    if (f.stats !== undefined && !Array.isArray(f.stats)) errors.push(`${where(f)}: "stats" should be a list`);
    const seen = new Set();
    for (const st of Array.isArray(f.stats) ? f.stats : []) {
      const at = `${where(f)} › stat ${st?.id ?? '?'}`;
      if (!st?.id) { errors.push(`${where(f)}: a stat is missing its "id"`); continue; }
      if (seen.has(st.id)) errors.push(`${at}: the id is used twice`); seen.add(st.id);
      if (!(Number(st.max ?? 100) > Number(st.min ?? 0))) errors.push(`${at}: "max" should be more than "min"`);
      if (st.decay && !['day', 'hour'].includes(st.decay.per)) errors.push(`${at}: decay "per" should be "day" or "hour"`);
      if (st.limit?.effects !== undefined) checkList(st.limit.effects, `${at} › limit`, effectTypes, 'effect');
    }
  }
  // factionStat effects/conditions must name a stat the faction has
  {
    const visit = (v, at) => {
      if (Array.isArray(v)) { v.forEach((x) => visit(x, at)); return; }
      if (!v || typeof v !== 'object') return;
      if (v.type === 'factionStat' && v.faction && db.factions?.[v.faction] && !(db.factions[v.faction].stats ?? []).some((s) => s.id === v.stat)) {
        errors.push(`${at}: ${db.factions[v.faction].name ?? v.faction} has no stat "${v.stat}"`);
      }
      for (const x of Object.values(v)) visit(x, at);
    };
    for (const [kind, entries] of Object.entries(db)) if (kind !== 'config') for (const e of Object.values(entries ?? {})) visit(e, where(e));
  }
  // Encounters a stranger encounter leads into (choice "next", a challenge's "next"…) still have that stranger to recruit.
  const strangerChain = new Set();
  {
    const nexts = (enc) => { const out = []; const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.next === 'string') out.push(v.next); Object.values(v).forEach(walk); } }; walk(enc); return out; };
    const queue = Object.values(db.encounters ?? {}).filter((e) => e.stranger).map((e) => e.id);
    while (queue.length) { const id = queue.shift(); for (const n of nexts(db.encounters?.[id])) if (db.encounters?.[n] && !strangerChain.has(n)) { strangerChain.add(n); queue.push(n); } }
  }
  for (const enc of Object.values(db.encounters ?? {})) {
    if (enc.blocking !== undefined && enc.blocking !== '' && ![true, false, 'true', 'false'].includes(enc.blocking)) errors.push(`${where(enc)}: "blocking" should be true or false (or left out: blocking unless a choice is a plain way out)`);
    if (enc.provoked !== undefined && typeof enc.provoked !== 'boolean') errors.push(`${where(enc)}: "provoked" should be true or false`);
    if (!enc.stranger && !strangerChain.has(enc.id) && JSON.stringify(enc).includes('"type":"recruitStranger"')) warnings.push(`${where(enc)}: uses recruitStranger but has no "stranger": true, so there's nobody to recruit`);
    for (const r of (enc.stranger && typeof enc.stranger === 'object' ? enc.stranger.races ?? [] : [])) ref(`${where(enc)} › stranger › races`, 'races', r);
  }
  for (const kind of ['monsters', 'npcs']) {
    for (const c of Object.values(db[kind] ?? {})) {
      if (c.faction !== undefined) ref(`${where(c)} › faction`, 'factions', c.faction);
      if (c.reputation !== undefined && !Array.isArray(c.reputation)) errors.push(`${where(c)}: "reputation" should be a list of { faction, amount }`);
      else (c.reputation ?? []).forEach((r, i) => {
        ref(`${where(c)} › reputation ${i + 1}`, 'factions', r?.faction);
        if (!Number(r?.amount)) errors.push(`${where(c)} › reputation ${i + 1}: needs a non-zero "amount"`);
        if (r?.zones !== undefined && !Array.isArray(r.zones)) errors.push(`${where(c)} › reputation ${i + 1}: "zones" should be a list of zone ids`);
        for (const z of Array.isArray(r?.zones) ? r.zones : []) ref(`${where(c)} › reputation ${i + 1} › zones`, 'zones', z);
      });
    }
  }

  // ---- Gear modifiers ----
  for (const m of Object.values(db.gearModifiers ?? {})) {
    const at = where(m);
    if (!m.name) errors.push(`${at}: needs a "name" (e.g. "Flaming", or "of the Wolf" for a suffix)`);
    if (m.position !== undefined && !['prefix', 'suffix'].includes(m.position)) errors.push(`${at}: "position" should be prefix or suffix`);
    if (m.weight !== undefined && !(typeof m.weight === 'number' && m.weight >= 0)) errors.push(`${at}: "weight" should be a number, 0 or more`);
    if (m.value !== undefined && typeof m.value !== 'number') errors.push(`${at}: "value" should be a number`);
    if (m.slots !== undefined && !Array.isArray(m.slots)) errors.push(`${at}: "slots" should be a list of slot types`);
    for (const s of Array.isArray(m.slots) ? m.slots : []) if (!SLOT_TYPES[s]) errors.push(`${at}: slot type "${s}" doesn't exist (${Object.keys(SLOT_TYPES).join(', ')})`);
    for (const b of m.buffs ?? []) ref(`${at} › buffs`, 'buffs', typeof b === 'string' ? b : b?.id);
    for (const [mat, w] of Object.entries(m.materials ?? {})) {
      if (!MATERIALS[mat]) errors.push(`${at}: material "${mat}" doesn't exist (${Object.keys(MATERIALS).join(', ')})`);
      if (!(typeof w === 'number' && w >= 0)) errors.push(`${at}: material weights should be numbers, 0 or more`);
    }
    if (!m.bonuses && !m.procs?.length && !m.buffs?.length && !m.skillBonuses && !m.trainedSkillBonuses) warnings.push(`${at}: has no bonuses, procs, buffs or skill bonuses, so it does nothing`);
    for (const k of Object.keys({ ...(m.skillBonuses ?? {}), ...(m.trainedSkillBonuses ?? {}) })) if (!db.skills?.[k]) errors.push(`${at}: skill bonus for unknown skill "${k}"`);
    if (m.position === 'suffix' && m.name && !/^of\b/i.test(m.name)) warnings.push(`${at}: suffix names usually start with "of" ("of the Wolf")`);
  }

  // ---- Quests ----
  for (const q of Object.values(db.quests ?? {})) {
    if (q.category !== undefined && (typeof q.category !== 'string' || !q.category.trim())) errors.push(`${where(q)}: "category" should be a name (its quest log section)`);
    else if (q.category === undefined) warnings.push(`${where(q)}: no "category": it shows under "Other" in the quest log`);
    if (!q.zone) errors.push(`${where(q)}: no "zone" (its quest log section: the zone the work happens in)`);
    else if (!db.zones?.[q.zone]) errors.push(`${where(q)}: unknown zone "${q.zone}"`);
    if (q.faction !== undefined && !db.factions?.[q.faction]) errors.push(`${where(q)}: unknown faction "${q.faction}"`);
    if (q.faction !== undefined && !['daily', 'weekly'].includes(q.repeatable)) warnings.push(`${where(q)}: "faction" only groups daily and weekly quests in the quest log`);
  }
  for (const npc of Object.values(db.npcs ?? {})) {
    for (const key of ['offersQuests', 'completesQuests']) {
      if (npc[key] !== undefined && !Array.isArray(npc[key])) errors.push(`${where(npc)}: "${key}" should be a list of quest ids`);
      else for (const q of npc[key] ?? []) ref(`${where(npc)} › ${key}`, 'quests', q);
    }
    if (npc.dailyQuests !== undefined) {
      const pool = npc.dailyQuests?.quests ?? [];
      if (!Array.isArray(pool) || !pool.length) errors.push(`${where(npc)}: "dailyQuests" needs a list of "quests"`);
      else for (const q of pool) ref(`${where(npc)} › dailyQuests`, 'quests', q);
    }
  }
  for (const quest of Object.values(db.quests ?? {})) {
    const at = where(quest);
    if (!Array.isArray(quest.goals)) errors.push(`${at}: "goals" should be a list (it can be empty: the quest is ready as soon as it's accepted, e.g. a promotion)`);
    (Array.isArray(quest.goals) ? quest.goals : []).forEach((g, i) => {
      const gat = `${at} › goal ${i + 1}`;
      const def = GOAL_TYPES[g?.type];
      if (!def) { errors.push(`${gat}: unknown goal type "${g?.type}" (use: ${Object.keys(GOAL_TYPES).join(', ')})`); return; }
      if (g.type === 'kill' && Boolean(g.monster) === Boolean(g.mobType || g.race || g.faction)) { errors.push(`${gat}: a kill goal needs either "monster", or "mobType", "race" and/or "faction"`); return; }
      if (g.type === 'kill' && g.faction) ref(gat, 'factions', g.faction);
      if (g.type === 'escort' && (!g.npc || !g.to)) { errors.push(`${gat}: an escort goal needs "npc" and "to"`); return; }
      if (g.type === 'deliver' && (!g.item || !g.location)) { errors.push(`${gat}: a deliver goal needs "item" and "location"`); return; }
      if (g.type === 'deliver') { const L = db.locations?.[g.location]; if (L && L.explorable !== false && (L.encounters ?? []).length) warnings.push(`${gat}: delivers to an explorable location; deliver at a non-explorable location instead, or to an encounter there (a "progress" goal and an encounter whose choice takes the item and runs { "type": "questProgress", "quest", "goal" })`); }
      if ((g.type === 'gather' || g.type === 'use') && !g.item) { errors.push(`${gat}: needs an "item"`); return; }
      if (g.type === 'win') {
        const list = g.encounters ?? (g.encounter ? [g.encounter] : []);
        if (!list.length) { errors.push(`${gat}: a win goal needs an "encounter" (or "encounters")`); return; }
        for (const e of list) {
          const t = db.encounters?.[e]?.type;
          if (t && t !== 'battle' && t !== 'storyChallenge') errors.push(`${gat}: "${e}" is a ${t} encounter; win goals need a battle or a story challenge`);
        }
        if (g.distinct && Number(g.count ?? 1) > list.length) errors.push(`${gat}: asks for ${g.count} different encounters but lists ${list.length}`);
      }
      if (g.type === 'encounter' && !g.encounter) { errors.push(`${gat}: an encounter goal needs an "encounter"`); return; }
      if (g.type === 'factionStat' && !(db.factions?.[g.faction]?.stats ?? []).some((x) => x.id === g.stat)) errors.push(`${gat}: a factionStat goal needs a "faction" and one of its "stat"s`);
      if (g.type === 'classLevel' && g.class && !db.classes?.[g.class]) errors.push(`${gat}: unknown class "${g.class}"`);
      if (g.type === 'progress' && !dbText().includes(`"type":"questProgress","quest":"${quest.id}"`)) warnings.push(`${gat}: a progress goal only moves with a { "type": "questProgress", "quest": "${quest.id}" } effect, and nothing has one`);
      if (g.type === 'progress' && !g.text) warnings.push(`${gat}: give a progress goal a "text" (what the player is doing)`);
      if (g.count !== undefined && !(Number.isInteger(g.count) && g.count >= 1)) errors.push(`${gat}: "count" should be a whole number, 1 or more`);
      for (const [kind, id] of def.refs(g)) ref(gat, kind, id);
      if (g.type === 'use' && db.items?.[g.item] && !db.items[g.item].use) warnings.push(`${gat}: item "${g.item}" has no Use effect, so it can never be used`);
    });
    const givers = [...Object.values(db.npcs ?? {}).filter((n) => (n.offersQuests ?? []).includes(quest.id) || (n.dailyQuests?.quests ?? []).includes(quest.id)),
      ...Object.values(db.objects ?? {}).filter((o) => objectQuestPool(o).includes(quest.id))];
    // A quest can also start from a "startQuest" effect anywhere in the content.
    // …or from picking up an item with "startsQuest".
    const startedByEffect = dbText().includes(`"type":"startQuest","quest":"${quest.id}"`) || Object.values(db.items).some((i) => i.startsQuest === quest.id);
    if (!givers.length && !startedByEffect) warnings.push(`${at}: no NPC or room object offers this quest (add it to an NPC's "offersQuests", a room object's quests, or start it with a "startQuest" effect)`);
    else if (!quest.autoComplete && !turnInNpcs(db, quest.id).length) warnings.push(`${at}: no NPC can complete this quest (or give it "autoComplete": true)`);
    if (!(quest.rewards ?? []).length) warnings.push(`${at}: has no rewards`);
    for (const [npc, t] of Object.entries(quest.turnIns ?? {})) {
      ref(`${at} › turnIns`, 'npcs', npc);
      if (!Array.isArray(t?.rewards)) errors.push(`${at} › turnIns › ${npc}: needs a "rewards" list`);
    }
    if (quest.repeatable !== undefined && quest.repeatable !== true && quest.repeatable !== false && !['never', 'immediately', 'daily', 'weekly', 'flag'].includes(quest.repeatable))
      errors.push(`${at}: "repeatable" should be never, immediately, daily, weekly or flag`);
    if (quest.repeatable === true) warnings.push(`${at}: "repeatable": true is the old form; use "immediately" (the editor's dropdown shows it then)`);
    if (quest.repeatable === 'flag' && !quest.repeatFlag) errors.push(`${at}: "repeatable": "flag" needs a "repeatFlag"`);
    if (quest.stayInZone) ref(`${at} › stayInZone`, 'zones', quest.stayInZone);
    if (quest.timeLimit !== undefined) {
      const t = quest.timeLimit;
      if (!(Number(t?.amount) > 0)) errors.push(`${at}: timeLimit needs a positive "amount"`);
      if (t?.unit !== undefined && !TIME_UNITS[t.unit]) errors.push(`${at}: timeLimit "unit" should be ${Object.keys(TIME_UNITS).join(', ')}`);
    }
  }

  // "addCards" (hexes, curses): the card it adds must exist.
  {
    const walk = (v, at) => { if (Array.isArray(v)) v.forEach((x) => walk(x, at)); else if (v && typeof v === 'object') { if (v.type === 'addCards') { if (!v.card) errors.push(`${at}: "addCards" needs a "card"`); else ref(at, 'actions', v.card); } Object.values(v).forEach((x) => walk(x, at)); } };
    for (const kind of ['actions', 'monsters', 'npcs', 'items', 'companions']) for (const e of Object.values(db[kind] ?? {})) walk(e, where(e));
  }
  // ---- Behaviors (battle AI) ----
  for (const kind of ['monsters', 'npcs', 'companions']) for (const e of Object.values(db[kind] ?? {})) {
    if (e.behaviors === undefined) continue;
    if (!Array.isArray(e.behaviors)) { errors.push(`${where(e)}: "behaviors" should be a list`); continue; }
    e.behaviors.forEach((b, i) => {
      const at = `${where(e)} › behaviors[${i + 1}]`;
      const def = BEHAVIORS[b?.type];
      if (!def) { errors.push(`${at}: unknown behavior "${b?.type}" (known: ${Object.keys(BEHAVIORS).join(', ')})`); return; }
      if (b.chance != null && !(Number(b.chance) > 0 && Number(b.chance) <= 100)) errors.push(`${at}: "chance" is a percentage, 1–100`);
      if (b.target != null && !TARGET_RULES[b.target]) errors.push(`${at}: unknown target rule "${b.target}"`);
      if (b.stance) ref(at, 'stances', b.stance);
      if (b.type === 'useCard') { if (!b.card) warnings.push(`${at}: "useCard" has no "card" chosen, so it never does anything`); else ref(at, 'actions', b.card); }
      if (b.tag && !ACTION_TAGS[b.tag] && !Object.values(db.actions ?? {}).some((x) => (x.tags ?? []).includes(b.tag))) warnings.push(`${at}: no card has the tag "${b.tag}"`);
      if (def.group === 'auto') warnings.push(`${at}: "${b.type}" only does anything for the player's characters (auto-battle)`);
    });
  }

  // ---- Zone law and shop extras ----
  for (const z of Object.values(db.zones ?? {})) for (const r of z.killReputation ?? []) {
    ref(`${where(z)} › killReputation`, 'factions', r.faction);
    for (const f of [...(r.factions ?? []), ...(r.exceptFactions ?? [])]) ref(`${where(z)} › killReputation`, 'factions', f);
  }
  for (const n of Object.values(db.npcs ?? {})) {
    for (const f of n.shop?.priceFactions ?? []) ref(`${where(n)} › shop › priceFactions`, 'factions', f);
    if (n.shop?.licensedSellRate?.item) ref(`${where(n)} › shop › licensedSellRate`, 'items', n.shop.licensedSellRate.item);
    for (const c of n.choices ?? []) { // things to say or do while talking to them (like a room object's choices)
      if (!c.label) errors.push(`${where(n)}: a choice is missing its "label"`);
      if (c.next) ref(where(n), 'encounters', c.next);
    }
  }

  // ---- Room objects ----
  const placedObjects = new Set([...Object.values(db.locations ?? {}), ...Object.values(db.encounters ?? {})].flatMap((l) => (Array.isArray(l.objects) ? l.objects : [])));
  for (const z of Object.values(db.zones ?? {})) for (const st of z.states ?? []) for (const ids of Object.values(st.objects ?? {})) for (const id of ids ?? []) placedObjects.add(id); // zone states place objects
  for (const ev of Object.values(db.events ?? {})) for (const pl of Object.values(ev.places ?? {})) for (const id of pl?.objects ?? []) placedObjects.add(id); // world events place objects
  for (const o of Object.values(db.objects ?? {})) {
    const at = where(o);
    if (!placedObjects.has(o.id)) warnings.push(`${at}: no location or encounter lists it under "objects", so it never appears`);
    for (const c of o.choices ?? []) {
      if (!c.label) errors.push(`${at}: a choice is missing its "label"`);
      if (c.next) ref(at, 'encounters', c.next);
    }
    for (const q of o.offersQuests ?? []) ref(`${at} › offersQuests`, 'quests', q);
    if (o.dailyQuests !== undefined) {
      const pool = o.dailyQuests?.quests ?? [];
      if (!Array.isArray(pool) || !pool.length) errors.push(`${at}: "dailyQuests" needs a list of "quests"`);
      for (const q of Array.isArray(pool) ? pool : []) {
        ref(`${at} › dailyQuests`, 'quests', q);
        if (db.quests?.[q] && !['daily', 'immediately'].includes(db.quests[q].repeatable)) warnings.push(`${at} › dailyQuests: "${q}" isn't repeatable daily, so once done it never comes back`);
      }
      const c = o.dailyQuests?.count ?? 1;
      const [lo, hi] = Array.isArray(c) ? c.map(Number) : [Number(c), Number(c)];
      if (Array.isArray(c) && c.length !== 2) errors.push(`${at}: dailyQuests "count" as a range should be [min, max]`);
      else if (!(Number.isInteger(lo) && Number.isInteger(hi) && lo >= 1 && hi >= lo)) errors.push(`${at}: dailyQuests "count" should be a whole number, 1 or more (or [min, max])`);
      else if (Array.isArray(pool) && hi > pool.length) warnings.push(`${at}: dailyQuests offers up to ${hi} a day but has only ${pool.length} in its pool`);
    }
    if (!o.text && !o.description) warnings.push(`${at}: has no "text" or "description" to show when interacting`);
  }

  // ---- Design rule: no party-level gating (quest chains gate content instead) ----
  JSON.stringify(Object.values(db.encounters ?? {}).concat(Object.values(db.locations ?? {}), Object.values(db.quests ?? {}), Object.values(db.objects ?? {})), (k, v) => {
    if (v && typeof v === 'object' && v.type === 'partyLevel') warnings.push(`a "partyLevel" condition gates content (design rule: gate with quest chains instead): ${JSON.stringify(v)}`);
    return v;
  });

  // ---- Levels (errands) ----
  for (const z of Object.values(db.zones ?? {})) if (z.level !== undefined && !(typeof z.level === 'number' && z.level >= 0)) errors.push(`${where(z)}: "level" should be a number, 0 or more`);
  for (const l of Object.values(db.locations ?? {})) if (l.level !== undefined && !(typeof l.level === 'number' && l.level >= 0)) errors.push(`${where(l)}: "level" should be a number, 0 or more`);

  // ---- Buffs ----
  for (const b of Object.values(db.buffs ?? {})) {
    const at = where(b);
    if (!BUFF_KINDS[b.kind]) errors.push(`${at}: "kind" should be one of ${Object.keys(BUFF_KINDS).join(', ')}`);
    if (b.stackLimit !== undefined && !(Number.isInteger(b.stackLimit) && b.stackLimit >= 0)) errors.push(`${at}: "stackLimit" should be a whole number (0 = unlimited)`);
    for (const [k, n] of Object.entries(b.skillBonuses ?? {})) {
      if (!db.skills?.[k]) errors.push(`${at}: skill bonus for unknown skill "${k}"`);
      else if (typeof n !== 'number') errors.push(`${at}: skillBonuses: "${k}" should be a number`);
    }
    const d = b.duration;
    if (!d || !DURATION_TYPES[d.type]) errors.push(`${at}: "duration" needs a "type": ${Object.keys(DURATION_TYPES).join(', ')}`);
    else if (d.type !== 'ongoing' && !(typeof d.amount === 'number' && d.amount > 0)) errors.push(`${at}: duration "amount" should be more than 0`);
    if (b.onExpire !== undefined && !['stack', 'all'].includes(b.onExpire)) errors.push(`${at}: "onExpire" should be "stack" or "all"`);
    if (b.debuffType !== undefined && !['physical', 'magic'].includes(b.debuffType)) errors.push(`${at}: "debuffType" should be "physical" or "magic"`);
    for (const key of Object.keys(b.bonuses?.attributes ?? {})) if (!ATTRIBUTES[key]) errors.push(`${at}: bonuses has unknown attribute "${key}"`);
  }
  for (const x of Object.values(db.items ?? {})) {
    if (x.partyBuffs === undefined) continue;
    if (!Array.isArray(x.partyBuffs)) { errors.push(`${where(x)}: "partyBuffs" should be a list of buff ids`); continue; }
    if (x.type !== 'gear') warnings.push(`${where(x)}: has partyBuffs but isn't gear, so nobody gets them`);
    for (const id of x.partyBuffs) ref(`${where(x)} › partyBuffs`, 'buffs', id);
  }
  for (const kind of ['items', 'monsters', 'npcs']) {
    for (const x of Object.values(db[kind] ?? {})) {
      for (const g of x.buffs ?? []) {
        const id = typeof g === 'string' ? g : g?.id;
        ref(`${where(x)} › buffs`, 'buffs', id);
        if (db.buffs?.[id] && db.buffs[id].duration?.type !== 'ongoing') warnings.push(`${where(x)}: grants "${id}", which isn't an ongoing buff. Granted buffs last while the source exists, whatever their duration`);
      }
    }
  }

  for (const m of Object.values(db.monsters ?? {})) {
    const at = where(m);
    if (m.type) ref(at, 'mobTypes', m.type);
    if (m.loot) checkCall(`${at} › loot`, m.loot);
    if (m.extraLoot !== undefined && !Array.isArray(m.extraLoot)) errors.push(`${at}: "extraLoot" should be a list of loot calls`);
    (Array.isArray(m.extraLoot) ? m.extraLoot : []).forEach((c, i) => checkCall(`${at} › extraLoot ${i + 1}`, c));
    if (!chanceOk(m.typeLootChance)) errors.push(`${at}: "typeLootChance" should be between 0 and 1`);
    if (!chanceOk(m.raceLootChance)) errors.push(`${at}: "raceLootChance" should be between 0 and 1`);
    if (!chanceOk(m.zoneLootChance)) errors.push(`${at}: "zoneLootChance" should be between 0 and 1`);
    if (!chanceOk(m.globalLootChance)) errors.push(`${at}: "globalLootChance" should be between 0 and 1`);
  }

  // ---- Monster families and roles (see content/monsterFamilies) ----
  for (const f of Object.values(db.monsterFamilies ?? {})) {
    const at = where(f);
    const core = f.actions ?? [];
    if (!Array.isArray(core) || core.length < 3 || core.length > 5) warnings.push(`${at}: a family should have 3–5 core "actions" (it has ${Array.isArray(core) ? core.length : 0})`);
    for (const id of [...(Array.isArray(core) ? core : []), ...(f.extras ?? [])]) ref(at, 'actions', id);
  }
  for (const m of Object.values(db.monsters ?? {})) {
    const at = where(m);
    if (m.role !== undefined && !MONSTER_ROLES[m.role]) errors.push(`${at}: "role" should be one of ${Object.keys(MONSTER_ROLES).join(', ')}`);
    const isPet = /^pet_/.test(m.id) || /(^|\/)pets\.json$/.test(m._file ?? '');
    if (m.rides !== undefined && !db.monsters?.[m.rides]) errors.push(`${at}: "rides" points to monsters "${m.rides}", which doesn't exist`);
    if (m.family === undefined) { if (!isPet && db.monsterFamilies && Object.keys(db.monsterFamilies).length) warnings.push(`${at}: needs a "family" (content/monsterFamilies)`); continue; }
    if (m.role === undefined && !isPet) warnings.push(`${at}: needs a "role" (${Object.keys(MONSTER_ROLES).join(', ')})`);
    const fam = db.monsterFamilies?.[m.family];
    if (!fam) { errors.push(`${at}: unknown family "${m.family}"`); continue; }
    if (m.rank === 'boss') continue; // bosses may use any action
    const ok = new Set([...(fam.actions ?? []), ...(fam.extras ?? []), ...(m.signature ?? [])]);
    const off = (m.deck ?? []).map((d) => (typeof d === 'string' ? d : d?.action)).filter((id) => id && !ok.has(id));
    if (off.length) warnings.push(`${at}: deck uses ${[...new Set(off)].join(', ')}, which ${off.length > 1 ? 'are' : 'is'} not in its family's actions or extras (or its own "signature")`);
  }

  // ---- Items & gear ----
  for (const item of Object.values(db.items ?? {})) {
    const at = where(item);
    if (item.type && !ITEM_TYPES[item.type]) warnings.push(`${at}: unknown item type "${item.type}" (it will show under Other; known: ${Object.keys(ITEM_TYPES).join(', ')})`);
    if (item.type === 'gear') {
      if (!item.slot) errors.push(`${at}: gear needs a "slot" (${Object.keys(SLOT_TYPES).join(', ')})`);
      else if (!SLOT_TYPES[item.slot]) warnings.push(`${at}: slot "${item.slot}" isn't a standard slot, so only races or extra slots of that type can wear it`);
      if (item.material !== undefined && !MATERIALS[item.material]) errors.push(`${at}: material "${item.material}" doesn't exist (${Object.keys(MATERIALS).join(', ')})`);
      if (item.material === undefined && !item._crafted) warnings.push(`${at}: gear has no "material" (${Object.keys(MATERIALS).join(', ')}); it counts as none (jewelry weight)`);
      for (const key of Object.keys(item.bonuses?.attributes ?? {})) {
        if (!ATTRIBUTES[key]) errors.push(`${at}: bonuses has unknown attribute "${key}"`);
      }
      const dmg = item.attack?.damage;
      if (dmg && !(Array.isArray(dmg) && dmg.length === 2 && dmg[0] <= dmg[1])) errors.push(`${at}: attack damage should be [min, max]`);
    } else if (item.slot || item.bonuses) {
      warnings.push(`${at}: has a slot or bonuses but its type isn't "gear", so it can't be equipped`);
    }
  }

  // Locations
  const usedEncounters = new Set();
  // Encounter weighting: story encounters average about STORY_RATIO × the always-available ones (encounterKinds.js).
  for (const loc of Object.values(db.locations)) {
    const w = storyWeighting(db, loc);
    if (w && (w.ratio < STORY_RATIO_MIN || w.ratio > STORY_RATIO_MAX)) warnings.push(`${where(loc)}: its story encounters average ${w.story.toFixed(1)} weight, ${w.ratio.toFixed(1)}× its always-available ones (${w.always.toFixed(1)}); aim for about ${STORY_RATIO}× (${STORY_RATIO_MIN}–${STORY_RATIO_MAX}×)`);
  }
  for (const loc of Object.values(db.locations)) {
    const at = where(loc);
    if (loc.zone) ref(at, 'zones', loc.zone);
    for (const raw of loc.connections ?? []) {
      if (typeof raw !== 'string' && (!raw || typeof raw.id !== 'string')) { errors.push(`${at}: each connection needs a location "id"`); continue; }
      const d = raw.distance;
      if (d !== undefined && !(Number.isInteger(d) && d >= 0)) errors.push(`${at}: distance to "${raw.id}" should be a whole number, 0 or more`);
    }
    for (const raw of loc.connections ?? []) {
      if (raw && typeof raw === 'object' && raw.alwaysAvailable !== undefined && typeof raw.alwaysAvailable !== 'boolean') errors.push(`${at}: "alwaysAvailable" on the connection to "${raw.id}" should be true or false`);
    }
    const raw0 = (l, id) => (l.connections ?? []).find((x) => x && typeof x === 'object' && x.id === id);
    for (const c of connectionsOf(loc)) {
      if (!c.id) continue;
      ref(at, 'locations', c.id);
      const opensFrom = (a, b) => openPaths().has(`${a}>${b}`) || discoveryEncounters(db, a, b).length > 0;
      // (Unlocking the way back also opens this way, unless it's one-way.)
      const viaBack = !c.oneWay && connectionsOf(db.locations[c.id]).some((x) => x.id === loc.id) && opensFrom(c.id, loc.id);
      if (!c.alwaysAvailable && db.locations[c.id] && !opensFrom(loc.id, c.id) && !viaBack) {
        warnings.push(`${at}: the connection to "${c.id}" isn't "Always available" and nothing unlocks it (no discovery (path) encounter or "openPath" effect, this way or back), so it can never be used`);
      }
      if (raw0(loc, c.id)?.oneWay !== undefined && typeof raw0(loc, c.id).oneWay !== 'boolean') errors.push(`${at}: "oneWay" on the connection to "${c.id}" should be true or false`);
    }
    if (loc.explorable !== undefined && typeof loc.explorable !== 'boolean') errors.push(`${at}: "explorable" should be true or false`);
    if (loc.explorable === false) {
      if (loc.encounters?.length) warnings.push(`${at}: isn't explorable, so its encounters never happen (only Explore finds them)`);
      const eventReached = Object.values(db.events ?? {}).some((ev) => (ev.connections ?? []).some((c) => c?.to === loc.id || c?.from === loc.id));
      if (!loc.npcs?.length && !(loc.connections ?? []).length && !eventReached && !loc.hideout && !loc.port?.ownShipOnly) warnings.push(`${at}: isn't explorable and has no NPCs or connections: there's nothing to do here`);
    } else if (!loc.encounters?.length) warnings.push(`${at}: has no encounters, so Explore will never find anything`);
    if (loc.npcs !== undefined && !Array.isArray(loc.npcs)) errors.push(`${at}: "npcs" should be a list of NPC ids`);
    if (loc.hooks !== undefined && !Array.isArray(loc.hooks)) errors.push(`${at}: "hooks" should be a list`);
    (Array.isArray(loc.hooks) ? loc.hooks : []).forEach((h, i) => {
      const hat = `${at} › hook ${i + 1}${h?.id ? ` (${h.id})` : ''}`;
      if (!HOOK_EVENTS.includes(h?.on)) { errors.push(`${hat}: "on" should be ${HOOK_EVENTS.join(' or ')}`); return; }
      for (const k of ['to', 'from']) for (const id of h[k] == null ? [] : [].concat(h[k])) ref(`${hat} › ${k}`, 'locations', id);
      if (h.to !== undefined && h.on !== 'leave') warnings.push(`${hat}: "to" only applies to leave hooks`);
      if (h.from !== undefined && h.on !== 'enter') warnings.push(`${hat}: "from" only applies to enter hooks`);
      if (h.block && h.on !== 'leave') warnings.push(`${hat}: "block" only applies to leave hooks`);
      if (h.npc) ref(`${hat} › npc`, 'npcs', h.npc);
      if (!h.text && !h.effects?.length && !h.block) warnings.push(`${hat}: does nothing (no "text", "effects" or "block")`);
    });
    for (const id of Array.isArray(loc.npcs) ? loc.npcs : []) ref(`${at} › npcs`, 'npcs', id);
    if (loc.objects !== undefined && !Array.isArray(loc.objects)) errors.push(`${at}: "objects" should be a list of room object ids`);
    for (const id of Array.isArray(loc.objects) ? loc.objects : []) ref(`${at} › objects`, 'objects', id);
    for (const row of loc.encounters ?? []) {
      usedEncounters.add(row.id);
      ref(at, 'encounters', row.id);
      const enc = db.encounters[row.id];
      if (enc?.type === 'path' && !connectionsOf(loc).some((c) => c.id === enc.to)) {
        warnings.push(`${at}: path "${row.id}" leads to "${enc.to}", but that isn't in this location's "connections", so there will be no button to travel there from here`);
      }
    }
  }

  // Encounters
  for (const t of Object.values(db.mobTables ?? {})) {
    const at = where(t);
    if (!Array.isArray(t.entries) || !t.entries.length) { errors.push(`${at}: needs "entries": [{ "id": monster, "weight" }]`); continue; }
    t.entries.forEach((r, i) => {
      ref(`${at} › entry ${i + 1}`, 'monsters', r?.id);
      if (r?.weight !== undefined && !(typeof r.weight === 'number' && r.weight >= 0)) errors.push(`${at} › entry ${i + 1}: weight should be a number, 0 or more`);
    });
    const kinds = new Set(t.entries.map((r) => r?.id)).size;
    if (kinds < 5) warnings.push(`${at}: only ${kinds} different monster${kinds === 1 ? '' : 's'}; a threat table should have at least 5, spread across levels`);
  }
  for (const enc of Object.values(db.encounters)) {
    const at = where(enc);
    const def = encounterTypes[enc.type];
    if (!def) {
      errors.push(`${at}: unknown encounter type "${enc.type}" (known: ${Object.keys(encounterTypes).join(', ')})`);
      continue;
    }
    for (const [kind, id] of def.refs?.(enc) ?? []) ref(at, kind, id);
    if (enc.type === 'story' && !enc.text) warnings.push(`${at}: story encounter has no "text"`);
    if (enc.type === 'battle') {
      const table = enc.table;
      if (table !== undefined && !Array.isArray(table)) errors.push(`${at}: "table" should be a list of { id, weight }`);
      if (enc.npcs !== undefined && !Array.isArray(enc.npcs)) errors.push(`${at}: "npcs" should be a list of NPC ids`);
      if (enc.mobTable !== undefined && typeof enc.mobTable !== 'string' && !(Array.isArray(enc.mobTable) && enc.mobTable.every((x) => typeof x === 'string'))) errors.push(`${at}: "mobTable" should be a mob table id or a list of them`);
      if (!monsterList(enc).length && !encounterTable(db, enc).length && !(Array.isArray(enc.npcs) && enc.npcs.length)) errors.push(`${at}: battle has no opponents (add a "mobTable", "table", "monsters" or "npcs")`);
      if (enc.challenge !== undefined && typeof enc.challenge !== 'boolean') errors.push(`${at}: "challenge" should be true or false`);
      if (encounterTable(db, enc).length && monsterList(enc).length) warnings.push(`${at}: has both a threat table and "monsters"; the table is used`);
      (Array.isArray(table) ? table : []).forEach((r, i) => {
        if (r?.weight !== undefined && !(typeof r.weight === 'number' && r.weight >= 0)) errors.push(`${at} › table ${i + 1}: weight should be a number, 0 or more`);
      });
      if (enc.threatBonus !== undefined && typeof enc.threatBonus !== 'number') errors.push(`${at}: "threatBonus" should be a number`);
    } else if (enc.type === 'storyChallenge') {
      checkStoryChallenge(enc, at);
    }
    if (enc.type !== 'battle' && (enc.challenge !== undefined || enc.npcs !== undefined || enc.onDefeat !== undefined)) {
      warnings.push(`${at}: "challenge", "npcs" and "onDefeat" only apply to battle encounters`);
    }
    if (enc.objects !== undefined && !Array.isArray(enc.objects)) errors.push(`${at}: "objects" should be a list of room object ids`);
    for (const o of Array.isArray(enc.objects) ? enc.objects : []) ref(`${at} › objects`, 'objects', o);
    for (const choice of enc.choices ?? []) {
      if (!choice.label) errors.push(`${at}: a choice is missing its "label"`);
      if (choice.tu !== undefined && !(Number(choice.tu) >= 0)) errors.push(`${at}: a choice's "tu" should be a number, 0 or more`);
      if (choice.next) {
        usedEncounters.add(choice.next);
        ref(at, 'encounters', choice.next);
      }
    }
  }
  // Sell-only items ("Of no use but its value", or "sellOnly": true) must not be needed for anything, or "Sell all
  // useless items" in shops would sell something the player still needs.
  {
    const needed = new Map(); // item id -> what needs it
    const need = (id, why) => { if (id && !needed.has(id)) needed.set(id, why); };
    const walkNeeds = (x, why) => {
      if (Array.isArray(x)) { x.forEach((y) => walkNeeds(y, why)); return; }
      if (!x || typeof x !== 'object') return;
      if ((x.type === 'takeItem' || x.type === 'hasItem') && x.item) need(x.item, `${why} (${x.type})`);
      Object.values(x).forEach((y) => walkNeeds(y, why));
    };
    for (const kind of ['quests', 'encounters', 'objects', 'npcs', 'events', 'items', 'locations', 'achievements']) for (const e of Object.values(db[kind] ?? {})) walkNeeds(e, where(e));
    for (const it of Object.values(db.items ?? {})) for (const c of it.pattern?.components ?? []) need(c.item, `${where(it)} (a component)`);
    for (const q of Object.values(db.quests ?? {})) for (const g of q.goals ?? []) if (g?.item && g.type !== 'kill') need(g.item, `${where(q)} (a ${g.type} goal)`);
    for (const n of Object.values(db.npcs ?? {})) if (n.shop?.currency) need(n.shop.currency, `${where(n)} (shop currency)`);
    for (const it of Object.values(db.items ?? {})) {
      if (!isSellOnly(it) || !needed.has(it.id)) continue;
      warnings.push(`${where(it)}: marked as only good for selling, but ${needed.get(it.id)} needs it, so "Sell all useless items" would sell it; drop the "Of no use but its value" wording or set "sellOnly": false`);
    }
  }
  // The "shield" tag means a shield carried in the off hand: cards like Shield Wall and Shield Bash need it equipped.
  for (const it of Object.values(db.items ?? {})) {
    if ((it.tags ?? []).includes('shield') && it.type === 'gear' && it.slot !== 'off_hand') warnings.push(`${where(it)}: tagged "shield" but worn in the ${it.slot} slot, so wearing it would let shield cards (Shield Wall, Shield Bash) be used without a shield`);
  }
  // NPCs and room objects belong at non-explorable locations (venues), or in an encounter's scene.
  for (const l of Object.values(db.locations ?? {})) {
    if (l.explorable === false || l.dungeon) continue;
    if ((l.npcs ?? []).length) warnings.push(`${where(l)}: an explorable location has NPCs (${l.npcs.join(', ')}); put them at a non-explorable location or in an encounter`);
    if ((l.objects ?? []).length) warnings.push(`${where(l)}: an explorable location has room objects (${l.objects.join(', ')}); put them at a non-explorable location or in an encounter`);
  }
  // A quest goal at a location ("deliver" a thing, "Inspect Hannelore's books") that names an NPC who lives somewhere else:
  // usually the NPC was moved and the goal wasn't.
  {
    const npcHome = {};
    for (const l of Object.values(db.locations ?? {})) for (const n of l.npcs ?? []) (npcHome[n] ??= []).push(l.id);
    const common = new Set(['the', 'old', 'sister', 'brother', 'captain', 'guard', 'watch', 'master', 'mistress', 'lady', 'lord', 'sergeant', 'madam', 'father', 'mother', 'young', 'little', 'big', 'magister', 'maestro', 'guildmaster', 'guildmistress', 'clerk', 'barkeep', 'guild', 'trainer', 'merchant', 'keeper', 'priest', 'priestess', 'elder', 'widow', 'farmer', 'hunter', 'fisher', 'wandering', 'hooded', 'foreman', 'factor', 'consul', 'lamplighter', 'auctioneer', 'king', 'queen', 'prince', 'princess']);
    const handles = Object.entries(db.npcs ?? {}).filter(([id]) => npcHome[id]).map(([id, n]) => [id, (n.name ?? '').split(/[\s,]+/).map((w) => w.replace(/[^A-Za-z'-]/g, '')).filter((w) => w.length >= 4 && !common.has(w.toLowerCase()))]);
    for (const q of Object.values(db.quests ?? {})) {
      (q.goals ?? []).forEach((g, i) => {
        const loc = g.location; if (!loc || !db.locations?.[loc]) return;
        const text = [g.button, g.text, g.deliverText].filter(Boolean).join(' ');
        for (const [id, words] of handles) {
          if (npcHome[id].includes(loc)) continue;
          const same = db.npcs[id].sameAs; // the same person, met somewhere else (Hizard at home and on the road)
          if (same && (npcHome[same] ?? []).includes(loc)) continue;
          if (Object.values(db.npcs).some((o) => o.sameAs === id && (npcHome[o.id] ?? []).includes(loc))) continue;
          const hit = words.find((w) => new RegExp(`\\b${w}\\b`).test(text));
          if (hit) warnings.push(`${where(q)}: goal ${i + 1} is at ${loc} but names ${db.npcs[id].name ?? id}, who is at ${npcHome[id].join(', ')}; move the goal with the NPC?`);
        }
      });
    }
  }
  // Achievements and talents (achievements.js, talents.js)
  for (const a of Object.values(db.achievements ?? {})) {
    const at = where(a);
    if (!ACH_CATEGORIES[a.category]) errors.push(`${at}: "category" should be one of ${Object.keys(ACH_CATEGORIES).join(', ')}`);
    if (a.difficulty !== undefined && !ACH_DIFFICULTIES[a.difficulty]) errors.push(`${at}: "difficulty" (its rarity) should be one of ${Object.keys(ACH_DIFFICULTIES).join(', ')}`);
    if (a.zone !== undefined) ref(at, 'zones', a.zone);
    if (!Array.isArray(a.goals) || !a.goals.length) { errors.push(`${at}: needs at least one goal`); continue; }
    a.goals.forEach((g, i) => {
      const gat = `${at} › goal ${i + 1}`;
      const def = ACH_GOAL_TYPES[g?.type];
      if (!def) { errors.push(`${gat}: unknown goal type "${g?.type}" (use: ${Object.keys(ACH_GOAL_TYPES).join(', ')})`); return; }
      for (const [kind, id] of def.refs(g)) ref(gat, kind, id);
      if (g.type === 'equip' && !RARITIES[g.rarity]) errors.push(`${gat}: "rarity" should be one of ${Object.keys(RARITIES).join(', ')}`);
      if (g.type === 'discover' && !db[g.kind]) errors.push(`${gat}: "kind" "${g.kind}" isn't a content kind`);
      if (g.type === 'win' && !g.encounter && !g.encounters?.length) errors.push(`${gat}: a win goal needs an "encounter"`);
      if (g.type === 'have' && !g.item) errors.push(`${gat}: needs an "item"`);
      if (g.type === 'record' && !g.record) errors.push(`${gat}: needs a "record"`);
      if (g.type === 'factionStat' && !g.stat) errors.push(`${gat}: needs a "stat"`);
      if (g.type === 'condition' && !(g.conditions ?? []).length) errors.push(`${gat}: needs "conditions"`);
      if (g.type === 'condition' && !g.text) warnings.push(`${gat}: give a condition goal a "text"`);
      if (g.type === 'reputation' && g.min == null && g.max == null) errors.push(`${gat}: needs "min" or "max"`);
      if (g.type === 'reputation' && g.min != null && boundValue(g.min, 'min') === null) errors.push(`${gat}: "min" should be a number or a rank`);
      if (g.type === 'kill' && g.rank && !['normal', 'elite', 'boss'].includes(g.rank)) warnings.push(`${gat}: "rank" is usually elite or boss`);
      if (g.type === 'flag' && !g.flag && !(g.flags ?? []).length) errors.push(`${gat}: needs "flag" or "flags"`);
      if (g.type === 'flag' && !g.text) {
        for (const f of [g.flag, ...(g.flags ?? [])].filter(Boolean)) if (!dbText().includes(`"flag":"${f}"`)) warnings.push(`${gat}: nothing ever sets the flag "${f}"`);
      }
    });
    if (!(a.rewards ?? []).length) warnings.push(`${at}: has no rewards`);
  }
  // ---- Free skill uses (freeUses.js): { skill: n } on gear, set tiers, talents and class perks ----
  const checkFree = (at, block) => {
    if (block === undefined) return;
    if (!block || typeof block !== 'object' || Array.isArray(block)) { errors.push(`${at}: "freeSkillUses" should be { "skill": uses a day }`); return; }
    for (const [sk, n] of Object.entries(block)) {
      ref(`${at} › freeSkillUses`, 'skills', sk);
      if (!Number.isInteger(n) || n < 1) errors.push(`${at}: free uses of "${sk}" should be a whole number, 1 or more`);
      else if (db.skills?.[sk] && !['gathering', 'combatGathering', 'crafting', 'other'].includes(db.skills[sk].type ?? db.skills[sk].category)) warnings.push(`${at}: "${sk}" is a passive skill; free uses do nothing for it`);
    }
  };
  for (const it of Object.values(db.items ?? {})) checkFree(where(it), it.freeSkillUses);
  for (const t of Object.values(db.talents ?? {})) checkFree(where(t), t.freeSkillUses);
  for (const st of Object.values(db.itemSets ?? {})) (st.tiers ?? []).forEach((t, i) => checkFree(`${where(st)} › tier ${i + 1}`, t?.freeSkillUses));
  for (const c of Object.values(db.classes ?? {})) (c.abilities ?? []).forEach((a, i) => { if (a?.perks?.freeUses !== undefined) checkFree(`${where(c)} › ability ${i + 1} (perks.freeUses)`, a.perks.freeUses); });
  // ---- Gear sets (itemSets.js): pieces name their set with "set"; each set has tiers by piece count. ----
  for (const it of Object.values(db.items ?? {})) {
    if (it.set === undefined) continue;
    if (!db.itemSets?.[it.set]) errors.push(`${where(it)}: "set" names an unknown gear set "${it.set}" (content/itemSets/)`);
    else if (it.type !== 'gear') errors.push(`${where(it)}: only gear can belong to a set`);
  }
  for (const st of Object.values(db.itemSets ?? {})) {
    const at = where(st);
    const pieces = Object.values(db.items ?? {}).filter((i) => i.set === st.id);
    const slots = setPieceSlots(db, st.id);
    if (pieces.length < 2) errors.push(`${at}: a set needs at least 2 pieces (items with "set": "${st.id}"); it has ${pieces.length}`);
    if (!Array.isArray(st.tiers) || !st.tiers.length) { errors.push(`${at}: needs a list of "tiers" ({ "pieces": 2, "bonuses": … })`); continue; }
    const seen = new Set();
    st.tiers.forEach((t, i) => {
      const tat = `${at} › tier ${i + 1}`;
      const n = t?.pieces;
      if (!Number.isInteger(n) || n < 2) errors.push(`${tat}: "pieces" should be a whole number, 2 or more`);
      else if (n > slots) errors.push(`${tat}: needs ${n} pieces, but only ${slots} can be worn at once`);
      if (seen.has(n)) errors.push(`${tat}: two tiers for ${n} pieces`);
      seen.add(n);
      if (!t?.bonuses && !t?.skillBonuses && !t?.trainedSkillBonuses && !t?.freeSkillUses && !(t?.procs ?? []).length && !(t?.actions ?? []).length) warnings.push(`${tat}: gives nothing`);
      for (const k of Object.keys(t?.bonuses?.attributes ?? {})) if (!ATTRIBUTES[k]) errors.push(`${tat}: unknown attribute "${k}"`);
      for (const sk of Object.keys({ ...(t?.skillBonuses ?? {}), ...(t?.trainedSkillBonuses ?? {}) })) ref(`${tat} › skillBonuses`, 'skills', sk);
      checkCards(`${tat} › actions`, t?.actions);
    });
  }
  // ---- Feats (feats.js): the starfield ----
  {
    const stars = db.feats ?? {};
    if (Object.keys(stars).length && !stars.origin) errors.push('feats: the starfield needs a star with id "origin"');
    for (const s of Object.values(stars)) {
      const at = where(s);
      if (!['origin', 'minor', 'notable', 'keystone'].includes(s.kind)) errors.push(`${at}: "kind" should be origin, minor, notable or keystone`);
      if (s.id !== 'origin') {
        for (const r of s.regions ?? [s.region]) if (!THEMES[r]) errors.push(`${at}: unknown region "${r}"`);
        if (!(Number(s.cost) >= 1)) errors.push(`${at}: "cost" should be 1 or more`);
        if (!s.description) warnings.push(`${at}: no description`);
      }
      for (const l of s.links ?? []) {
        if (!stars[l]) errors.push(`${at}: links to an unknown star "${l}"`);
        else if (!(stars[l].links ?? []).includes(s.id)) errors.push(`${at}: links to "${l}", which doesn't link back`);
      }
      for (const sk of Object.keys({ ...(s.skillBonuses ?? {}), ...(s.trainedSkillBonuses ?? {}) })) ref(`${at} › skillBonuses`, 'skills', sk);
      for (const p of s.procs ?? []) for (const e of p.effects ?? []) if (e.buff) ref(`${at} › procs`, 'buffs', e.buff);
      for (const k of ['onExplore', 'onDoubleExplore']) if (s[k]) ref(`${at} › ${k}`, 'lootTables', s[k].table);
      for (const a of Object.keys(s.challengeAttributes ?? {})) if (!ATTRIBUTES[a]) errors.push(`${at}: unknown attribute "${a}" in challengeAttributes`);
      if (s.rank && !(Number(s.rank.max) >= 2)) errors.push(`${at}: "rank.max" should be 2 or more`);
    }
    { const names = Object.values(stars).map((x) => x.name); for (const n of new Set(names.filter((x, i) => names.indexOf(x) !== i))) warnings.push(`feats: more than one star is named "${n}"`); }
    if (stars.origin) {
      const seen = new Set(['origin']); const stack = ['origin'];
      while (stack.length) for (const n of stars[stack.pop()]?.links ?? []) if (stars[n] && !seen.has(n)) { seen.add(n); stack.push(n); }
      for (const id of Object.keys(stars)) if (!seen.has(id)) errors.push(`${where(stars[id])}: can't be reached from the Origin`);
    }
    for (const c of Object.values(db.classes ?? {})) for (const r of [c.featRegion ?? []].flat()) if (!THEMES[r]) errors.push(`${where(c)}: unknown featRegion "${r}"`);
  }
  for (const t of Object.values(db.talents ?? {})) {
    const at = where(t);
    for (const th of t.themes ?? []) if (!THEMES[th]) errors.push(`${at}: unknown theme "${th}" (one of ${Object.keys(THEMES).join(', ')})`);
    if (t.resonance) {
      if (!THEMES[t.resonance.theme]) errors.push(`${at}: resonance theme "${t.resonance.theme}" isn't one of ${Object.keys(THEMES).join(', ')}`);
      if (!(Number(t.resonance.count) >= 1)) errors.push(`${at}: resonance "count" should be 1 or more`);
      continue; // a resonance tier is never unlocked
    }
    if (!(t.themes ?? []).length) warnings.push(`${at}: no "themes" (one or two of ${Object.keys(THEMES).join(', ')}), so it adds to no resonance`);
    if (!t.bonuses && !t.skillBonuses && !t.trainedSkillBonuses && !t.freeSkillUses && !(t.procs ?? []).length) warnings.push(`${at}: gives nothing (add "bonuses", "skillBonuses" or "procs")`);
    for (const sk of Object.keys(t.skillBonuses ?? {})) ref(`${at} › skillBonuses`, 'skills', sk);
    if (!dbText().includes(`"type":"unlockTalent","talent":"${t.id}"`)) warnings.push(`${at}: nothing unlocks this talent (an "unlockTalent" effect, e.g. in an achievement's rewards)`);
  }
  // Also reachable: Story Challenge outcomes ("next"), NPCs' hostile encounters.
  for (const enc of Object.values(db.encounters)) {
    if (enc.type !== 'storyChallenge') continue;
    for (const o of [enc.onSuccess, enc.onFailure, ...(enc.steps ?? []).flatMap((s) => [s?.onSuccess, s?.onFailure, ...(s?.options ?? [])])]) {
      if (o?.next) usedEncounters.add(o.next);
    }
  }
  for (const npc of Object.values(db.npcs ?? {})) if (npc.hostileEncounter) usedEncounters.add(npc.hostileEncounter);
  for (const z of Object.values(db.zones ?? {})) for (const st of z.states ?? []) for (const rows of Object.values(st.encounters ?? {})) for (const r of rows ?? []) if (r?.id) usedEncounters.add(r.id); // zone states add encounters
  for (const ev of Object.values(db.events ?? {})) for (const pl of Object.values(ev.places ?? {})) for (const r of pl?.encounters ?? []) if (r?.id) usedEncounters.add(r.id); // world events add encounters
  for (const z of Object.values(db.zones ?? {})) for (const hz of z.hazards ?? []) if (hz?.encounter) usedEncounters.add(hz.encounter); // a hazard's shelter choice
  for (const o of Object.values(db.objects ?? {})) for (const c of o.choices ?? []) if (c.next) usedEncounters.add(c.next);
  for (const n of Object.values(db.npcs ?? {})) for (const c of n.choices ?? []) if (c.next) usedEncounters.add(c.next);
  for (const e of Object.values(db.encounters ?? {})) if (e.type === 'shipBattle' && e.enemy?.board) usedEncounters.add(e.enemy.board); // boarding fights (ships.js)
  // Ships (ships.js): hulls, upgrades, crews, ports and shipyards point at things that exist.
  {
    const miss = (at, kind, id) => { if (id && !db[kind]?.[id]) errors.push(`${at}: unknown ${kind.replace(/s$/, '')} "${id}"`); };
    const SLOTS = ['deck', 'hold', 'below'];
    for (const h of Object.values(db.ships ?? {})) {
      const at = `ships (${h.id})`;
      miss(at, 'items', h.kit);
      for (const c of h.crewOnly ?? []) miss(at, 'shipCrews', c);
      for (const sl of h.slots ?? []) if (!SLOTS.includes(sl)) errors.push(`${at}: slot "${sl}" should be one of ${SLOTS.join(', ')}`);
      if (h.price == null && !h.kit) errors.push(`${at}: needs a "price", a "kit", or both`);
      if (!(Number(h.speed) > 0) || !(Number(h.durability) > 0)) errors.push(`${at}: needs a positive "speed" and "durability"`);
    }
    for (const u of Object.values(db.shipUpgrades ?? {})) {
      const at = `shipUpgrades (${u.id})`;
      for (const f of u.fits ?? []) if (!SLOTS.includes(f)) errors.push(`${at}: fits "${f}" should be one of ${SLOTS.join(', ')}`);
      if (!u.tiers?.length) errors.push(`${at}: needs "tiers"`);
      for (const t of u.tiers ?? []) miss(at, 'items', t.kit);
    }
    for (const c of Object.values(db.shipCrews ?? {})) if (!(Number(c.perHand) > 0)) errors.push(`shipCrews (${c.id}): needs a positive "perHand"`);
    for (const loc of Object.values(db.locations ?? {})) {
      const at = `locations (${loc.id})`;
      if (loc.port) { for (const c of loc.port.crews ?? []) miss(at, 'shipCrews', c); miss(at, 'locations', loc.port.sanctuary); miss(at, 'mobTables', loc.port.captors); }
      if (loc.shipyard) { miss(at, 'locations', loc.shipyard.port); for (const h of loc.shipyard.hulls ?? []) miss(at, 'ships', h); if (loc.shipyard.port && !db.locations?.[loc.shipyard.port]?.port) errors.push(`${at}: the shipyard's port "${loc.shipyard.port}" has no "port"`); }
    }
  }
  // Started by a "startEncounter" effect anywhere (an item's use, a choice…)
  for (const m of dbText().matchAll(/"type":"startEncounter","encounter":"([^"]+)"/g)) usedEncounters.add(m[1]);
  for (const enc of Object.values(db.encounters)) {
    if (!usedEncounters.has(enc.id)) warnings.push(`${where(enc)}: not used by any location or choice`);
  }

  // Non-combat XP is a multiple of the baseline (README "Non-combat XP"): { "type": "giveXp", "scale": 1 }.
  const checkXp = (node, at, quest) => {
    if (Array.isArray(node)) { node.forEach((x) => checkXp(x, at, quest)); return; }
    if (!node || typeof node !== 'object') return;
    if (node.type === 'giveXp') {
      const max = quest ? 5 : 3;
      if (node.scale == null) warnings.push(`${at}: giveXp has a fixed "amount"; use "scale" (a multiple of the party-level baseline: 0.5 simple … ${max} hardest)`);
      else if (!(typeof node.scale === 'number' && node.scale >= 0.5 && node.scale <= max)) warnings.push(`${at}: giveXp "scale" ${node.scale} is outside 0.5–${max}`);
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'type' && !k.startsWith('_')) checkXp(v, at, quest);
  };
  for (const kind of ['encounters', 'objects', 'npcs', 'items', 'achievements', 'events', 'quests']) {
    for (const x of Object.values(db[kind] ?? {})) {
      if (kind === 'quests') { checkXp(x.rewards, `${where(x)} › rewards`, true); for (const [n, t] of Object.entries(x.turnIns ?? {})) checkXp(t?.rewards, `${where(x)} › turnIns › ${n}`, true); for (const [k, v] of Object.entries(x)) if (k !== 'rewards' && k !== 'turnIns') checkXp(v, where(x), false); }
      else checkXp(x, where(x), false);
    }
  }
  // Two always-on fights in one explorable area that roll on the same monsters are really one fight: give each its own
  // pool (its own mob table(s); a boss "first" also makes it distinct).
  for (const [locId, groups] of Object.entries(sameFights(db))) for (const ids of groups) warnings.push(`locations (${locId}): fights ${ids.join(', ')} roll on the same monsters; give each its own mob table`);
  // TU are never taken by surprise: an encounter or object that costs time says so up front, as a choice's "tu" cost
  // (shown on its button, refused when the leader is short). The old "spendTu" effect is not allowed in content.
  for (const kind of Object.keys(db)) for (const x of Object.values(db[kind] ?? {})) {
    let hit = false; const walk = (y) => { if (hit) return; if (Array.isArray(y)) y.forEach(walk); else if (y && typeof y === 'object') { if (y.type === 'spendTu') hit = true; else Object.values(y).forEach(walk); } };
    walk(x);
    if (hit) errors.push(`${where(x)}: "spendTu" takes TU without warning: put the cost on the choice instead ("tu": 1), so its button shows it`);
  }
  return { errors, warnings, notes: varietyNotes(db) };
}

// ---- Encounter variety (a guideline, not an error: README "Writing content: places") ----
export const VARIETY_MIN = 15;      // always-on encounters an explorable area should have
export const VARIETY_TARGET = 30;   // with its conditional ones (zone states, events, quests…)

/** An explorable area's encounters: always-on (no conditions, can happen again and again) and conditional ones. */
export function encounterVariety(db, loc) {
  const rows = (loc?.encounters ?? []).map((r) => ({ r, e: db.encounters?.[r.id] })).filter((x) => x.e && x.e.type !== 'path');
  const always = rows.filter(({ r, e }) => !r.conditions?.length && !e.conditions?.length && !e.once);
  return { always: always.length, total: rows.length };
}
/** What kind of encounter an explore-table encounter is, for the variety audit (its first step only: a story that
 *  leads on to a fight counts as the story). */
export function encounterKind(db, e) {
  if (e.type === 'path') return 'discovery';
  if (e.type === 'battle') return 'fight';
  if (e.type === 'storyChallenge') return 'challenge';
  if (e.gathering?.length) return 'gathering';
  if (e.npc) return 'npc';
  if (e.stranger) return 'recruit';
  return 'interaction';
}

/** A battle's monster pool, for comparing fights: its mob tables, own rows, fixed monsters, and a boss it always starts with. */
/** A monster's role: shapes its stat targets (scripts/balance-monsters.mjs) and is a hint in the editor. */
export const MONSTER_ROLES = {
  brute: 'big hits, lots of HP, slow', tank: 'very tough, protects its side, hits lightly', skirmisher: 'quick, dodgy, harasses',
  assassin: 'fragile, hits hard, goes for the weakest', archer: 'fights from range', caster: 'fragile; spells do the damage',
  healer: 'heals and supports its side', support: 'buffs, debuffs and commands', swarm: 'weak alone, comes in numbers',
};

export function fightSignature(db, e) {
  const tables = (Array.isArray(e.mobTable) ? e.mobTable : e.mobTable ? [e.mobTable] : []).slice().sort().join('+');
  const rows = (Array.isArray(e.table) ? e.table : []).map((r) => r.id).sort().join(',');
  const fixed = (e.monsters ?? []).map((m) => m.id ?? m).sort().join(',');
  const boss = e.first && (db.monsters?.[e.first]?.rank === 'boss' || db.monsters?.[e.first]?.unique) ? e.first : '';
  return [tables, rows && `T:${rows}`, fixed && `F:${fixed}`, boss && `B:${boss}`].filter(Boolean).join(' | ');
}
/** { locationId: [[fight ids with the same pool], …] } for always-on fights in explorable areas. */
export function sameFights(db) {
  const out = {};
  for (const loc of Object.values(db.locations ?? {})) {
    if (loc.explorable === false || loc.dungeon) continue;
    const bySig = new Map();
    for (const r of loc.encounters ?? []) {
      const e = db.encounters?.[r.id];
      if (e?.type !== 'battle' || r.conditions?.length || e.conditions?.length || e.once) continue;
      const k = fightSignature(db, e); if (!k) continue;
      const ids = bySig.get(k) ?? []; if (!ids.includes(e.id)) ids.push(e.id); bySig.set(k, ids);
    }
    const dups = [...bySig.values()].filter((ids) => ids.length > 1);
    if (dups.length) out[loc.id] = dups;
  }
  return out;
}

function varietyNotes(db) {
  const thin = Object.values(db.locations ?? {}).filter((l) => l.explorable !== false && !l.dungeon && encounterVariety(db, l).always < VARIETY_MIN);
  return thin.length ? [`${thin.length} explorable area(s) have fewer than ${VARIETY_MIN} always-on encounters (node scripts/audit-variety.mjs)`] : [];
}
