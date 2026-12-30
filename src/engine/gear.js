// ============================================================================
//  ITEMS & GEAR — item types, equipment slots, equipping, gear bonuses.
// ============================================================================
//
// Items have a "type" (sets the Inventory section): gear, consumable, crafting, quest, misc (default).
// Gear also has a "slot" type and, optionally, bonuses and a weapon attack:
//   { "id": "rusty_sword", "type": "gear", "slot": "main_hand",
//     "attack": { "name": "Slash", "damage": [2, 4] },          replaces the Basic Attack while equipped
//     "bonuses": { "attributes": { "strength": 2 }, "hp": 3, "mp": 0 } }   ("hp" adds to Max HP, which is CON)
//
// SLOTS: a player has a slot LAYOUT (humanoid by default, below). Several slots can share a type
// (eight "ring" slots, two "trinket" slots). game.json can set a different layout under "player": { "slots": [...] }
// (e.g. for a non-humanoid race), and the addGearSlot effect gives a player extra slots.

import { memberTalents } from './talents.js';
import { palateBonuses } from './foods.js';
import { memberFeats, rankedProcs } from './feats.js';
import { activeSetTiers } from './itemSets.js';
import { copyDamageMods, damageLabel, UNARMED_DAMAGE_TYPE } from './combat/damageTypes.js';
import { describeProc } from './combat/procs.js';
import { applyBuffs, grantedBuffs, isGranted, stackLimitOf } from './buffs.js';
import { addBonuses, describeBonusParts } from './bonuses.js';
import { applyClasses, classBuffs } from './classes.js';
import { returnCopyCharges, takeCopyCharges } from './itemUse.js';
import { creatureSheet } from './combat/rules.js';
import { loadoutError } from './gearLevel.js';
import { nemesisOf, survivalOf } from './partySkills.js';

// Pets (see party.js) are characters too: { isPet: true, template: <pet id>, stats: { level } }. Their base stats,
// attack, cards and innate buffs come from their pet entry's "monster"; their slots from its "bodyType".
const petMonsterOf = (db, who) => db.monsters?.[db.pets?.[who?.template]?.monster] ?? null;

export const ITEM_TYPES = {
  currency:   { label: 'Currency',           icon: '🪙' },
  gem:        { label: 'Gemstones',          icon: '💎' },
  gear:       { label: 'Gear',               icon: '🛡️' },
  consumable: { label: 'Consumables',        icon: '🧪' },
  crafting:   { label: 'Crafting materials', icon: '🧵' },
  pattern:    { label: 'Patterns',           icon: '📐' },
  quest:      { label: 'Quest items',        icon: '📜' },
  trophy:     { label: 'Trophies',           icon: '🏆' },
  misc:       { label: 'Other',              icon: '📦' },
};
export const DEFAULT_ITEM_TYPE = 'misc';

export const SLOT_TYPES = {
  head:      'Head',
  neck:      'Neck',
  shoulders: 'Shoulders',
  chest:     'Chest',
  arms:      'Arms',
  main_hand: 'Main Hand',
  off_hand:  'Off Hand',
  legs:      'Legs',
  ring:      'Ring',
  trinket:   'Trinket',
  feet:      'Feet',
  back:      'Back',
  saddle:    'Saddle', // mounts only (a pet with "mount"): see slotLayout
};

/** Default layout. A string is one slot; { type, count } makes several (ring1…ring8). */
export const HUMANOID_SLOTS = [
  'head', 'neck', 'shoulders', 'chest', 'arms', 'main_hand', 'off_hand', 'legs',
  { type: 'ring', count: 8 }, 'feet', 'back', { type: 'trinket', count: 2 },
];

export const itemType = (item) => (ITEM_TYPES[item?.type] ? item.type : DEFAULT_ITEM_TYPE);
export const slotTypeName = (type) => SLOT_TYPES[type] ?? String(type).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The player's slots: [{ id, type, name }] */
export function slotLayout(db, player) {
  const out = [];
  const specs = player?.isPet ? (db.bodyTypes?.[db.pets?.[player.template]?.bodyType]?.slots ?? []) : (db.config.player?.slots ?? HUMANOID_SLOTS);
  for (const spec of specs) {
    const type = typeof spec === 'string' ? spec : spec.type;
    const count = typeof spec === 'string' ? 1 : Math.max(1, spec.count ?? 1);
    for (let i = 1; i <= count; i++) {
      out.push({ id: count > 1 ? `${type}${i}` : type, type, name: count > 1 ? `${slotTypeName(type)} ${i}` : slotTypeName(type) });
    }
  }
  // Every mount gets a Saddle slot: the saddle's own bonuses go to the mount; its "riderBonuses" to whoever rides it,
  // and "mountCapacity" adds seats for fast travel (party.js).
  if (player?.isPet && db.pets?.[player.template]?.mount && !out.some((s) => s.type === 'saddle')) out.push({ id: 'saddle', type: 'saddle', name: slotTypeName('saddle') });
  for (const extra of player?.extraSlots ?? []) out.push({ ...extra, name: extra.name ?? slotTypeName(extra.type) });
  return out;
}

/** Can this item go in this slot? */
export function fits(item, slot) {
  return Boolean(item && slot && itemType(item) === 'gear' && item.slot === slot.type);
}

/**
 * Equip an item from the inventory. slotId is optional (first empty matching slot, else the first matching).
 * Whatever was in the slot goes back to the inventory. Returns an error message, or null on success.
 */
// TWO-HANDED weapons: gear with "twoHanded": true (main-hand weapons only) needs both hands. Equipping one takes
// whatever is in the off hand off; equipping something in the off hand takes the two-handed weapon off.

/** Slots that equipping `item` into `slot` would empty (two-handed weapons): [slot ids]. */
export function handsFreedBy(db, p, item, slot) {
  const equipment = p.equipment ?? {};
  const layout = slotLayout(db, p);
  if (slot.type === 'main_hand' && item?.twoHanded) return layout.filter((s) => s.type === 'off_hand' && equipment[s.id]).map((s) => s.id);
  if (slot.type === 'off_hand') return layout.filter((s) => s.type === 'main_hand' && db.items[equipment[s.id]]?.twoHanded).map((s) => s.id);
  return [];
}

/** The two-handed weapon that leaves this (off-hand) slot unusable, or null. */
export function heldTwoHanded(db, p, slot) {
  if (slot.type !== 'off_hand') return null;
  const main = slotLayout(db, p).find((s) => s.type === 'main_hand' && db.items[p.equipment?.[s.id]]?.twoHanded);
  return main ? p.equipment[main.id] : null;
}

export function equip(db, state, itemId, slotId = null, p = state.player) {
  const item = db.items[itemId];
  if (!(state.inventory[itemId] > 0)) return 'The party doesn\'t have that item.';
  const slots = slotLayout(db, p).filter((s) => fits(item, s));
  if (!slots.length) return `${item?.name ?? itemId} can't be equipped.`;
  const equipment = (p.equipment ??= {});
  const slot = slotId ? slots.find((s) => s.id === slotId) : (slots.find((s) => !equipment[s.id]) ?? slots[0]);
  if (!slot) return `${item?.name ?? itemId} doesn't fit there.`;
  const owner = boundOwner(state, equipment[slot.id]);
  if (owner) return `The ${db.items[equipment[slot.id]]?.name ?? 'item'} there belongs to ${owner}.`;
  const freed = handsFreedBy(db, p, item, slot);
  for (const id of freed) {
    const o = boundOwner(state, equipment[id]);
    if (o) return `The ${db.items[equipment[id]]?.name ?? 'item'} belongs to ${o}, and the ${item?.name ?? 'weapon'} needs that hand.`;
  }
  // Encumbrance (½ × (STR + CON) + level) and arcana (½ × (CHA + WIS) + level) limits: see gearLevel.js.
  const next = { ...equipment, [slot.id]: itemId };
  for (const id of freed) delete next[id];
  const tooMuch = loadoutError(db, p, next);
  if (tooMuch) return tooMuch;
  for (const id of freed) unequip(db, state, id, p); // both hands: the other hand's item goes back to the bag
  const charges = takeCopyCharges(db, state, itemId); // this copy's used charges, if any (null = full)
  if (equipment[slot.id]) {
    returnCopyCharges(db, state, equipment[slot.id], p.equipCharges?.[slot.id]);
    addItem(state, equipment[slot.id], 1);
  }
  removeItem(state, itemId, 1);
  equipment[slot.id] = itemId;
  if (charges == null) delete p.equipCharges?.[slot.id];
  else (p.equipCharges ??= {})[slot.id] = charges;
  return null;
}

/**
 * What equipping an item into a slot would do, without doing it: { error, slot, freed (slots it empties: a two-handed
 * weapon frees the off hand), before, after (the stat blocks: playerSheet with the current and the new gear) }. The
 * Swap screen compares these. Same checks as equip() (bound gear, encumbrance and arcana limits).
 */
export function previewEquip(db, state, p, itemId, slotId) {
  const item = db.items[itemId];
  const slot = slotLayout(db, p).find((s) => s.id === slotId && fits(item, s));
  if (!slot) return { error: `${item?.name ?? itemId} doesn't fit there.` };
  const equipment = p.equipment ?? {};
  const before = playerSheet(db, p);
  const owner = boundOwner(state, equipment[slot.id]);
  const freed = handsFreedBy(db, p, item, slot);
  const next = { ...equipment, [slot.id]: itemId };
  for (const id of freed) delete next[id];
  const error = owner ? `The ${db.items[equipment[slot.id]]?.name ?? 'item'} there belongs to ${owner}.`
    : freed.map((id) => boundOwner(state, equipment[id]) && `The ${db.items[equipment[id]]?.name ?? 'item'} belongs to ${boundOwner(state, equipment[id])}, and the ${item?.name ?? 'weapon'} needs that hand.`).find(Boolean)
    ?? loadoutError(db, p, next) ?? null;
  return { error, slot, freed, before, after: playerSheet(db, { ...p, equipment: next }) };
}

export function unequip(db, state, slotId, p = state.player) {
  const equipment = p.equipment ?? {};
  const itemId = equipment[slotId];
  if (!itemId) return 'Nothing is equipped there.';
  const owner = boundOwner(state, itemId);
  if (owner) return `That belongs to ${owner}: it stays with them.`;
  delete equipment[slotId];
  returnCopyCharges(db, state, itemId, p.equipCharges?.[slotId]);
  delete p.equipCharges?.[slotId];
  addItem(state, itemId, 1);
  return null;
}

/** A hired companion's own gear can't be taken off them: the companion's name, or null. */
function boundOwner(state, itemId) {
  const id = itemId && state.gear?.[itemId]?.boundTo;
  return id ? (state.companions?.[id]?.name ?? id) : null;
}

/** The player's stat block with gear AND buffs applied (use this instead of player.stats for derive()). */
export function playerSheet(db, player) {
  return applyBuffs(db, gearSheet(db, player), activeBuffs(db, player));
}

/** The player's buffs: stored ones plus ongoing buffs granted by equipped gear and class abilities. */
export function activeBuffs(db, player) {
  const out = [...(player.buffs ?? []), ...classBuffs(db, player)];
  if (player.isPet) { const m = petMonsterOf(db, player); if (m) out.push(...grantedBuffs(m, { innate: true })); }
  // Leadership (party.js): too many PCs for the party's best Leadership.
  if (player.disorganized > 0 && db.buffs?.disorganized) out.push({ id: 'disorganized', stacks: player.disorganized, fromParty: true });
  // Auras from party members' gear ("partyBuffs", e.g. a Shepherd's Bell): pets and hired companions only (party.js).
  for (const a of player.partyAuras ?? []) if (!out.some((b) => b.id === a.id && b.fromParty)) out.push({ id: a.id, stacks: 1, fromParty: a.from });
  for (const itemId of Object.values(player.equipment ?? {})) {
    const item = db.items?.[itemId];
    if (item) out.push(...grantedBuffs(item, { fromGear: item.name ?? itemId }));
  }
  return mergeSameBuffs(db, out);
}

/**
 * The same buff from two sources (two Copper Rings, a ring and a class…) is one buff: granted copies' stacks add up to the
 * buff's stackLimit (0 = unlimited), so a buff that doesn't stack counts once. A buff the character already has (a
 * potion's, a curse's) is kept as it is, and granted copies only add what still fits under the limit.
 */
export function mergeSameBuffs(db, list) {
  const stored = list.filter((b) => !isGranted(b));
  const out = [...stored];
  const merged = new Map();
  for (const b of list.filter(isGranted)) {
    const limit = stackLimitOf(db.buffs?.[b.id]);
    const have = stored.filter((x) => x.id === b.id).reduce((n, x) => n + Math.max(1, Number(x.stacks ?? 1)), 0);
    const first = merged.get(b.id);
    const room = limit > 0 ? limit - have - (first?.stacks ?? 0) : Infinity;
    const add = Math.min(room, Math.max(1, Number(b.stacks ?? 1)));
    if (add <= 0) continue;
    if (first) first.stacks += add;
    else { const copy = { ...b, stacks: add }; merged.set(b.id, copy); out.push(copy); }
  }
  return out;
}

/** The player's stat block with classes and gear applied (no buffs). */
export function gearSheet(db, player) {
  const stats = player.isPet
    ? { ...creatureSheet(petMonsterOf(db, player) ?? { id: player.template }, { level: player.stats?.level ?? 0 }), level: player.stats?.level ?? 0 }
    : player.stats;
  const base = applyClasses(db, stats, player); // class attribute points, ability bonuses and procs
  const out = { attributes: { ...(base.attributes ?? {}) }, hpBonus: Number(base.hpBonus ?? 0), mp: Number(base.mp ?? 0), mods: { ...(base.mods ?? {}) }, damageTypes: copyDamageMods(base.damageTypes) };
  // A PC's race: its bonuses and its mob type's damage stats. (Its attributes were the PC's starting attributes;
  // a pet's race works through its monster.)
  const race = !player.isPet && player.race ? db.races?.[player.race] : null;
  if (race) {
    addBonuses(out, race.bonuses);
    const typeMods = db.mobTypes?.[race.mobType]?.damageTypes;
    if (typeMods) addBonuses(out, { damageTypes: typeMods });
  }
  let attack = base.attack;
  let weaponSlotRank = Infinity; // main hand beats off hand beats anything else
  let mainWeapon = null, offWeapon = null; // for dual wielding
  const procs = [...(base.procs ?? [])];
  // A pet's owner's class can make it stronger (Houndmaster "petBonuses"; set by syncParty).
  for (const b of player.ownerBonuses ?? []) addBonuses(out, b.bonuses, b.times);
  // The party's active talents (talents.js): bonuses and procs for every member.
  for (const t of memberTalents(db, player)) {
    addBonuses(out, t.bonuses);
    for (const proc of t.procs ?? []) procs.push({ ...proc, source: t.name ?? t.id });
  }
  // Food milestones (foods.js): small permanent bonuses for the different foods this character has tasted.
  for (const m of palateBonuses(player)) addBonuses(out, m.bonuses);
  // The character's own lit feats (feats.js).
  for (const { star, rank } of memberFeats(db, player)) {
    addBonuses(out, star.bonuses, rank);
    procs.push(...rankedProcs(star, rank));
  }
  const slots = slotLayout(db, player);
  for (const [slotId, itemId] of Object.entries(player.equipment ?? {})) {
    const item = db.items?.[itemId];
    if (!item) continue;
    addBonuses(out, item.bonuses);
    for (const proc of item.procs ?? []) procs.push({ ...proc, source: item.name ?? itemId });
    if (item.attack) {
      const type = slots.find((s) => s.id === slotId)?.type;
      const rank = type === 'main_hand' ? 0 : type === 'off_hand' ? 1 : 2;
      if (rank < weaponSlotRank) { attack = { ...(base.attack ?? {}), ...item.attack }; weaponSlotRank = rank; }
      if (type === 'main_hand') mainWeapon = item; else if (type === 'off_hand') offWeapon = item;
    }
  }
  // Gear sets (itemSets.js): each tier reached adds its bonuses and procs.
  for (const { tier, label } of activeSetTiers(db, player)) {
    addBonuses(out, tier.bonuses);
    for (const proc of tier.procs ?? []) procs.push({ ...proc, source: label });
  }
  // Dual wielding: a one-handed weapon in the main hand and a weapon in the off hand. The Basic Attack then strikes
  // with each, and cards that need "dual_wield" can be played (combat/actions.js).
  const offhandAttack = mainWeapon && offWeapon && !mainWeapon.twoHanded && !offWeapon.twoHanded ? { ...offWeapon.attack } : null;
  // Skills that work through the sheet (partySkills.js): Nemesis (+1% damage to and −1% damage from a mob type per level)
  // and Survival (environmental debuffs hit 3% softer per level; buffs.js applyBuffs).
  const skillParts = {};
  if (!player.isPet) {
    const nem = nemesisOf(db, player);
    if (Object.keys(nem).length) skillParts.nemesis = nem;
    const sv = survivalOf(db, player).soften;
    if (sv > 0) skillParts.survivalSoften = sv;
  }
  return { ...base, ...out, attack, procs, ...(offhandAttack ? { offhandAttack } : {}), ...skillParts };
}

/** Is a character dual wielding (a one-handed weapon in the main hand and a weapon in the off hand)? */
export function isDualWielding(db, who) {
  const layout = slotLayout(db, who);
  let main = null, off = null;
  for (const [slotId, itemId] of Object.entries(who?.equipment ?? {})) {
    const item = db.items?.[itemId];
    if (!item?.attack) continue;
    const type = layout.find((s) => s.id === slotId)?.type;
    if (type === 'main_hand') main = item; else if (type === 'off_hand') off = item;
  }
  return Boolean(main && off && !main.twoHanded && !off.twoHanded);
}

/** "+2 STR, +3 HP · Slash 2–4" — a short summary of what an item does. */
export function bonusSummary(item, shortNames = {}, db = null) {
  if (!item) return '';
  const parts = describeBonusParts(item.bonuses, 1, shortNames);
  for (const [skill, n] of Object.entries(item.skillBonuses ?? {})) if (n) parts.push(`${n > 0 ? '+' : '−'}${Math.abs(n)} ${db?.skills?.[skill]?.name ?? skill}`);
  const trained = Object.entries(item.trainedSkillBonuses ?? {}).filter(([, n]) => n);
  if (trained.length) parts.push(`${trained.map(([skill, n]) => `${n > 0 ? '+' : '−'}${Math.abs(n)} ${db?.skills?.[skill]?.name ?? skill}`).join(', ')} (trained skills only)`);
  for (const [skill, n] of Object.entries(item.freeSkillUses ?? {})) if (n > 0) parts.push(`🎁 ${n} free ${db?.skills?.[skill]?.name ?? skill} use${n === 1 ? '' : 's'} a day`);
  if (item.attack?.damage) parts.push(`${item.attack.name ?? 'Attack'} ${item.attack.damage.join('–')} ${damageLabel(item.attack.damageType ?? UNARMED_DAMAGE_TYPE).toLowerCase()}${item.attack.ranged ? ' (ranged)' : ''}${item.slot === 'off_hand' ? ' (off hand: a second strike with a one-handed weapon in the main hand)' : ''}`);
  for (const proc of item.procs ?? []) parts.push(describeProc(proc, db));
  const rider = describeBonusParts(item.riderBonuses, 1, shortNames);
  if (rider.length) parts.push(`rider: ${rider.join(', ')}`);
  if (item.mountCapacity) parts.push(`${item.mountCapacity > 0 ? '+' : '−'}${Math.abs(item.mountCapacity)} seat${Math.abs(item.mountCapacity) === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function addItem(state, itemId, n) {
  state.inventory[itemId] = (state.inventory[itemId] ?? 0) + n;
}

function removeItem(state, itemId, n) {
  const left = (state.inventory[itemId] ?? 0) - n;
  if (left > 0) state.inventory[itemId] = left;
  else delete state.inventory[itemId];
}
