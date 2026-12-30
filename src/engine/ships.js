// ============================================================================
//  SHIPS — owned ships: hulls, upgrades, crews, voyages between ports, ship combat, raising wrecks.
// ============================================================================
//
// CONTENT
//   content/ships/        hull templates:
//     { "id": "tw_sloop", "name": "Sloop", "icon": "⛵", "description": "…",
//       "speed": 4,                      sea distance covered per sea encounter (crossings take ⌈length ÷ speed⌉)
//       "durability": 100,               hit points in ship combat
//       "slots": ["deck", "hold"],       upgrade slots and their types (deck | hold | below)
//       "crew": 0,                       hands needed (0: the party sails her alone)
//       "crewOnly": ["merrow"],          (optional) only these crews will sign on
//       "sailing": 1,                    Sailing level the captain needs
//       "guns": 1, "cargo": 1,           built-in guns and cargo before upgrades
//       "builtIn": { "bell": 1 },        (optional) upgrade effects that come with the hull
//       "price": 2000,                   gold at a shipyard that sells it (omit: not for sale)
//       "kit": "tw_sloop_kit" }          (optional) the crafted kit item a shipyard can launch instead
//   content/shipUpgrades/ { "id": "tw_sails", "name": "Sails and Rigging", "icon": "⛵", "fits": ["deck"],
//       "tiers": [{ "price": 800, "kit": "tw_sails_kit_1", "speed": 0.5 }, …] }   each tier's effects replace the last's
//       Effects: speed, durability, guns, cargo, nets, crane, quarters, bell, luck (figureheads), evasion
//   content/shipCrews/    { "id": "tw_crew_veteran", "name": "Veteran sailors", "icon": "⚓", "perHand": 8,
//       "quarters": true, "quality": 1.2, "speed": 0, "desert": 0, "wrongPort": 0, "raid": 0, "risk": -0.04,
//       "conditions": […] }              cost per voyage = perHand × hands, kept within 50–250 gold
//   A location's "port": { "x": 0, "y": 0, "name": "Isaborne", "crews": ["tw_crew_veteran"], "sanctuary": "…",
//       "conditions": […], "ownShipOnly": true }  — a harbour a ship can sail to (once visited) and dock at
//   A location's "shipyard": { "port": "tw_harbour", "hulls": ["tw_sloop"], "upgrades": true, "conditions": […] }
//   A location's "raisesShips": { "port": "tw_harbour", "conditions": […], "base": 1000 } — the merrow raise wrecks
//   The open sea: a location with "voyage": true, explorable, where sea encounters happen; its only ways out are the
//   voyage's destination and its port of departure, each as far as the voyage's sea encounters.
//
// STATE
//   state.ships = { id: { id, hull, name, port, durability, slots: [{ upgrade, tier } | null], crew, damaged,
//                         sunk, wreck, raised, errand } }
//   state.voyage = { ship, from, to, legs }   while the party is at sea on its own ship
//   state.shipBattle = { … }                   during ship combat (encounter type "shipBattle")

import { checkAll } from './conditions.js';
import { label } from './effects.js';
import { mainCurrency } from './shop.js';
import { skillLevel } from './skills.js';
import { livingPcs, leaderOf } from './party.js';
import { random } from './rng.js';

export const SAILING = 'sailing';
export const CREW_COST_MIN = 50;
export const CREW_COST_MAX = 250;
export const REPAIR_GOLD_PER_POINT = 2;
export const SHIPYARD_REPAIR_DISCOUNT = 0.25;
export const DAMAGED_AT = 0.5; // below this share of durability a ship is damaged: no sailing until repaired
export const RAISE_BASE = 1000;
export const NAME_MAX = 32;

const gold = (db, state) => Number(state.inventory?.[mainCurrency(db)] ?? 0);
function pay(db, state, n) {
  const cur = mainCurrency(db);
  const left = gold(db, state) - n;
  if (left > 0) state.inventory[cur] = left; else delete state.inventory[cur];
}
const hullOf = (db, ship) => db.ships?.[ship?.hull] ?? null;
export const shipsOf = (state) => Object.values(state.ships ?? {});
export const liveShips = (state) => shipsOf(state).filter((s) => !s.sunk);
export const shipById = (state, id) => state.ships?.[id] ?? null;
export const isPort = (db, id) => Boolean(db.locations?.[id]?.port);
export const portName = (db, id) => db.locations?.[id]?.port?.name ?? label(db.locations?.[id], id);

/**
 * Ports the party can sail to: those it has visited, and owned-ship-only ports ("ownShipOnly": the trench anchorage),
 * which nobody can visit any other way, once their conditions pass.
 */
export function knownPorts(db, state) {
  return Object.values(db.locations ?? {}).filter((l) => l.port && ((state.visits?.[l.id] ?? 0) > 0 || l.port.ownShipOnly) && checkAll(state, l.port.conditions ?? [], { db })).map((l) => l.id);
}

/** Sea distance between two ports (at least 1). */
export function routeLength(db, a, b) {
  const p = db.locations?.[a]?.port; const q = db.locations?.[b]?.port;
  if (!p || !q) return 1;
  return Math.max(1, Math.round(Math.hypot(Number(p.x ?? 0) - Number(q.x ?? 0), Number(p.y ?? 0) - Number(q.y ?? 0))));
}

/** The ship's numbers: hull + built-ins + upgrades (+ its crew's speed). */
export function shipStats(db, ship) {
  const h = hullOf(db, ship) ?? {};
  const out = { speed: Number(h.speed ?? 3), maxDurability: Number(h.durability ?? 100), guns: Number(h.guns ?? 1), cargo: Number(h.cargo ?? 1),
    nets: 0, crane: 0, quarters: 0, bell: 0, luck: 0, evasion: 0, crewNeed: Number(h.crew ?? 0), sailing: Number(h.sailing ?? 1) };
  const add = (fx) => { for (const k of ['speed', 'durability', 'guns', 'cargo', 'nets', 'crane', 'quarters', 'bell', 'luck', 'evasion']) if (fx?.[k] != null) out[k === 'durability' ? 'maxDurability' : k] += Number(fx[k]); };
  add(h.builtIn);
  for (const s of ship?.slots ?? []) {
    const up = s && db.shipUpgrades?.[s.upgrade];
    const tier = up?.tiers?.[Math.max(0, (s.tier ?? 1) - 1)];
    if (tier) add(tier);
  }
  const crew = db.shipCrews?.[ship?.crew];
  if (crew?.speed) out.speed += Number(crew.speed);
  out.speed = Math.max(1, out.speed);
  return out;
}

/** Sea encounters a crossing takes. */
export const legsFor = (db, ship, from, to) => Math.max(1, Math.ceil(routeLength(db, from, to) / shipStats(db, ship).speed));

/** The best Sailing level among the living PCs in the party (and who has it). */
export function bestSailor(db, state) {
  let best = null; let level = 0;
  for (const pc of livingPcs(state)) { const l = skillLevel(db, pc, SAILING).total; if (l > level) { level = l; best = pc; } }
  return { pc: best, level };
}

/** Gold a voyage costs in wages (0 with no crew). */
export function crewCost(db, ship) {
  const crew = db.shipCrews?.[ship?.crew];
  const hands = shipStats(db, ship).crewNeed;
  if (!crew || hands <= 0) return 0;
  return Math.max(CREW_COST_MIN, Math.min(CREW_COST_MAX, Math.round(Number(crew.perHand ?? 5) * hands)));
}

/** Why this ship can't sail now (with the party, or on an errand with that captain's Sailing), or null. */
export function sailBlocker(db, state, ship, { sailing = null } = {}) {
  if (!ship) return 'No such ship.';
  if (ship.sunk) return `${ship.name} lies on the bottom.`;
  if (ship.errand) return `${ship.name} is out on an errand.`;
  const st = shipStats(db, ship);
  if (ship.durability < st.maxDurability * DAMAGED_AT) return `${ship.name} is too badly damaged to sail: repair her first.`;
  const level = sailing ?? bestSailor(db, state).level;
  if (level < st.sailing) return `${label(hullOf(db, ship), 'This ship')} needs a captain with Sailing ${st.sailing}.`;
  if (st.crewNeed > 0) {
    const crew = db.shipCrews?.[ship.crew];
    if (!crew) return `${ship.name} needs a crew of ${st.crewNeed}.`;
    if (crew.quarters !== false && st.quarters < st.crewNeed) return `${ship.name} has quarters for ${st.quarters} of her ${st.crewNeed} crew: fit more Crew Quarters.`;
  }
  const cost = crewCost(db, ship);
  if (cost > gold(db, state)) return `The crew's wages for the voyage are ${cost} gold.`;
  return null;
}

/** The open-sea location the party sails through. */
export const openSeaOf = (db) => Object.values(db.locations ?? {}).find((l) => l.voyage)?.id ?? null;

/** Set sail on ship `id` for port `to`, with the party aboard. Returns an error or null. */
export function setSail(ctx, id, to) {
  const { db, state } = ctx;
  const ship = shipById(state, id);
  if (state.battle || state.scene) return 'Finish what the party is doing first.';
  if (!ship) return 'No such ship.';
  if (ship.port !== state.location) return `${ship.name} is at ${portName(db, ship.port)}.`;
  if (!knownPorts(db, state).includes(to) || to === ship.port) return 'Pick a port the party knows.';
  const err = sailBlocker(db, state, ship); if (err) return err;
  const sea = openSeaOf(db); if (!sea) return 'There is no sea to sail.';
  const cost = crewCost(db, ship);
  if (cost) { pay(db, state, cost); ctx.log(`⚓ ${ship.name}'s crew is paid ${cost} gold for the voyage.`, 'system'); }
  const crew = db.shipCrews?.[ship.crew];
  let dest = to;
  // A crew that might not go where it's told (press-ganged hands): it puts in somewhere else.
  if (crew?.wrongPort && random() < Number(crew.wrongPort)) {
    const others = knownPorts(db, state).filter((p) => p !== to && p !== ship.port && !db.locations[p].port.ownShipOnly);
    if (others.length) { dest = others[Math.floor(random() * others.length)]; state.voyageWrong = to; }
  }
  state.voyage = { ship: id, from: ship.port, to: dest, legs: legsFor(db, ship, ship.port, dest) };
  ship.port = null;
  ctx.log(`⛵ ${ship.name} casts off from ${portName(db, state.voyage.from)}, bound for ${portName(db, to)}: about ${state.voyage.legs} sea encounter${state.voyage.legs === 1 ? '' : 's'}.`, 'special');
  ctx.enterLocation(sea);
  return null;
}

/** The open sea's ways out during a voyage: the destination and the port of departure. */
export function voyageConnections(db, state, locId) {
  const v = state.voyage;
  if (!v || !db.locations?.[locId]?.voyage) return [];
  return [{ id: v.to, distance: v.legs, alwaysAvailable: true }, { id: v.from, distance: v.legs, alwaysAvailable: true }];
}

/** Called on entering any location: arriving in port ends a voyage (the ship docks there). */
export function arriveByShip(ctx, locId) {
  const { db, state } = ctx;
  const v = state.voyage;
  if (!v || db.locations?.[locId]?.voyage) return;
  const ship = shipById(state, v.ship);
  delete state.voyage;
  if (!ship) return;
  if (ship.sunk) return;
  ship.port = isPort(db, locId) ? locId : v.from;
  if (locId === v.to) state.shipCrossings = (state.shipCrossings ?? 0) + 1; // the Cutter's pattern: 50 crossings
  if (state.voyageWrong) {
    if (locId !== state.voyageWrong) ctx.log(`⚓ The crew brings ${ship.name} in at ${portName(db, locId)}, not ${portName(db, state.voyageWrong)}, and shrugs.`, 'system');
    delete state.voyageWrong;
  }
  ctx.log(`⚓ ${ship.name} ties up at ${portName(db, ship.port)}.`, 'system');
  const crew = db.shipCrews?.[ship.crew];
  if (crew?.desert && random() < Number(crew.desert)) {
    ctx.log(`⚓ ${label(crew, 'The crew')} slip ashore in the night and don't come back. ${ship.name} needs a new crew.`, 'system');
    ship.crew = null;
  }
  if (ship.durability < shipStats(db, ship).maxDurability * DAMAGED_AT) { ship.damaged = true; ctx.log(`🔧 ${ship.name} needs repairs before she can sail again.`, 'system'); }
}

// ---- Owning ships: buying, launching, naming, upgrades, crews, repairs ----

export function shipyardHere(db, state) {
  const y = db.locations?.[state.location]?.shipyard;
  return y && checkAll(state, y.conditions ?? [], { db }) ? y : null;
}

const cleanName = (n, fallback) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || fallback;

export function grantShip(ctx, hullId, name, port) { return newShip(ctx, hullId, name, port); }

function newShip(ctx, hullId, name, port) {
  const { db, state } = ctx;
  const h = db.ships[hullId];
  state.shipSeq = (state.shipSeq ?? 0) + 1;
  const id = `ship_${state.shipSeq}`;
  const ship = { id, hull: hullId, name: cleanName(name, `${h.name} ${state.shipSeq}`), port, durability: Number(h.durability ?? 100), slots: (h.slots ?? []).map(() => null), crew: null };
  ship.durability = shipStats(db, ship).maxDurability;
  (state.ships ??= {})[id] = ship;
  ctx.log(`⛵ ${ship.name}, a ${label(h, hullId)}, is christened and tied up at ${portName(db, port)}.`, 'reward');
  return ship;
}

/** Hulls for sale or launchable here: [{ id, hull, price, kit, canBuy, canLaunch, reason }]. */
export function hullOffers(db, state) {
  const y = shipyardHere(db, state);
  if (!y) return [];
  return (y.hulls ?? []).filter((id) => db.ships?.[id]).map((id) => {
    const h = db.ships[id];
    const open = checkAll(state, h.conditions ?? [], { db });
    const kit = h.kit && (state.inventory?.[h.kit] ?? 0) > 0 ? h.kit : null;
    const price = h.price != null ? Number(h.price) : null;
    return { id, hull: h, price, kit, canBuy: open && price != null && gold(db, state) >= price, canLaunch: Boolean(kit), open };
  });
}

export function buyHull(ctx, hullId, name, { kit = false } = {}) {
  const { db, state } = ctx;
  const o = hullOffers(db, state).find((x) => x.id === hullId);
  if (!o) return 'This shipyard doesn\'t build that hull.';
  if (kit) {
    if (!o.kit) return `Craft the ${label(db.items?.[o.hull.kit], 'kit')} first.`;
    state.inventory[o.kit] -= 1; if (state.inventory[o.kit] <= 0) delete state.inventory[o.kit];
  } else {
    if (!o.open) return 'The shipwright won\'t sell that hull to the party yet.';
    if (o.price == null) return 'That hull can only be built from a crafted kit.';
    if (gold(db, state) < o.price) return `Not enough gold (${o.price}).`;
    pay(db, state, o.price);
  }
  newShip(ctx, hullId, name, shipyardHere(db, state).port ?? state.location);
  return null;
}

export function renameShip(ctx, id, name) {
  const ship = shipById(ctx.state, id);
  if (!ship) return 'No such ship.';
  const n = cleanName(name, ship.name);
  ctx.log(`⛵ ${ship.name} is renamed ${n}.`, 'system');
  ship.name = n;
  return null;
}

/** Upgrades this shipyard can fit to a slot of this ship: [{ upgrade, tier, price, kit, reason }]. */
export function upgradeOffers(db, state, ship, slot) {
  const y = shipyardHere(db, state);
  const h = hullOf(db, ship);
  const type = h?.slots?.[slot];
  if (!y || !y.upgrades || !ship || ship.port !== (y.port ?? state.location) || type == null) return [];
  const cur = ship.slots?.[slot];
  return Object.values(db.shipUpgrades ?? {}).filter((u) => (u.fits ?? []).includes(type) && checkAll(state, u.conditions ?? [], { db })).map((u) => {
    const tier = cur?.upgrade === u.id ? (cur.tier ?? 1) + 1 : 1;
    const t = u.tiers?.[tier - 1];
    if (!t) return null;
    const kit = t.kit && (state.inventory?.[t.kit] ?? 0) > 0 ? t.kit : null;
    return { upgrade: u.id, def: u, tier, price: Number(t.price ?? 0), kit, replaces: cur && cur.upgrade !== u.id ? cur : null };
  }).filter(Boolean);
}

export function installUpgrade(ctx, id, slot, upgradeId, { kit = false } = {}) {
  const { db, state } = ctx;
  const ship = shipById(state, id);
  const o = upgradeOffers(db, state, ship, slot).find((x) => x.upgrade === upgradeId);
  if (!o) return 'The shipwright can\'t fit that here.';
  if (kit) {
    if (!o.kit) return 'Craft the fitting first.';
    state.inventory[o.kit] -= 1; if (state.inventory[o.kit] <= 0) delete state.inventory[o.kit];
  } else {
    if (gold(db, state) < o.price) return `Not enough gold (${o.price}).`;
    pay(db, state, o.price);
  }
  const before = shipStats(db, ship).maxDurability;
  ship.slots[slot] = { upgrade: upgradeId, tier: o.tier };
  const after = shipStats(db, ship).maxDurability;
  if (after > before) ship.durability += after - before;
  ship.durability = Math.min(ship.durability, after);
  ctx.log(`🔨 ${label(o.def, upgradeId)}${o.def.tiers.length > 1 ? ` (tier ${o.tier})` : ''} is fitted to ${ship.name}.`, 'reward');
  return null;
}

/** Crews that will sign on with this ship here: [{ id, crew, cost, reason }]. */
export function crewOffers(db, state, ship) {
  const port = db.locations?.[state.location]?.port;
  if (!port || !ship || ship.port !== state.location) return [];
  const h = hullOf(db, ship);
  const st = shipStats(db, ship);
  if (st.crewNeed <= 0) return [];
  return (port.crews ?? []).map((cid) => db.shipCrews?.[cid]).filter(Boolean).map((c) => {
    let reason = null;
    if (!checkAll(state, c.conditions ?? [], { db })) reason = c.lockedText ?? 'They won\'t sign on with the party.';
    else if (h.crewOnly && !h.crewOnly.includes(c.id)) reason = `${label(h, 'This hull')} only takes ${h.crewOnly.map((x) => label(db.shipCrews?.[x], x)).join(' or ')}.`;
    else if (c.quarters !== false && st.quarters < st.crewNeed) reason = `Room aboard for ${st.quarters} of ${st.crewNeed}: fit Crew Quarters first.`;
    return { id: c.id, crew: c, cost: Math.max(CREW_COST_MIN, Math.min(CREW_COST_MAX, Math.round(Number(c.perHand ?? 5) * st.crewNeed))), reason };
  });
}

export function hireCrew(ctx, id, crewId) {
  const { db, state } = ctx;
  const ship = shipById(state, id);
  const o = crewOffers(db, state, ship).find((x) => x.id === crewId);
  if (!o) return 'That crew isn\'t hiring on here.';
  if (o.reason) return o.reason;
  ship.crew = crewId;
  ctx.log(`⚓ ${label(o.crew, crewId)} sign ${ship.name}'s articles: ${o.cost} gold in wages for each voyage.`, 'system');
  return null;
}

export function dismissCrew(ctx, id) {
  const ship = shipById(ctx.state, id);
  if (!ship?.crew) return 'No crew to dismiss.';
  if (ship.port !== ctx.state.location) return 'Only in the ship\'s port.';
  ctx.log(`⚓ ${ship.name}'s crew is paid off.`, 'system');
  ship.crew = null;
  return null;
}

/** What repairing this ship costs here (null: not here). */
export function repairCost(db, state, ship) {
  const y = shipyardHere(db, state);
  const atYard = Boolean(y && ship && (y.port ?? state.location) === ship.port);
  if (!ship || ship.sunk || (ship.port !== state.location && !atYard)) return null;
  const missing = shipStats(db, ship).maxDurability - ship.durability;
  if (missing <= 0) return 0;
  return Math.ceil(missing * REPAIR_GOLD_PER_POINT * (atYard ? 1 - SHIPYARD_REPAIR_DISCOUNT : 1));
}

export function repairShip(ctx, id) {
  const { db, state } = ctx;
  const ship = shipById(state, id);
  const cost = repairCost(db, state, ship);
  if (cost == null) return 'Repairs happen in the ship\'s own port (or its shipyard).';
  if (cost === 0) return `${ship.name} is sound.`;
  if (gold(db, state) < cost) return `Not enough gold (${cost}).`;
  pay(db, state, cost);
  ship.durability = shipStats(db, ship).maxDurability;
  delete ship.damaged;
  ctx.log(`🔧 ${ship.name} is caulked, patched and sound again (−${cost} gold).`, 'reward');
  return null;
}

/** Raising a sunk ship where the merrow will do it: { cost, reason } or null if nobody here can. */
export function raiseInfo(db, state, ship) {
  const r = db.locations?.[state.location]?.raisesShips;
  if (!r || !ship?.sunk) return null;
  const cost = Number(r.base ?? RAISE_BASE) * ((ship.raised ?? 0) + 1);
  let reason = null;
  if (!checkAll(state, r.conditions ?? [], { db })) reason = r.lockedText ?? 'They won\'t do it for the party.';
  else if (gold(db, state) < cost) reason = `Not enough gold (${cost}).`;
  return { cost, reason, port: r.port };
}

export function raiseShip(ctx, id) {
  const { db, state } = ctx;
  const ship = shipById(state, id);
  const info = raiseInfo(db, state, ship);
  if (!info) return 'Nobody here can raise a wreck.';
  if (info.reason) return info.reason;
  pay(db, state, info.cost);
  ship.raised = (ship.raised ?? 0) + 1;
  delete ship.sunk; delete ship.wreck;
  ship.port = info.port ?? state.location;
  ship.durability = Math.ceil(shipStats(db, ship).maxDurability * DAMAGED_AT);
  ship.damaged = true;
  ctx.log(`🧜 Under the merrow's songs ${ship.name} rises off the bottom, streaming weed, and is towed to ${portName(db, ship.port)}. She needs repairs (−${info.cost} gold).`, 'reward');
  return null;
}

/** A ship is lost: sunk where it was (a voyage, an errand). */
export function sinkShip(ctx, ship, where) {
  ship.sunk = true;
  ship.wreck = where ?? null;
  ship.port = null;
  ship.durability = 0;
  delete ship.errand;
  ctx.log(`🌊 ${ship.name} goes down.`, 'hurt');
}

// ---- Ship combat (encounter type "shipBattle") ----
//
// "enemy": { "name": "a corsair brig", "icon": "🏴‍☠️", "hull": 140, "guns": 3, "speed": 3, "boards": 0.3,
//            "board": "<battle encounter: fighting the enemy crew on deck>", "sinkEffects": [effects when she sinks] }
// Each round the party's ship picks an action; the enemy fires its guns, and a boarder may grapple:
//   broadside  guns × 4–8 damage (× crew quality, +5% a level of the captain's Sailing)
//   board      close and board: 35% + 5% a Sailing level + 10% for each point of speed over theirs → the boarding fight
//   evade      run for it: 30% + 7% a point of speed over theirs + 4% a Sailing level → the fight ends
//   repair     patch the hull: 10 + 3 a Sailing level
//   auto       the captain fights it out to the end

const between = (a, b) => a + Math.floor(random() * (b - a + 1));
const pctMax = (n) => Math.max(0.05, Math.min(0.95, n));

export function shipBattleView(db, state) {
  const b = state.shipBattle; if (!b) return null;
  const ship = shipById(state, b.ship);
  return { ...b, ship, stats: ship ? shipStats(db, ship) : null };
}

export function startShipBattle(ctx, enc) {
  const { db, state } = ctx;
  const ship = shipById(state, state.voyage?.ship);
  if (!ship) return null;
  const e = enc.enemy ?? {};
  state.shipBattle = { enc: enc.id, ship: ship.id, round: 0, enemy: { name: e.name ?? 'an enemy ship', icon: e.icon ?? '🏴‍☠️', hull: Number(e.hull ?? 100), maxHull: Number(e.hull ?? 100), guns: Number(e.guns ?? 2), speed: Number(e.speed ?? 3), boards: Number(e.boards ?? 0) } };
  return state.shipBattle;
}

/** The scene for the current round (text and the five actions). */
export function shipBattleScene(db, state) {
  const b = state.shipBattle; const ship = shipById(state, b?.ship);
  if (!b || !ship) return null;
  const st = shipStats(db, ship);
  const status = `⛵ ${ship.name}: hull ${Math.max(0, ship.durability)}/${st.maxDurability} · ${b.enemy.icon} ${b.enemy.name}: hull ${Math.max(0, b.enemy.hull)}/${b.enemy.maxHull}`;
  const act = (action, labelText) => ({ label: labelText, effects: [{ type: 'shipAction', action }], echo: true });
  const odds = shipOdds(db, state);
  const pct = (x) => `${Math.round(x * 100)}%`;
  return {
    text: b.round === 0 ? status : `Round ${b.round + 1}. ${status}`,
    choices: [act('broadside', `💥 Broadside (${st.guns} gun${st.guns === 1 ? '' : 's'})`), act('board', `🪝 Close and board (${pct(odds.board)})`), act('evade', `💨 Run for it (${pct(odds.evade)})`), act('repair', '🔧 Patch the hull'), act('auto', '⚓ Leave it to the captain')],
  };
}

/** Odds for the current round (for the UI and for "auto"). */
export function shipOdds(db, state) {
  const b = state.shipBattle; const ship = shipById(state, b?.ship);
  if (!b || !ship) return null;
  const st = shipStats(db, ship);
  const s = bestSailor(db, state).level;
  return { board: pctMax(0.35 + 0.05 * s + 0.1 * (st.speed - b.enemy.speed)), evade: pctMax(0.3 + 0.07 * (st.speed - b.enemy.speed) + 0.04 * s + st.evasion), sailing: s, stats: st };
}

/**
 * Play one round (or, for "auto", the whole fight). Returns the outcome: null (go on), 'board', 'sunk' (the enemy),
 * 'lost' (the party's ship), 'escaped'.
 */
export function shipRound(ctx, action) {
  const { db, state } = ctx;
  const b = state.shipBattle; const ship = shipById(state, b?.ship);
  if (!b || !ship) return 'escaped';
  if (action === 'auto') {
    for (let i = 0; i < 40; i++) {
      const st = shipStats(db, ship); const odds = shipOdds(db, state);
      const pick = ship.durability < st.maxDurability * 0.3 && odds.evade > 0.4 ? 'evade'
        : b.enemy.hull <= b.enemy.maxHull * 0.4 && odds.board > 0.5 ? 'board'
          : st.guns <= 1 && odds.board > 0.45 ? 'board' : 'broadside';
      const out = shipRound(ctx, pick);
      if (out) return out;
    }
    return 'escaped';
  }
  const st = shipStats(db, ship);
  const crew = db.shipCrews?.[ship.crew];
  const quality = Number(crew?.quality ?? 1);
  const odds = shipOdds(db, state);
  b.round += 1;
  let out = null;
  if (action === 'broadside') {
    const dmg = Math.round(Array.from({ length: Math.max(1, st.guns) }, () => between(4, 8)).reduce((n, x) => n + x, 0) * quality * (1 + 0.05 * odds.sailing));
    b.enemy.hull -= dmg;
    ctx.log(`💥 ${ship.name}'s guns hit ${b.enemy.name} for ${dmg}.`, 'special');
    if (b.enemy.hull <= 0) out = 'sunk';
  } else if (action === 'board') {
    if (random() < odds.board) { ctx.log(`🪝 Grapnels fly, the hulls grind together, and the boarders go over the rail!`, 'special'); out = 'board'; }
    else ctx.log(`🪝 ${b.enemy.name} sheers off before the grapnels can bite.`, 'system');
  } else if (action === 'evade') {
    if (random() < odds.evade) { ctx.log(`💨 ${ship.name} crowds on sail and leaves ${b.enemy.name} wallowing astern.`, 'special'); out = 'escaped'; }
    else ctx.log(`💨 ${b.enemy.name} holds her course and stays close.`, 'system');
  } else if (action === 'repair') {
    const fix = Math.min(st.maxDurability - ship.durability, 10 + 3 * odds.sailing);
    ship.durability += fix;
    ctx.log(`🔧 Carpenters patch the worst of it: +${fix} hull.`, 'system');
  }
  if (out) return endIfDone(ctx, out);
  // The enemy's turn: guns, and perhaps grapnels.
  if (b.enemy.guns > 0) {
    const dmg = Math.round(Array.from({ length: b.enemy.guns }, () => between(4, 8)).reduce((n, x) => n + x, 0) * (1 - Math.min(0.5, 0.03 * odds.sailing + st.evasion)));
    ship.durability -= dmg;
    ctx.log(`${b.enemy.icon} ${b.enemy.name} fires: ${dmg} damage to ${ship.name}.`, 'hurt');
    if (ship.durability <= 0) return endIfDone(ctx, 'lost');
  }
  if (b.enemy.boards > 0 && random() < b.enemy.boards) { ctx.log(`${b.enemy.icon} ${b.enemy.name} comes alongside, and her crew swarms over the rail!`, 'hurt'); return endIfDone(ctx, 'board'); }
  return null;
}

function endIfDone(ctx, out) { return out; }

/** Where a voyage ends if the ship goes down: the nearer of the two ports (by how far the ship got). */
export function nearestPort(db, state) {
  const v = state.voyage; if (!v) return null;
  return (state.exploresHere ?? 0) * 2 >= v.legs ? v.to : v.from;
}
