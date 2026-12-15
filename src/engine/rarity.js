// Item rarities, lowest to highest. Items use  "rarity": "rare"  (default: common).
// The color is used for the item's icon frame.
export const RARITIES = {
  common:    { label: 'Common',    color: '#f2f2f2' },
  uncommon:  { label: 'Uncommon',  color: '#3fbf5a' },
  rare:      { label: 'Rare',      color: '#3b82f6' },
  epic:      { label: 'Epic',      color: '#a855f7' },
  legendary: { label: 'Legendary', color: '#f7931e' },
  mythical:  { label: 'Mythical',  color: '#e53935' },
};

export function rarityOf(item) {
  return RARITIES[item?.rarity] ?? RARITIES.common;
}
