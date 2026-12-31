// ============================================================================
//  ERRANDS — PCs left at Home put their spare time to work (Menu → 👥 Party, from anywhere).
// ============================================================================
//
// WHO: player characters (the main character or recruited PCs, never NPC companions or pets) who are not in the party.
// RESTING: a PC below TU_MAX (30) TU is Resting until they are back to 30. Then they can take an errand.
// TIME, NOT TU: an errand doesn't spend the PC's TU. It takes as long as that PC would need to earn its TU cost
//   (travel + work) × msPerTuOf(pc): 40 minutes a TU normally, faster with Timebending. One errand's whole cost can be
//   at most the PC's TU cap (their "spare" day's worth).
// TRAVEL: errands away from Home first cost travelTu(level) TU of time to get there: 1 TU for beginner areas, +1 per
//   4 levels (zones have a "level"; a location can override it). They can fail on the road: failChance(pc level, area
//   level) = 5% + 10% per level the area is above the PC (at least 2%, at most 90%). A failed errand brings nothing back.
// THE STASH: everything an errand brings back (items, gold, returned materials) waits at Home in state.errandStash
//   until the party collects it at any Sanctuary. Reputation and skill training count at once.
// RECALL: calls a PC back early, for their own TU (the trip back: the errand's travel TU, at least 1). The errand ends
//   with no effect: anything set aside for it (gold for a lesson, materials, broken gear) goes to the stash.
// RESULTS: each PC keeps their last ERRAND_LOG_SIZE reports (pc.errandLog); they also go in the game log.
//
// Errand types (spec.type):
//   train       { npc, skill }            a discovered skill trainer: puts TU into that skill's next level (gold up front)
//   trainClass  { npc, class, count }     a discovered class trainer who would teach that class to the party now
//                                         (the NPC around and not hostile, its "trainsConditions", the class's
//                                         "conditions"): spends count level points, CLASS_TRAIN_TU TU of time a level
//   gather      { place, point, count }   a gathering point (a discovered location, or a story encounter seen before):
//                                         count rolls with the normal gathering rules (point TU each, usually 1)
//   combatGather{ location, skill, count } an explorable place: count rolls of that combat-gathering skill (1 TU each)
//                                         on monsters that live there
//   loot        { location, count }       an explorable place: count monsters' worth of loot (1 TU each)
//   work        { count }                 odd jobs at Home: WORK_GOLD(level) gold a TU
//   reputation  { faction, count }        repeatable daily work for a faction (one whose daily quest the party knows):
//                                         REP_PER_TU reputation a TU
//   craft       { pattern, count }        at Home: count crafts (the pattern's TU each), materials set aside now
//   repair      { pieces: [ids] }         at Home: broken gear from the inventory (the skill's TU each)
//   pets        { count }                 at Home: the pets not with the party get PET_XP a TU each
//   sell        { npc, items: [ids] }     a shop the party has found: sells those items (all of each, from the stash
//                                         first, then the inventory) at the shop's normal rate; 1 TU per kind of item
//   courier     { location }              a market town the party has found (not Home): a Merchant's Guild delivery,
//                                         there and back (2 × travel + 2 TU of work): COURIER_GOLD gold and
//                                         COURIER_REP Guild reputation a TU of work
//   study       { count }                 at Home: STUDY_XP(level) XP a TU (slow)
//   scout       { zone }                  a zone the party has been to: 1 TU there; reports its weather, state and events
//   voyage      { ship, kind, to }        one of the party's ships (ships.js), docked and seaworthy, with this PC as her
//                                         captain (their Sailing ≥ the hull's): a trade, fishing (nets) or salvage
//                                         (crane) run to a port the party knows and back. Crew wages are paid up front.
//                                         Payoff: voyagePayoff (100–700 gold in value by cargo and distance). Risk:
//                                         voyageRisk (−2% a Sailing level). A mishap damages or sinks the ship, a crew
//                                         deserts (ship and captain left at the wrong port), or pirates take the captain.
//   caravan     { from, to, guards, carters } a caravan between two trading posts the party knows (caravans.js), there
//                                         and back: Road Safety, guards, Caravaneering and standing set the risk; carters
//                                         and distance the payoff (65–455, ~65% of a voyage). Hires are paid up front. A caravan gone
//                                         wrong loses its cargo; its leader may be stranded at the far post or captured.
//
// MISHAPS (mishaps.js): a failed errand through hostile humanoid ground (or a Hated faction's) can end with the PC
// kidnapped (CAPTIVE_CHANCE of failures): the party must rescue them from the captors' hideout. A ship errand gone wrong
// can leave the PC stranded at a Sanctuary by another dock until the party picks them up.

import { GAME_DAY_MS } from './calendar.js';
import { accrueTime, msPerTuOf, spendTu, tuMaxOf, TU_MAX } from './time.js';
import { label, applyEffects, giveDrops, discover } from './effects.js';
import { checkAll } from './conditions.js';
import { isDiscovered } from './state.js';
import { companionsAtHome } from './party.js';
import { liveShips, shipStats, sailBlocker, crewCost, knownPorts, routeLength, portName, sinkShip, SAILING } from './ships.js';
import { maybeKidnap, strand } from './mishaps.js';
import { rollLucky, luckOf } from './luck.js';
import { classPerks, classLevel, maxLevelOf, trainClass, abilitiesGainedAt } from './classes.js';
import { isHostile } from './reputation.js';
import { monsterLootCalls, rollLootCall } from './loot.js';
import { gatherOdds, skillLevel, scaledCall, skillLootFor, skillTu, skillType, craftInfo, craft, patternsFor } from './skills.js';
import { teacherOf, trainingOf, trainingTu, DEFAULT_GOLD_PER_LEVEL } from './skillTraining.js';
import { repairInfo, repairPiece } from './gearInstances.js';
import { mainCurrency } from './shop.js';
import { mobTableIds } from './mobTables.js';
import { random } from './rng.js';
import { partyPcs, petIdsOf, homeLocation } from './party.js';
import { gainXp } from './combat/experience.js';
import { isSellable, itemValue, sellRateOf, sellItem, shopInfo } from './shop.js';
import { reputationOf } from './reputation.js';
import { trimCharges } from './itemUse.js';
import { weatherAt } from './calendar.js';
import { zoneStateDef } from './zoneStates.js';
import { eventNotices } from './events.js';
import { lockOdds } from './partySkills.js';
import { record } from './records.js';
import { CARAVANEERING, CARAVAN_MAX_HIRES, caravansOpen, knownPosts, hireCosts, caravanPayoff, caravanRisk, caravanToll, legsBetween, routeMiles, postName, roadReport, weakestLeg, changeRoadSafety } from './caravans.js';

function pickWeighted(rows, rng) {
  const total = rows.reduce((n, r) => n + Math.max(0, Number(r.weight ?? 1)), 0);
  let x = rng() * total;
  for (const r of rows) { x -= Math.max(0, Number(r.weight ?? 1)); if (x < 0) return r; }
  return rows[rows.length - 1] ?? null;
}

export const ERRAND_LOG_SIZE = 12;
export const REP_PER_TU = 10;
export const WORK_GOLD = (level) => 1 + Math.floor(Math.max(0, level) / 2);
export const travelTu = (level) => 1 + Math.floor(Math.max(0, level) / 4);
export const PET_XP = (petLevel) => 0.1 * Math.max(1, petLevel);
export const STUDY_XP = (level) => 0.1 * Math.max(1, level);
export const COURIER_GOLD = (areaLvl) => 2 + Math.max(0, areaLvl);
export const COURIER_REP = 15;
export const CLASS_TRAIN_TU = 3;
export const COURIER_FACTION = 'merchants_guild';
export const failChance = (pcLevel, areaLevel) => Math.max(0.02, Math.min(0.9, 0.05 + 0.10 * (areaLevel - pcLevel)));

export const ERRAND_TYPES = {
  train:        { icon: '📚', name: 'Train a skill',        about: 'Put time into a skill with a trainer the party has met (normal gold and TU costs).' },
  trainClass:   { icon: '🎓', name: 'Train a class',        about: `Spend level points with a class trainer the party has met, in a class they teach now: ${CLASS_TRAIN_TU} TU of time a level.` },
  gather:       { icon: '⛏️', name: 'Gather',               about: 'Work a gathering point the party has found, with the normal gathering rolls.' },
  combatGather: { icon: '🔪', name: 'Hunt for materials',   about: 'Combat-gather from the monsters of an explorable place.' },
  loot:         { icon: '💰', name: 'Hunt for loot',        about: "Bring back what the monsters of an explorable place drop." },
  work:         { icon: '🪙', name: 'Work for gold',        about: 'Odd jobs at Home.' },
  reputation:   { icon: '🤝', name: 'Work for reputation',  about: 'Daily work for a faction that offers it.' },
  craft:        { icon: '🔨', name: 'Craft',                about: 'Craft at Home from materials in the inventory (set aside now).' },
  lockboxes:    { icon: '🔓', name: 'Open lockboxes',       about: 'Pick the locks of locked chests from the stash and inventory at Home, with Lockpicking (1 TU a lock). What opens and what stays shut both wait in the stash.' },
  repair:       { icon: '🔧', name: 'Repair',               about: 'Repair broken gear from the inventory at Home.' },
  pets:         { icon: '🐾', name: 'Tend the pets',        about: 'Look after the pets left at Home: each gains a little XP.' },
  sell:         { icon: '🏷️', name: 'Sell at market',       about: "Sell chosen items (from the stash first, then the inventory) at a shop the party has found, for that shop's prices." },
  courier:      { icon: '📦', name: 'Courier run',          about: "Carry goods to a market town for the Merchant's Guild: gold and Guild reputation, more for farther towns." },
  study:        { icon: '📖', name: 'Study',                about: 'Read and practise at Home: a little XP, very slowly.' },
  voyage:       { icon: '⛵', name: 'Ship errand',          about: "Captain one of the party's ships on a trading, fishing or salvage run: good money, but the sea is dangerous (Sailing lowers the risk)." },
  caravan:      { icon: '🐫', name: 'Caravan run',          about: "Lead a caravan between two trading posts on the road to Qasrimar: good money if the road is safe (hire guards for better odds, carters for a bigger load)." },
  scout:        { icon: '🔭', name: 'Scout a zone',         about: "Check a zone's weather, state and events without the party going there. Reveals nothing new." },
};

const pcLevel = (pc) => Math.max(0, Number(pc?.stats?.level ?? 0));
const now = () => Date.now();

// ---- Where things are ----

const indexCache = new WeakMap();
/** encounter id → [location ids] (directly listed, or reached from an encounter that is), and npc id → [location ids]. */
function placeIndex(db) {
  let idx = indexCache.get(db);
  if (idx) return idx;
  const encLocs = new Map();
  const add = (map, k, v) => { if (!map.has(k)) map.set(k, new Set()); map.get(k).add(v); };
  const children = new Map(); // encounter → encounters it leads to
  const ids = new Set(Object.keys(db.encounters ?? {}));
  for (const e of Object.values(db.encounters ?? {})) {
    const out = new Set();
    JSON.stringify(e, (k, v) => { if (typeof v === 'string' && v !== e.id && ids.has(v)) out.add(v); return v; });
    children.set(e.id, out);
  }
  for (const l of Object.values(db.locations ?? {})) {
    const stack = (l.encounters ?? []).map((r) => r?.id ?? r?.encounter ?? r).filter((x) => typeof x === 'string');
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id); add(encLocs, id, l.id);
      for (const c of children.get(id) ?? []) stack.push(c);
    }
  }
  const npcLocs = new Map();
  for (const l of Object.values(db.locations ?? {})) for (const n of l.npcs ?? []) add(npcLocs, n?.id ?? n?.npc ?? n, l.id);
  for (const e of Object.values(db.encounters ?? {})) if (e.npc) for (const lid of encLocs.get(e.id) ?? []) add(npcLocs, e.npc, lid);
  idx = { encLocs, npcLocs };
  indexCache.set(db, idx);
  return idx;
}
export const encounterLocations = (db, id) => [...(placeIndex(db).encLocs.get(id) ?? [])];
export const npcLocations = (db, id) => [...(placeIndex(db).npcLocs.get(id) ?? [])];

/** An area's level: the location's own "level", else its zone's (0 when neither says). */
export function areaLevel(db, locationId) {
  const loc = db.locations?.[locationId];
  if (loc?.level != null) return Number(loc.level);
  return Number(db.zones?.[loc?.zone]?.level ?? 0);
}

const visited = (state, lid) => isDiscovered(state, 'locations', lid) || (state.visits?.[lid] ?? 0) > 0;

// ---- Who can go ----

/** PCs at Home who can run errands (not companions or pets). */
export function errandPcs(state) {
  return companionsAtHome(state).filter((pc) => pc && !pc.npc && !pc.isPet);
}

/** { state: 'errand' | 'resting' | 'ready', msLeft } for a PC at Home. */
export function errandStatus(pc, t = now()) {
  if (pc.errand) return { state: pc.errand.endsAt <= t ? 'done' : 'errand', msLeft: Math.max(0, pc.errand.endsAt - t) };
  accrueTime(pc, t);
  if ((pc.tu ?? 0) < TU_MAX) return { state: 'resting', msLeft: (TU_MAX - pc.tu) * msPerTuOf(pc) - (t - pc.tuUpdatedAt) };
  return { state: 'ready', msLeft: 0 };
}

// ---- What they could do ----

/** Monsters that live in an explorable place: [{ id, weight }] (no bosses), near the area's level. */
export function areaMonsters(db, locationId) {
  const loc = db.locations?.[locationId];
  const lvl = areaLevel(db, locationId);
  const rows = [];
  for (const r of loc?.encounters ?? []) {
    const e = db.encounters?.[r?.id ?? r?.encounter ?? r];
    if (e?.type !== 'battle' || e.conditions?.length) continue;
    for (const t of mobTableIds(e)) for (const en of db.mobTables?.[t]?.entries ?? []) rows.push({ id: en.id, weight: Number(en.weight ?? 1) });
    for (const en of Array.isArray(e.table) ? e.table : []) if (en?.id) rows.push({ id: en.id, weight: Number(en.weight ?? 1) });
    for (const m of e.monsters ?? []) { const id = m?.id ?? m; if (typeof id === 'string') rows.push({ id, weight: Number(m?.count ?? 1) }); }
  }
  const real = rows.filter((x) => db.monsters?.[x.id] && db.monsters[x.id].rank !== 'boss');
  const near = real.filter((x) => Math.abs(Number(db.monsters[x.id].level ?? 0) - lvl) <= 3);
  return near.length ? near : real;
}

/** An NPC who would deal with the party in person now: around (their "conditions") and not hostile. */
const npcAround = (db, state, id) => { const n = db.npcs?.[id]; return Boolean(n) && checkAll(state, n.conditions, { db }) && !isHostile(db, state, n); };

/** Classes a met NPC would train the party in now: their "trainsConditions" and each class's "conditions" pass. */
export function classesTaught(db, state, npcId) {
  const n = db.npcs?.[npcId];
  if (!n?.trains?.length || !npcAround(db, state, npcId) || !checkAll(state, n.trainsConditions, { db })) return [];
  return n.trains.filter((c) => db.classes?.[c] && checkAll(state, db.classes[c].conditions, { db }));
}

/** Everything a PC could be sent to do: { train, trainClass, gather, combatGather, loot, reputation, craft, repair } option lists. */
export function errandChoices(db, state, pc) {
  const lvl = pcLevel(pc);
  // Skill trainers the party has met (and who will teach now).
  const train = [];
  for (const npcId of Object.keys(state.discovered?.npcs ?? {})) {
    const t = teacherOf(db, npcId);
    if (!t || !npcAround(db, state, npcId) || (t.conditions?.length && !checkAll(state, t.conditions, { db }))) continue;
    const loc = npcLocations(db, npcId)[0];
    for (const skill of t.skills) if (db.skills?.[skill]) train.push({ npc: npcId, skill, location: loc ?? null });
  }
  // Class trainers the party has met, in the classes they'd teach now (not at max level for this PC).
  const trainClassList = [];
  for (const npcId of Object.keys(state.discovered?.npcs ?? {})) for (const c of classesTaught(db, state, npcId)) {
    const max = maxLevelOf(db.classes[c]);
    const level = classLevel(pc, c);
    if (max && level >= max) continue;
    trainClassList.push({ npc: npcId, class: c, level, max, location: npcLocations(db, npcId)[0] ?? null });
  }
  // Gathering points: discovered locations with "gathering", and story encounters seen before.
  const gather = [];
  for (const l of Object.values(db.locations ?? {})) if (l.gathering?.length && visited(state, l.id)) {
    l.gathering.forEach((p, i) => db.skills?.[p.skill] && gather.push({ place: `location:${l.id}`, point: i, skill: p.skill, location: l.id, name: label(l, l.id), spot: Number(p.level ?? p.minLevel ?? 1) }));
  }
  for (const e of Object.values(db.encounters ?? {})) if (e.gathering?.length && (state.seen?.[e.id] ?? 0) > 0) {
    const loc = encounterLocations(db, e.id)[0] ?? null;
    e.gathering.forEach((p, i) => db.skills?.[p.skill] && gather.push({ place: `encounter:${e.id}`, point: i, skill: p.skill, location: loc, name: `${label(db.locations?.[loc], loc ?? '?')}: ${e.name ?? e.id.replace(/_/g, ' ')}`, spot: Number(p.level ?? p.minLevel ?? 1) }));
  }
  // Explorable places the party has been, with monsters.
  const explorable = Object.values(db.locations ?? {}).filter((l) => l.explorable !== false && visited(state, l.id) && areaMonsters(db, l.id).length);
  const cgSkills = Object.keys(db.skills ?? {}).filter((id) => skillType(db.skills[id]) === 'combatGathering' && skillLevel(db, pc, id).total > 0);
  const combatGather = explorable.flatMap((l) => cgSkills.filter((s) => areaMonsters(db, l.id).some((m) => skillLootFor(db, db.monsters[m.id], s))).map((s) => ({ location: l.id, skill: s })));
  const loot = explorable.map((l) => ({ location: l.id }));
  // Factions with a repeatable daily quest that raises reputation (its giver met).
  const reputation = [];
  for (const q of Object.values(db.quests ?? {})) {
    if (q.repeatable !== 'daily') continue;
    const givers = Object.values(db.npcs ?? {}).filter((n) => (n.offersQuests ?? []).includes(q.id) && isDiscovered(state, 'npcs', n.id));
    if (!givers.length) continue;
    for (const r of q.rewards ?? []) if (r?.type === 'reputation' && Number(r.amount) > 0 && db.factions?.[r.faction] && !reputation.some((x) => x.faction === r.faction)) {
      reputation.push({ faction: r.faction, npc: givers[0].id, location: npcLocations(db, givers[0].id)[0] ?? null, quest: q.id });
    }
  }
  // Patterns the PC knows with materials in the inventory.
  const craftList = [];
  for (const skill of Object.keys(db.skills ?? {}).filter((id) => skillType(db.skills[id]) === 'crafting')) {
    for (const id of patternsFor(db, state, skill, pc)) {
      const info = withTime(pc, () => craftInfo(db, state, pc, id));
      if (!info || info.pattern.enchant || !info.level) continue;
      craftList.push({ pattern: id, skill, name: label(db.items?.[info.pattern.result], info.pattern.result), max: maxCrafts(state, info), reason: info.reason });
    }
  }
  // Broken gear in the inventory that this PC could repair.
  const repair = Object.keys(state.inventory ?? {}).filter((id) => state.gear?.[id]?.broken && (state.inventory[id] ?? 0) > 0)
    .map((id) => ({ piece: id, ...withTime(pc, () => repairInfo(db, state, pc, id)) }))
    .filter((r) => !r.reason).map((r) => ({ piece: r.piece, skill: r.skill, chance: r.chance, tu: r.tu, name: label(db.items?.[r.piece], r.piece) }));
  // Pets not with the party.
  const withParty = new Set(partyPcs(state).flatMap((p) => petIdsOf(p)));
  const pets = Object.values(state.pets ?? {}).filter((pet) => pet && !withParty.has(pet.id) && !pet.dead).map((pet) => ({ pet: pet.id, name: pet.name, level: Number(pet.stats?.level ?? 0) }));
  // Shops the party has found that buy things, and what could be sold (stash and inventory).
  const shops = Object.values(db.npcs ?? {}).filter((n) => n.shop && n.shop.buys !== false && isDiscovered(state, 'npcs', n.id))
    .map((n) => ({ npc: n.id, location: npcLocations(db, n.id)[0] ?? null, rate: sellRateOf(state, n.shop) }));
  const stash = Object.fromEntries(stashList(state).map((x) => [x.item, x.count]));
  const sellable = {};
  for (const src of [stash, state.inventory ?? {}]) for (const [id, n] of Object.entries(src)) {
    if (n > 0 && isSellable(db.items?.[id]) && !Object.values(state.player?.equipment ?? {}).includes(id)) sellable[id] = (sellable[id] ?? 0) + n;
  }
  const sell = Object.entries(sellable).map(([item, count]) => ({ item, count, value: itemValue(db.items[item]), name: label(db.items[item], item), inStash: stash[item] ?? 0 }));
  // Market towns found for courier runs: non-explorable places with a shop, other than Home.
  const homeId = homeLocation(db, state);
  const courier = (db.factions?.[COURIER_FACTION] && reputationOf(db, state, COURIER_FACTION) >= 0)
    ? Object.values(db.locations ?? {}).filter((l) => l.explorable === false && l.id !== homeId && visited(state, l.id)
      && Object.values(db.npcs ?? {}).some((n) => n.shop && npcLocations(db, n.id).includes(l.id))).map((l) => ({ location: l.id }))
    : [];
  // Locked chests (items whose use picks a lock) in the stash and inventory, for a PC who knows Lockpicking.
  const pick = skillLevel(db, pc, 'lockpicking').total;
  const lockboxes = pick <= 0 ? [] : Object.entries({ ...Object.fromEntries(Object.keys(stash).map((id) => [id, 0])), ...(state.inventory ?? {}) })
    .map(([id]) => [id, (stash[id] ?? 0) + (state.inventory?.[id] ?? 0), lockOf(db.items?.[id])]).filter(([, n, lock]) => n > 0 && lock)
    .map(([item, count, lock]) => ({ item, count, name: label(db.items[item], item), level: Number(lock.level ?? 1), tu: Math.max(1, Number(lock.tu ?? 1)), odds: lockOdds(pick, Number(lock.level ?? 1)) }));
  // Zones the party has been to.
  const zones = Object.values(db.zones ?? {}).filter((z) => Object.values(db.locations ?? {}).some((l) => l.zone === z.id && visited(state, l.id))).map((z) => ({ zone: z.id, name: label(z, z.id) }));
  // Ships docked and seaworthy, and the ports they could run to (ships.js).
  const sailing = skillLevel(db, pc, SAILING).total;
  const ships = liveShips(state).filter((sh) => sh.port).map((sh) => ({ ship: sh.id, name: sh.name, port: sh.port, stats: shipStats(db, sh),
    reason: sailBlocker(db, state, sh, { sailing }), ports: knownPorts(db, state).filter((p) => p !== sh.port && !db.locations[p].port?.ownShipOnly) }));
  // Caravans (caravans.js): trading posts the party knows, once Caravan Master Odalys has been met.
  const caravan = { open: caravansOpen(state), posts: caravansOpen(state) ? knownPosts(db, state) : [], hires: hireCosts(db, state),
    caravaneering: skillLevel(db, pc, CARAVANEERING).total, roads: roadReport(db, state), maxHires: CARAVAN_MAX_HIRES };
  return { level: lvl, caravan, sailing, ships, train, trainClass: trainClassList, gather, combatGather, loot, reputation, craft: craftList, repair, pets, sell, shops, courier, zones, lockboxes, lockpicking: pick };
}

/** A locked chest's lock: its "pickLock" effect ({ level, table, rolls, tu }), or null. */
const lockOf = (item) => (item?.use?.effects ?? []).find((e) => e?.type === 'pickLock') ?? null;

const maxCrafts = (state, info) => Math.min(...info.needs.map((n) => Math.floor((state.inventory[n.item] ?? 0) / Math.max(1, n.need))), 999);

/** Run fn with the PC's TU topped up (costs are paid in time, not TU). */
function withTime(pc, fn) {
  const keep = { tu: pc.tu, tuUpdatedAt: pc.tuUpdatedAt };
  pc.tu = 9999; pc.tuUpdatedAt = Date.now();
  try { return fn(); } finally { pc.tu = keep.tu; pc.tuUpdatedAt = keep.tuUpdatedAt; }
}

// ---- Planning one ----

/**
 * What an errand would cost and risk: { location, level, travel, work, total, ms, fail, gold, reason, title }.
 * spec as in the header. reason = why it can't start.
 */
export function planErrand(db, state, pc, spec) {
  const type = spec?.type;
  const ch = errandChoices(db, state, pc);
  const count = Math.max(1, Math.floor(Number(spec?.count ?? 1)));
  const cap = tuMaxOf(pc);
  let location = null; let work = 0; let reason = null; let title = ERRAND_TYPES[type]?.name ?? 'Errand'; let gold = 0;
  const extra = {};
  switch (type) {
    case 'train': {
      const o = ch.train.find((x) => x.npc === spec.npc && x.skill === spec.skill);
      if (!o) { reason = "That trainer can't teach them that."; break; }
      location = o.location;
      const learned = skillLevel(db, pc, spec.skill).learned;
      const level = learned + 1;
      const prog = trainingOf(pc)[spec.skill];
      const paid = Math.min(prog?.paid ?? 0, trainingTu(level));
      work = trainingTu(level) - paid;
      gold = prog ? 0 : Number(teacherOf(db, spec.npc).goldPerLevel ?? DEFAULT_GOLD_PER_LEVEL) * level;
      extra.level = level;
      title = `Train ${label(db.skills[spec.skill], spec.skill)} ${level} with ${label(db.npcs[spec.npc], spec.npc)}`;
      const travel = location ? travelTu(areaLevel(db, location)) : 0;
      work = Math.min(work, cap - travel); // as much as fits: the rest on another errand
      if (gold > (state.inventory?.[mainCurrency(db)] ?? 0)) reason = `Not enough ${label(db.items?.[mainCurrency(db)], 'gold')} (${gold}).`;
      break;
    }
    case 'trainClass': {
      const o = ch.trainClass.find((x) => x.npc === spec.npc && x.class === spec.class);
      if (!o) { reason = 'Pick a class trainer the party has met, in a class they teach now.'; break; }
      location = o.location;
      const points = Math.floor(Number(pc.levelPoints ?? 0));
      if (points < 1) { reason = `${pc.name} has no level points to spend.`; break; }
      const room = o.max ? o.max - o.level : Infinity;
      const levels = Math.min(count, points, room);
      extra.levels = levels;
      work = levels * CLASS_TRAIN_TU;
      if (count > points) reason = `${pc.name} has only ${points} level point${points === 1 ? '' : 's'}.`;
      else if (count > room) reason = `${label(db.classes[o.class], o.class)} goes only to level ${o.max}.`;
      title = `Train ${label(db.classes[o.class], o.class)} ${o.level + 1}${levels > 1 ? `–${o.level + levels}` : ''} with ${label(db.npcs[o.npc], o.npc)}`;
      break;
    }
    case 'gather': {
      const o = ch.gather.find((x) => x.place === spec.place && x.point === Number(spec.point));
      if (!o) { reason = 'Pick a gathering point the party has found.'; break; }
      location = o.location;
      extra.odds = gatherOdds(skillLevel(db, pc, o.skill).total, o.spot);
      const point = gatherPoint(db, spec);
      work = count * Number(point?.tu ?? skillTu(db.skills[o.skill]));
      title = `${label(db.skills[o.skill], o.skill)} at ${o.name} ×${count}`;
      break;
    }
    case 'combatGather': {
      const o = ch.combatGather.find((x) => x.location === spec.location && x.skill === spec.skill);
      if (!o) { reason = 'Pick a place and a skill this PC knows.'; break; }
      location = o.location; work = count;
      title = `${label(db.skills[o.skill], o.skill)} in ${label(db.locations[o.location], o.location)} ×${count}`;
      break;
    }
    case 'loot': {
      const o = ch.loot.find((x) => x.location === spec.location);
      if (!o) { reason = 'Pick an explorable place the party has been.'; break; }
      location = o.location; work = count;
      title = `Hunt in ${label(db.locations[o.location], o.location)} ×${count}`;
      break;
    }
    case 'work': work = count; title = `Odd jobs at Home (${count} TU)`; break;
    case 'study': work = count; title = `Study at Home (${count} TU)`; break;
    case 'pets':
      if (!ch.pets.length) { reason = 'No pets are at Home.'; break; }
      work = count; title = `Tend ${ch.pets.length} pet${ch.pets.length === 1 ? '' : 's'} (${count} TU)`;
      break;
    case 'sell': {
      const shop = ch.shops.find((x) => x.npc === spec.npc);
      const items = [...new Set(spec.items ?? [])];
      if (!shop) { reason = 'Pick a shop the party has found.'; break; }
      if (!items.length || items.some((id) => !ch.sell.some((x) => x.item === id))) { reason = 'Pick what to sell.'; break; }
      location = shop.location; work = items.length;
      extra.estimate = items.reduce((n, id) => { const o = ch.sell.find((x) => x.item === id); return n + o.count * Math.max(1, Math.floor(o.value * shop.rate)); }, 0);
      title = `Sell ${items.length} kind${items.length === 1 ? '' : 's'} of goods to ${label(db.npcs[spec.npc], spec.npc)}`;
      break;
    }
    case 'courier': {
      const o = ch.courier.find((x) => x.location === spec.location);
      if (!o) { reason = "Pick a market town the party has found (and not be hated by the Merchant's Guild)."; break; }
      location = o.location;
      work = travelTu(areaLevel(db, location)) + 2; // the trip back, and the handover
      extra.gold = COURIER_GOLD(areaLevel(db, location)) * work; extra.rep = COURIER_REP * work;
      title = `Courier run to ${label(db.locations[location], location)}`;
      break;
    }
    case 'scout': {
      const z = ch.zones.find((x) => x.zone === spec.zone);
      if (!z) { reason = 'Pick a zone the party has been to.'; break; }
      const lid = Object.values(db.locations).find((l) => l.zone === z.zone && visited(state, l.id))?.id;
      location = lid; work = 1; extra.zone = z.zone;
      title = `Scout ${z.name}`;
      break;
    }
    case 'reputation': {
      const o = ch.reputation.find((x) => x.faction === spec.faction);
      if (!o) { reason = 'Pick a faction that offers daily work.'; break; }
      location = o.location; work = count;
      title = `Work for ${label(db.factions[o.faction], o.faction)} (${count} TU)`;
      break;
    }
    case 'craft': {
      const o = ch.craft.find((x) => x.pattern === spec.pattern);
      if (!o) { reason = 'Pick a pattern this PC knows.'; break; }
      const info = withTime(pc, () => craftInfo(db, state, pc, spec.pattern));
      if (count > o.max) reason = `Materials for only ${o.max}.`;
      work = count * info.tu;
      title = `Craft ${o.name} ×${count}`;
      break;
    }
    case 'lockboxes': {
      if (ch.lockpicking <= 0) { reason = `${pc.name} doesn't know Lockpicking.`; break; }
      const o = ch.lockboxes.find((x) => x.item === spec.item);
      if (!o) { reason = 'Pick a locked chest from the stash or inventory.'; break; }
      if (count > o.count) reason = `Only ${o.count} of them.`;
      work = Math.min(count, o.count) * o.tu;
      title = `Open ${o.name} ×${Math.min(count, o.count)}`;
      break;
    }
    case 'repair': {
      const pieces = [...new Set(spec.pieces ?? [])];
      const opts = pieces.map((id) => ch.repair.find((r) => r.piece === id));
      if (!pieces.length || opts.some((o) => !o)) { reason = 'Pick broken gear this PC can repair.'; break; }
      work = opts.reduce((n, o) => n + o.tu, 0);
      title = `Repair ${pieces.length} piece${pieces.length === 1 ? '' : 's'}`;
      break;
    }
    case 'voyage': {
      const o = ch.ships.find((x) => x.ship === spec.ship);
      const kind = VOYAGE_KINDS[spec.kind] ? spec.kind : null;
      if (!o) { reason = 'Pick a ship docked in port.'; break; }
      if (o.reason) { reason = o.reason; break; }
      if (!kind) { reason = 'Pick a trading, fishing or salvage run.'; break; }
      if (kind === 'fish' && !o.stats.nets) { reason = `${o.name} has no fishing nets.`; break; }
      if (kind === 'salvage' && !o.stats.crane) { reason = `${o.name} has no salvage crane.`; break; }
      if (!o.ports.includes(spec.to)) { reason = 'Pick a port the party knows.'; break; }
      const ship = state.ships[o.ship];
      location = o.port;
      const legs = Math.ceil(routeLength(db, o.port, spec.to) / o.stats.speed);
      work = 2 * legs + 2;
      gold = crewCost(db, ship);
      // The Penn house's standing contract (the Long Haul): trade runs pay 20% more.
      extra.payoff = Math.round(voyagePayoff(db, ship, o.port, spec.to, kind) * (kind === 'trade' && state.flags?.tw_long_haul_contract ? 1.2 : 1));
      extra.risk = voyageRisk(db, ship, ch.sailing, kind);
      title = `${VOYAGE_KINDS[kind].name} to ${portName(db, spec.to)} in ${o.name}`;
      break;
    }
    case 'caravan': {
      const c = ch.caravan;
      const guards = Math.max(0, Math.min(CARAVAN_MAX_HIRES, Math.floor(Number(spec.guards ?? 0))));
      const carters = Math.max(0, Math.min(CARAVAN_MAX_HIRES, Math.floor(Number(spec.carters ?? 0))));
      if (!c.open) { reason = 'Meet Caravan Master Odalys at the Caravan Board in Halward\'s Well first.'; break; }
      if (!c.posts.includes(spec.from) || !c.posts.includes(spec.to) || spec.from === spec.to) { reason = 'Pick two trading posts the party has been to.'; break; }
      location = spec.from;
      const miles = routeMiles(spec.from, spec.to);
      work = Math.ceil(miles * 1.5) + 2;
      gold = guards * c.hires[0] + carters * c.hires[1];
      const toll = caravanToll(db, state, spec.from, spec.to);
      extra.payoff = Math.round(caravanPayoff(db, state, spec.from, spec.to, carters, c.caravaneering) * (1 - toll));
      extra.toll = toll;
      extra.risk = caravanRisk(db, state, spec.from, spec.to, guards, carters, c.caravaneering);
      extra.legs = legsBetween(spec.from, spec.to).map((l) => l.id);
      title = `Caravan from ${postName(db, spec.from)} to ${postName(db, spec.to)}${guards ? ` · ${guards} guard${guards === 1 ? '' : 's'}` : ''}${carters ? ` · ${carters} carter${carters === 1 ? '' : 's'}` : ''}`;
      break;
    }
    default: reason = 'Pick an errand.';
  }
  const level = location ? areaLevel(db, location) : 0;
  const travel = location ? travelTu(level) : 0;
  const total = travel + work;
  const fail = type === 'voyage' || type === 'caravan' ? (extra.risk ?? 0) : location ? failChance(pcLevel(pc), level) : 0;
  const st = errandStatus(pc);
  if (!reason) {
    if (st.state === 'errand' || st.state === 'done') reason = `${pc.name} is already on an errand.`;
    else if (st.state === 'resting') reason = `${pc.name} is Resting until they have ${TU_MAX} TU.`;
    else if (work < 1) reason = 'Nothing to do.';
    else if (total > cap) reason = `Too long: ${total} TU (at most ${cap}, ${travel} of it travel).`;
    else if (state.battle) reason = 'Not during a battle.';
    else if (gold > (state.inventory?.[mainCurrency(db)] ?? 0)) reason = `Not enough gold (${gold}).`;
  }
  return { type, title, location, level, travel, work, total, ms: total * msPerTuOf(pc), fail, gold, reason, ...extra };
}

function gatherPoint(db, spec) {
  const [kind, id] = String(spec.place ?? '').split(':');
  const src = kind === 'location' ? db.locations?.[id] : db.encounters?.[id];
  return src?.gathering?.[Number(spec.point)] ?? null;
}

// ---- Starting, recalling, finishing ----

const toStash = (state, items, dropped = false) => {
  const key = dropped ? 'dropped' : 'items';
  const s = (state.errandStash ??= { items: {}, dropped: {} });
  s[key] ??= {};
  for (const [id, n] of Object.entries(items ?? {})) if (n > 0) s[key][id] = (s[key][id] ?? 0) + n;
};
const take = (state, id, n) => { const left = (state.inventory[id] ?? 0) - n; if (left > 0) state.inventory[id] = left; else delete state.inventory[id]; };

/** Send a PC off. Returns an error message or null. */
export function startErrand(ctx, pc, spec) {
  const { db, state } = ctx;
  if (!errandPcs(state).includes(pc)) return `${pc?.name ?? 'They'} isn't at Home.`;
  const plan = planErrand(db, state, pc, spec);
  if (plan.reason) return plan.reason;
  const held = {}; // set aside now, given back (to the stash) on a recall
  if (plan.type === 'train') {
    const cur = mainCurrency(db);
    if (plan.gold) { take(state, cur, plan.gold); held[cur] = plan.gold; }
  } else if (plan.type === 'voyage') {
    const cur = mainCurrency(db);
    if (plan.gold) take(state, cur, plan.gold); // the crew's wages: spent, not set aside
    state.ships[spec.ship].errand = pc.id ?? 'p';
  } else if (plan.type === 'caravan') {
    if (plan.gold) take(state, mainCurrency(db), plan.gold); // the hires' pay: spent, not set aside
  } else if (plan.type === 'craft') {
    const info = withTime(pc, () => craftInfo(db, state, pc, spec.pattern));
    const count = Math.max(1, Math.floor(Number(spec.count)));
    for (const n of info.needs) { take(state, n.item, n.need * count); held[n.item] = (held[n.item] ?? 0) + n.need * count; }
  } else if (plan.type === 'repair') {
    for (const id of spec.pieces) { take(state, id, 1); held[id] = 1; }
  } else if (plan.type === 'lockboxes') {
    // The chests go with them: from the stash first, then the inventory.
    const st = (state.errandStash ??= { items: {}, dropped: {} });
    let left = Math.max(1, Math.floor(Number(spec.count ?? 1)));
    for (const block of [st.items, st.dropped, state.inventory]) {
      const n = Math.min(left, block?.[spec.item] ?? 0);
      if (n <= 0) continue;
      block[spec.item] -= n; if (block[spec.item] <= 0) delete block[spec.item];
      if (block === state.inventory) trimCharges(state, spec.item);
      held[spec.item] = (held[spec.item] ?? 0) + n; left -= n;
    }
  } else if (plan.type === 'sell') {
    // The goods go with them: from the stash first, then the inventory.
    const st = (state.errandStash ??= { items: {}, dropped: {} });
    for (const id of new Set(spec.items)) for (const block of [st.items, st.dropped, state.inventory]) {
      const n = block?.[id] ?? 0;
      if (n > 0) { held[id] = (held[id] ?? 0) + n; delete block[id]; if (block === state.inventory) trimCharges(state, id); }
    }
  }
  const t = now();
  pc.errand = { ...spec, ...(plan.type === 'caravan' ? { payoff: plan.payoff } : {}), zone: plan.zone ?? spec.zone, type: plan.type, title: plan.title, location: plan.location, travel: plan.travel, work: plan.work, fail: plan.fail, level: plan.level, gold: plan.gold, held, startedAt: t, endsAt: t + plan.ms };
  accrueTime(pc, t);
  ctx.log(`${ERRAND_TYPES[plan.type].icon} ${pc.name} sets off: ${plan.title}.`, 'system');
  return null;
}

/** Call a PC back. Costs their TU (the trip home); the errand ends with no effect. */
export function recallErrand(ctx, pc) {
  const { state } = ctx;
  const e = pc?.errand;
  if (!e) return `${pc?.name ?? 'They'} isn't on an errand.`;
  if (e.endsAt <= now()) return null; // already done: it finishes instead
  const cost = Math.max(1, e.travel ?? 0);
  spendTu(pc, cost);
  if (e.type === 'voyage' && state.ships?.[e.ship]) delete state.ships[e.ship].errand; // she never left port
  toStash(state, e.held);
  delete pc.errand;
  report(ctx, pc, e, { text: `Recalled (−${cost} TU).${Object.keys(e.held ?? {}).length ? ' What was set aside waits in the stash at Home.' : ''}`, items: e.held, failed: true });
  return null;
}

function report(ctx, pc, e, r) {
  const entry = { at: now(), title: e.title, type: e.type, text: r.text, items: r.items ?? {}, failed: Boolean(r.failed) };
  (pc.errandLog ??= []).unshift(entry);
  pc.errandLog.length = Math.min(pc.errandLog.length, ERRAND_LOG_SIZE);
  ctx.log(`${ERRAND_TYPES[e.type]?.icon ?? '📦'} ${pc.name}, back from "${e.title}": ${r.text}`, r.failed ? 'system' : 'reward');
}

const addAll = (into, drops) => { for (const d of drops) into[d.item] = (into[d.item] ?? 0) + d.count; return into; };

/** Finish any errands whose time is up (not mid-battle). Returns how many finished. */
export function checkErrands(ctx, rng = random) {
  const { state } = ctx;
  if (state.battle) return 0;
  let n = 0;
  for (const pc of [state.player, ...Object.values(state.companions ?? {})]) {
    if (!pc?.errand || pc.errand.endsAt > now()) continue;
    const e = pc.errand;
    delete pc.errand;
    finishErrand(ctx, pc, e, rng);
    n += 1;
  }
  return n;
}

function finishErrand(ctx, pc, e, rng) {
  const { db, state } = ctx;
  if (e.type === 'voyage') { finishVoyage(ctx, pc, e, rng); return; }
  if (e.type === 'caravan') { finishCaravan(ctx, pc, e, rng); return; }
  if (e.location && rng() < e.fail) {
    toStash(state, e.held);
    if (maybeKidnap(ctx, pc, e.location, { rng })) {
      report(ctx, pc, e, { text: `taken captive near ${label(db.locations?.[e.location], e.location)}${pc.captive.captors ? ` by ${pc.captive.captors}` : ''}! The party must rescue them from the captors' hideout (a way there opens from ${label(db.locations?.[e.location], e.location)}).`, items: e.held, failed: true });
      return;
    }
    report(ctx, pc, e, { text: `turned back on the road to ${label(db.locations?.[e.location], e.location)}: nothing gained.${Object.keys(e.held ?? {}).length ? ' What was set aside waits in the stash.' : ''}`, items: e.held, failed: true });
    return;
  }
  const quiet = { ...ctx, log: () => {} };
  const items = {};
  let text = '';
  switch (e.type) {
    case 'train': {
      const prog = (pc.skillTraining ??= {})[e.skill] ?? { level: skillLevel(db, pc, e.skill).learned + 1, paid: 0 };
      pc.skillTraining[e.skill] = prog;
      prog.paid += e.work;
      discover(quiet, 'skills', e.skill, { quiet: true });
      const name = label(db.skills[e.skill], e.skill);
      if (prog.paid >= trainingTu(prog.level)) {
        (pc.skills ??= {})[e.skill] = prog.level;
        delete pc.skillTraining[e.skill];
        if (!Object.keys(pc.skillTraining).length) delete pc.skillTraining;
        text = `learned ${name} level ${prog.level} (now ${skillLevel(db, pc, e.skill).total}).`;
      } else text = `trained ${name}: ${prog.paid}/${trainingTu(prog.level)} TU toward level ${prog.level}.`;
      break;
    }
    case 'trainClass': {
      // The trainer must still teach it (a class can lock again: a trainer turned hostile, a story change).
      if (!classesTaught(db, state, e.npc).includes(e.class)) { text = `${label(db.npcs?.[e.npc], e.npc)} wouldn't train them after all: no levels gained.`; break; }
      const cls = db.classes[e.class];
      const name = label(cls, e.class);
      const bits = [];
      let gained = 0;
      for (let i = 0; i < Math.max(1, Math.floor(Number(e.count ?? 1))); i++) {
        const r = trainClass(db, pc, e.class, rng);
        if (r.error) break;
        gained += 1;
        const gains = Object.entries(r.gains).map(([k, v]) => `+${v} ${k.slice(0, 3).toUpperCase()}`).join(', ');
        bits.push(`${name} ${r.level}${gains ? ` (${gains})` : ''}`);
        for (const { ability, nth } of abilitiesGainedAt(cls, r.level)) bits.push(nth > 1 ? `${ability.name ?? 'an ability'} improves (×${nth})` : `new ability: ${ability.name ?? 'an ability'}`);
        if (cls.onTrain?.length) applyEffects(ctx, cls.onTrain); // what training means to others (faction reactions)
      }
      text = gained ? `trained: ${bits.join('; ')}.` : 'no level points left to spend: no levels gained.';
      break;
    }
    case 'gather': {
      const point = gatherPoint(db, e);
      const lv = skillLevel(db, pc, point?.skill).total;
      const rolls = Math.max(1, Math.round(e.work / Math.max(1, Number(point?.tu ?? skillTu(db.skills[point?.skill])))));
      const luck = luckOf(db, pc);
      const extraRoll = Number(classPerks(db, pc).gather?.[point?.skill]?.extraRoll ?? 0);
      for (let i = 0; i < rolls && point; i++) {
        addAll(items, rollLucky(db, scaledCall(point, lv), luck, state));
        if (extraRoll > 0 && rng() < extraRoll) addAll(items, rollLucky(db, scaledCall(point, lv), luck, state));
      }
      text = describeHaul(db, items);
      break;
    }
    case 'combatGather':
    case 'loot': {
      const mons = areaMonsters(db, e.location);
      const loc = db.locations?.[e.location];
      const lv = e.type === 'combatGather' ? skillLevel(db, pc, e.skill).total : 0;
      const luck = luckOf(db, pc);
      for (let i = 0; i < e.work && mons.length; i++) {
        const m = db.monsters[(pickWeighted(mons, rng) ?? mons[0]).id];
        if (e.type === 'loot') for (const call of monsterLootCalls(db, m, loc, state)) addAll(items, rollLucky(db, call, luck, state));
        else { const call = skillLootFor(db, m, e.skill); if (call) addAll(items, rollLucky(db, scaledCall(call, lv), luck, state)); }
      }
      text = describeHaul(db, items);
      break;
    }
    case 'work': {
      const g = WORK_GOLD(pcLevel(pc)) * e.work;
      items[mainCurrency(db)] = g;
      text = `earned ${g} ${label(db.items?.[mainCurrency(db)], 'gold')}.`;
      break;
    }
    case 'study': {
      const xp = Math.round(STUDY_XP(pcLevel(pc)) * e.work * 10) / 10;
      gainXp(quiet, xp, '', pc.name, pc);
      text = `+${xp} XP from study (now level ${pcLevel(pc)}).`;
      break;
    }
    case 'pets': {
      const withParty = new Set(partyPcs(state).flatMap((p) => petIdsOf(p)));
      const tended = Object.values(state.pets ?? {}).filter((pet) => pet && !withParty.has(pet.id) && !pet.dead);
      const bits = tended.map((pet) => { const xp = Math.round(PET_XP(Number(pet.stats?.level ?? 0)) * e.work * 10) / 10; gainXp(quiet, xp, '', pet.name, pet); return `${pet.name} +${xp} XP`; });
      text = bits.length ? `${bits.join(', ')}.` : 'no pets were left to tend.';
      break;
    }
    case 'courier': {
      const gold = COURIER_GOLD(e.level) * e.work;
      items[mainCurrency(db)] = gold;
      applyEffects(ctx, [{ type: 'reputation', faction: COURIER_FACTION, amount: COURIER_REP * e.work }]);
      text = `delivered to ${label(db.locations?.[e.location], e.location)}: ${gold} ${label(db.items?.[mainCurrency(db)], 'gold')} (waits in the stash) and +${COURIER_REP * e.work} reputation with ${label(db.factions?.[COURIER_FACTION], COURIER_FACTION)}.`;
      toStash(state, items);
      report(ctx, pc, e, { text, items });
      return;
    }
    case 'scout': {
      const zone = db.zones?.[e.zone];
      const w = weatherAt(zone);
      const st = zoneStateDef(db, state, e.zone);
      const evs = eventNotices(db, state, [e.zone]);
      text = `${label(zone, e.zone)}: ${w.icon ?? ''} ${w.name}${st ? `; ${st.icon ?? ''} ${st.name ?? st.id}` : ''}.${evs.length ? ` ${evs.join(' ')}` : ' No events running or due soon.'}`;
      break;
    }
    case 'sell': {
      const real = state.inventory;
      state.inventory = { ...e.held };
      const lic = db.npcs?.[e.npc]?.shop?.licensedSellRate?.item;
      if (lic && (real[lic] ?? 0) > 0 && !state.inventory[lic]) state.inventory[lic] = 1; // the licence travels too
      const cur = shopInfo(db, state, e.npc)?.currency ?? mainCurrency(db);
      let earned = 0; let sold = 0;
      try {
        for (const id of Object.keys(e.held)) while ((state.inventory[id] ?? 0) > 0) {
          const before = state.inventory[cur] ?? 0;
          if (sellItem(quiet, e.npc, id)) break;
          earned += (state.inventory[cur] ?? 0) - before; sold += 1;
        }
      } finally {
        if (lic && !(e.held[lic] > 0)) delete state.inventory[lic];
        Object.assign(items, state.inventory);
        state.inventory = real;
      }
      text = `sold ${sold} item${sold === 1 ? '' : 's'} to ${label(db.npcs?.[e.npc], e.npc)} for ${earned} ${label(db.items?.[cur], cur)}${Object.keys(items).some((id) => id !== cur) ? '; the rest came back' : ''}.`;
      toStash(state, items);
      report(ctx, pc, e, { text: `${text} It waits in the stash at Home.`, items });
      return;
    }
    case 'reputation': {
      const amount = REP_PER_TU * e.work;
      applyEffects(ctx, [{ type: 'reputation', faction: e.faction, amount }]);
      text = `+${amount} reputation with ${label(db.factions?.[e.faction], e.faction)}.`;
      break;
    }
    case 'lockboxes': {
      // Each chest: one try at its lock. Opened, it rolls its table; still shut, it comes back. All to the stash.
      const lock = lockOf(db.items?.[e.item]);
      const n = e.held?.[e.item] ?? 0;
      const pick = skillLevel(db, pc, 'lockpicking').total;
      let opened = 0;
      for (let i = 0; i < n; i++) {
        if (!lock || pick <= 0 || rng() >= lockOdds(pick, Number(lock.level ?? 1))) { items[e.item] = (items[e.item] ?? 0) + 1; continue; }
        opened += 1;
        const drops = rollLucky(db, { table: lock.table, rollChance: 1, rolls: Math.max(1, Math.floor(Number(lock.rolls ?? 1))) }, luckOf(db, pc), state);
        for (const d of drops) items[d.item] = (items[d.item] ?? 0) + (d.count ?? 1);
      }
      const shut = items[e.item] ?? 0;
      const loot = Object.fromEntries(Object.entries(items).filter(([id]) => id !== e.item));
      text = `opened ${opened} of ${n}${opened ? `: ${Object.keys(loot).length ? describeHaul(db, loot).replace(/\.$/, '') : 'all empty'}` : ''}${shut ? `; ${shut} still locked` : ''}.`;
      toStash(state, items);
      report(ctx, pc, e, { text: `${text} It waits in the stash at Home.`, items });
      return;
    }
    case 'craft':
    case 'repair': {
      // Work on the set-aside materials or pieces alone: whatever comes out (and anything left) goes to the stash.
      const real = state.inventory;
      state.inventory = { ...e.held };
      const lines = [];
      const lctx = { ...ctx, log: (msg) => lines.push(msg) };
      try {
        withTime(pc, () => {
          if (e.type === 'craft') for (let i = 0; i < Math.max(1, Math.floor(Number(e.count))); i++) { if (craft(lctx, pc, e.pattern, [], rng)) break; }
          else for (const id of e.pieces ?? []) repairPiece(lctx, pc, id, rng);
        });
      } finally {
        Object.assign(items, state.inventory);
        state.inventory = real;
      }
      if (e.type === 'craft') {
        const made = Object.entries(items).filter(([id]) => !(id in e.held)).reduce((n, [, c]) => n + c, 0);
        text = `${made ? `made ${describeHaul(db, Object.fromEntries(Object.entries(items).filter(([id]) => !(id in e.held))))}` : 'made nothing usable.'}`;
      } else {
        const fixed = (e.pieces ?? []).filter((id) => state.gear?.[id] && !state.gear[id].broken).length;
        const lost = (e.pieces ?? []).filter((id) => !state.gear?.[id]).length;
        text = `repaired ${fixed} of ${(e.pieces ?? []).length}${lost ? `; ${lost} fell apart` : ''}.`;
      }
      toStash(state, items);
      report(ctx, pc, e, { text: `${text} It waits in the stash at Home.`, items });
      return;
    }
    default: text = 'nothing happened.';
  }
  const dropped = e.type === 'loot' || e.type === 'combatGather' || e.type === 'gather';
  toStash(state, items, dropped);
  report(ctx, pc, e, { text: Object.keys(items).length && e.type !== 'work' ? `${text} It waits in the stash at Home.` : text + (e.type === 'work' ? ' It waits in the stash at Home.' : ''), items });
}

// ---- Ship errands ----

export const VOYAGE_KINDS = {
  trade:   { icon: '📦', name: 'Trading run', share: 1 },
  fish:    { icon: '🎣', name: 'Fishing run', share: 0.9 },
  salvage: { icon: '⚓', name: 'Salvage run', share: 1.1 },
};
export const VOYAGE_PAYOFF_MIN = 100;
export const VOYAGE_PAYOFF_MAX = 700;
export const VOYAGE_BASE_RISK = 0.18;
export const VOYAGE_RISK_PER_SAILING = 0.02;

/** What a run brings back, in gold's worth (before luck): 100–700 by cargo and distance. */
export function voyagePayoff(db, ship, from, to, kind = 'trade') {
  const st = shipStats(db, ship);
  const dist = routeLength(db, from, to);
  const extra = kind === 'fish' ? st.nets : kind === 'salvage' ? st.crane : 0;
  const raw = (60 + 35 * st.cargo + 12 * dist + 30 * extra) * (VOYAGE_KINDS[kind]?.share ?? 1);
  return Math.round(Math.max(VOYAGE_PAYOFF_MIN, Math.min(VOYAGE_PAYOFF_MAX, raw)));
}

/** The chance a run goes wrong: 18%, −2% a Sailing level, + the crew's risk, − the ship's luck (5%–60%). */
export function voyageRisk(db, ship, sailing, kind = 'trade') {
  const st = shipStats(db, ship);
  const crew = db.shipCrews?.[ship?.crew];
  const r = VOYAGE_BASE_RISK - VOYAGE_RISK_PER_SAILING * sailing + Number(crew?.risk ?? 0) - 0.02 * st.luck - 0.01 * st.bell + (kind === 'salvage' ? 0.03 : 0);
  return Math.max(0.05, Math.min(0.6, r));
}

function finishVoyage(ctx, pc, e, rng) {
  const { db, state } = ctx;
  const ship = state.ships?.[e.ship];
  if (!ship) { report(ctx, pc, e, { text: 'the ship was gone: nothing came of it.', failed: true }); return; }
  delete ship.errand;
  const crew = db.shipCrews?.[ship.crew];
  const items = {};
  const cur = mainCurrency(db);
  const dest = portName(db, e.to);
  const raidChance = Number(crew?.raid ?? 0);
  if (rng() < e.fail) {
    // What went wrong. Deserting needs a crew that deserts; pirates and storms are always out there.
    const rows = [['damaged', 45], ['sunk', 18], ['pirates', 12 + 40 * raidChance], ...(crew?.desert || crew?.wrongPort ? [['deserted', 20 + 100 * Number(crew.desert ?? 0)]] : [])];
    const total = rows.reduce((n, [, w]) => n + w, 0);
    let roll = rng() * total; const what = rows.find(([, w]) => (roll -= w) < 0)?.[0] ?? 'damaged';
    const st = shipStats(db, ship);
    if (what === 'damaged') {
      ship.durability = Math.max(1, Math.floor(st.maxDurability * 0.35)); ship.damaged = true;
      report(ctx, pc, e, { text: `${ship.name} limped home from ${dest} badly holed (repair her in port). The cargo went over the side.`, failed: true });
    } else if (what === 'sunk') {
      sinkShip({ ...ctx, log: () => {} }, ship, e.to);
      const where = db.locations?.[e.to]?.port?.sanctuary ?? e.to;
      strand(ctx, pc, where, 'shipwreck');
      report(ctx, pc, e, { text: `${ship.name} went down off ${dest}. ${pc.name} washed ashore and waits at ${label(db.locations?.[where], where)} to be picked up. The merrow might raise the wreck, for a price.`, failed: true });
    } else if (what === 'deserted') {
      const others = knownPorts(db, state).filter((p) => p !== e.to && p !== e.location && !db.locations[p].port?.ownShipOnly);
      const port = others.length ? others[Math.floor(rng() * others.length)] : e.to;
      ship.port = port; ship.crew = null;
      const where = db.locations?.[port]?.port?.sanctuary ?? port;
      strand(ctx, pc, where, 'deserted');
      report(ctx, pc, e, { text: `the crew mutinied and put in at ${portName(db, port)}, then scattered. ${ship.name} is tied up there without a crew, and ${pc.name} waits at ${label(db.locations?.[where], where)} to be picked up.`, failed: true });
    } else {
      ship.durability = Math.max(1, Math.floor(st.maxDurability * 0.5)); ship.damaged = true;
      const table = db.locations?.[e.to]?.port?.captors ?? 'tw_sea_raiders';
      if (maybeKidnap(ctx, pc, e.to, { chance: 0.5, table, captors: 'pirates', rng })) {
        report(ctx, pc, e, { text: `pirates boarded ${ship.name} off ${dest} and carried ${pc.name} off! The crew brought the ship home. Rescue ${pc.name} from the pirates' hideout (a way there opens from ${dest}).`, failed: true });
      } else {
        report(ctx, pc, e, { text: `pirates boarded ${ship.name} off ${dest}: they took the cargo and left her shot to pieces (repair her in port).`, failed: true });
      }
    }
    return;
  }
  const luck = 0.85 + rng() * 0.3;
  let value = Math.round(e.payoff * luck * Number(crew?.quality ?? 1));
  let extraText = '';
  if (raidChance && rng() < raidChance) { const prize = Math.round(value * 0.6); value += prize; extraText = ` The crew took a fat merchantman on the way: +${prize} gold in prize money.`; }
  if (e.kind === 'fish') {
    const rolls = Math.max(1, Math.round(shipStats(db, ship).nets * 2 + shipStats(db, ship).cargo / 2));
    if (db.lootTables?.tw_fishing_haul) { for (let i = 0; i < rolls; i++) addAll(items, giveDropsQuiet(db, 'tw_fishing_haul', rng)); value = Math.round(value * 0.6); }
  } else if (e.kind === 'salvage') {
    const rolls = Math.max(1, Math.round(shipStats(db, ship).crane + shipStats(db, ship).cargo / 2));
    if (db.lootTables?.tw_salvage_haul) for (let i = 0; i < rolls; i++) addAll(items, giveDropsQuiet(db, 'tw_salvage_haul', rng));
    value = Math.round(value * 0.5);
  }
  items[cur] = (items[cur] ?? 0) + value;
  state.shipCrossings = (state.shipCrossings ?? 0) + 2; // there and back
  toStash(state, items);
  report(ctx, pc, e, { text: `${ship.name} is home from ${dest}: ${describeHaul(db, items)} (waits in the stash).${extraText}`, items });
}

// ---- Caravans (caravans.js) ----

function finishCaravan(ctx, pc, e, rng) {
  const { db, state } = ctx;
  const dest = postName(db, e.to);
  if (rng() < e.fail) {
    const leg = weakestLeg(db, state, e.from, e.to);
    const near = leg?.areas?.find((a) => db.locations?.[a]) ?? e.to;
    const roll = rng();
    if (roll < 0.2 && maybeKidnap(ctx, pc, near, { chance: 1, ...(leg?.captors && db.mobTables?.[leg.captors] ? { table: leg.captors, captors: 'raiders' } : {}), rng })) {
      report(ctx, pc, e, { text: `raiders fell on the caravan on ${leg?.name ?? 'the road'}, took the cargo and carried ${pc.name} off! Rescue them from the captors' hideout (a way there opens from ${label(db.locations?.[near], near)}).`, failed: true });
    } else if (roll < 0.45) {
      strand(ctx, pc, e.to, 'caravan');
      report(ctx, pc, e, { text: `the caravan was scattered on ${leg?.name ?? 'the road'} and the cargo lost. ${pc.name} made it to ${dest} on foot and waits there to be picked up.`, failed: true });
    } else {
      report(ctx, pc, e, { text: `trouble on ${leg?.name ?? 'the road'}: the cargo was lost, and the hires' pay with it.`, failed: true });
    }
    if (leg) changeRoadSafety(state, leg.id, -5); // word gets round: the road is easy pickings
    return;
  }
  const items = { [mainCurrency(db)]: Math.round(Number(e.payoff ?? 0) * (0.85 + rng() * 0.3)) };
  toStash(state, items);
  for (const id of legsBetween(e.from, e.to).map((l) => l.id)) changeRoadSafety(state, id, 1); // traffic keeps a road alive
  record(state, 'caravanRuns', 1); // achievements ("record" goals)
  report(ctx, pc, e, { text: `the caravan is home from ${dest}: ${describeHaul(db, items)} (waits in the stash).`, items });
}

/** One roll on a loot table, as [{ item, count }] (no logging). */
function giveDropsQuiet(db, table, rng) {
  return rollLootCall(db, { table }, rng);
}

function describeHaul(db, items) {
  const parts = Object.entries(items).filter(([, n]) => n > 0).map(([id, n]) => `${label(db.items?.[id], id)}${n > 1 ? ` ×${n}` : ''}`);
  return parts.length ? `${parts.join(', ')}.` : 'nothing worth keeping.';
}

// ---- The stash ----

/** Everything waiting at Home: [{ item, count }]. */
export function stashList(state) {
  const s = state.errandStash ?? {};
  const all = {};
  for (const block of [s.items, s.dropped]) for (const [id, n] of Object.entries(block ?? {})) all[id] = (all[id] ?? 0) + n;
  return Object.entries(all).filter(([, n]) => n > 0).map(([item, count]) => ({ item, count }));
}

/** Bring the stash into the party's inventory. Only at a Sanctuary. */
export function collectStash(ctx) {
  const { db, state } = ctx;
  if (state.battle || state.scene) return 'Finish the current encounter first.';
  if (!db.locations?.[state.location]?.sanctuary) return 'The stash can only be collected at a Sanctuary.';
  const s = state.errandStash;
  if (!stashList(state).length) return 'The stash is empty.';
  // Found loot rolls gear modifiers like any drop; crafted and returned things come in as they are.
  giveDrops(ctx, Object.entries(s.dropped ?? {}).map(([item, count]) => ({ item, count })));
  for (const [id, n] of Object.entries(s.items ?? {})) {
    state.inventory[id] = (state.inventory[id] ?? 0) + n;
    if (db.items?.[id] && !state.gear?.[id]) discover(ctx, 'items', id, { quiet: true });
  }
  ctx.log(`📦 The party collects the stash from Home: ${describeHaul(db, Object.fromEntries(stashList(state).map((x) => [x.item, x.count])))}`, 'reward');
  delete state.errandStash;
  return null;
}

export const ERRAND_DAY_MS = GAME_DAY_MS;
