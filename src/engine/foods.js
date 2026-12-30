// Foods: what the party has eaten, and each character's palate.
//
// An item is a food when it has the "food" tag (content/tags): using it is a meal for whoever eats it.
// Meals that aren't items (a village feast, a tavern supper) use the effect
//   { "type": "eatFood", "food": "village_feast", "name": "Village Feast", "icon": "🍲", "description": "…",
//     "flavors": ["meat", "bread", "sweet"], "party": true, "opinion"?: "hated" (everyone feels the same about it) }
// "food" may also be a food item's id (a mug of Greyhelm Stout at a drinking contest): it counts as that item.
// ("party": true = everyone in the party eats; otherwise the character the effect is for).
// Food items name their flavors the same way: "flavors": ["fish", "bread"] (FLAVORS below).
//
// Save data:
//   state.foods = { foodId: { times, by: { "Ash": 2 }, name?, icon?, description?, flavors? } }   (the party's record;
//     name/icon/description/flavors are kept only for foods that aren't items)
//   pc.palate = { foods: { foodId: { times, opinion } }, recent: [foodId…] (newest last, up to RECENT), acquired: n }
//
// A character's palate:
//   - Opinion: the first taste rolls 🤢 Hated 10% / 😐 Indifferent 40% / 🙂 Liked 30% / 😍 Favorite 20%, tilted by the
//     race's food leanings (races: "foodLeanings": { "likes": [flavors], "dislikes": [flavors] }).
//   - 😍 a Favorite gives Comfort Food (+3 to every attribute for an hour); 🤢 a Hated food gives Queasy (−3).
//   - Acquired taste: every 10th time a character eats a food, 50% chance their opinion goes up a step.
//   - Monotony: a food that is 3 or more of the last 5 meals has a 25% chance to go down a step each time.
//   - Variety: of the last 10 meals, 7+ different foods (from 8 meals on) = Varied Diet; 3 or fewer (from 6 meals on)
//     = Monotonous Diet. Each lasts a game day from the last meal.
//   - Milestones: different foods tasted (PALATE_MILESTONES) give small permanent bonuses (palateBonuses, gear.js).

import { random } from './rng.js';

export const FOOD_TAG = 'food';
export const RECENT = 10;

export const isFood = (item) => (item?.tags ?? []).includes(FOOD_TAG);

export const FLAVORS = {
  meat: { label: 'Meat', icon: '🍖' },
  fish: { label: 'Fish & seafood', icon: '🐟' },
  bread: { label: 'Bread & grain', icon: '🍞' },
  sweet: { label: 'Sweets', icon: '🍯' },
  greens: { label: 'Fruit & greens', icon: '🥬' },
  dairy: { label: 'Dairy & eggs', icon: '🧀' },
  fungus: { label: 'Mushrooms', icon: '🍄' },
  spicy: { label: 'Spice', icon: '🌶️' },
  ale: { label: 'Ale, wine & mead', icon: '🍺' },
  drink: { label: 'Tea & cider', icon: '🍵' },
};

export const FOOD_OPINIONS = {
  hated: { label: 'Hated', icon: '🤢', weight: 10, rank: 0 },
  indifferent: { label: 'Indifferent', icon: '😐', weight: 40, rank: 1 },
  liked: { label: 'Liked', icon: '🙂', weight: 30, rank: 2 },
  favorite: { label: 'Favorite', icon: '😍', weight: 20, rank: 3 },
};
const ORDER = ['hated', 'indifferent', 'liked', 'favorite'];

/** Different foods tasted → a permanent bonus, once. */
export const PALATE_MILESTONES = [
  { count: 5, name: 'Curious Palate', bonuses: { hp: 3 }, text: '+3 Max HP' },
  { count: 10, name: 'Adventurous Eater', bonuses: { attributes: { constitution: 1 } }, text: '+1 CON' },
  { count: 20, name: 'Seasoned Palate', bonuses: { attributes: { wisdom: 1 } }, text: '+1 WIS' },
  { count: 30, name: 'Hearty Stomach', bonuses: { hp: 5 }, text: '+5 Max HP' },
  { count: 45, name: 'Well-Travelled Tongue', bonuses: { attributes: { strength: 1, dexterity: 1 } }, text: '+1 STR and +1 DEX' },
  { count: 60, name: 'Epicure', bonuses: { attributes: { charisma: 1, intelligence: 1 } }, text: '+1 CHA and +1 INT' },
  { count: 80, name: 'Master of the Table', bonuses: { attributes: { strength: 1, agility: 1, dexterity: 1, constitution: 1, wisdom: 1, intelligence: 1, charisma: 1, perception: 1 } }, text: '+1 to every attribute' },
];

export const VARIETY = { high: 7, highMeals: 8, low: 3, lowMeals: 6 };

/** Who can have a palate: characters, not pets. */
const eats = (pc) => pc && !pc.isPet;
const people = (state) => [state?.player, ...Object.values(state?.companions ?? {})].filter(eats);

/** A character's palate, made on first use (older saves: built from the party's food record by name). */
export function palateOf(state, pc) {
  if (!eats(pc)) return null;
  if (pc.palate) return pc.palate;
  const p = (pc.palate = { foods: {}, recent: [], acquired: 0 });
  for (const [id, f] of Object.entries(state?.foods ?? {})) {
    const times = Number(f.by?.[pc.name] ?? 0);
    if (!times) continue;
    p.foods[id] = { times, opinion: f.opinion?.[pc.name] ?? null };
  }
  return p;
}

/** A food's name, icon and flavors: from its item, or the party's record of a meal. */
export function foodInfo(db, state, id, meta = null) {
  const item = db?.items?.[id];
  const rec = state?.foods?.[id];
  return {
    name: item?.name ?? meta?.name ?? rec?.name ?? id,
    icon: item?.icon ?? meta?.icon ?? rec?.icon ?? '🍽️',
    description: item?.description ?? meta?.description ?? rec?.description ?? null,
    flavors: item?.flavors ?? meta?.flavors ?? rec?.flavors ?? [],
    item: Boolean(item),
  };
}

/** The opinion weights for this character and food: the base odds, tilted by their race's leanings. */
export function opinionWeights(db, pc, flavors = []) {
  const w = Object.fromEntries(ORDER.map((o) => [o, FOOD_OPINIONS[o].weight]));
  const lean = db?.races?.[pc?.race]?.foodLeanings ?? {};
  for (const f of flavors) {
    if ((lean.likes ?? []).includes(f)) { w.favorite += 10; w.liked += 5; w.indifferent -= 10; w.hated -= 5; }
    if ((lean.dislikes ?? []).includes(f)) { w.hated += 15; w.liked -= 5; w.favorite -= 10; }
  }
  for (const o of ORDER) w[o] = Math.max(2, w[o]);
  return w;
}

/** Roll a new opinion of a food (weights: opinionWeights). */
export function rollFoodOpinion(rng = random, weights = null) {
  const w = weights ?? Object.fromEntries(ORDER.map((o) => [o, FOOD_OPINIONS[o].weight]));
  const total = ORDER.reduce((n, o) => n + w[o], 0);
  let r = rng() * total;
  for (const o of ORDER) { r -= w[o]; if (r < 0) return o; }
  return 'indifferent';
}

const step = (op, by) => ORDER[Math.max(0, Math.min(ORDER.length - 1, ORDER.indexOf(op ?? 'indifferent') + by))];

/** [[name, opinion]] for everyone who has eaten a food (opinion null if they haven't formed one yet). */
export function foodOpinions(state, foodId) {
  return people(state).map((pc) => [pc, palateOf(state, pc)?.foods?.[foodId]]).filter(([, f]) => f?.times > 0).map(([pc, f]) => [pc.name, f.opinion ?? null]);
}

/** How many different foods this character has tasted. */
export const tastedCount = (pc) => Object.values(pc?.palate?.foods ?? {}).filter((f) => f.times > 0).length;

/** The milestones this character has reached, and the next one. */
export function palateMilestones(pc) {
  const n = tastedCount(pc);
  return { tasted: n, reached: PALATE_MILESTONES.filter((m) => n >= m.count), next: PALATE_MILESTONES.find((m) => n < m.count) ?? null };
}

/** The permanent bonuses from palate milestones, for the stat sheet: [{ label, bonuses }]. */
export function palateBonuses(pc) {
  if (!eats(pc) || !pc.palate) return [];
  return palateMilestones(pc).reached.map((m) => ({ label: `${m.name} (food milestone)`, bonuses: m.bonuses }));
}

/** The last meals' variety: { meals, distinct, status: 'varied' | 'monotonous' | null }. */
export function varietyOf(pc) {
  const recent = pc?.palate?.recent ?? [];
  const distinct = new Set(recent).size;
  const status = recent.length >= VARIETY.highMeals && distinct >= VARIETY.high ? 'varied'
    : recent.length >= VARIETY.lowMeals && distinct <= VARIETY.low ? 'monotonous' : null;
  return { meals: recent.length, distinct, status };
}

/** The party's record of a meal (the Archive, achievements). */
function recordParty(state, foodId, eater, meta) {
  const f = ((state.foods ??= {})[foodId] ??= { times: 0, by: {} });
  f.times += 1;
  const who = eater?.name ?? 'Someone';
  f.by[who] = (f.by[who] ?? 0) + 1;
  for (const k of ['name', 'icon', 'description', 'flavors']) if (meta?.[k]) f[k] = meta[k];
}

/**
 * A character eats a food: the party's record, their palate (opinion, taste changes, variety, milestones) and the
 * buffs that come with it. applyFx(effects) applies effects to the eater (addBuff / removeBuff), however the caller
 * does that (in a battle, to the combatant). Returns { opinion, first, changed } for tests.
 */
export function eatMeal(ctx, foodId, eater, meta = null, applyFx = () => {}, rng = random) {
  const { db, state } = ctx;
  if (!foodId || !state) return null;
  const pal = palateOf(state, eater); // before the party record, so an older save's palate doesn't count this meal twice
  recordParty(state, foodId, eater, meta);
  if (!pal) return null;
  const info = foodInfo(db, state, foodId, meta);
  const log = (text, tone = 'reward') => ctx.log?.(text, tone, info.item ? { kind: 'items', id: foodId } : undefined);
  const firstMealEver = !Object.keys(pal.foods).length;
  const f = (pal.foods[foodId] ??= { times: 0, opinion: null });
  const first = f.times === 0;
  f.times += 1;
  pal.recent = [...(pal.recent ?? []), foodId].slice(-RECENT);
  let changed = null;
  if (meta?.opinion && FOOD_OPINIONS[meta.opinion]) { // a meal everyone feels the same about ("opinion": "hated": barrow dust)
    if (f.opinion !== meta.opinion) log(opinionLine(eater.name, info.name, meta.opinion));
    f.opinion = meta.opinion;
  } else if (!f.opinion) {
    f.opinion = rollFoodOpinion(rng, opinionWeights(db, eater, info.flavors));
    log(opinionLine(eater.name, info.name, f.opinion));
  } else {
    // Monotony first: too much of one thing sours it. Otherwise, a food eaten often enough can grow on someone.
    const lastFive = pal.recent.slice(-5).filter((x) => x === foodId).length;
    if (lastFive >= 3 && f.opinion !== 'hated' && rng() < 0.25) {
      f.opinion = step(f.opinion, -1); changed = 'down';
      log(`😒 ${eater.name} is getting tired of the ${info.name}: now ${FOOD_OPINIONS[f.opinion].label}.`, 'system');
    } else if (f.times % 10 === 0 && f.opinion !== 'favorite' && rng() < 0.5) {
      f.opinion = step(f.opinion, 1); changed = 'up'; pal.acquired = (pal.acquired ?? 0) + 1;
      log(`😋 ${eater.name} has acquired a taste for the ${info.name}: now ${FOOD_OPINIONS[f.opinion].label}${f.opinion === 'favorite' ? '!' : '.'}`);
    }
  }
  const fx = [];
  if (f.opinion === 'favorite' && db?.buffs?.comfort_food) fx.push({ type: 'removeBuff', buff: 'queasy' }, { type: 'addBuff', buff: 'comfort_food' });
  if (f.opinion === 'hated' && db?.buffs?.queasy) fx.push({ type: 'removeBuff', buff: 'comfort_food' }, { type: 'addBuff', buff: 'queasy' });
  // Variety: the diet buff follows the last ten meals.
  const v = varietyOf(eater);
  if (v.status === 'varied') fx.push({ type: 'removeBuff', buff: 'monotonous_diet' }, { type: 'addBuff', buff: 'varied_diet' });
  else if (v.status === 'monotonous') fx.push({ type: 'removeBuff', buff: 'varied_diet' }, { type: 'addBuff', buff: 'monotonous_diet' });
  else fx.push({ type: 'removeBuff', buff: 'varied_diet' }, { type: 'removeBuff', buff: 'monotonous_diet' });
  applyFx(fx.filter((e) => db?.buffs?.[e.buff]));
  if (first) {
    const m = PALATE_MILESTONES.find((x) => x.count === tastedCount(eater));
    if (m) log(`🍽️ ${eater.name} has tasted ${m.count} different foods: ${m.name}! ${m.text} for good.`, 'special');
  }
  if (firstMealEver) log(`🍽️ ${eater.name}'s character sheet has a new 🍽️ Foods tab: what ${eater.name} has eaten and thinks of it.`, 'system');
  return { opinion: f.opinion, first, changed };
}

/** Kept for older callers and tests: eat with no buffs applied. Returns the opinion if it was formed just now. */
export function recordMeal(state, foodId, eater, meta = null, rng = random) {
  const before = eats(eater) ? palateOf(state, eater)?.foods?.[foodId]?.opinion : null;
  const r = eatMeal({ db: null, state }, foodId, eater, meta, () => {}, rng);
  return r && !before && r.opinion ? r.opinion : null;
}

/** A log line for a newly formed opinion, e.g. "😍 Ash loves the Honey Cake: a new favorite!" */
export function opinionLine(name, food, opinion) {
  return {
    hated: `🤢 ${name} hates the ${food}.`,
    indifferent: `😐 ${name} can take or leave the ${food}.`,
    liked: `🙂 ${name} likes the ${food}.`,
    favorite: `😍 ${name} loves the ${food}: a new favorite!`,
  }[opinion] ?? null;
}

/**
 * The best food in the pack for this character to eat next, with why: [{ id, score, why }] best first.
 * A favorite not eaten lately (Comfort Food), then something new (palate milestones), then liked foods; foods eaten
 * in the last few meals drop (variety), and hated ones come last.
 */
export function mealSuggestions(db, state, pc) {
  const pal = palateOf(state, pc);
  if (!pal) return [];
  const lastFive = (pal.recent ?? []).slice(-5);
  const comfort = (pc.buffs ?? []).some((b) => b.id === 'comfort_food');
  const out = [];
  for (const [id, n] of Object.entries(state.inventory ?? {})) {
    if (!(n > 0) || !isFood(db.items?.[id]) || !db.items[id].use) continue;
    const f = pal.foods[id];
    const recent = lastFive.filter((x) => x === id).length;
    let score, why;
    if (!f?.times) { score = 80; why = 'Something new: it counts toward the next food milestone.'; }
    else if (f.opinion === 'favorite') { score = comfort ? 55 : 100; why = comfort ? 'A favorite (Comfort Food is already on).' : 'A favorite: Comfort Food, +3 to every attribute for an hour.'; }
    else if (f.opinion === 'liked') { score = 60; why = 'Liked, and keeps the diet varied.'; }
    else if (f.opinion === 'hated') { score = -100; why = 'Hated: it would bring on Queasy.'; }
    else { score = 40; why = 'Fine, and keeps the diet varied.'; }
    if (recent && f?.times) { score -= 35 * recent; why += recent >= 2 ? ' Eaten a lot lately: it may sour.' : ' Eaten recently.'; }
    out.push({ id, score, why });
  }
  return out.sort((a, b) => b.score - a.score || (db.items[a.id].name ?? a.id).localeCompare(db.items[b.id].name ?? b.id));
}
