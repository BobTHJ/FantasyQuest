import { addDamageMods, describeDamageMods } from './combat/damageTypes.js';

// Stat bonuses shared by gear, buffs and class abilities:
//   { "attributes": { "strength": 2 }, "hp": 2, "mp": 0, "accuracy": 0.02, "dodge": 0.01, "damage": 1 }
//   hp       adds to Max HP (Max HP = CON)
//   mp       adds to max MP (which starts at INT)
//   accuracy adds to hit chance (0.01 = +1 percentage point)
//   dodge    adds to dodge, so attackers' hit chance drops (0.01 = 1 point)
//   damage   flat extra damage on Basic Attack / weapon hits
//   critChance     +chance of critical hits (0.05 = +5 points; everyone starts at 5%)
//   critDamage     +crit damage (0.25 = 225% instead of 200%)
//   critResist     subtracted from attackers' crit damage (0.5 = their 200% crits do 150%)
//   critAvoidance  subtracted from attackers' crit chance (0.03 = −3 points)
//   luck           chance of an extra roll on loot (0.05 = 5%)
//   xpGain         more XP from everything (0.05 = +5%; races like Human)
//   threat         added to every fight's threat roll (more/tougher enemies); a drawback on strong gear, or negative for stealth
//   fleeChance     added to the chance of fleeing a battle (0.1 = +10 points; see the Flee action)
//   handSize       extra cards in the opening hand of every battle
//   exploreBonus   chance an Explore counts twice toward travel distances (the party's best)
//   healing        bonus healing: more HP from every heal this creature casts or uses (0.1 = +10%)
//   healingAbsorption  healing received: more (or, negative, less) HP from every heal this creature gets, and from
//                  natural recovery (0.1 = +10%). It adds to the healer's "healing" (never below 0). Diseases lower it.
//   initiative     AP at the start of a battle (+1 = 1 more; 10 at average DEX and PER)
//   apPerRound     AP gained each round (+0.5 = half an AP more; 10 at average AGI and PER)
//   physicalPower  weapon and Basic Attack damage multiplier (0.05 = +5%; 100% at average STR)
//   spellPower     spell and magical damage multiplier (0.05 = +5%; 100% at average INT)
//   physicalResist chance to resist a physical debuff (0.05 = +5 points; CON 20 gives 10%)
//   magicResist    chance to resist a magical debuff (0.05 = +5 points; CHA 20 gives 10%)
//   hpRegen        HP recovered per Explore/journey (+1)
//   mpRegen        MP recovered per Explore/journey, and half of it each battle round (+1)
//   lightFloor     Light can't burn below this (light.js; the party's best)
//   lightSave      chance an Explore burns no Light (light.js; the party's best)
//   darkThreat     cuts the Dark band's extra threat by this share (light.js; the party leader's)
//   challengeEase  lowers this character's Story Challenge targets by this many points (5 = a target of 80 becomes 75)
//   bossDamage     more damage against bosses (0.05 = +5%; weapon hits, spells and other damage)
//   bossGold       more gold from bosses' loot (0.1 = +10%; the party's best)
//   guildDiscount  off the Adventurers' Guild's prices (0.1 = 10%; the party's best)
//   damageTypes  per damage type: { "fire": { "bonus", "multiplier", "resistance", "reduction" } } (see combat/damageTypes.js)

export const MOD_KEYS = ['accuracy', 'dodge', 'damage', 'critChance', 'critDamage', 'critResist', 'critAvoidance', 'luck', 'xpGain', 'threat', 'fleeChance', 'handSize', 'exploreBonus', 'healing', 'healingAbsorption',
  'initiative', 'apPerRound', 'physicalPower', 'spellPower', 'physicalResist', 'magicResist', 'hpRegen', 'mpRegen', 'lightFloor', 'lightSave', 'darkThreat', 'challengeEase', 'bossDamage', 'bossGold', 'guildDiscount'];

export const emptyMods = () => Object.fromEntries(MOD_KEYS.map((k) => [k, 0]));

/** Add bonuses × times to a sheet-in-progress { attributes, hpBonus, mp, mods } (mutates it). */
export function addBonuses(target, b = {}, times = 1) {
  if (!b || !times) return target;
  target.attributes ??= {};
  target.mods ??= emptyMods();
  for (const [k, v] of Object.entries(b.attributes ?? {})) target.attributes[k] = Number(target.attributes[k] ?? 20) + Number(v) * times;
  target.hpBonus = Number(target.hpBonus ?? 0) + Number(b.hp ?? 0) * times;
  target.mp = Number(target.mp ?? 0) + Number(b.mp ?? 0) * times;
  for (const k of MOD_KEYS) target.mods[k] = Number(target.mods[k] ?? 0) + Number(b[k] ?? 0) * times;
  if (b.damageTypes) target.damageTypes = addDamageMods(target.damageTypes ?? {}, b.damageTypes, times);
  return target;
}

/** ["+2 STR", "+2 Max HP", "+3% hit chance", "+1 damage"] for bonuses × times. */
export function describeBonusParts(b = {}, times = 1, shortNames = {}) {
  if (!b) return [];
  const sign = (v) => (v > 0 ? `+${v}` : `−${Math.abs(v)}`);
  const pct = (v) => `${sign(Math.round(v * 1000) / 10)}%`;
  const parts = Object.entries(b.attributes ?? {}).filter(([, v]) => v).map(([k, v]) => `${sign(v * times)} ${shortNames[k] ?? k}`);
  if (b.hp) parts.push(`${sign(b.hp * times)} Max HP`);
  if (b.mp) parts.push(`${sign(b.mp * times)} MP`);
  if (b.accuracy) parts.push(`${pct(b.accuracy * times)} hit chance`);
  if (b.dodge) parts.push(`${pct(b.dodge * times)} dodge`);
  if (b.damage) parts.push(`${sign(b.damage * times)} damage`);
  if (b.critChance) parts.push(`${pct(b.critChance * times)} crit chance`);
  if (b.critDamage) parts.push(`${pct(b.critDamage * times)} crit damage`);
  if (b.critResist) parts.push(`${pct(b.critResist * times)} crit resist`);
  if (b.critAvoidance) parts.push(`${pct(b.critAvoidance * times)} crit avoidance`);
  if (b.luck) parts.push(`${pct(b.luck * times)} luck`);
  if (b.xpGain) parts.push(`${pct(b.xpGain * times)} XP gained`);
  if (b.fleeChance) parts.push(`${pct(b.fleeChance * times)} chance to flee`);
  if (b.handSize) parts.push(`${sign(b.handSize * times)} card${Math.abs(b.handSize * times) === 1 ? '' : 's'} in the opening hand`);
  if (b.healing) parts.push(`${pct(b.healing * times)} healing`);
  if (b.healingAbsorption) parts.push(`${pct(b.healingAbsorption * times)} healing received`);
  if (b.exploreBonus) parts.push(`${pct(b.exploreBonus * times)} chance an Explore counts twice toward travel`);
  if (b.initiative) parts.push(`${sign(Math.round(b.initiative * times * 100) / 100)} starting AP`);
  if (b.apPerRound) parts.push(`${sign(Math.round(b.apPerRound * times * 100) / 100)} AP per round`);
  if (b.physicalPower) parts.push(`${pct(b.physicalPower * times)} weapon damage`);
  if (b.spellPower) parts.push(`${pct(b.spellPower * times)} spell power`);
  if (b.physicalResist) parts.push(`${pct(b.physicalResist * times)} to resist physical debuffs`);
  if (b.magicResist) parts.push(`${pct(b.magicResist * times)} to resist magical debuffs`);
  if (b.hpRegen) parts.push(`${sign(b.hpRegen * times)} HP regeneration`);
  if (b.mpRegen) parts.push(`${sign(b.mpRegen * times)} MP regeneration`);
  if (b.lightFloor) parts.push(`Light never below ${b.lightFloor * times}`);
  if (b.lightSave) parts.push(`${pct(b.lightSave * times)} chance an Explore burns no Light`);
  if (b.darkThreat) parts.push(`${pct(-b.darkThreat * times)} extra threat in the Dark`);
  if (b.challengeEase) parts.push(`−${Math.round(b.challengeEase * times)} to Story Challenge difficulty`);
  if (b.bossDamage) parts.push(`+${Math.round(b.bossDamage * times * 100)}% damage against bosses`);
  if (b.bossGold) parts.push(`+${Math.round(b.bossGold * times * 100)}% gold from bosses`);
  if (b.guildDiscount) parts.push(`${Math.round(b.guildDiscount * times * 100)}% off at the Adventurers' Guild`);
  if (b.threat) parts.push(`${b.threat * times > 0 ? '+' : '−'}${Math.abs(b.threat * times)} Threat (${b.threat > 0 ? 'more' : 'fewer'} enemies)`);
  parts.push(...describeDamageMods(b.damageTypes, times));
  return parts;
}
