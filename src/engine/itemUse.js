// ============================================================================
//  USABLE ITEMS & CHARGES
// ============================================================================
//
// An item can have a Use ability:
//   { "id": "healing_draught", "type": "consumable", "charges": 1,
//     "use": { "when": "anywhere",          anywhere | battle | outside   (default anywhere)
//              "target": "self",            self | enemy | engaged       (default self; enemies only in battle)
//              "cost": 6,                   AP in battle (default USE_COST)
//              "effects": [{ "type": "heal", "amount": [6, 10] }] } }
// Use effects can be battle effects (heal, damage, restoreMp, gainAp, addBuff, removeBuff, text: same as procs)
// or story effects (giveItem, setFlag, rollLoot, giveXp…). "self" is the user; "other" is the target.
//
// CHARGES (default 1): each use spends one. At 0 the item can't be used. If the item is CONSUMABLE
// ("consumable": true; items of type "consumable" are consumable unless they say otherwise) it's destroyed at 0;
// otherwise it stays, spent. Gear with a Use ability can only be used while equipped.
//
// Charges are tracked per copy. Inventory copies at full charges aren't stored; only used ones are:
//   state.itemCharges = { wand_of_sparks: [2, 0] }   (one copy with 2 left, one spent; any other copies are full)
// An equipped copy's charges live on the player: player.equipCharges = { main_hand: 1 } (missing = full).

export const USE_WHEN = { anywhere: 'In and out of battle', battle: 'Only in battle', outside: 'Only outside battle' };
export const USE_TARGETS = { self: 'Yourself', enemy: 'Any enemy (battle only)', engaged: 'An enemy in melee (battle only)' };
export const USE_COST = 5;

/** "charges": "unlimited": the item is never spent (a pocketwatch, a ring). */
export const unlimitedCharges = (item) => item?.charges === 'unlimited';
export const maxCharges = (item) => (unlimitedCharges(item) ? 1 : Math.max(1, Math.floor(Number(item?.charges ?? 1))));
export const isConsumable = (item) => (item?.consumable ?? item?.type === 'consumable') === true;
export const useTarget = (item) => item?.use?.target ?? 'self';
export const usableIn = (item, inBattle) => {
  if (!item?.use) return false;
  const when = item.use.when ?? 'anywhere';
  return inBattle ? when !== 'outside' : when !== 'battle' && useTarget(item) === 'self';
};

const usedList = (state, id) => (state.itemCharges ??= {})[id] ??= [];

/** Inventory charge status for an item: { copies, usable, spent, current, max } (current = charges on the next copy used). */
export function inventoryCharges(db, state, id) {
  const item = db.items?.[id];
  const max = maxCharges(item);
  const copies = state.inventory?.[id] ?? 0;
  const used = (state.itemCharges?.[id] ?? []).slice(0, copies);
  const spent = used.filter((c) => c <= 0).length;
  const partial = used.filter((c) => c > 0);
  const current = partial.length ? Math.min(...partial) : copies - used.length > 0 ? max : 0;
  return { copies, usable: copies - spent, spent, current, max };
}

/** Charges left on an equipped item. */
export function equippedCharges(db, player, slotId) {
  const item = db.items?.[player.equipment?.[slotId]];
  return player.equipCharges?.[slotId] ?? maxCharges(item);
}

/**
 * Spend one charge of an inventory copy. Picks a partly used copy first, then a full one.
 * Returns { ok, destroyed, left } or { ok: false, reason }.
 */
export function spendInventoryCharge(db, state, id) {
  const item = db.items?.[id];
  const status = inventoryCharges(db, state, id);
  if (unlimitedCharges(item) && status.copies > 0) return { ok: true, destroyed: false, left: 1 };
  if (status.usable <= 0) return { ok: false, reason: status.copies ? `The ${item?.name ?? id} has no charges left.` : `The party doesn't have a ${item?.name ?? id}.` };
  const list = usedList(state, id);
  list.length = Math.min(list.length, status.copies);
  let i = -1;
  let best = Infinity;
  list.forEach((c, j) => { if (c > 0 && c < best) { best = c; i = j; } });
  if (i < 0) { list.push(maxCharges(item)); i = list.length - 1; }
  list[i] -= 1;
  const left = list[i];
  let destroyed = false;
  if (left <= 0 && isConsumable(item)) {
    list.splice(i, 1);
    removeCopy(state, id);
    destroyed = true;
  }
  if (!list.length) delete state.itemCharges[id];
  return { ok: true, destroyed, left };
}

/** Spend one charge of the item in an equipment slot (consumable gear is destroyed at 0). */
export function spendEquippedCharge(db, state, slotId, p = state.player) {
  const id = p.equipment?.[slotId];
  const item = db.items?.[id];
  if (!item) return { ok: false, reason: 'Nothing is equipped there.' };
  if (unlimitedCharges(item)) return { ok: true, destroyed: false, left: 1 };
  const now = equippedCharges(db, p, slotId);
  if (now <= 0) return { ok: false, reason: `The ${item.name ?? id} has no charges left.` };
  const left = now - 1;
  let destroyed = false;
  if (left <= 0 && isConsumable(item)) {
    delete p.equipment[slotId];
    delete p.equipCharges?.[slotId];
    destroyed = true;
  } else (p.equipCharges ??= {})[slotId] = left;
  return { ok: true, destroyed, left };
}

/** Moving a copy from the inventory to a slot: returns that copy's charges (null = full) and removes it from the list. */
export function takeCopyCharges(db, state, id) {
  const list = state.itemCharges?.[id];
  const copies = state.inventory?.[id] ?? 0;
  if (!list?.length || copies > list.length) return null; // a full copy is available
  let i = 0;
  list.forEach((c, j) => { if (c > list[i]) i = j; }); // the copy with the most charges
  const [charges] = list.splice(i, 1);
  if (!list.length) delete state.itemCharges[id];
  return charges;
}

/** Moving a copy back to the inventory with some charges used. */
export function returnCopyCharges(db, state, id, charges) {
  if (charges == null || charges >= maxCharges(db.items?.[id])) return;
  usedList(state, id).push(charges);
}

/** Keep the charge list no longer than the number of copies (after items are taken away). Drops spent copies first. */
export function trimCharges(state, id) {
  const list = state.itemCharges?.[id];
  if (!list) return;
  const copies = state.inventory?.[id] ?? 0;
  while (list.length > copies) {
    const spent = list.indexOf(Math.min(...list));
    list.splice(spent, 1);
  }
  if (!list.length) delete state.itemCharges[id];
}

function removeCopy(state, id) {
  const left = (state.inventory[id] ?? 0) - 1;
  if (left > 0) state.inventory[id] = left;
  else delete state.inventory[id];
}

/** "2/3 charges" (and "· 1 spent") for display. Null for single-charge items that aren't spent. */
export function chargesLabel(status) {
  if (status.max <= 1 && !status.spent) return null;
  const parts = [];
  if (status.usable > 0 && status.max > 1) parts.push(`${status.current}/${status.max} charges`);
  if (status.spent) parts.push(`${status.spent} spent`);
  return parts.join(' · ') || null;
}
