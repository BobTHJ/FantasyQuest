// ============================================================================
//  SKILLS — abilities used outside battle by spending a character's TU.
// ============================================================================
//
// A skill (content/skills/):
//   { "id": "foraging", "name": "Foraging", "icon": "🌿", "type": "gathering", "tu": 1 }
//   type: gathering | combatGathering | crafting | other | passive (always on, e.g. Leadership; see party.js).  tu = TU per use (default 1). No level cap.
//
// Skill level = levels learned (skill potions: effect { "type": "learnSkill", "skill": "alchemy" }; learning a
// skill again raises its level) + levels from class abilities ("skills": [{ "skill": "foraging", "levels": 1 }],
// × times received) + gear and party-talent bonuses ("skillBonuses": { "foraging": 1 }; "trainedSkillBonuses" count only
// for skills the character has trained at least one level in) + buffs ("skillBonuses" on a
// buff definition, e.g. a skill potion's 24-hour +1). Any level, trained or bonus, lets a character use the skill.
// Only trained levels count toward training costs (skillTraining.js).
//
// GATHERING: locations and story encounters can be gathering points:
//   "gathering": [{ "skill": "foraging", "table": "forest_forage", "rolls": 1, "extraRollChance": 0.1, "tu": 1, "level": 1,
//                   "effects": [...] }]   (optional: story effects after each use, e.g. a record that wakes a boss)
//   Each use rolls the loot table, with more rolls / better odds at higher skill levels (see scaledCall).
//   "level" is the spot's level (default 1). There's no minimum skill level: each loot roll succeeds with
//   gatherOdds(skill level, spot level) = 70% at the spot's level, −20% per level below it, +5% per level above (0–100%).
//   A location's points can be used whenever the party is there (not mid-encounter); an encounter's once per visit.
//
// COMBAT GATHERING: after winning a battle, the remains can be gathered from (until the next Explore, travel or
// encounter). Mob types (or monsters, to override) list what each skill finds per creature killed:
//   "skillLoot": { "skinning": { "table": "wolf_hides" }, "butchering": { "table": "beast_meat" } }
//
// CRAFTING: pattern items ("type": "pattern") hold a recipe. A PC USES one from the pack to LEARN it (learnRecipe): only a
//   PC (not a companion or pet) with the pattern's skill at its level or higher, who doesn't know it yet; the pattern is
//   used up and the recipe is that PC's for good (pc.recipes = [pattern ids]). A PC can only craft recipes they know
//   (gem cutting, below, needs a cut pattern: one recipe covers every stone of its tier).
//   "pattern": { "skill": "alchemy", "level": 1, "result": "healing_draught", "count": 1,
//                "components": [{ "item": "herb", "count": 3 }],
//                "optional":   [{ "item": "honeycomb", "count": 1, "name": "Honeyed", "charges": 1, "bonuses": { … } },
//                               { "item": "fine_whetstone", "count": 1, "success": 0.1, "loss": -0.02 },  (odds only)
//                               { "item": "geode_shell", "count": 1, "name": "Geode-Set", "sockets": 1 },  (gear: +1 gem socket)
//                               { "item": "quickpowder", "count": 1, "name": "Quick", "useCost": -1 },  (battle items: −1 AP to use, at least 1)
//                               { "item": "glowcap", "count": 2, "name": "Strong", "potency": 0.25 },  (potions: heal / restore MP 25% more)
//                               { "item": "thyme", "count": 2, "name": "Slow-Cooked", "buffDuration": 0.5 },  (its buffs last 50% longer)
//                               { "item": "saltpeter", "count": 1, "extraCount": 1 },  (one more made; no variant)
//                               { "item": "tyrant_iron", "count": 1, "name": "Tempered", "breakResist": 0.5, "taintResist": 1 },  (gear:
//                                 half as likely to break; ignores 1 Taint)
//                               { "item": "rift_phosphor", "count": 1, "randomModifier": true }],  (gear: a random modifier that fits)
//                Bonuses can be anything gear gives: skills ({ "skills": { "fishing": 1 } } on a tool), Light (lightFloor,
//                lightSave on a lamp), spellPower, threat, initiative…
//                "successChance": 0.7, "masterwork": { "bonuses": { … }, "charges": 1 } }
//   ONE ROLL, four outcomes (craftOdds). At the pattern's level, with the default "successChance" 0.7:
//     5% fail and LOSE the components · 25% fail and KEEP them · 69% success · 1% masterwork (part of the 70% success)
//   Each skill level ABOVE the pattern: −1% lose, +5% success, +1% masterwork.
//   Each level BELOW it (a PC may learn and try patterns above their skill): +5% lose, −10% success, −1% masterwork
//   (to 0%). The rest of the 100% is "fail, keep the components". Class perks, buffs and worn gear add to these:
//   "craft": { "<skill>" or "all": { "success": 0.05, "masterwork": 0.02, "loss": -0.03, "extra": 0.25 } }
//   ("extra": after a success, a chance of one more from the same materials).
//   MASTERWORK applies to GEAR and cut GEMS (a gem's socket stats ×1.5 the same way): every positive stat ×1.5, rounded up (bonuses, attack damage, proc chances,
//   skill bonuses), one rarity step up, "Masterwork …". USABLE items get +1 charge instead ("… (+1 charge)").
//   Anything else has no masterwork (that share is a plain success), unless the pattern has a "masterwork" block,
//   which then replaces the default for any item: its bonuses/charges are added. Optional components the player
//   includes add their bonuses/charges. Improved results are new item variants, saved with the game
//   (state.craftedItems) and registered in db.items.
//
// OTHER: skills with "use": { "mp": 5, "chance": 0.5, "chancePerLevel": 0.1, "effects": [...], "failText": "…" }
//   used from the character's Skills tab. Effects are battle-style effects on the user (heal, addBuff…) or story
//   effects (giveItem…), plus "summonCompanion" (calls a monster from this location to fight for the party).

import { checkAll } from './conditions.js';
import { encounterTable } from './mobTables.js';
import { applyUseEffects } from './combat/useItem.js';
import { classLevel, classPerks, timesReceived } from './classes.js';
import { applyEffects, discover, giveDrops, label } from './effects.js';
import { noteLuck, luckOf, rollLucky } from './luck.js';
import { RARITIES } from './rarity.js';
import { accrueTime, spendTu } from './time.js';
import { freeText, skillTuCost, spendFreeUse } from './freeUses.js';
import { trimCharges, USE_COST } from './itemUse.js';
import { creatureSheet, derive, rankOf } from './combat/rules.js';
import { monsterList } from './encounters.js';
import { random } from './rng.js';
import { record } from './records.js';
import { featSum } from './feats.js';
import { deadMembers, partyMembers } from './party.js';
import { playerSheet } from './gear.js';
import { isGranted, removeBuff } from './buffs.js';
import { FIRST_AID_BANDAGE, FIRST_AID_HEAL_PER_LEVEL, firstAidCure, lockOdds, trackOdds } from './partySkills.js';
import { eligibleModifiers, modifiedName, modifierWeight, queueModifiers } from './gearModifiers.js';
import { BREAK_CHANCE } from './gearInstances.js';
import { activeSetTiers } from './itemSets.js';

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
// Crafting odds (craftOdds): at the pattern's level, then per skill level above it and per level below it.
export const CRAFT_BASE_CHANCE = 0.7;          // success at exactly the pattern's level (a pattern's "successChance")
export const CRAFT_LOSS_CHANCE = 0.05;         // fail and lose the components
export const MASTERWORK_BASE_CHANCE = 0.01;    // a masterwork (part of the success chance)
export const CRAFT_ABOVE = { loss: -0.01, success: 0.05, masterwork: 0.01 };
export const CRAFT_BELOW = { loss: 0.05, success: -0.10, masterwork: -0.01 };
export const MASTERWORK_SCALE = 1.5;           // a masterwork's stats (and a masterwork enchantment's)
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
  const base = learned + classes; // skills have no level cap
  // Buffs with "skillBonuses" (skill potions): always count, known skill or not, until they run out.
  let buff = 0;
  const now = Date.now();
  for (const b of pc?.buffs ?? []) {
    if (b?.expiresAt != null && b.expiresAt <= now) continue;
    buff += Number(db.buffs?.[b?.id]?.skillBonuses?.[skillId] ?? 0) * Math.max(1, Number(b?.stacks ?? 1));
  }
  let gear = 0;
  // Gear and party talents: "skillBonuses" always count (any level, trained or bonus, lets a character use a skill);
  // "trainedSkillBonuses" (the broad +1-to-every-skill pieces) only for skills the character has trained a level in.
  const trained = learned > 0;
  const add = (src) => Number(src?.skillBonuses?.[skillId] ?? 0) + (trained ? Number(src?.trainedSkillBonuses?.[skillId] ?? 0) : 0);
  for (const id of Object.values(pc?.equipment ?? {})) gear += add(db.items?.[id]);
  for (const t of pc?.talents ?? []) gear += add(db.talents?.[t]); // party talents
  for (const id of pc?.feats?.lit ?? []) gear += add(db.feats?.[id]) * Math.max(1, Number(pc.feats.ranks?.[id] ?? 1)); // the character's own feats (×rank)
  for (const { tier } of activeSetTiers(db, pc)) gear += add(tier); // gear sets
  gear += add(db.races?.[pc?.race]); // a race's knack (Deep Gnomes: Mining and Jewelcrafting)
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
  const before = skillLevel(ctx.db, pc, skillId);
  const n = Math.max(1, Math.floor(Number(levels) || 1));
  const name = label(skill, skillId);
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

/** "−2 TU, −3 MP"; with free (the free uses left before this one), "free use, 1 more today" instead of the TU. */
export const costText = (tu, mp = 0, free = null) => [free ? freeText(free) : tu && `−${tu} TU`, mp && `−${mp} MP`].filter(Boolean).join(', ');

/** Pay a skill's cost, spending a free use if this one is free. */
export function payFor(pc, info, skillId) {
  pay(pc, info.tu, info.mp ?? 0);
  if (info.free) spendFreeUse(pc, skillId);
}

import { lightBand, lightHere } from './light.js';
// ---- Gathering ----

/** A gathering point's loot call, improved for the skill level. */
export const GATHER_BASE_ODDS = 0.7;
export const GATHER_ODDS_BELOW = 0.2;  // lost per skill level below the spot
export const GATHER_ODDS_ABOVE = 0.05; // gained per skill level above it
/** A gathering spot's level ("level", or the old "minLevel"; default 1). */
export const spotLevel = (point) => Math.max(0, Number(point?.level ?? point?.minLevel ?? 1));
/** Chance each loot roll at a spot finds something. */
export function gatherOdds(level, spot) {
  const d = level - spot;
  return clamp(GATHER_BASE_ODDS + (d >= 0 ? GATHER_ODDS_ABOVE * d : GATHER_ODDS_BELOW * d), 0, 1);
}

export function scaledCall(point, level) {
  const above = Math.max(0, level - 1);
  return {
    ...(point.table ? { table: point.table } : { entries: point.entries ?? [] }),
    rollChance: gatherOdds(level, spotLevel(point)), // each roll finds something only this often
    rolls: Math.max(1, Math.floor(Number(point.rolls ?? 1))) + Math.floor(above / GATHER_ROLL_EVERY),
    extraRollChance: clamp(Number(point.extraRollChance ?? 0) + GATHER_EXTRA_PER_LEVEL * above, 0, 1),
  };
}

/**
 * Gathering points the party can use here and now:
 * [{ key, source: 'location' | 'encounter', point, skill, level, spot, odds, tu, reason }] (reason = why it can't be used;
 * odds = the chance each loot roll finds something).
 * Only skills the character knows are listed.
 */
export function gatheringOptions(db, state, pc) {
  const out = [];
  const add = (source, points, used = {}) => (points ?? []).forEach((point, i) => {
    const skill = db.skills?.[point.skill];
    if (!skill) return;
    const level = skillLevel(db, pc, point.skill).total;
    if (level <= 0 && !skill.untrained) return; // a skill marked "untrained" would let anyone try (none is, for now)
    const cost = skillTuCost(db, pc, point.skill, Number(point.tu ?? skillTu(skill)));
    const tu = cost.tu;
    const key = `${source}:${i}`;
    let reason = costBlocker(state, pc, tu);
    const lock = skill.check === 'lock';
    if (used[key]) reason = lock ? 'Already tried this lock.' : 'Already gathered here.';
    const odds = lock ? lockOdds(level, spotLevel(point)) : gatherOdds(level, spotLevel(point));
    out.push({ key, source, point, skill: point.skill, level, spot: spotLevel(point), odds, lock, tu, free: cost.free, freeLeft: cost.left, baseTu: cost.baseTu, reason });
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
  payFor(pc, option, option.skill);
  if (option.source === 'encounter') (state.scene.gathered ??= {})[key] = true;
  const skill = db.skills[option.skill];
  if (option.lock) return pickSpotLock(ctx, pc, option);
  ctx.log(`${option.point.text ? option.point.text.replace(/\{leader\}/gi, pc.name) : `${pc.name} spends some time ${verbing(skill)}`} (${costText(option.tu, 0, option.free && option.freeLeft)}).`, 'skill', { kind: 'skills', id: option.skill });
  const drops = rollLucky(db, scaledCall(option.point, option.level), luckOf(db, pc), state); // the gatherer's own Luck
  const extraRoll = Number(classPerks(db, pc).gather?.[option.skill]?.extraRoll ?? 0); // a class perk: a second find
  if (extraRoll > 0 && random() < extraRoll) {
    const more = rollLucky(db, scaledCall(option.point, option.level), luckOf(db, pc), state);
    if (more.length) { ctx.log(`✨ ${pc.name}'s trained eye turns up something more.`, 'reward'); drops.push(...more); }
  }
  if (lightHere(db, state) && lightBand(db, state).id === 'bright') { // dark zones: a bright lamp shows more (light.js)
    const more = rollLucky(db, scaledCall(option.point, option.level), luckOf(db, pc), state);
    if (more.length) { ctx.log(`🔆 In the lamplight ${pc.name} spots more.`, 'reward'); drops.push(...more); }
  }
  noteLuck(ctx, drops.lucky, pc === state.player ? null : pc.name);
  const extraFind = featSum(db, pc, 'gatherExtra'); // feats: a chance of one more
  if (drops.length && extraFind > 0 && Math.random() < extraFind) { drops.push({ ...drops[0], count: 1 }); ctx.log(`✨ ${pc.name}'s knack turns up one more.`, 'reward'); }
  if (drops.length) giveDrops(ctx, drops);
  else ctx.log(`${pc.name} finds nothing useful this time.`, 'system');
  if (option.point.effects?.length) applyEffects(ctx, option.point.effects); // e.g. count fellings (Grimbark)
  return null;
}

/**
 * A lock in an encounter ("gathering": [{ "skill": "lockpicking", "level": 6, "table": "…", "rolls": 1 }]): one try, at
 * lockOdds (partySkills.js). Success rolls the table (every roll finds something); failure leaves the lock shut.
 */
function pickSpotLock(ctx, pc, option) {
  const { db, state } = ctx;
  const p = option.point;
  ctx.log(`${p.text ? p.text.replace(/\{leader\}/gi, pc.name) : `${pc.name} works at the lock`} (${costText(option.tu, 0, option.free && option.freeLeft)}).`, 'skill', { kind: 'skills', id: option.skill });
  if (random() >= option.odds) {
    ctx.log(p.failText?.replace(/\{leader\}/gi, pc.name) ?? `The pins won't set. ${pc.name} can't get it open.`, 'hurt', { kind: 'skills', id: option.skill });
    if (p.failEffects?.length) applyEffects(ctx, p.failEffects);
    return null;
  }
  ctx.log(p.successText?.replace(/\{leader\}/gi, pc.name) ?? `🔓 Click. The lock gives.`, 'reward', { kind: 'skills', id: option.skill });
  if (state.scene) {
    (state.scene.marks ??= {})[p.mark ?? 'lockOpened'] = true; // choices can check { "type": "sceneMark" }
    const enc = db.encounters?.[state.scene.encounterId];
    if (enc?.choices?.length) { // re-check the encounter's choices: "Break it open" goes once the lock is picked
      const left = enc.choices.filter((c) => checkAll(state, c.conditions, { db })).map(({ conditions, ...c }) => c);
      state.scene.choices = left.length ? left : [{ label: 'Continue', echo: false }];
    }
  }
  const call = { ...(p.table ? { table: p.table } : { entries: p.entries ?? [] }), rollChance: 1, rolls: Math.max(1, Math.floor(Number(p.rolls ?? 1))) };
  const drops = rollLucky(db, call, luckOf(db, pc), state);
  noteLuck(ctx, drops.lucky, pc === state.player ? null : pc.name);
  if (drops.length) giveDrops(ctx, drops);
  if (p.effects?.length) applyEffects(ctx, p.effects);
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
      const cost = skillTuCost(db, pc, id, skillTu(db.skills[id]));
      const tu = cost.tu;
      const reason = r.used?.[id] ? 'Already done.' : costBlocker(state, pc, tu);
      return { skill: id, level: skillLevel(db, pc, id).total, tu, free: cost.free, freeLeft: cost.left, baseTu: cost.baseTu, count, reason };
    })
    .filter((o) => o.count > 0);
}

export function gatherRemains(ctx, pc, skillId) {
  const { db, state } = ctx;
  const option = remainsOptions(db, state, pc).find((o) => o.skill === skillId);
  if (!option) return 'There is nothing here for that skill.';
  if (option.reason) return option.reason;
  payFor(pc, option, skillId);
  state.remains.used[skillId] = true;
  const skill = db.skills[skillId];
  ctx.log(`${pc.name} spends some time ${verbing(skill)} the fallen (${costText(option.tu, 0, option.free && option.freeLeft)}).`, 'skill', { kind: 'skills', id: skillId });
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

// Gem cutting: uncut stones ("gem": { "color", "tier": 1–3, "bonuses", "cuts": { "brilliant": "<cut gem id>", … } })
// are cut with a CUT PATTERN ("pattern": { "skill": "jewelcrafting", "level": 4, "cut": "brilliant", "tier": 2,
// "components": [] }): one learned pattern cuts every stone of its tier that way. Each (pattern, stone) pair the party
// can make is a recipe of its own, id "cut:<pattern id>:<uncut stone id>": the stone is its first component.
export const CUT_SKILL = 'jewelcrafting';
export const CUT_PREFIX = 'cut:';
export const GEM_CUTS = ['brilliant', 'cabochon', 'step', 'rose', 'trillion'];

/** The cut pattern and stone behind a "cut:" id: { patternId, stoneId } or null. */
export function cutParts(id) {
  if (!String(id).startsWith(CUT_PREFIX)) return null;
  const [patternId, stoneId] = id.slice(CUT_PREFIX.length).split(':');
  return stoneId ? { patternId, stoneId } : null;
}

/** Stones a cut pattern can cut: uncut gems of its tier with that cut. */
export const stonesFor = (db, cutPattern) => Object.values(db.items ?? {})
  .filter((i) => i?.gem?.cuts?.[cutPattern?.cut] && Number(i.gem.tier ?? 1) === Number(cutPattern.tier ?? 1)).map((i) => i.id);

/** The recipe behind a pattern id: a pattern item's "pattern", or a gem-cutting recipe ("cut:<pattern>:<stone>"). */
export function patternOf(db, id) {
  const parts = cutParts(id);
  if (parts) {
    const cp = db.items?.[parts.patternId]?.pattern;
    const result = db.items?.[parts.stoneId]?.gem?.cuts?.[cp?.cut];
    if (!cp?.cut || !result || !db.items?.[result] || Number(db.items[parts.stoneId].gem.tier ?? 1) !== Number(cp.tier ?? 1)) return null;
    return { ...cp, result, components: [{ item: parts.stoneId, count: 1 }, ...(cp.components ?? [])], cutting: true, cutPattern: parts.patternId, stone: parts.stoneId };
  }
  return db.items?.[id]?.pattern ?? null;
}

/** Does this character know a recipe? (A gem cut: its cut pattern.) */
export const knowsRecipe = (pc, id) => (pc?.recipes ?? []).includes(cutParts(id)?.patternId ?? id);

/** Why this character can't learn this pattern now, or null. */
export function learnBlocker(db, pc, itemId) {
  const pattern = db.items?.[itemId]?.pattern;
  if (!pattern) return "That isn't a recipe.";
  if (!pc || pc.isPet) return 'Pets can\'t learn recipes.';
  if (pc.npc) return `${pc.name} is a companion: only the party's own characters learn recipes.`;
  if (pc.dead) return `${pc.name} is Dead.`;
  if ((pc.recipes ?? []).includes(itemId)) return `${pc.name} already knows it.`;
  const skill = db.skills?.[pattern.skill];
  // A pattern above the PC's skill can be learned (and tried, at worse odds: craftOdds); the skill itself is needed.
  if (skillLevel(db, pc, pattern.skill).total <= 0) return `${pc.name} doesn't know ${label(skill, pattern.skill)}.`;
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
  const what = p.enchant ? (db.gearModifiers?.[p.enchant]?.name ?? p.enchant)
    : p.cut ? `the ${p.cut} cut for tier-${p.tier ?? 1} stones` : label(db.items?.[p.result], p.result);
  ctx.log(`📖 ${pc.name} studies the ${label(db.items[itemId], itemId)} and learns to make ${what}. (The recipe is used up.)`, 'reward', { kind: 'items', id: itemId });
  return null;
}

/**
 * Recipes a character knows for a crafting skill. A cut pattern becomes one "cut:<pattern>:<stone>" recipe per stone of
 * its tier in the pack; with none in the pack, the cut pattern's own id (shown as "no stones to cut").
 */
export function patternsFor(db, state, skillId, pc = null) {
  const out = [];
  for (const id of (pc?.recipes ?? []).filter((r) => db.items?.[r]?.pattern?.skill === skillId)) {
    const p = db.items[id].pattern;
    if (!p.cut) { out.push(id); continue; }
    const held = stonesFor(db, p).filter((s) => (state.inventory?.[s] ?? 0) > 0);
    if (held.length) out.push(...held.map((s) => `${CUT_PREFIX}${id}:${s}`));
    else out.push(id);
  }
  return out;
}

/** Odds keys that perks, worn gear and optional components can add to (craftOdds, plus "extra"). */
export const ODDS_KEYS = ['success', 'masterwork', 'loss', 'extra'];
/** Does an optional component change the item made (a variant), or only the odds? */
export const changesResult = (o) => Boolean(o?.name || o?.bonuses || o?.charges || o?.modifier || o?.sockets || o?.useCost || o?.potency || o?.buffDuration || o?.breakResist || o?.taintResist || o?.randomModifier);

/** Crafting perks for a skill: class perks (Potionmaker…), buffs (Forge-Kindled…) and worn gear, each
 *  "craft": { "<skill>" or "all": { success, masterwork, loss, extra } }, added together. */
export function craftPerks(db, pc, skillId) {
  const perk = {};
  const add = (block) => { for (const key of [skillId, 'all']) for (const [k, v] of Object.entries(block?.[key] ?? {})) perk[k] = Number(perk[k] ?? 0) + Number(v); };
  add(classPerks(db, pc).craft);
  for (const b of pc?.buffs ?? []) add(db.buffs?.[b.id]?.craft);
  for (const id of new Set(Object.values(pc?.equipment ?? {}))) if (id) add(db.items?.[id]?.craft);
  return perk;
}

/** What a masterwork of this pattern's result is: 'custom' (the pattern's own block), 'gear' (stats ×1.5),
 *  'charge' (a usable item: +1 charge) or null (no masterwork: other items, enchantments handled in enchanting.js). */
export function masterworkKind(db, pattern) {
  if (pattern?.masterwork) return 'custom';
  if (pattern?.enchant) return 'gear';
  const result = db.items?.[pattern?.result];
  if (result?.type === 'gear') return 'gear';
  if (result?.gem) return 'gem'; // a cut gem: its socket stats ×1.5
  if (result?.use) return 'charge';
  return null;
}

/**
 * A crafting station (a location's "craftBonus"): { "skills": ["blacksmithing"], "level": 2, "masterwork": 0.04,
 * "conditions"?: [...] } (only while they pass, e.g. the Great Forge while it is lit). Crafting those skills there adds
 * the levels (better odds, and patterns a little above the crafter's skill) and the masterwork chance. A pattern with
 * "station": "<location>" can only be made there (while the station's conditions pass).
 */
export function stationHere(db, state, locId = state?.location) {
  if (state?.location !== locId) return false;
  const cb = db.locations?.[locId]?.craftBonus;
  return !cb?.conditions?.length || checkAll(state, cb.conditions, { db });
}
export function stationBonus(db, state, skillId) {
  const cb = db.locations?.[state?.location]?.craftBonus;
  if (!cb || !(cb.skills ?? []).includes(skillId) || !stationHere(db, state)) return { level: 0, masterwork: 0, name: null };
  return { level: Number(cb.level ?? 0), masterwork: Number(cb.masterwork ?? 0), name: db.locations[state.location].name };
}

/**
 * The odds of one craft roll: { loss, keep, success, masterwork, plain } (loss + keep + success = 1; masterwork is the
 * part of success that comes out as a masterwork; plain = success − masterwork). above = skill level − pattern level.
 */
export function craftOdds(pattern, above, perk = {}, mwKind = 'gear') {
  const step = above >= 0 ? CRAFT_ABOVE : CRAFT_BELOW;
  const n = Math.abs(above);
  const success = clamp(Number(pattern?.successChance ?? CRAFT_BASE_CHANCE) + step.success * n + Number(perk.success ?? 0), 0, 1);
  const loss = clamp(CRAFT_LOSS_CHANCE + step.loss * n + Number(perk.loss ?? 0), 0, 1 - success); // success comes first
  const masterwork = mwKind ? clamp(MASTERWORK_BASE_CHANCE + step.masterwork * n + Number(perk.masterwork ?? 0), 0, success) : 0;
  const r = (x) => Math.round(x * 1e6) / 1e6;
  return { loss: r(loss), keep: r(1 - success - loss), success: r(success), masterwork: r(masterwork), plain: r(success - masterwork) };
}

/**
 * Everything the crafting screen needs for one pattern, with the chosen optional components (indexes):
 * { pattern, level, need, odds (craftOdds), mwKind, chance (= odds.success), masterworkChance, missing: [{ item, need, have }], optional: [{ …, have, ok }], tu, reason }
 */
export function craftInfo(db, state, pc, patternId, chosen = []) {
  const pattern = patternOf(db, patternId);
  if (!pattern) return null;
  const skill = db.skills?.[pattern.skill];
  const station = stationBonus(db, state, pattern.skill);
  const level = skillLevel(db, pc, pattern.skill).total + station.level;
  const need = Math.max(1, Math.floor(Number(pattern.level ?? 1)));
  const above = level - need;
  const perk = craftPerks(db, pc, pattern.skill);
  if (station.masterwork) perk.masterwork = Number(perk.masterwork ?? 0) + station.masterwork;
  // Components, counting chosen optional ones too (an item can be both).
  const needs = new Map();
  for (const c of pattern.components ?? []) needs.set(c.item, (needs.get(c.item) ?? 0) + Math.max(1, Number(c.count ?? 1)));
  const optional = (pattern.optional ?? []).map((o, i) => {
    const on = chosen.includes(i);
    if (on) {
      needs.set(o.item, (needs.get(o.item) ?? 0) + Math.max(1, Number(o.count ?? 1)));
      for (const k of ODDS_KEYS) if (o[k]) perk[k] = Number(perk[k] ?? 0) + Number(o[k]); // an optional that helps the odds
    }
    return { ...o, index: i, on, have: state.inventory[o.item] ?? 0 };
  });
  const mwKind = masterworkKind(db, pattern);
  const odds = craftOdds(pattern, above, perk, mwKind);
  const chance = odds.success;
  const masterworkChance = odds.masterwork;
  const extraChance = clamp(Number(perk.extra ?? 0), 0, 1);
  const missing = [...needs].map(([item, n]) => ({ item, need: n, have: state.inventory[item] ?? 0 })).filter((m) => m.have < m.need);
  const cost = skillTuCost(db, pc, pattern.skill, skillTu(skill));
  const tu = cost.tu;
  let reason = costBlocker(state, pc, tu);
  if (!skill) reason = 'Unknown skill.';
  else if (!knowsRecipe(pc, patternId)) reason = `${pc?.name ?? 'They'} hasn't learned this recipe.`;
  else if (level <= 0) reason = `${pc?.name ?? 'They'} doesn't know ${label(skill)}.`;
  else if (missing.length) reason = 'Missing components.';
  if (!reason && pattern.station && !stationHere(db, state, pattern.station)) reason = `Only at ${label(db.locations?.[pattern.station], pattern.station)}${db.locations?.[pattern.station]?.craftBonus?.conditions?.length ? ', while it is working' : ''}.`;
  return { pattern, skill, level, station, need, odds, mwKind, lossChance: odds.loss, keepChance: odds.keep, chance, masterworkChance, extraChance, needs: [...needs].map(([item, n]) => ({ item, need: n, have: state.inventory[item] ?? 0 })), optional, missing, tu, free: cost.free, freeLeft: cost.left, baseTu: cost.baseTu, reason };
}

const RARITY_ORDER = Object.keys(RARITIES);
const nextRarity = (r) => RARITY_ORDER[Math.min(RARITY_ORDER.length - 1, RARITY_ORDER.indexOf(r ?? 'common') + 1)];

/** Add bonus objects ({ hp, mp, accuracy, dodge, damage, attributes }). */
export function mergeBonuses(a = {}, b = {}) {
  const out = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = mergeBonuses(out[k] && typeof out[k] === 'object' ? out[k] : {}, v); // attributes, skills, damageTypes.fire…
    else if (typeof v === 'number' || typeof out[k] === 'number') out[k] = Number(out[k] ?? 0) + Number(v ?? 0);
    else out[k] = v;
  }
  return out;
}

/** A stat ×1.5, rounded up: whole numbers to whole numbers, fractions (0.05) to the hundredth. Penalties stay. */
export function masterworkStat(v) {
  const x = Number(v);
  if (!(x > 0)) return v;
  return Number.isInteger(x) ? Math.ceil(x * MASTERWORK_SCALE - 1e-9) : Math.ceil(x * MASTERWORK_SCALE * 100 - 1e-6) / 100;
}
const scaleTree = (o) => (typeof o === 'number' ? masterworkStat(o)
  : Array.isArray(o) ? o.map(scaleTree)
    : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scaleTree(v)])) : o);

/** A masterwork gem: its socket bonuses, weapon damage, proc chance and Taint reduction ×1.5, rounded up. */
export function masterworkGem(gem = {}) {
  const out = { ...gem };
  if (gem.bonuses) out.bonuses = scaleTree(gem.bonuses);
  for (const k of ['weaponDamage', 'taintReduction']) if (gem[k] > 0) out[k] = masterworkStat(gem[k]);
  if (gem.procChance > 0) out.procChance = Math.min(1, masterworkStat(gem.procChance));
  return out;
}

/** A masterwork of gear or a gear modifier: every positive stat ×1.5 (bonuses, attack damage, proc chances, skill bonuses). */
export function masterworkStats(def) {
  const out = { ...def };
  if (def.bonuses) out.bonuses = scaleTree(def.bonuses);
  if (def.skillBonuses) out.skillBonuses = scaleTree(def.skillBonuses);
  if (Array.isArray(def.attack?.damage)) out.attack = { ...def.attack, damage: scaleTree(def.attack.damage) };
  else if (typeof def.attack?.damage === 'number') out.attack = { ...def.attack, damage: masterworkStat(def.attack.damage) };
  if (def.procs?.length) out.procs = def.procs.map((p) => (p?.chance > 0 ? { ...p, chance: Math.min(1, masterworkStat(p.chance)) } : p));
  return out;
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
  let extraSockets = Number(base.extraSockets ?? 0);
  let useCost = base.use ? Number(base.use.cost ?? USE_COST) : null;
  let potency = 0;
  let buffScale = 1;
  let breakResist = 0;
  let taintResist = 0;
  for (const o of extras) {
    if (o.bonuses) bonuses = mergeBonuses(bonuses, o.bonuses);
    if (o.charges) charges += Number(o.charges);
    if (o.sockets) extraSockets += Number(o.sockets); // gear: more gem sockets on each piece made (gearInstances.js)
    if (o.useCost && useCost != null) useCost = Math.max(1, useCost + Number(o.useCost)); // battle items: fewer AP to use
    if (o.potency) potency += Number(o.potency); // potions: heal / restore MP this share more
    if (o.buffDuration) buffScale += Number(o.buffDuration); // meals, elixirs: their buffs last this share longer
    if (o.breakResist) breakResist += Number(o.breakResist); // gear: this share less likely to break
    if (o.taintResist) taintResist += Number(o.taintResist); // gear: ignores this much Taint (like a gem's)
    if (o.name) parts.push(o.name);
  }
  let rarity = base.rarity ?? 'common';
  const kind = masterwork ? masterworkKind(db, { ...pattern, result: baseId }) : null;
  const baseCharges = charges;
  if (kind === 'custom') {
    if (pattern.masterwork.bonuses) bonuses = mergeBonuses(bonuses, pattern.masterwork.bonuses);
    if (pattern.masterwork.charges) charges += Number(pattern.masterwork.charges);
  } else if (kind === 'charge') charges += 1;
  const named = kind === 'custom' || kind === 'gear' || kind === 'gem'; // a "Masterwork …", one rarity step up
  if (named) rarity = nextRarity(rarity);
  let def = {
    ...base, id,
    name: `${named ? 'Masterwork ' : ''}${parts.length ? `${parts.join(' ')} ` : ''}${base.name ?? baseId}${kind === 'charge' ? ' (+1 charge)' : ''}`,
    rarity,
    ...(bonuses ? { bonuses } : {}),
    ...(base.use || base.charges ? { charges } : {}),
    value: Math.round(Number(base.value ?? 0) * (named ? MASTERWORK_SCALE : kind === 'charge' ? charges / Math.max(1, baseCharges) : 1)
      + extras.reduce((s, o) => s + Number(db.items?.[o.item]?.value ?? 0) * Number(o.count ?? 1), 0)),
    crafted: { base: baseId, extras: extras.map((o) => o.item), masterwork: Boolean(masterwork) },
    ...(extraSockets ? { extraSockets } : {}),
    ...(base.use && (useCost !== Number(base.use.cost ?? USE_COST) || potency || buffScale !== 1) ? { use: {
      ...base.use,
      ...(useCost !== Number(base.use.cost ?? USE_COST) ? { cost: useCost } : {}),
      ...(potency || buffScale !== 1 ? { effects: (base.use.effects ?? []).map((e) => (potency && ['heal', 'restoreMp'].includes(e?.type) && e.amount != null
        ? { ...e, amount: Array.isArray(e.amount) ? e.amount.map((n) => Math.ceil(Number(n) * (1 + potency))) : Math.ceil(Number(e.amount) * (1 + potency)) }
        : buffScale !== 1 && e?.type === 'addBuff' ? { ...e, durationScale: Number(e.durationScale ?? 1) * buffScale } : e)) } : {}),
    } } : {}),
    ...(breakResist ? { breakChance: Number(base.breakChance ?? BREAK_CHANCE) * Math.max(0, 1 - breakResist) } : {}),
    ...(taintResist ? { taintReduction: Number(base.taintReduction ?? 0) + taintResist } : {}),
  };
  if (kind === 'gear') def = masterworkStats(def); // after the optional components, so they're improved too
  if (kind === 'gem') def.gem = masterworkGem(def.gem);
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

/** Older saves: crafted variants whose optional bonuses were merged badly (a resistance or skill bonus came out empty) are rebuilt from their pattern. */
export function repairCrafted(db, state) {
  const broken = (o) => o && typeof o === 'object' && Object.values(o).some((v) => v === null || broken(v));
  for (const [id, def] of Object.entries(state.craftedItems ?? {})) {
    if (!broken(def.bonuses) || !def.crafted?.base || !db.items[def.crafted.base]) continue;
    const pattern = Object.values(db.items).find((i) => i?.type === 'pattern' && i.pattern?.result === def.crafted.base)?.pattern;
    if (!pattern) continue;
    const extras = (pattern.optional ?? []).filter((o) => (def.crafted.extras ?? []).includes(o.item));
    delete state.craftedItems[id];
    delete db.items[id];
    craftedVariant(db, state, def.crafted.base, extras, def.crafted.masterwork, pattern);
  }
}

export function registerCrafted(db, items = {}) {
  for (const [id, def] of Object.entries(items ?? {})) db.items[id] = { ...def, id, _file: '(crafted)', _crafted: true };
}

/** A craft's components leave the pack. */
export function useComponents(state, needs) {
  for (const n of needs) {
    const left = (state.inventory[n.item] ?? 0) - n.need;
    if (left > 0) state.inventory[n.item] = left;
    else delete state.inventory[n.item];
    trimCharges(state, n.item);
  }
}

export function craft(ctx, pc, patternId, chosen = [], rng = random) {
  const { db, state } = ctx;
  const info = craftInfo(db, state, pc, patternId, chosen);
  if (!info) return "That isn't a pattern.";
  if (info.pattern.enchant) return 'Choose a piece of gear to enchant.';
  if (info.reason) return info.reason;
  payFor(pc, info, info.pattern.skill);
  const result = db.items[info.pattern.result];
  const name = label(result, info.pattern.result);
  // One roll: [masterwork | plain success | fail, keep the components | fail, lose them]
  const roll = rng();
  const { odds } = info;
  if (roll >= odds.success + odds.keep) {
    useComponents(state, info.needs);
    ctx.log(`${pc.name} tries to make ${name}, but it is ruined. (${costText(info.tu, 0, info.free && info.freeLeft)}; the materials are lost.)`, 'hurt', { kind: 'skills', id: info.pattern.skill });
    return null;
  }
  if (roll >= odds.success) {
    ctx.log(`${pc.name} tries to make ${name}, but it doesn't come out right. (${costText(info.tu, 0, info.free && info.freeLeft)}; the materials are safe.)`, 'hurt', { kind: 'skills', id: info.pattern.skill });
    return null;
  }
  useComponents(state, info.needs);
  const masterwork = roll < odds.masterwork;
  const used = info.optional.filter((o) => o.on);
  const id = craftedVariant(db, state, info.pattern.result, used.filter(changesResult), masterwork, info.pattern); // odds-only extras make the plain item
  const extra = info.extraChance > 0 && rng() < info.extraChance; // a class perk: one more from the same materials
  if (masterwork && info.mwKind !== 'charge') record(state, 'masterworks_crafted', 1); // a true masterwork (not just a charge): the Masterworker achievement
  const more = used.reduce((s, o) => s + Math.max(0, Math.floor(Number(o.extraCount ?? 0))), 0); // optional components: one more made
  const count = Math.max(1, Math.floor(Number(info.pattern.count ?? 1))) + (extra ? 1 : 0) + more;
  state.inventory[id] = (state.inventory[id] ?? 0) + count;
  // Optional components with "modifier" give gear that modifier ("Leather Cap of the Wolf").
  const mods = db.items[id]?.type === 'gear' ? [...new Set(used.map((o) => o.modifier).filter((m) => db.gearModifiers?.[m]))] : [];
  // "randomModifier": a random enchantment that fits the piece (and isn't in a place another modifier already took)
  if (db.items[id]?.type === 'gear' && used.some((o) => o.randomModifier)) {
    const taken = new Set(mods.map((m) => (db.gearModifiers[m].position === 'suffix' ? 'suffix' : 'prefix')));
    const pool = eligibleModifiers(db, db.items[id]).filter((m) => !taken.has(m.position === 'suffix' ? 'suffix' : 'prefix'));
    const total = pool.reduce((s, m) => s + modifierWeight(m, db.items[id]), 0);
    let r = rng() * total;
    const pick = pool.find((m) => (r -= modifierWeight(m, db.items[id])) < 0) ?? pool.at(-1);
    if (pick) mods.push(pick.id);
  }
  queueModifiers(state, id, mods, count);
  discover(ctx, 'items', id, { quiet: true });
  const made = mods.length ? modifiedName(db, label(db.items[id], id), mods) : label(db.items[id], id);
  ctx.log(`${masterwork ? (info.mwKind === 'charge' ? '✨ Well made: one more charge! ' : 'A masterwork! ') : ''}${pc.name} crafts ${made}${count > 1 ? ` ×${count}` : ''} (${costText(info.tu, 0, info.free && info.freeLeft)}).`, masterwork ? 'levelup' : 'reward', { kind: 'items', id });
  if (extra) ctx.log(`✨ ${pc.name} gets one more out of the same materials.`, 'reward', { kind: 'items', id });
  return null;
}

// ---- Other skills ----

/** Can this character use an "other" skill now? { tu, mp, chance, level, reason }. opts.target: Tracking's quarry. */
export function skillUseInfo(db, state, pc, skillId, opts = {}) {
  const skill = db.skills?.[skillId];
  const level = skillLevel(db, pc, skillId).total;
  const use = skill?.use ?? {};
  const cost = skillTuCost(db, pc, skillId, skillTu(skill));
  const tu = cost.tu;
  const mp = Math.max(0, Number(use.mp ?? 0));
  let chance = clamp(Number(use.chance ?? 1) + Number(use.chancePerLevel ?? 0) * Math.max(0, level - 1), 0, 1);
  const tracking = use.effects?.some((e) => e?.type === 'trackQuarry');
  const quarry = tracking ? trackingCandidates(db, state) : null;
  if (tracking) chance = opts.target ? trackOdds(level, db.monsters?.[opts.target]) : trackOdds(level, null);
  let reason = costBlocker(state, pc, tu, mp);
  if (!skill || skillType(skill) !== 'other' || !use.effects?.length) reason = skill?.usedAt ?? 'This skill is used elsewhere.';
  else if (level <= 0 && !skill.untrained) reason = `${pc?.name ?? 'This character'} doesn't know this skill.`;
  else if (use.effects.some((e) => e?.type === 'revive') && !deadMembers(state).length) reason = 'No one in the party is Dead.';
  else if (use.effects.some((e) => e?.type === 'firstAid') && !firstAidNeeded(db, state)) reason = 'No one needs tending (no wounds to bandage, or no Linen Bandages, and no debuffs).';
  else if (tracking && state.scene) reason = 'Finish the current encounter first.';
  else if (tracking && !quarry.length) reason = 'Nothing to track here: try an explorable area.';
  else if (tracking && opts.target && !quarry.includes(opts.target)) reason = "That creature doesn't hunt here.";
  return { skill, tu, mp, chance, level, untrained: level <= 0, quarry, free: cost.free, freeLeft: cost.left, baseTu: cost.baseTu, reason };
}

/** Use an "other" skill. runOnPc(effects) applies battle-style effects to the character (see game.js onPlayer). */
export function useSkill(ctx, pc, skillId, runOnPc, rng = random, opts = {}) {
  const info = skillUseInfo(ctx.db, ctx.state, pc, skillId, opts);
  if (info.reason) return info.reason;
  if (info.quarry && !opts.target) return 'Pick a creature to track.';
  payFor(pc, info, skillId);
  const name = label(info.skill, skillId);
  if (rng() >= info.chance) {
    ctx.log(info.skill.use.failText ?? `${pc.name} attempts ${name}, but it fails (${costText(info.tu, info.mp, info.free && info.freeLeft)}).`, 'hurt', { kind: 'skills', id: skillId });
    return null;
  }
  ctx.log(`${(info.skill.use.text ?? `${pc.name} uses ${name}.`).replace(/\{leader\}/gi, pc.name)} (${costText(info.tu, info.mp, info.free && info.freeLeft)})`, 'skill', { kind: 'skills', id: skillId });
  ctx.skillLevel = info.level; // for effects that scale with the skill (summonCompanion, firstAid)
  ctx.skillTarget = opts.target ?? null; // Tracking's quarry
  ctx.skillUser = pc;
  // Party-wide skills (First Aid, Tracking) act on the party itself, not through a battle copy of the user.
  const partyWide = info.skill.use.effects.every((e) => e?.type === 'firstAid' || e?.type === 'trackQuarry');
  try { if (partyWide) applyEffects(ctx, info.skill.use.effects); else runOnPc(info.skill.use.effects); } finally { ctx.skillLevel = null; ctx.skillTarget = null; ctx.skillUser = null; }
  return null;
}

// ---- First Aid and Tracking (partySkills.js has the numbers) ----

const hurt = (db, m) => !m.dead && (m.hp ?? 0) < derive(playerSheet(db, m)).maxHp;
const debuffsOf = (db, m) => (m.buffs ?? []).filter((b) => db.buffs?.[b.id]?.kind === 'debuff' && !isGranted(b));

/** Is there anything for First Aid to do? A hurt member and a bandage, or a debuff. */
export function firstAidNeeded(db, state) {
  const members = partyMembers(state).filter((m) => !m.dead);
  const bandages = (state.inventory?.[FIRST_AID_BANDAGE] ?? 0) > 0;
  return members.some((m) => debuffsOf(db, m).length) || (bandages && members.some((m) => hurt(db, m)));
}

/** Effect { "type": "firstAid" }: bandage each hurt member (a Linen Bandage each, +1 HP per level) and try to clear one debuff each. */
export function firstAid(ctx) {
  const { db, state } = ctx;
  const level = Math.max(0, ctx.skillLevel ?? 0);
  const cure = firstAidCure(level);
  const bandage = db.items?.[FIRST_AID_BANDAGE];
  const [lo, hi] = bandage?.use?.effects?.find((e) => e?.type === 'heal')?.amount ?? [3, 5];
  for (const m of partyMembers(state).filter((x) => !x.dead)) {
    if (hurt(db, m) && (state.inventory?.[FIRST_AID_BANDAGE] ?? 0) > 0) {
      applyEffects(ctx, [{ type: 'takeItem', item: FIRST_AID_BANDAGE, count: 1, quiet: true }]);
      const max = derive(playerSheet(db, m)).maxHp;
      const amount = lo + Math.floor(random() * (hi - lo + 1)) + FIRST_AID_HEAL_PER_LEVEL * level;
      const before = m.hp;
      m.hp = Math.min(max, (m.hp ?? 0) + amount);
      ctx.log(`🩹 ${m.name} is bandaged: +${m.hp - before} HP.`, 'heal');
    }
    const bad = debuffsOf(db, m);
    if (bad.length && random() < cure) {
      const b = bad[Math.floor(random() * bad.length)];
      removeBuff(m.buffs, b.id);
      ctx.log(`✚ ${m.name} is no longer affected by ${label(db.buffs[b.id], b.id)}.`, 'buff', { kind: 'buffs', id: b.id });
    }
  }
}

/**
 * Tracking's quarry list: normal and elite monsters (no bosses or uniques) in the battle encounters of this zone's
 * explorable places (always-on rows), while the party is somewhere explorable in that zone.
 */
export function trackingCandidates(db, state) {
  const here = db.locations?.[state.location];
  if (!here?.encounters?.length || state.battle) return [];
  const zone = here.zone;
  const ids = new Set();
  for (const loc of Object.values(db.locations ?? {})) {
    if (loc.zone !== zone || !loc.encounters?.length) continue;
    for (const row of loc.encounters) {
      if (row.conditions?.length) continue;
      const enc = db.encounters?.[row.id];
      if (enc?.type !== 'battle' || enc.conditions?.length) continue;
      for (const id of [...monsterList(enc), ...encounterTable(db, enc).map((r) => r.id), ...(enc.first ? [enc.first] : [])]) ids.add(id);
    }
  }
  return [...ids].filter((id) => { const m = db.monsters?.[id]; return m && m.rank !== 'boss' && !m.unique; })
    .sort((a, b) => label(db.monsters[a], a).localeCompare(label(db.monsters[b], b)));
}

/** The battle encounter a tracked monster comes from (this location's first, else anywhere in the zone). */
export function quarryEncounter(db, state, monsterId) {
  const zone = db.locations?.[state.location]?.zone;
  const locs = [db.locations?.[state.location], ...Object.values(db.locations ?? {}).filter((l) => l.zone === zone)];
  for (const loc of locs) for (const row of loc?.encounters ?? []) {
    const enc = db.encounters?.[row.id];
    if (enc?.type !== 'battle' || row.conditions?.length || enc.conditions?.length) continue;
    if ([...monsterList(enc), ...encounterTable(db, enc).map((r) => r.id), enc.first].includes(monsterId)) return row.id;
  }
  return null;
}

/** Effect { "type": "trackQuarry" }: the tracked monster is found; its fight is queued (game.js starts it, led by it). */
export function trackQuarry(ctx) {
  const { db, state } = ctx;
  const id = ctx.skillTarget;
  const encId = id && quarryEncounter(db, state, id);
  if (!encId) { ctx.log('The trail goes cold.', 'system'); return; }
  state.trackedQuarry = { monster: id, encounter: encId };
  ctx.log(`🐾 The trail leads to a ${label(db.monsters[id], id)}!`, 'special', { kind: 'monsters', id });
  applyEffects(ctx, [{ type: 'startEncounter', encounter: encId }]);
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
