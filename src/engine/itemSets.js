// Gear sets: wearing several pieces of a matching set gives extra bonuses.
//
// A set lives in content/itemSets/*.json:
//   { "id": "frostsilver", "name": "Frostsilver Panoply", "icon": "❄️", "description": "…",
//     "tiers": [
//       { "pieces": 2, "bonuses": { "hp": 4 } },
//       { "pieces": 3, "bonuses": { … }, "procs": [ … ], "skillBonuses": { … }, "trainedSkillBonuses": { … }, "actions": [ … ] } ] }
// Each piece names its set: the item's "set": "frostsilver". A character counts the different pieces of the set it
// wears (two copies of one ring count once; a broken piece doesn't count), and every tier it reaches applies, the
// lower tiers too. Tiers stack with the pieces' own bonuses and go wherever gear bonuses go: the character sheet
// (gear.js gearSheet), stat breakdowns (statSources.js), skill levels (skills.js) and the deck (combat/deck.js).

/** The base item id of an equipped id ("leather_cap#12" → "leather_cap"). */
export function baseItemId(db, id) {
  const item = db.items?.[id];
  return item?._piece ? String(id).split('#')[0] : id;
}

/** Every item in a set (base items only, not gear pieces), in file order. */
export function setPieces(db, setId) {
  return Object.values(db.items ?? {}).filter((i) => i.set === setId && !i._piece);
}

/** A set's tiers, sorted by pieces. */
export function setTiers(set) {
  return [...(set?.tiers ?? [])].sort((a, b) => Number(a.pieces ?? 0) - Number(b.pieces ?? 0));
}

/** How many different pieces of each set a character wears: { setId: count }. */
export function setCounts(db, who) {
  const seen = {};
  for (const id of Object.values(who?.equipment ?? {})) {
    const item = db.items?.[id];
    if (!item?.set || !db.itemSets?.[item.set]) continue;
    (seen[item.set] ??= new Set()).add(baseItemId(db, id));
  }
  return Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.size]));
}

/**
 * The sets a character is wearing at least one piece of: [{ set, count, total, tiers: [{ ...tier, active }] }],
 * sorted by name.
 */
export function wornSets(db, who) {
  return Object.entries(setCounts(db, who)).map(([id, count]) => {
    const set = db.itemSets[id];
    return { set, count, total: setPieceSlots(db, id), tiers: setTiers(set).map((t) => ({ ...t, active: count >= Number(t.pieces ?? 0) })) };
  }).sort((a, b) => String(a.set.name ?? a.set.id).localeCompare(String(b.set.name ?? b.set.id)));
}

/** The set tiers a character has reached: [{ set, tier, label }] (label: "Frostsilver Panoply (3)"). */
export function activeSetTiers(db, who) {
  const out = [];
  for (const [id, count] of Object.entries(setCounts(db, who))) {
    const set = db.itemSets[id];
    for (const tier of setTiers(set)) {
      if (count >= Number(tier.pieces ?? 0)) out.push({ set, tier, label: `${set.name ?? id} (${tier.pieces})` });
    }
  }
  return out;
}

/**
 * How many pieces of a set one character can wear at once: one per slot type, so two chest pieces of the same set
 * count as one slot (rings and other doubled slots count twice). Used for "2/4" in the UI.
 */
export function setPieceSlots(db, setId) {
  const DOUBLE = new Set(['ring']);
  const bySlot = {};
  for (const p of setPieces(db, setId)) bySlot[p.slot] = (bySlot[p.slot] ?? 0) + 1;
  return Object.entries(bySlot).reduce((s, [slot, n]) => s + Math.min(n, DOUBLE.has(slot) ? 2 : 1), 0);
}

/** The set an item belongs to, or null. */
export function itemSetOf(db, item) {
  return (item?.set && db.itemSets?.[item.set]) || null;
}
