// Currencies and shops.
//
// Currencies are items of type "currency" (e.g. content/items/currency.json: Gold). They sit in the shared inventory
// like any item, drop from loot tables, and are given/taken with giveItem/takeItem. The main one ("currency" in
// game.json, default "gold") is shown in the top bar, and item "value"s are in it.
//
// A shopkeeper is an NPC with a "shop":
//   "shop": { "currency": "gold", "buys": true, "sellRate": 0.5,
//             "items": [ { "item": "healing_draught", "price": 12, "stock": 5, "conditions": [...] } ] }
//   - price: defaults to the item's "value". currency: defaults to the main currency.
//   - stock: how many the shop has in total (blank = unlimited). conditions: when the item is on offer.
//   - buys (default true): the shop buys the party's items for value × sellRate (default 0.5), in its currency.
//   - "rotating": { "table": "mara_wares", "rolls": 3 }: besides "items" (always in stock), each day the shop rolls this
//     loot table that many times; what comes up is on sale that day (an entry's "count" = how many), at the item's
//     value. Entries can have "conditions" (e.g. a reputation). Days are the player's local calendar days.
//   SPECIAL OFFERS: each day, each piece of gear on offer has a small chance (gearModifiers.js SHOP_MODIFIER_CHANCE,
//     game.json "gearModifiers": { "shopChance": 0.05 }) of a one-off copy with gear modifiers ("Keen Short Sword"),
//     listed separately at its value plus the modifiers' value. state.shopSpecials = { npc id: { day, offers: { item id:
//     [modifier ids] }, bought: { item id: true } } }.
// Prices depend on the party's reputation with the shopkeeper's faction (see PRICE_BY_RANK).
//
// Save data: state.shops = { npc id: { item id: number bought } } (for limited stock), and
// state.shopDays = { npc id: { day: "2026-12-09", stock: { item id: count }, bought: { item id: count } } } (today's wares).

import { partyBest } from './luck.js';
import { checkAll } from './conditions.js';
import { discover, label } from './effects.js';
import { trimCharges } from './itemUse.js';
import { rankOf, reputationOf } from './reputation.js';
import { destroyPiece, isPiece } from './gearInstances.js';
import { rollTable } from './loot.js';
import { dayKey } from './time.js';
import { statePriceFactor } from './zoneStates.js';
import { eventPriceFactor } from './events.js';
import { random } from './rng.js';
import { haggleRates } from './partySkills.js';
import { modifiedName, modifiersValue, queueModifiers, rollModifiers, SHOP_MODIFIER_CHANCE } from './gearModifiers.js';

export const DEFAULT_SELL_RATE = 0.5;
export const DEFAULT_ROTATING_ROLLS = 3;

export { dayKey } from './time.js'; // the player's local calendar day (when rotating stock changes)

/** Today's rotating wares for a shop: { day, stock, bought }, rolled on the first look each day. */
export function todaysWares(db, state, npcId, now = Date.now(), rng = random) {
  const rot = db.npcs?.[npcId]?.shop?.rotating;
  if (!rot?.table || !db.lootTables?.[rot.table]) return null;
  const day = dayKey(now);
  const rec = state.shopDays?.[npcId];
  if (rec?.day === day) return rec;
  const stock = {};
  const rolls = Math.max(0, Math.floor(Number(rot.rolls ?? DEFAULT_ROTATING_ROLLS)));
  for (let i = 0; i < rolls; i++) {
    for (const d of rollTable(db, db.lootTables[rot.table], rng, 0, state)) {
      if (db.items?.[d.item] && !isCurrency(db.items[d.item])) stock[d.item] = (stock[d.item] ?? 0) + d.count;
    }
  }
  const fresh = { day, stock, bought: {} };
  (state.shopDays ??= {})[npcId] = fresh;
  return fresh;
}

/** Today's special offers (modified gear) for a shop, rolled on the first look each day from the gear it sells. */
export function todaysSpecials(db, state, npcId, gearIds, now = Date.now(), rng = random) {
  const day = dayKey(now);
  const rec = state.shopSpecials?.[npcId];
  if (rec?.day === day) return rec;
  const chance = Number(db.config?.gearModifiers?.shopChance ?? SHOP_MODIFIER_CHANCE);
  const offers = {};
  for (const id of gearIds) {
    if (rng() >= chance) continue;
    const mods = rollModifiers(db, db.items[id], rng, { force: true });
    if (mods.length) offers[id] = mods;
  }
  const fresh = { day, offers, bought: {} };
  (state.shopSpecials ??= {})[npcId] = fresh;
  return fresh;
}

/** Price multiplier for buying, by reputation rank with the shopkeeper's faction. */
export const PRICE_BY_RANK = { disliked: 1.1, neutral: 1, friendly: 0.95, honored: 0.9, close_ally: 0.85, champion: 0.8 };

export const isCurrency = (item) => item?.type === 'currency';
export const mainCurrency = (db) => db.config.currency ?? 'gold';
export const itemValue = (item) => Math.max(0, Number(item?.value) || 0);

/** "12 Gold" */
export function formatPrice(db, amount, currency) {
  return `${amount} ${label(db.items?.[currency], currency)}`;
}

/** Can items of this kind be sold at all? (Not currency, not quest items, must have a value.) */
export const isSellable = (item) => Boolean(item) && !isCurrency(item) && item.type !== 'quest' && itemValue(item) > 0;

/** Buy-price multiplier from the party's reputation with the shopkeeper's faction (1 if none). */
// A shop can also take other factions' standing into account: "priceFactions": ["merchants_guild"] (each multiplies).
export function priceFactor(db, state, npc) {
  const factions = [npc?.faction, ...(npc?.shop?.priceFactions ?? [])].filter((f, i, a) => f && db.factions?.[f] && a.indexOf(f) === i);
  const guild = npc?.faction === 'adventurers_guild' ? 1 - Math.min(0.5, partyBest(db, state, 'guildDiscount')) : 1; // "guildDiscount" bonus
  return factions.reduce((m, f) => m * (PRICE_BY_RANK[rankOf(reputationOf(db, state, f)).id] ?? 1), 1) * statePriceFactor(db, state) * eventPriceFactor(db, state) * guild; // and the zone's state and events
}

/** The rate a shop buys at: its sellRate, or a better one with a licence: "licensedSellRate": { "item", "rate" }. */
export function sellRateOf(state, shop) {
  const lic = shop?.licensedSellRate;
  if (lic?.item && (state.inventory?.[lic.item] ?? 0) > 0) return Number(lic.rate ?? shop.sellRate ?? DEFAULT_SELL_RATE);
  return shop?.sellRate ?? DEFAULT_SELL_RATE;
}

/**
 * Everything the shop screen needs:
 * { currency, have, factor, buys, offers: [{ item, price, left, reason }], sales: [{ item, count, price }] }
 * reason = why it can't be bought right now (null if it can).
 */
export function shopInfo(db, state, npcId) {
  const npc = db.npcs?.[npcId];
  const shop = npc?.shop;
  if (!shop) return null;
  const currency = shop.currency ?? mainCurrency(db);
  const have = state.inventory[currency] ?? 0;
  const haggle = haggleRates(db, state); // Haggling: the party's best haggler (partySkills.js)
  const factor = priceFactor(db, state, npc) * haggle.buy;
  // Discounts round down and markups round up, so even cheap items show the difference.
  const priceOf = (base) => Math.max(base > 0 ? 1 : 0, factor < 1 ? Math.floor(base * factor) : Math.ceil(base * factor));
  const bought = state.shops?.[npcId] ?? {};
  const offers = (shop.items ?? [])
    .filter((e) => db.items?.[e.item] && checkAll(state, e.conditions, { db }))
    .map((e) => {
      const price = priceOf(e.price ?? itemValue(db.items[e.item]));
      const left = e.stock == null ? null : Math.max(0, e.stock - (bought[e.item] ?? 0));
      const reason = left === 0 ? 'Sold out' : have < price ? `Not enough ${label(db.items?.[currency], currency)}` : null;
      return { item: e.item, price, left, reason };
    });
  // Today's wares (rotating stock), after the everyday items.
  const wares = todaysWares(db, state, npcId);
  for (const [item, count] of Object.entries(wares?.stock ?? {})) {
    if (!db.items?.[item] || offers.some((o) => o.item === item)) continue;
    const price = priceOf(itemValue(db.items[item]));
    const left = Math.max(0, count - (wares.bought[item] ?? 0));
    const reason = left === 0 ? 'Sold out' : have < price ? `Not enough ${label(db.items?.[currency], currency)}` : null;
    offers.push({ item, price, left, reason, today: true });
  }
  // Special offers: one-off modified copies of gear on sale today.
  const gearIds = [...new Set(offers.map((o) => o.item).filter((id) => db.items?.[id]?.type === 'gear'))];
  const specials = todaysSpecials(db, state, npcId, gearIds);
  for (const [item, mods] of Object.entries(specials.offers ?? {})) {
    if (!db.items?.[item]) continue;
    // Priced from the shop's own price for the item when it lists one, so a special never costs less than the plain copy.
    const listed = (shop.items ?? []).find((e) => e.item === item)?.price;
    const price = priceOf((listed ?? itemValue(db.items[item])) + modifiersValue(db, mods));
    const left = specials.bought[item] ? 0 : 1;
    const reason = left === 0 ? 'Sold out' : have < price ? `Not enough ${label(db.items?.[currency], currency)}` : null;
    offers.push({ item, price, left, reason, special: mods, name: modifiedName(db, label(db.items[item], item), mods) });
  }
  const buys = shop.buys !== false;
  const rate = sellRateOf(state, shop) * haggle.sell;
  const sales = buys
    ? Object.entries(state.inventory)
      .filter(([id, n]) => n > 0 && isSellable(db.items?.[id]))
      .map(([id, count]) => ({ item: id, count, price: Math.max(1, Math.floor(itemValue(db.items[id]) * rate)) }))
    : [];
  return { npc, currency, have, factor, haggle, buys, offers, sales };
}

/** Buy one of an item from an NPC's shop. Returns an error message or null. */
export function buyItem(ctx, npcId, itemId, { special = false } = {}) {
  const { db, state } = ctx;
  const info = shopInfo(db, state, npcId);
  const offer = info?.offers.find((o) => o.item === itemId && Boolean(o.special) === Boolean(special));
  if (!offer) return 'That is not for sale here.';
  if (offer.reason) return offer.reason;
  const left = (state.inventory[info.currency] ?? 0) - offer.price;
  if (left > 0) state.inventory[info.currency] = left;
  else delete state.inventory[info.currency];
  state.inventory[itemId] = (state.inventory[itemId] ?? 0) + 1;
  if (offer.special) { queueModifiers(state, itemId, offer.special); state.shopSpecials[npcId].bought[itemId] = true; }
  else if (offer.today) { const w = state.shopDays[npcId]; w.bought[itemId] = (w.bought[itemId] ?? 0) + 1; }
  else if (offer.left != null) ((state.shops ??= {})[npcId] ??= {})[itemId] = ((state.shops[npcId][itemId]) ?? 0) + 1;
  discover(ctx, 'items', itemId, { quiet: true });
  ctx.log(`{Leader} buys ${offer.name ?? label(db.items[itemId], itemId)} for ${formatPrice(db, offer.price, info.currency)}.`, 'reward', { kind: 'items', id: itemId });
  return null;
}

/**
 * Is this item only good for selling? Content marks such items with "sellOnly": true, or with the house wording in the
 * description ("Of no use but its value: sell it to a merchant for gold."). Gear, food and potions, recipes, gems, quest
 * items, currency and anything usable never count (validate.js warns if a marked item is needed for something).
 */
export const SELL_ONLY_TEXT = /Of no use but its value/i;
export function isSellOnly(item) {
  if (!item || item.use || item.pattern || item.gem) return false;
  if (['gear', 'consumable', 'pattern', 'gem', 'quest', 'currency'].includes(item.type)) return false;
  return item.sellOnly === true || (item.sellOnly !== false && SELL_ONLY_TEXT.test(item.description ?? ''));
}

/** What "Sell all useless items" would sell here: { lines: [{ item, count, price }], count, total }. */
export function junkSales(db, state, npcId) {
  const info = shopInfo(db, state, npcId);
  const lines = info?.buys ? info.sales.filter((s) => isSellOnly(db.items?.[s.item]) && !isPiece(state, s.item)).map((s) => ({ item: s.item, count: s.count ?? (state.inventory[s.item] ?? 0), price: s.price })) : [];
  return { lines, count: lines.reduce((n, l) => n + l.count, 0), total: lines.reduce((n, l) => n + l.count * l.price, 0), currency: info?.currency };
}

/** Sell every useless item the party carries to this shop, in one go. Returns an error message or null. */
export function sellAllJunk(ctx, npcId) {
  const { db, state } = ctx;
  const info = shopInfo(db, state, npcId);
  if (!info?.buys) return "This shop doesn't buy anything.";
  const junk = junkSales(db, state, npcId);
  if (!junk.count) return 'The party has nothing useless to sell.';
  for (const l of junk.lines) {
    delete state.inventory[l.item];
    trimCharges(state, l.item);
  }
  state.inventory[info.currency] = (state.inventory[info.currency] ?? 0) + junk.total;
  discover(ctx, 'items', info.currency, { quiet: true });
  const what = junk.lines.map((l) => `${label(db.items[l.item], l.item)}${l.count > 1 ? ` ×${l.count}` : ''}`).join(', ');
  ctx.log(`{Leader} sells ${junk.count} useless item${junk.count === 1 ? '' : 's'} (${what}) for ${formatPrice(db, junk.total, info.currency)}.`, 'reward', { kind: 'items', id: info.currency });
  return null;
}

/** Sell one of an item to an NPC's shop. Returns an error message or null. */
export function sellItem(ctx, npcId, itemId) {
  const { db, state } = ctx;
  const info = shopInfo(db, state, npcId);
  const sale = info?.sales.find((s) => s.item === itemId);
  if (!info?.buys) return "This shop doesn't buy anything.";
  if (!sale) return "That can't be sold here.";
  if (isPiece(state, itemId)) destroyPiece(ctx, itemId); // a unique gear piece: gone (its gems come back out)
  else {
    const n = (state.inventory[itemId] ?? 0) - 1;
    if (n > 0) state.inventory[itemId] = n;
    else delete state.inventory[itemId];
    trimCharges(state, itemId);
  }
  state.inventory[info.currency] = (state.inventory[info.currency] ?? 0) + sale.price;
  discover(ctx, 'items', info.currency, { quiet: true });
  ctx.log(`{Leader} sells ${label(db.items[itemId], itemId)} for ${formatPrice(db, sale.price, info.currency)}.`, 'reward', { kind: 'items', id: info.currency });
  return null;
}
