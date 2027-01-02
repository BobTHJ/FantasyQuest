// ============================================================================
//  GEAR PIECES — every piece of gear is its own item: sockets, gems, taint, broken.
// ============================================================================
//
// When gear enters the inventory (loot, shops, quests, crafting…) each copy becomes a unique piece with an id like
// "leather_cap#12" (normalizeGear, run after every action). Its state lives in the save:
//   state.gear["leather_cap#12"] = { base: "leather_cap", sockets: [{ color: "red", gem: null }], taint: 0, broken: false }
// and a matching item is registered in db.items, built from the base item + its gems (or with nothing working while
// broken), so the rest of the game (equipping, bonuses, cards, selling) treats it like any other item.
//
// SOCKETS: items of rarity Uncommon or better roll sockets when they become a piece (SOCKETS_BY_RARITY), with random
// colors (SOCKET_COLOR_WEIGHTS). Content can fix them instead: "sockets": ["red", "black"].
// GEMS: items of type "gem" with "gem": { "color": "red", "bonuses": { … }, "weaponDamage": 1, "procChance": 0.03,
//   "taintReduction": 1 }. Uncut stones ("tier", "cuts") are cut with Jewelcrafting cut patterns (skills.js).
//   Fit rules: a gem goes in a socket of its color; a primary gem also fits the secondary colors made from it
//   (red → orange, purple); white gems fit any socket except black; black sockets only take black gems.
// MODIFIERS: gear that drops may roll prefixes/suffixes ("Flaming …", "… of the Wolf"): see gearModifiers.js.
//   They're kept on the piece ("mods") and applied before gems.
// BREAKING: after every battle, each piece of gear the party wore has BREAK_CHANCE (or the item's "breakChance") to
//   break: it gives nothing until repaired, and its Taint goes up by 1.
// REPAIRING: with the item's repair skill ("repairSkill", or by slot: REPAIR_SKILL_BY_SLOT), for the skill's TU.
//   Chance = 50% + 2% per skill level − 1% per Taint (after gem taint reduction) − 5% per rarity step above Common.
//   A failure costs only the TU, except a 1% chance that the item is destroyed (its gems are saved).

import { classPerks } from './classes.js';
import { RARITIES } from './rarity.js';
import { random } from './rng.js';
import { mergeBonuses, skillLevel, skillTu } from './skills.js';
import { accrueTime, spendTu } from './time.js';
import { label, discover } from './effects.js';
import { applyModifiers, modifiedName, rollModifiers } from './gearModifiers.js';

export const BREAK_CHANCE = 0.005;
export const REPAIR_BASE = 0.5;
export const REPAIR_PER_LEVEL = 0.02;
export const REPAIR_PER_TAINT = 0.01;
export const REPAIR_PER_RARITY = 0.05;
export const DESTROY_ON_FAIL = 0.01;

/** [min, max] sockets rolled for each rarity. */
export const SOCKETS_BY_RARITY = { uncommon: [0, 2], rare: [1, 3], epic: [2, 5], legendary: [3, 7], mythical: [5, 10] };

export const GEM_COLORS = {
  red:    { label: 'Red',    icon: '🔴', tier: 'primary' },
  yellow: { label: 'Yellow', icon: '🟡', tier: 'primary' },
  blue:   { label: 'Blue',   icon: '🔵', tier: 'primary' },
  orange: { label: 'Orange', icon: '🟠', tier: 'secondary', from: ['red', 'yellow'] },
  green:  { label: 'Green',  icon: '🟢', tier: 'secondary', from: ['yellow', 'blue'] },
  purple: { label: 'Purple', icon: '🟣', tier: 'secondary', from: ['red', 'blue'] },
  white:  { label: 'White',  icon: '⚪', tier: 'white' },
  black:  { label: 'Black',  icon: '⚫', tier: 'black' },
};
export const SOCKET_COLOR_WEIGHTS = { red: 5, yellow: 5, blue: 5, orange: 3, green: 3, purple: 3, white: 2, black: 1 };

export const REPAIR_SKILL_BY_SLOT = {
  main_hand: 'blacksmithing', off_hand: 'blacksmithing',
  head: 'leatherworking', shoulders: 'leatherworking', chest: 'leatherworking', arms: 'leatherworking', legs: 'leatherworking', feet: 'leatherworking',
  back: 'tailoring', neck: 'jewelcrafting', ring: 'jewelcrafting', saddle: 'leatherworking',
};

export const isPiece = (state, id) => Boolean(state.gear?.[id]);
export const pieceOf = (state, id) => state.gear?.[id] ?? null;
const rarityIndex = (r) => Math.max(0, Object.keys(RARITIES).indexOf(r ?? 'common'));

/** Can a gem of this color go in a socket of that color? */
export function gemFits(gemColor, socketColor) {
  if (socketColor === 'black' || gemColor === 'black') return gemColor === socketColor;
  if (gemColor === 'white') return true;
  if (gemColor === socketColor) return true;
  return Boolean(GEM_COLORS[socketColor]?.from?.includes(gemColor));
}

// ---- Making pieces ----

function rollSockets(base, rng) {
  const more = Math.max(0, Number(base.extraSockets ?? 0));
  const colors = Object.entries(SOCKET_COLOR_WEIGHTS);
  const total = colors.reduce((s, [, w]) => s + w, 0);
  const pick = () => { let r = rng() * total; for (const [color, w] of colors) { r -= w; if (r < 0) return { color, gem: null }; } return { color: 'red', gem: null }; };
  if (Array.isArray(base.sockets)) return [...base.sockets.filter((c) => GEM_COLORS[c]).map((color) => ({ color, gem: null })), ...Array.from({ length: more }, pick)];
  const range = SOCKETS_BY_RARITY[base.rarity] ?? [0, 0];
  // "extraSockets": crafted with an optional component that adds sockets (skills.js craftedVariant)
  const n = range[0] + Math.floor(rng() * (range[1] - range[0] + 1)) + more;
  return Array.from({ length: n }, pick);
}

/** Make a new unique piece of a gear item. Returns its id. */
export function createPiece(db, state, baseId, rng = random, { dropped = false, mods: setMods = null } = {}) {
  const base = db.items[baseId];
  state.gearSeq = (state.gearSeq ?? 0) + 1;
  const id = `${baseId}#${state.gearSeq}`;
  (state.gear ??= {})[id] = { base: baseId, sockets: rollSockets(base, rng), taint: 0, broken: false };
  const mods = setMods?.length ? setMods : dropped ? rollModifiers(db, base, rng) : [];
  if (mods.length) state.gear[id].mods = mods;
  registerPiece(db, state, id);
  return id;
}

/**
 * The log line that just announced this gear ("The party receives a Rusty Sword") learns which piece it became, so its
 * tooltip can show that piece (rolled modifiers, sockets). icon.pieces fills up to icon.count, newest line first.
 */
function linkLogLine(state, base, piece) {
  const log = state.log ?? [];
  for (let i = log.length - 1; i >= Math.max(0, log.length - 40); i--) {
    const ic = log[i]?.icon;
    if (ic?.kind !== 'items' || ic.id !== base || (ic.pieces?.length ?? 0) >= (ic.count ?? 1)) continue;
    (ic.pieces ??= []).push(piece);
    return;
  }
}

/** Is this an item that should be a unique piece (gear that isn't one yet)? */
const needsPiece = (db, state, id) => db.items?.[id]?.type === 'gear' && !isPiece(state, id);

/**
 * Turn plain gear in the inventory and equipment into unique pieces. Run after every action, so every way of
 * getting gear works. Returns true if anything changed.
 */
export function normalizeGear(db, state, rng = random) {
  let changed = false;
  for (const [id, n] of Object.entries(state.inventory ?? {})) {
    if (!needsPiece(db, state, id) || !(n > 0)) continue;
    delete state.inventory[id];
    for (let i = 0; i < n; i++) {
      const mods = state.pendingMods?.[id]?.shift() ?? null; // set modifiers: a shop's special offer, a crafting extra
      const dropped = !mods && (state.pendingDrops?.[id] ?? 0) > 0; // loot can roll modifiers
      if (dropped) state.pendingDrops[id] -= 1;
      const piece = createPiece(db, state, id, rng, { dropped, mods });
      state.inventory[piece] = 1;
      linkLogLine(state, id, piece);
    }
    delete state.itemCharges?.[id];
    changed = true;
  }
  for (const who of everyone(state)) {
    for (const [slot, id] of Object.entries(who.equipment ?? {})) {
      if (!id || !needsPiece(db, state, id)) continue;
      who.equipment[slot] = createPiece(db, state, id, rng);
      changed = true;
    }
  }
  delete state.pendingDrops; // anything not turned into a piece this time wasn't a drop after all
  delete state.pendingMods;
  return changed;
}

/** The NPC companion wearing this piece, or null. */
const companionWearing = (state, id) => Object.values(state.companions ?? {}).find((pc) => pc.npc && Object.values(pc.equipment ?? {}).includes(id)) ?? null;

/** Every character that can wear gear: the main character, companions and pets. */
const everyone = (state) => [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})].filter(Boolean);

/** Register every piece from a save in db.items (after crafted variants, which pieces can be made from). */
export function registerAllPieces(db, state) {
  for (const id of Object.keys(state.gear ?? {})) registerPiece(db, state, id);
}

/** Taint after gem reductions. */
export function effectiveTaint(db, piece) {
  const reduce = (piece.sockets ?? []).reduce((s, so) => s + Number(db.items?.[so.gem]?.gem?.taintReduction ?? 0), 0)
    + Number(db.items?.[piece.base]?.taintReduction ?? 0); // crafted with a taint-resisting optional component
  return Math.max(0, Number(piece.taint ?? 0) - reduce);
}

/** (Re)build a piece's item in db.items from its base item, gems and broken state. */
export function registerPiece(db, state, id) {
  const piece = state.gear?.[id];
  const base = db.items?.[piece?.base];
  if (!piece || !base) return;
  const def = { ...base, id, _baseId: piece.base, _file: '(gear piece)', _crafted: true, _piece: true };
  delete def._changed;
  def.sockets = piece.sockets.map((s) => s.color);
  const name = modifiedName(db, base.name ?? piece.base, piece.mods);
  def.name = name;
  if (piece.mods?.length) def.modifiers = [...piece.mods];
  if (piece.broken) {
    // Broken: still worn, but nothing works until it's repaired.
    for (const k of ['bonuses', 'actions', 'procs', 'buffs', 'attack', 'use', 'stances', 'startingStance', 'skillBonuses', 'trainedSkillBonuses', 'set']) delete def[k];
    def.name = `${name} (broken)`;
  } else {
    applyModifiers(db, def, piece.mods); // before gems, so gems boost modifier procs too
    const own = def.bonuses;
    const gemBonuses = [];
    for (const s of piece.sockets) {
      const gem = db.items?.[s.gem]?.gem;
      if (!gem) continue;
      if (gem.bonuses) { def.bonuses = mergeBonuses(def.bonuses ?? {}, gem.bonuses); gemBonuses.push({ gem: s.gem, bonuses: gem.bonuses }); }
      if (gem.weaponDamage && def.attack?.damage) def.attack = { ...def.attack, damage: def.attack.damage.map((d) => d + Number(gem.weaponDamage)) };
      if (gem.procChance && def.procs?.length) def.procs = def.procs.map((p) => ({ ...p, chance: Math.min(1, Number(p.chance ?? 1) + Number(gem.procChance)) }));
    }
    // Where its bonuses come from, for the character sheet's breakdowns (statSources.js): its own, then each gem's.
    if (gemBonuses.length) { def._ownBonuses = own ?? {}; def._gemBonuses = gemBonuses; }
  }
  // Gems come back out when it's sold, so they don't add to its price; modifiers do.
  def.value = Number(base.value ?? 0) + (piece.mods ?? []).reduce((s, m) => s + Number(db.gearModifiers?.[m]?.value ?? 0), 0);
  db.items[id] = def;
}

// ---- Breaking ----

/** After a battle: each worn piece may break. Returns the ids that broke. */
export function rollBreakage(ctx, pcs, rng = random) {
  const { db, state } = ctx;
  const broke = [];
  // A Master Armorsmith in the party keeps everyone's gear in better shape (class perk "partyBreakFactor").
  const factor = Math.min(1, ...pcs.map((pc) => Number(classPerks(db, pc).partyBreakFactor ?? 1)));
  for (const pc of pcs) {
    const noTaint = Boolean(classPerks(db, pc).noTaintOnBreak);
    for (const id of new Set(Object.values(pc.equipment ?? {}))) {
      const piece = pieceOf(state, id);
      if (!piece || piece.broken) continue;
      const chance = Number(db.items[piece.base]?.breakChance ?? BREAK_CHANCE) * factor;
      if (rng() >= chance) continue;
      piece.broken = true;
      if (!noTaint) piece.taint = Number(piece.taint ?? 0) + 1;
      registerPiece(db, state, id);
      broke.push(id);
      ctx.log(`💔 ${pc.name}'s ${db.items[piece.base]?.name ?? piece.base} breaks! It won't work until it's repaired (Taint ${piece.taint}).`, 'hurt', { kind: 'items', id });
    }
  }
  return broke;
}

// ---- Repairing ----

export const repairSkillOf = (db, item) => item?.repairSkill ?? REPAIR_SKILL_BY_SLOT[item?.slot] ?? null;

/** Can this character repair this piece now? { skill, level, chance, tu, reason } */
export function repairInfo(db, state, pc, id) {
  const piece = pieceOf(state, id);
  const base = db.items?.[piece?.base];
  const skill = repairSkillOf(db, base);
  const level = skill ? skillLevel(db, pc, skill).total : 0;
  const rarity = rarityIndex(base?.rarity);
  const perk = classPerks(db, pc).repair ?? {}; // class perks (Master Armorsmith)
  const chance = Math.max(0, Math.min(1, REPAIR_BASE + REPAIR_PER_LEVEL * level + Number(perk.chance ?? 0) - REPAIR_PER_TAINT * (piece ? effectiveTaint(db, piece) : 0) - REPAIR_PER_RARITY * rarity));
  const tu = skillTu(db.skills?.[skill]);
  let reason = null;
  if (!piece || !base) reason = "That can't be repaired.";
  else if (!piece.broken) reason = "It isn't broken.";
  else if (!skill || !db.skills?.[skill]) reason = 'Nobody knows how to repair this.';
  else if (level < 1) reason = `Needs the ${db.skills[skill].name ?? skill} skill.`;
  else if (state.battle) reason = 'Not during a battle.';
  else { accrueTime(pc); if (pc.tu < tu) reason = `Not enough time units (need ${tu}).`; }
  return { skill, level, chance, tu, reason };
}

/** Try to repair a broken piece. Returns an error message or null. */
export function repairPiece(ctx, pc, id, rng = random) {
  const { db, state } = ctx;
  const info = repairInfo(db, state, pc, id);
  if (info.reason) return info.reason;
  spendTu(pc, info.tu);
  const piece = pieceOf(state, id);
  const name = db.items[piece.base]?.name ?? piece.base;
  const skillName = db.skills[info.skill]?.name ?? info.skill;
  if (rng() < info.chance) {
    piece.broken = false;
    registerPiece(db, state, id);
    ctx.log(`🔧 ${pc?.name ?? '{Leader}'} repairs the ${name} with ${skillName} (−${info.tu} TU).`, 'reward', { kind: 'items', id });
    return null;
  }
  if (!classPerks(db, pc).repair?.noDestroy && rng() < DESTROY_ON_FAIL) {
    destroyPiece(ctx, id);
    ctx.log(`💥 The repair goes badly wrong: the ${name} falls apart! (Its gems are saved.)`, 'hurt', { kind: 'items', id: piece.base });
    return null;
  }
  ctx.log(`🔧 ${pc?.name ?? '{Leader}'} tries to repair the ${name}, but can't get it right this time (−${info.tu} TU).`, 'system', { kind: 'items', id });
  return null;
}

/** Remove a piece for good (destroyed, sold…). Its gems go back to the inventory. */
export function destroyPiece(ctx, id) {
  const { db, state } = ctx;
  const piece = pieceOf(state, id);
  if (!piece) return;
  for (const s of piece.sockets) if (s.gem) state.inventory[s.gem] = (state.inventory[s.gem] ?? 0) + 1;
  for (const who of everyone(state)) for (const [slot, eq] of Object.entries(who.equipment ?? {})) if (eq === id) who.equipment[slot] = null;
  delete state.inventory[id];
  delete state.itemCharges?.[id];
  delete state.gear[id];
  delete db.items[id];
}

// ---- Gems ----

const inventoryGems = (db, state) => Object.keys(state.inventory).filter((id) => db.items?.[id]?.gem && state.inventory[id] > 0);

/** Gems from the inventory that fit a socket of a piece. */
export function gemsForSocket(db, state, id, index) {
  const socket = pieceOf(state, id)?.sockets?.[index];
  if (!socket) return [];
  return inventoryGems(db, state).filter((g) => gemFits(db.items[g].gem.color, socket.color));
}

export function insertGem(ctx, id, index, gemId) {
  const { db, state } = ctx;
  const piece = pieceOf(state, id);
  const socket = piece?.sockets?.[index];
  const gem = db.items?.[gemId]?.gem;
  if (state.battle) return 'Not during a battle.';
  if (companionWearing(state, id)) return `${companionWearing(state, id).name} is a companion: they look after their own gear.`;
  if (!socket) return 'No such socket.';
  if (!gem || !(state.inventory[gemId] > 0)) return "The party doesn't have that gem.";
  if (!gemFits(gem.color, socket.color)) return `A ${GEM_COLORS[gem.color]?.label ?? gem.color} gem doesn't fit a ${GEM_COLORS[socket.color]?.label ?? socket.color} socket.`;
  if (socket.gem) state.inventory[socket.gem] = (state.inventory[socket.gem] ?? 0) + 1; // swap: the old gem comes out
  state.inventory[gemId] -= 1;
  if (state.inventory[gemId] <= 0) delete state.inventory[gemId];
  socket.gem = gemId;
  registerPiece(db, state, id);
  ctx.log(`💎 {Leader} sets the ${label(db.items[gemId], gemId)} into the ${db.items[piece.base]?.name ?? piece.base}.`, 'reward', { kind: 'items', id: gemId });
  return null;
}

export function removeGem(ctx, id, index) {
  const { db, state } = ctx;
  const piece = pieceOf(state, id);
  const socket = piece?.sockets?.[index];
  if (state.battle) return 'Not during a battle.';
  if (companionWearing(state, id)) return `${companionWearing(state, id).name} is a companion: they look after their own gear.`;
  if (!socket?.gem) return 'That socket is empty.';
  const gemId = socket.gem;
  socket.gem = null;
  state.inventory[gemId] = (state.inventory[gemId] ?? 0) + 1;
  discover(ctx, 'items', gemId, { quiet: true });
  registerPiece(db, state, id);
  ctx.log(`💎 {Leader} pries the ${label(db.items[gemId], gemId)} out of the ${db.items[piece.base]?.name ?? piece.base}.`, 'system', { kind: 'items', id: gemId });
  return null;
}

/** "+2 STR, +1 weapon damage" for a gem. */
export function describeGem(db, gem, describeBonuses) {
  const parts = [...(describeBonuses?.(gem.bonuses) ?? [])];
  if (gem.weaponDamage) parts.push(`+${gem.weaponDamage} weapon damage (weapons)`);
  if (gem.procChance) parts.push(`+${Math.round(gem.procChance * 1000) / 10}% proc chance (items with procs)`);
  if (gem.taintReduction) parts.push(`−${gem.taintReduction} Taint`);
  return parts.join(', ');
}
