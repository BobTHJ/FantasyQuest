// ============================================================================
//  SKILLS — abilities used outside battle by spending a character's TU.
// ============================================================================
//
// A skill (content/skills/):
//   { "id": "foraging", "name": "Foraging", "icon": "🌿", "type": "gathering", "tu": 1, "maxLevel": 0 }
//   type: gathering | combatGathering | crafting | other | passive (always on, e.g. Leadership; see party.js).  tu = TU per use (default 1). maxLevel 0 = unlimited.
//
// Skill level = levels learned (skill potions: effect { "type": "learnSkill", "skill": "alchemy" }; learning a
// skill again raises its level) + levels from class abilities ("skills": [{ "skill": "foraging", "levels": 1 }],
// × times received) + gear bonuses ("skillBonuses": { "foraging": 1 }; only for skills the character knows, unless the
// skill has "gearGrants": true) + buffs ("skillBonuses" on a buff definition, e.g. a skill potion's 24-hour +1: these
// count even for a skill the character doesn't know, so they can use it while the buff lasts).
//
// GATHERING: locations and story encounters can be gathering points:
//   "gathering": [{ "skill": "foraging", "table": "forest_forage", "rolls": 1, "extraRollChance": 0.1, "tu": 1, "minLevel": 1,
//                   "effects": [...] }]   (optional: story effects after each use, e.g. a record that wakes a boss)
//   Each use rolls the loot table, with more rolls / better odds at higher skill levels (see scaledCall).
//   A location's points can be used whenever the party is there (not mid-encounter); an encounter's once per visit.
//
// COMBAT GATHERING: after winning a battle, the remains can be gathered from (until the next Explore, travel or
// encounter). Mob types (or monsters, to override) list what each skill finds per creature killed:
//   "skillLoot": { "skinning": { "table": "wolf_hides" }, "butchering": { "table": "beast_meat" } }
//
// CRAFTING: pattern items ("type": "pattern") hold a recipe. A PC USES one from the pack to LEARN it (learnRecipe): only a
//   PC (not a companion or pet) with the pattern's skill at its level or higher, who doesn't know it yet; the pattern is
//   used up and the recipe is that PC's for good (pc.recipes = [pattern ids]). A PC can only craft recipes they know
//   (gem cutting, below, needs no recipe).
//   "pattern": { "skill": "alchemy", "level": 1, "result": "healing_draught", "count": 1,
//                "components": [{ "item": "herb", "count": 3 }],
//                "optional":   [{ "item": "honeycomb", "count": 1, "name": "Honeyed", "charges": 1, "bonuses": { … } }],
//                "successChance": 0.7, "masterwork": { "bonuses": { … }, "charges": 1 } }
//   A failed craft wastes the TU but keeps the components. A success uses them up. Optional components the player
//   includes add their bonuses/charges; a masterwork (small chance) adds more and raises the rarity. Such improved
//   results are new item variants, saved with the game (state.craftedItems) and registered in db.items.
//
// OTHER: skills with "use": { "mp": 5, "chance": 0.5, "chancePerLevel": 0.1, "effects": [...], "failText": "…" }
//   used from the character's Skills tab. Effects are battle-style effects on the user (heal, addBuff…) or story
//   effects (giveItem…), plus "summonCompanion" (calls a monster from this location to fight for the party).

import { encounterTable } from './mobTables.js';
import { applyUseEffects } from './combat/useItem.js';
import { classLevel, classPerks, timesReceived } from './classes.js';
import { applyEffects, discover, giveDrops, label } from './effects.js';
import { noteLuck, luckOf, rollLucky } from './luck.js';
import { RARITIES } from './rarity.js';
import { accrueTime, spendTu } from './time.js';
import { trimCharges } from './itemUse.js';
import { creatureSheet, derive, rankOf } from './combat/rules.js';
import { monsterList } from './encounters.js';
import { random } from './rng.js';
import { deadMembers } from './party.js';
import { modifiedName, queueModifiers } from './gearModifiers.js';

export const SKILL_TYPES = {
  gathering:       { label: 'Gathering',        icon: '⛏️', about: 'Find items at gathering points (some locations and encounters).' },
  combatGathering: { label: 'Combat gathering', icon: '🔪', about: 'Gather from defeated creatures after a battle.' },
  crafting:        { label: 'Crafting',         icon: '🔨', about: 'Make items from patterns and components.' },
  other:           { label: 'Other',            icon: '✨', about: 'Special abilities used from the Skills tab.' },
  passive:         { label: 'Passive',          icon: '🧭', about: 'Always working; nothing to use. (Leadership: the first character is free, plus one per level; beyond that everyone is Disorganized.)' },
};
export const skillType = (skill) => (SKILL_TYPES[skill?.type] ? skill.type : 'other');
export const skillTu = (skill) => Math.max(0, Number(skill?.tu ?? 1));

// Gathering: each skill level above 1 adds this much to the extra-roll chance, and every ROLL_EVERY levels a roll.
export const GATHER_EXTRA_PER_LEVEL = 0.1;
export const GATHER_ROLL_EVERY = 3;
// Crafting
export const CRAFT_BASE_CHANCE = 0.7;          // at exactly the pattern's level
export const CRAFT_CHANCE_PER_LEVEL = 0.1;     // per skill level above it
export const CRAFT_MAX_CHANCE = 0.98;
export const MASTERWORK_BASE_CHANCE = 0.03;
export const MASTERWORK_PER_LEVEL = 0.02;
export const MASTERWORK_MAX_CHANCE = 0.25;
// Companions
export const COMPANION_BATTLES = 3;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ---- Levels ----

/** A character's level in a skill: { learned, classes, gear, total }. Gear only boosts skills they know. */
export function skillLevel(db, pc, skillId) {
  const learned = Math.max(0, Math.floor(Number(pc?.skills?.[skillId] ?? 0)));
  let classes = 0;
  for (const [classId, entry] of Object.entries(pc?.classes ?? {})) {
    for (const ability of db.classes?.[classId]?.abilities ?? []) {
      const times = timesReceived(ability, classLevel(pc, classId) || entry.level);
      for (const s of ability.skills ?? []) if (s.skill === skillId) classes += Number(s.levels ?? 1) * times;
    }
  }
  const max = Math.floor(Number(db.skills?.[skillId]?.maxLevel ?? 0));
  const base = max > 0 ? Math.min(max, learned + classes) : learned + classes;
  // Buffs with "skillBonuses" (skill potions): always count, known skill or not, until they run out.
  let buff = 0;
  const now = Date.now();
  for (const b of pc?.buffs ?? []) {
    if (b?.expiresAt != null && b.expiresAt <= now) continue;
    buff += Number(db.buffs?.[b?.id]?.skillBonuses?.[skillId] ?? 0) * Math.max(1, Number(b?.stacks ?? 1));
  }
  let gear = 0;
  // Gear bonuses count only for skills the character knows (a buff counts), unless the skill says gear can grant it
  // ("gearGrants": true).
  if (base > 0 || buff > 0 || db.skills?.[skillId]?.gearGrants) {
    for (const id of Object.values(pc?.equipment ?? {})) gear += Number(db.items?.[id]?.skillBonuses?.[skillId] ?? 0);
    for (const t of pc?.talents ?? []) gear += Number(db.talents?.[t]?.skillBonuses?.[skillId] ?? 0); // party talents
  }
  return { learned, classes, gear, buff, total: Math.max(0, base + gear + buff) };
}

/** Skill ids the character knows (level 1+), in content order. */
export function knownSkills(db, pc) {
  return Object.keys(db.skills ?? {}).filter((id) => skillLevel(db, pc, id).total > 0);
}

/** Learn a skill, or raise it a level if already known (skill potions, story rewards). */
export function learnSkill(ctx, pc, skillId, levels = 1) {
  const skill = ctx.db.skills?.[skillId];
  if (!skill) return;
  const max = Math.floor(Number(skill.maxLevel ?? 0));
  const before = skillLevel(ctx.db, pc, skillId);
  let n = Math.max(1, Math.floor(Number(levels) || 1));
  if (max > 0) n = Math.min(n, max - (before.learned + before.classes));
  const name = label(skill, skillId);
  if (n <= 0) { ctx.log(`${pc.name} has already mastered ${name}.`, 'system', { kind: 'skills', id: skillId }); return; }
  (pc.skills ??= {})[skillId] = before.learned + n;
  discover(ctx, 'skills', skillId, { quiet: true });
  const now = skillLevel(ctx.db, pc, skillId).total;
  const main = pc === ctx.state.player;
  ctx.log(before.total > 0
    ? `${pc.name}'s ${name} improves to level ${now}.`
    : `${pc.name} learns ${name} (level ${now}).`, 'levelup', { kind: 'skills', id: skillId });
}

// ---- Paying for a skill ----

/** Why this character can't spend `tu` TU (and `mp` MP) right now, or null. */
export function costBlocker(state, pc, tu, mp = 0) {
  if (state.battle) return 'Not during a battle.';
  accrueTime(pc);
  if (pc.tu < tu) return `Not enough time units (need ${tu}).`;
  if (mp > 0 && (pc.mp ?? 0) < mp) return `Not enough MP (need ${mp}).`;
  return null;
}

export function pay(pc, tu, mp = 0) {
  spendTu(pc, tu);
  if (mp > 0) pc.mp -= mp;
}

export const costText = (tu, mp = 0) => [tu && `−${tu} TU`, mp && `−${mp} MP`].filter(Boolean).join(', ');

// ---- Gathering ----

/** A gathering point's loot call, improved for the skill level. */
export function scaledCall(point, level) {
  const above = Math.max(0, level - 1);
  return {
    ...(point.table ? { table: point.table } : { entries: point.entries ?? [] }),
    rolls: Math.max(1, Math.floor(Number(point.rolls ?? 1))) + Math.floor(above / GATHER_ROLL_EVERY),
    extraRollChance: clamp(Number(point.extraRollChance ?? 0) + GATHER_EXTRA_PER_LEVEL * above, 0, 1),
  };
}

/**
 * Gathering points the party can use here and now:
 * [{ key, source: 'location' | 'encounter', point, skill, level, tu, reason }] (reason = why it can't be used).
 * Only skills the character knows are listed.
 */
export function gatheringOptions(db, state, pc) {
  const out = [];
  const add = (source, points, used = {}) => (points ?? []).forEach((point, i) => {
    const skill = db.skills?.[point.skill];
    if (!skill) return;
    const level = skillLevel(db, pc, point.skill).total;
    if (level <= 0) return;
    const tu = Number(point.tu ?? skillTu(skill));
    const key = `${source}:${i}`;
    let reason = costBlocker(state, pc, tu);
    if (level < Number(point.minLevel ?? 1)) reason = `Needs ${label(skill)} level ${point.minLevel}.`;
    if (used[key]) reason = 'Already gathered here.';
    out.push({ key, source, point, skill: point.skill, level, tu, reason });
  });
  if (state.scene) add('encounter', db.encounters?.[state.scene.encounterId]?.gathering, state.scene.gathered ?? {});
  else if (!state.battle) add('location', db.locations?.[state.location]?.gathering);
  return out;
}

export function gather(ctx, pc, key) {
  const { db, state } = ctx;
  const option = gatheringOptions(db, state, pc).find((o) => o.key === key);
  if (!option) return 'Nothing to gather here.';
  if (option.reason) return option.reason;
  pay(pc, option.tu);
  if (option.source === 'encounter') (state.scene.gathered ??= {})[key] = true;
  const skill = db.skills[option.skill];
  ctx.log(`${option.point.text ? option.point.text.replace(/\{leader\}/gi, pc.name) : `${pc.name} spends some time ${verbing(skill)}`} (${costText(option.tu)}).`, 'skill', { kind: 'skills', id: option.skill });
  const drops = rollLucky(db, scaledCall(option.point, option.level), luckOf(db, pc), state); // the gatherer's own Luck
  const extraRoll = Number(classPerks(db, pc).gather?.[option.skill]?.extraRoll ?? 0); // a class perk: a second find
  if (extraRoll > 0 && random() < extraRoll) {
    const more = rollLucky(db, scaledCall(option.point, option.level), luckOf(db, pc), state);
    if (more.length) { ctx.log(`✨ ${pc.name}'s trained eye turns up something more.`, 'reward'); drops.push(...more); }
  }
  noteLuck(ctx, drops.lucky, pc === state.player ? null : pc.name);
  if (drops.length) giveDrops(ctx, drops);
  else ctx.log(`${pc.name} finds nothing useful this time.`, 'system');
  if (option.point.effects?.length) applyEffects(ctx, option.point.effects); // e.g. count fellings (Grimbark)
  return null;
}

/** "foraging" → "foraging"; a skill can set "verb" ("fishing the pond"). */
const verbing = (skill) => skill.verb ?? (skill.name ?? skill.id).toLowerCase();

// ---- Combat gathering ----

/**
 * What a skill finds on one killed monster: its own skillLoot, else its race's, else its mob type's. A layer can say
 * `false` for a skill to rule it out, e.g. slimes are Vermin but have no skin or bones: "skillLoot": { "skinning": false }.
 */
export function skillLootFor(db, monster, skillId) {
  for (const layer of [monster, db.races?.[monster?.race], db.mobTypes?.[monster?.type ?? monster?._raceType]]) {
    const v = layer?.skillLoot?.[skillId];
    if (v === false) return null;
    if (v) return v;
  }
  return null;
}

/** After a won battle: remember what was killed, for combat gathering. */
export function recordRemains(state, battle) {
  const kills = battle.combatants.filter((c) => c.side === 'enemy' && c.hp <= 0 && c.kind === 'monsters').map((c) => c.id);
  state.remains = kills.length ? { kills, used: {} } : null;
}

/** Combat-gathering skills usable on the current remains: [{ skill, level, tu, count, reason }]. */
export function remainsOptions(db, state, pc) {
  const r = state.remains;
  if (!r?.kills?.length || state.battle || state.scene) return [];
  return knownSkills(db, pc)
    .filter((id) => skillType(db.skills[id]) === 'combatGathering')
    .map((id) => {
      const count = r.kills.filter((m) => skillLootFor(db, db.monsters?.[m], id)).length;
      const tu = skillTu(db.skills[id]);
      const reason = r.used?.[id] ? 'Already done.' : costBlocker(state, pc, tu);
      return { skill: id, level: skillLevel(db, pc, id).total, tu, count, reason };
    })
    .filter((o) => o.count > 0);
}

export function gatherRemains(ctx, pc, skillId) {
  const { db, state } = ctx;
  const option = remainsOptions(db, state, pc).find((o) => o.skill === skillId);
  if (!option) return 'There is nothing here for that skill.';
  if (option.reason) return option.reason;
  pay(pc, option.tu);
  state.remains.used[skillId] = true;
  const skill = db.skills[skillId];
  ctx.log(`${pc.name} spends some time ${verbing(skill)} the fallen (${costText(option.tu)}).`, 'skill', { kind: 'skills', id: skillId });
  const drops = [];
  const luck = luckOf(db, pc); // the gatherer's own Luck
  let lucky = 0;
  for (const id of state.remains.kills) {
    const call = skillLootFor(db, db.monsters?.[id], skillId);
    if (!call) continue;
    const got = rollLucky(db, scaledCall(call, option.level), luck, state);
    if (got.lucky) lucky += 1;
    drops.push(...got);
  }
  noteLuck(ctx, lucky, pc === state.player ? null : pc.name);
  if (drops.length) giveDrops(ctx, mergeDrops(drops));
  else ctx.log(`${pc.name} finds nothing worth taking.`, 'system');
  return null;
}

function mergeDrops(drops) {
  const by = new Map();
  for (const d of drops) by.set(d.item, (by.get(d.item) ?? 0) + d.count);
  return [...by].map(([item, count]) => ({ item, count }));
}

// ---- Crafting ----

// Gem cutting: every uncut gem ("gem": { …, "cutsInto": "ruby", "cutLevel": 1 }) the party has is a Jewelcrafting
// recipe of its own, with no pattern item needed. Its id is "cut:<uncut gem id>".
export const CUT_SKILL = 'jewelcrafting';
export const CUT_PREFIX = 'cut:';

/** The recipe behind a pattern id: a pattern item's "pattern", or a gem-cutting recipe. */
export function patternOf(db, id) {
  if (String(id).startsWith(CUT_PREFIX)) {
    const uncutId = id.slice(CUT_PREFIX.length);
    const gem = db.items?.[uncutId]?.gem;
    if (!gem?.cutsInto || !db.items?.[gem.cutsInto]) return null;
    return { skill: CUT_SKILL, level: gem.cutLevel ?? 1, result: gem.cutsInto, components: [{ item: uncutId, count: 1 }], cutting: true };
  }
  return db.items?.[id]?.pattern ?? null;
}

/** Does this character know a recipe? (Gem cutting needs none.) */
export const knowsRecipe = (pc, id) => String(id).startsWith(CUT_PREFIX) || (pc?.recipes ?? []).includes(id);

/** Why this character can't learn this pattern now, or null. */
export function learnBlocker(db, pc, itemId) {
  const pattern = db.items?.[itemId]?.pattern;
  if (!pattern) return "That isn't a recipe.";
  if (!pc || pc.isPet) return 'Pets can\'t learn recipes.';
  if (pc.npc) return `${pc.name} is a companion: only the party's own characters learn recipes.`;
  if (pc.dead) return `${pc.name} is Dead.`;
  if ((pc.recipes ?? []).includes(itemId)) return `${pc.name} already knows it.`;
  const skill = db.skills?.[pattern.skill];
  const need = Math.max(1, Math.floor(Number(pattern.level ?? 1)));
  if (skillLevel(db, pc, pattern.skill).total < need) return `Needs ${label(skill, pattern.skill)} level ${need}.`;
  return null;
}

/** A PC learns the recipe from a pattern in the pack, which is used up. Returns an error message or null. */
export function learnRecipe(ctx, pc, itemId) {
  const { db, state } = ctx;
  if (!(state.inventory[itemId] > 0)) return "The party doesn't have that recipe.";
  const blocked = learnBlocker(db, pc, itemId);
  if (blocked) return blocked;
  (pc.recipes ??= []).push(itemId);
  state.inventory[itemId] -= 1;
  if (state.inventory[itemId] <= 0) delete state.inventory[itemId];
  const p = db.items[itemId].pattern;
  const what = p.enchant ? (db.gearModifiers?.[p.enchant]?.name ?? p.enchant) : label(db.items?.[p.result], p.result);
  ctx.log(`📖 ${pc.name} studies the ${label(db.items[itemId], itemId)} and learns to make ${what}. (The recipe is used up.)`, 'reward', { kind: 'items', id: itemId });
  return null;
}

/** Recipes a character knows for a crafting skill (plus gem cutting for Jewelcrafting, from uncut gems in the pack). */
export function patternsFor(db, state, skillId, pc = null) {
  const own = (pc?.recipes ?? []).filter((id) => db.items?.[id]?.pattern?.skill === skillId);
  const cuts = skillId === CUT_SKILL
    ? Object.keys(state.inventory).filter((id) => state.inventory[id] > 0 && db.items?.[id]?.gem?.cutsInto).map((id) => `${CUT_PREFIX}${id}`)
    : [];
  return [...own, ...cuts];
}

/**
 * Everything the crafting screen needs for one pattern, with the chosen optional components (indexes):
 * { pattern, level, chance, masterworkChance, missing: [{ item, need, have }], optional: [{ …, have, ok }], tu, reason }
 */
export function craftInfo(db, state, pc, patternId, chosen = []) {
  const pattern = patternOf(db, patternId);
  if (!pattern) return null;
  const skill = db.skills?.[pattern.skill];
  const level = skillLevel(db, pc, pattern.skill).total;
  const need = Math.max(1, Math.floor(Number(pattern.level ?? 1)));
  const above = level - need;
  const perk = { ...(classPerks(db, pc).craft?.[pattern.skill] ?? {}) }; // class perks (Potionmaker…)
  for (const b of pc?.buffs ?? []) { // buffs with "craft": { skill: { success, masterwork } } (the Forge-Kindled buff…)
    for (const [k, v] of Object.entries(db.buffs?.[b.id]?.craft?.[pattern.skill] ?? {})) perk[k] = Number(perk[k] ?? 0) + Number(v);
  }
  const chance = clamp(Number(pattern.successChance ?? CRAFT_BASE_CHANCE) + CRAFT_CHANCE_PER_LEVEL * above + Number(perk.success ?? 0), 0.05, Math.max(CRAFT_MAX_CHANCE, Math.min(1, CRAFT_MAX_CHANCE + Number(perk.success ?? 0))));
  const masterworkChance = clamp(MASTERWORK_BASE_CHANCE + MASTERWORK_PER_LEVEL * above + Number(perk.masterwork ?? 0), 0, MASTERWORK_MAX_CHANCE + Number(perk.masterwork ?? 0));
  const extraChance = clamp(Number(perk.extra ?? 0), 0, 1);
  // Components, counting chosen optional ones too (an item can be both).
  const needs = new Map();
  for (const c of pattern.components ?? []) needs.set(c.item, (needs.get(c.item) ?? 0) + Math.max(1, Number(c.count ?? 1)));
  const optional = (pattern.optional ?? []).map((o, i) => {
    const on = chosen.includes(i);
    if (on) needs.set(o.item, (needs.get(o.item) ?? 0) + Math.max(1, Number(o.count ?? 1)));
    return { ...o, index: i, on, have: state.inventory[o.item] ?? 0 };
  });
  const missing = [...needs].map(([item, n]) => ({ item, need: n, have: state.inventory[item] ?? 0 })).filter((m) => m.have < m.need);
  const tu = skillTu(skill);
  let reason = costBlocker(state, pc, tu);
  if (!skill) reason = 'Unknown skill.';
  else if (!knowsRecipe(pc, patternId)) reason = `${pc?.name ?? 'They'} hasn't learned this recipe.`;
  else if (level < need) reason = `Needs ${label(skill)} level ${need}.`;
  else if (missing.length) reason = 'Missing components.';
  return { pattern, skill, level, need, chance, masterworkChance, extraChance, needs: [...needs].map(([item, n]) => ({ item, need: n, have: state.inventory[item] ?? 0 })), optional, missing, tu, reason };
}

const RARITY_ORDER = Object.keys(RARITIES);
const nextRarity = (r) => RARITY_ORDER[Math.min(RARITY_ORDER.length - 1, RARITY_ORDER.indexOf(r ?? 'common') + 1)];

/** Add bonus objects ({ hp, mp, accuracy, dodge, damage, attributes }). */
export function mergeBonuses(a = {}, b = {}) {
  const out = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) {
    if (k === 'attributes') {
      out.attributes = { ...(out.attributes ?? {}) };
      for (const [ak, av] of Object.entries(v ?? {})) out.attributes[ak] = Number(out.attributes[ak] ?? 0) + Number(av);
    } else out[k] = Number(out[k] ?? 0) + Number(v);
  }
  return out;
}

/** The default masterwork improvement when a pattern doesn't set one. */
function defaultMasterwork(base) {
  if (base.type === 'gear') {
    const attributes = Object.fromEntries(Object.keys(base.bonuses?.attributes ?? {}).map((k) => [k, 1]));
    return { bonuses: { hp: 2, ...(Object.keys(attributes).length ? { attributes } : {}) } };
  }
  return base.use ? { charges: 1 } : {};
}

/**
 * The item a craft makes: the base item, or (with optional components or a masterwork) a variant registered in
 * db.items and state.craftedItems. Identical variants share an id, so they stack.
 */
export function craftedVariant(db, state, baseId, extras, masterwork, pattern) {
  if (!extras.length && !masterwork) return baseId;
  const base = db.items[baseId];
  const id = `${baseId}~${[...extras.map((o) => o.item).sort(), masterwork ? 'mw' : ''].filter(Boolean).join('+')}`;
  if (db.items[id]) return id;
  let bonuses = base.bonuses;
  let charges = Number(base.charges ?? 1);
  const parts = [];
  for (const o of extras) {
    if (o.bonuses) bonuses = mergeBonuses(bonuses, o.bonuses);
    if (o.charges) charges += Number(o.charges);
    if (o.name) parts.push(o.name);
  }
  let rarity = base.rarity ?? 'common';
  if (masterwork) {
    const mw = pattern.masterwork ?? defaultMasterwork(base);
    if (mw.bonuses) bonuses = mergeBonuses(bonuses, mw.bonuses);
    if (mw.charges) charges += Number(mw.charges);
    rarity = nextRarity(rarity);
  }
  const def = {
    ...base, id,
    name: `${masterwork ? 'Masterwork ' : ''}${parts.length ? `${parts.join(' ')} ` : ''}${base.name ?? baseId}`,
    rarity,
    ...(bonuses ? { bonuses } : {}),
    ...(base.use || base.charges ? { charges } : {}),
    value: Math.round(Number(base.value ?? 0) * (masterwork ? 1.5 : 1) + extras.reduce((s, o) => s + Number(db.items?.[o.item]?.value ?? 0) * Number(o.count ?? 1), 0)),
    crafted: { base: baseId, extras: extras.map((o) => o.item), masterwork: Boolean(masterwork) },
  };
  delete def._file;
  delete def._changed;
  (state.craftedItems ??= {})[id] = def;
  registerCrafted(db, { [id]: def });
  return id;
}

/** Put crafted item variants (from a save) into the database. */
/** A masterwork of an item, made outside crafting (a smith's commission): its variant id. */
export function masterworkOf(db, state, baseId) {
  const pattern = Object.values(db.items ?? {}).find((i) => i?.type === 'pattern' && i.pattern?.result === baseId)?.pattern ?? {};
  return craftedVariant(db, state, baseId, [], true, pattern);
}

export function registerCrafted(db, items = {}) {
  for (const [id, def] of Object.entries(items ?? {})) db.items[id] = { ...def, id, _file: '(crafted)', _crafted: true };
}

export function craft(ctx, pc, patternId, chosen = [], rng = random) {
  const { db, state } = ctx;
  const info = craftInfo(db, state, pc, patternId, chosen);
  if (!info) return "That isn't a pattern.";
  if (info.pattern.enchant) return 'Choose a piece of gear to enchant.';
  if (info.reason) return info.reason;
  pay(pc, info.tu);
  const result = db.items[info.pattern.result];
  const name = label(result, info.pattern.result);
  if (rng() >= info.chance) {
    ctx.log(`${pc.name} tries to make ${name}, but it doesn't come out right. (${costText(info.tu)}; the materials are safe.)`, 'hurt', { kind: 'skills', id: info.pattern.skill });
    return null;
  }
  for (const n of info.needs) {
    const left = (state.inventory[n.item] ?? 0) - n.need;
    if (left > 0) state.inventory[n.item] = left;
    else delete state.inventory[n.item];
    trimCharges(state, n.item);
  }
  const masterwork = rng() < info.masterworkChance;
  const used = info.optional.filter((o) => o.on);
  const id = craftedVariant(db, state, info.pattern.result, used, masterwork, info.pattern);
  const extra = info.extraChance > 0 && rng() < info.extraChance; // a class perk: one more from the same materials
  const count = Math.max(1, Math.floor(Number(info.pattern.count ?? 1))) + (extra ? 1 : 0);
  state.inventory[id] = (state.inventory[id] ?? 0) + count;
  // Optional components with "modifier" give gear that modifier ("Leather Cap of the Wolf").
  const mods = db.items[id]?.type === 'gear' ? [...new Set(used.map((o) => o.modifier).filter((m) => db.gearModifiers?.[m]))] : [];
  queueModifiers(state, id, mods, count);
  discover(ctx, 'items', id, { quiet: true });
  const made = mods.length ? modifiedName(db, label(db.items[id], id), mods) : label(db.items[id], id);
  ctx.log(`${masterwork ? 'A masterwork! ' : ''}${pc.name} crafts ${made}${count > 1 ? ` ×${count}` : ''} (${costText(info.tu)}).`, masterwork ? 'levelup' : 'reward', { kind: 'items', id });
  if (extra) ctx.log(`✨ ${pc.name} gets one more out of the same materials.`, 'reward', { kind: 'items', id });
  return null;
}

// ---- Other skills ----

/** Can this character use an "other" skill now? { tu, mp, chance, level, reason } */
export function skillUseInfo(db, state, pc, skillId) {
  const skill = db.skills?.[skillId];
  const level = skillLevel(db, pc, skillId).total;
  const use = skill?.use ?? {};
  const tu = skillTu(skill);
  const mp = Math.max(0, Number(use.mp ?? 0));
  const chance = clamp(Number(use.chance ?? 1) + Number(use.chancePerLevel ?? 0) * Math.max(0, level - 1), 0, 1);
  let reason = costBlocker(state, pc, tu, mp);
  if (!skill || skillType(skill) !== 'other' || !use.effects?.length) reason = 'This skill is used elsewhere.';
  else if (level <= 0) reason = `${pc?.name ?? 'This character'} doesn't know this skill.`;
  else if (use.effects.some((e) => e?.type === 'revive') && !deadMembers(state).length) reason = 'No one in the party is Dead.';
  return { skill, tu, mp, chance, level, reason };
}

/** Use an "other" skill. runOnPc(effects) applies battle-style effects to the character (see game.js onPlayer). */
export function useSkill(ctx, pc, skillId, runOnPc, rng = random) {
  const info = skillUseInfo(ctx.db, ctx.state, pc, skillId);
  if (info.reason) return info.reason;
  pay(pc, info.tu, info.mp);
  const name = label(info.skill, skillId);
  if (rng() >= info.chance) {
    ctx.log(info.skill.use.failText ?? `${pc.name} attempts ${name}, but it fails (${costText(info.tu, info.mp)}).`, 'hurt', { kind: 'skills', id: skillId });
    return null;
  }
  ctx.log(`${info.skill.use.text ?? `${pc.name} uses ${name}.`} (${costText(info.tu, info.mp)})`, 'skill', { kind: 'skills', id: skillId });
  ctx.skillLevel = info.level; // for effects that scale with the skill (summonCompanion)
  try { runOnPc(info.skill.use.effects); } finally { ctx.skillLevel = null; }
  return null;
}

// ---- Companions (summonCompanion) ----

/**
 * Monsters a companion can be called from: normal-rank monsters in this location's battle encounters
 * whose base level is at most the skill level.
 */
export function companionCandidates(db, state, level) {
  const ids = new Set();
  for (const row of db.locations?.[state.location]?.encounters ?? []) {
    const enc = db.encounters?.[row.id];
    if (enc?.type !== 'battle') continue;
    for (const id of [...monsterList(enc), ...encounterTable(db, enc).map((r) => r.id)]) ids.add(id);
  }
  return [...ids].filter((id) => {
    const m = db.monsters?.[id];
    return m && rankOf(m) === rankOf(null) && Math.max(1, Number(m.level ?? 0)) <= Math.max(1, level);
  });
}

/** Effect { "type": "summonCompanion", "battles": 3 }: a monster from here joins the party for a few battles. */
export function summonCompanion(ctx, e) {
  const { db, state } = ctx;
  const level = Math.max(1, ctx.skillLevel ?? Number(e.level ?? 1));
  const pool = companionCandidates(db, state, level);
  if (!pool.length) { ctx.log('No creature answers the call here.', 'system'); return; }
  const id = pool[Math.floor(random() * pool.length)];
  const m = db.monsters[id];
  const lvl = Math.max(Math.floor(Number(m.level ?? 0)), level); // it arrives at the caller's skill level
  const battles = Math.max(1, Math.floor(Number(e.battles ?? COMPANION_BATTLES)));
  const maxHp = derive(creatureSheet(m, { level: lvl })).maxHp;
  state.party.companions = [{ id, level: lvl, battles, hp: maxHp }]; // one companion at a time: a new call replaces the old
  discover(ctx, 'monsters', id, { quiet: true });
  ctx.log(`A ${label(m, id)} (level ${lvl}) answers the call and joins the party for ${battles} battle${battles === 1 ? '' : 's'}.`, 'reward', { kind: 'monsters', id });
}
