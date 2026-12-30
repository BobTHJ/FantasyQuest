// Foods: what the party has eaten, for the Archive's Foods tab.
//
// An item is a food when it has the "food" tag (content/tags): using it records a meal for whoever eats it.
// Meals that aren't items (a village feast, a tavern supper) use the effect
//   { "type": "eatFood", "food": "village_feast", "name": "Village Feast", "icon": "🍲", "description": "…", "party": true }
// ("party": true = everyone in the party eats; otherwise the character the effect is for).
//
// state.foods = { foodId: { times, by: { "Ash": 2, "Brenna": 1 }, opinion: { "Ash": "liked" }, name?, icon?, description? } }
// (name/icon/description are kept only for foods that aren't items.)
//
// Food opinions: the first time a character eats a food (or the next time, for meals eaten before opinions existed),
// they roll how they feel about it: 10% hated, 40% indifferent, 30% liked, 20% favorite. Shown in the item's tooltip.

import { random } from './rng.js';

export const FOOD_TAG = 'food';

export const FOOD_OPINIONS = {
  hated: { label: 'Hated', icon: '🤢', weight: 10 },
  indifferent: { label: 'Indifferent', icon: '😐', weight: 40 },
  liked: { label: 'Liked', icon: '🙂', weight: 30 },
  favorite: { label: 'Favorite', icon: '😍', weight: 20 },
};

/** Roll a new opinion of a food. */
export function rollFoodOpinion(rng = random) {
  let r = rng() * 100;
  for (const [id, o] of Object.entries(FOOD_OPINIONS)) { r -= o.weight; if (r < 0) return id; }
  return 'indifferent';
}

/** [[name, opinion]] for everyone who has eaten a food (opinion null for meals eaten before opinions existed). */
export function foodOpinions(state, foodId) {
  const f = state?.foods?.[foodId];
  return f ? Object.keys(f.by ?? {}).map((name) => [name, f.opinion?.[name] ?? null]) : [];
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

export const isFood = (item) => (item?.tags ?? []).includes(FOOD_TAG);

/**
 * Note that a character ate a food. meta: { name, icon, description } for foods that aren't items.
 * Returns the opinion if the eater formed one just now (their first taste), else null.
 */
export function recordMeal(state, foodId, eater, meta = null, rng = random) {
  if (!foodId) return null;
  const f = ((state.foods ??= {})[foodId] ??= { times: 0, by: {} });
  f.times += 1;
  const who = eater?.name ?? 'Someone';
  f.by[who] = (f.by[who] ?? 0) + 1;
  for (const k of ['name', 'icon', 'description']) if (meta?.[k]) f[k] = meta[k];
  if (!eater?.name || f.opinion?.[who]) return null;
  return ((f.opinion ??= {})[who] = rollFoodOpinion(rng));
}
