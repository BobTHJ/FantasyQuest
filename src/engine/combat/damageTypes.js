// ============================================================================
//  DAMAGE TYPES — every point of damage has a supertype and a sub-type.
// ============================================================================
//
// Physical: slashing, bludgeoning, piercing, poison.
// Magical:  fire, frost, shock, wind, earth, light, dark, force.
//
// Every creature has four stats per damage type (all 0 by default):
//   bonus       flat extra damage it deals of that type          (+2 → every fire hit does 2 more)
//   multiplier  extra damage it deals, multiplicative            (0.1 → +10%)
//   resistance  share of that damage it ignores when hit         (0.25 → takes 25% less; negative = vulnerable; no cap either way)
//               Wisdom also gives magical resistance: ±0.1% per point from 20 (see rules.js derive).
//   reduction   flat damage subtracted when it's hit             (1 → each hit does 1 less)
//
// They're written as "damageTypes" — in bonuses (gear, buffs, class abilities), and on monsters, NPCs and mob types:
//   "damageTypes": { "fire": { "resistance": 0.5 }, "physical": { "reduction": 1 }, "all": { "multiplier": 0.1 } }
// A key can be a sub-type, a supertype ("physical", "magical": applies to all of its sub-types) or "all".
//
// Damage = round(((base + bonus) × (1 + multiplier)) × (1 − resistance) − reduction), at least 1 on a hit,
// where the attacker's bonus/multiplier and the target's resistance/reduction each add up the sub-type,
// its supertype and "all". Resistance has no cap: 100% or more still lets 1 damage through, and −150% is ×2.5.

export const DAMAGE_SUPERTYPES = {
  physical: { label: 'Physical', icon: '⚔️' },
  magical:  { label: 'Magical',  icon: '✨' },
};

export const DAMAGE_TYPES = {
  slashing:    { label: 'Slashing',    super: 'physical', icon: '🗡️' },
  bludgeoning: { label: 'Bludgeoning', super: 'physical', icon: '🔨' },
  piercing:    { label: 'Piercing',    super: 'physical', icon: '🏹' },
  poison:      { label: 'Poison',      super: 'physical', icon: '🧪' },
  fire:        { label: 'Fire',        super: 'magical',  icon: '🔥' },
  frost:       { label: 'Frost',       super: 'magical',  icon: '❄️' },
  shock:       { label: 'Shock',       super: 'magical',  icon: '⚡' },
  wind:        { label: 'Wind',        super: 'magical',  icon: '🌪️' },
  earth:       { label: 'Earth',       super: 'magical',  icon: '🪨' },
  light:       { label: 'Light',       super: 'magical',  icon: '☀️' },
  dark:        { label: 'Dark',        super: 'magical',  icon: '🌑' },
  force:       { label: 'Force',       super: 'magical',  icon: '💥' },
};

/** Keys allowed in a "damageTypes" block: every sub-type, both supertypes, and "all". */
export const DAMAGE_KEYS = { all: { label: 'All damage' }, ...DAMAGE_SUPERTYPES, ...DAMAGE_TYPES };

export const DAMAGE_STATS = {
  bonus:      { label: 'Bonus',      about: 'flat extra damage dealt' },
  multiplier: { label: 'Multiplier', about: 'extra damage dealt (0.1 = +10%)' },
  resistance: { label: 'Resistance', about: 'less damage taken (0.25 = −25%; negative = vulnerable)' },
  reduction:  { label: 'Reduction',  about: 'flat damage subtracted from each hit taken' },
};

// Defaults when content doesn't say.
export const UNARMED_DAMAGE_TYPE = 'bludgeoning'; // fists, and weapons/attacks with no "damageType"
export const EFFECT_DAMAGE_TYPE = 'force';        // "damage" effects (procs, cards, items) with no "damageType"

export const damageLabel = (type) => DAMAGE_TYPES[type]?.label ?? type;
export const isDamageType = (type) => Boolean(DAMAGE_TYPES[type]);

/** Add a "damageTypes" block × times into `into` (mutates and returns it). */
export function addDamageMods(into, block, times = 1) {
  for (const [key, stats] of Object.entries(block ?? {})) {
    if (!DAMAGE_KEYS[key] || !stats) continue;
    const row = (into[key] ??= {});
    for (const stat of Object.keys(DAMAGE_STATS)) {
      const v = Number(stats[stat] ?? 0) * times;
      if (v) row[stat] = Number(row[stat] ?? 0) + v;
    }
  }
  return into;
}

/** A deep copy of a damageTypes block (sheets are copied at each step of the stat pipeline). */
export const copyDamageMods = (block) => addDamageMods({}, block);

/** The combined stats for one sub-type: the sub-type + its supertype + "all". */
export function modsFor(block, type) {
  const out = { bonus: 0, multiplier: 0, resistance: 0, reduction: 0 };
  for (const key of ['all', DAMAGE_TYPES[type]?.super, type]) {
    for (const stat of Object.keys(out)) out[stat] += Number(block?.[key]?.[stat] ?? 0);
  }
  return out;
}

/**
 * Final damage of a typed hit. attacker / defender are damageTypes blocks (or null: no source, e.g. a poison
 * ticking on its victim). Returns { amount, type, resisted } (resisted: how much the defender's stats stopped).
 */
export function typedDamage(base, type, attacker, defender) {
  const t = isDamageType(type) ? type : EFFECT_DAMAGE_TYPE;
  const a = modsFor(attacker, t);
  const d = modsFor(defender, t);
  const dealt = (Number(base) + a.bonus) * (1 + a.multiplier);
  // No cap on resistance, but a hit always does at least 1 (a zero-damage effect stays 0)
  const amount = Number(base) > 0 ? Math.max(1, Math.round(dealt * (1 - d.resistance) - d.reduction)) : 0;
  return { amount, type: t, resisted: Math.max(0, Math.round(dealt) - amount) };
}

/** Rows with anything non-zero, for character sheets: [{ key, label, bonus, multiplier, resistance, reduction }]. */
export function damageRows(block) {
  return Object.keys(DAMAGE_KEYS)
    .map((key) => ({ key, label: DAMAGE_KEYS[key].label, ...Object.fromEntries(Object.keys(DAMAGE_STATS).map((s) => [s, Number(block?.[key]?.[s] ?? 0)])) }))
    .filter((r) => Object.keys(DAMAGE_STATS).some((s) => r[s]));
}

/** ["+25% Fire resistance", "+1 Slashing damage", "−1 Physical damage taken"] for a damageTypes block × times. */
export function describeDamageMods(block, times = 1) {
  const parts = [];
  const signed = (v) => (v > 0 ? `+${v}` : `−${Math.abs(v)}`);
  const pct = (v) => `${Math.round(Math.abs(v) * 1000) / 10}%`;
  for (const [key, stats] of Object.entries(block ?? {})) {
    const name = key === 'all' ? 'all' : DAMAGE_KEYS[key]?.label ?? key;
    const v = (s) => Number(stats?.[s] ?? 0) * times;
    if (v('bonus')) parts.push(`${signed(v('bonus'))} ${name} damage`);
    if (v('multiplier')) parts.push(`${v('multiplier') > 0 ? '+' : '−'}${pct(v('multiplier'))} ${name} damage`);
    if (v('resistance') > 0) parts.push(`${pct(v('resistance'))} ${name} resistance`);
    if (v('resistance') < 0) parts.push(`${pct(v('resistance'))} ${name} vulnerability`);
    if (v('reduction')) parts.push(`${name} damage taken ${signed(-v('reduction'))}`);
  }
  return parts;
}
