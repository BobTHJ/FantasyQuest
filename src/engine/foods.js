// Foods: what the party has eaten, for the Archive's Foods tab.
//
// An item is a food when it has the "food" tag (content/tags): using it records a meal for whoever eats it.
// Meals that aren't items (a village feast, a tavern supper) use the effect
//   { "type": "eatFood", "food": "village_feast", "name": "Village Feast", "icon": "🍲", "description": "…", "party": true }
// ("party": true = everyone in the party eats; otherwise the character the effect is for).
//
// state.foods = { foodId: { times, by: { "Ash": 2, "Brenna": 1 }, name?, icon?, description? } }
// (name/icon/description are kept only for foods that aren't items.)

export const FOOD_TAG = 'food';

export const isFood = (item) => (item?.tags ?? []).includes(FOOD_TAG);

/** Note that a character ate a food. meta: { name, icon, description } for foods that aren't items. */
export function recordMeal(state, foodId, eater, meta = null) {
  if (!foodId) return;
  const f = ((state.foods ??= {})[foodId] ??= { times: 0, by: {} });
  f.times += 1;
  const who = eater?.name ?? 'Someone';
  f.by[who] = (f.by[who] ?? 0) + 1;
  for (const k of ['name', 'icon', 'description']) if (meta?.[k]) f[k] = meta[k];
}
