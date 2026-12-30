// Where a character's stats come from, for the Character screen's stat tooltips.
//
// statBreakdown(db, who) → for every attribute and combat stat, a list of { label, amount } lines (one per source) and
// the final value. The sources are the same ones playerSheet() adds up (gear.js): the character's base attributes
// (race or creature), class training points and ability bonuses, race bonuses, equipped gear, and active buffs
// (stored, class, gear-granted, Disorganized…). Derived stats also get a line for the part that comes from attributes.

import { palateBonuses } from './foods.js';
import { derive, creatureSheet, attributesOf, rankOf, ATTRIBUTES, WIS_MAGIC_RESIST } from './combat/rules.js';
import { activeBuffs, playerSheet } from './gear.js';
import { timesReceived } from './classes.js';
import { checkAll } from './conditions.js';
import { DAMAGE_KEYS, DAMAGE_STATS, addDamageMods } from './combat/damageTypes.js';
import { addBonuses } from './bonuses.js';
import { memberTalents } from './talents.js';
import { memberFeats } from './feats.js';
import { activeSetTiers } from './itemSets.js';

const AVERAGE = 20;

/** Every source of stat bonuses on this character: [{ label, bonuses, times }] (base attributes come separately). */
export function bonusSources(db, who) {
  const out = [];
  for (const [classId, entry] of Object.entries(who?.classes ?? {})) {
    const cls = db.classes?.[classId];
    const name = cls?.name ?? classId;
    if (Object.keys(entry.attributes ?? {}).length) out.push({ label: `${name} training`, bonuses: { attributes: entry.attributes }, times: 1 });
    for (const ability of cls?.abilities ?? []) {
      const times = timesReceived(ability, entry.level ?? 0);
      if (!times || !ability.bonuses) continue;
      if (ability.conditions?.length && !checkAll({ player: who }, ability.conditions, { db })) continue;
      out.push({ label: `${name}: ${ability.name ?? 'ability'}`, bonuses: ability.bonuses, times });
    }
  }
  const race = !who?.isPet && who?.race ? db.races?.[who.race] : null;
  if (race?.bonuses) out.push({ label: `${race.name ?? who.race} (race)`, bonuses: race.bonuses, times: 1 });
  for (const itemId of Object.values(who?.equipment ?? {})) {
    const item = db.items?.[itemId];
    if (!item?.bonuses) continue;
    if (!item._gemBonuses) { out.push({ label: item.name ?? itemId, bonuses: item.bonuses, times: 1 }); continue; }
    // A socketed piece: its own bonuses, then each gem's on a line of its own ("Uncut Onyx (in Rusty Sword)").
    out.push({ label: item.name ?? itemId, bonuses: item._ownBonuses, times: 1 });
    for (const g of item._gemBonuses) out.push({ label: `${db.items?.[g.gem]?.name ?? g.gem} (in ${item.name ?? itemId})`, bonuses: g.bonuses, times: 1 });
  }
  for (const { tier, label } of activeSetTiers(db, who)) if (tier.bonuses) out.push({ label: `${label} set`, bonuses: tier.bonuses, times: 1 });
  for (const b of who?.ownerBonuses ?? []) out.push({ label: b.label, bonuses: b.bonuses, times: b.times });
  for (const t of memberTalents(db, who)) if (t.bonuses) out.push({ label: `${t.name ?? t.id} (talent)`, bonuses: t.bonuses, times: 1 });
  for (const m of palateBonuses(who)) out.push({ label: m.label, bonuses: m.bonuses, times: 1 });
  for (const { star, rank } of memberFeats(db, who)) if (star.bonuses) out.push({ label: `${star.name ?? star.id}${rank > 1 ? ` ${rank}` : ''} (feat)`, bonuses: star.bonuses, times: rank });
  for (const b of activeBuffs(db, who)) {
    const def = db.buffs?.[b.id];
    if (!def?.bonuses) continue;
    const n = b.stacks ?? 1;
    out.push({ label: `${def.name ?? b.id}${n > 1 ? ` ×${n}` : ''}${b.fromGear ? ` (${b.fromGear})` : ''}`, bonuses: def.bonuses, times: n });
  }
  return out;
}

/** The character's own starting attributes, split into lines: [{ label, attributes }]. */
function baseLines(db, who) {
  if (who?.isPet) {
    const tpl = db.pets?.[who.template];
    const m = db.monsters?.[tpl?.monster] ?? { id: who.template };
    const level = who.stats?.level ?? 0;
    const at0 = creatureSheet(m, { level: 0 }).attributes ?? {};
    const atL = creatureSheet(m, { level }).attributes ?? {};
    const gains = Object.fromEntries(Object.keys(ATTRIBUTES).map((k) => [k, Number(atL[k] ?? AVERAGE) - Number(at0[k] ?? AVERAGE)]));
    return [{ label: `${m.name ?? tpl?.name ?? 'Base'} (base)`, attributes: at0 }, { label: `Level gains (level ${level})`, attributes: gains }];
  }
  const race = who?.race ? db.races?.[who.race] : null;
  return [{ label: race ? `Base (${race.name ?? who.race})` : 'Base', attributes: who?.stats?.attributes ?? {} }];
}

const lines = (sources, pick) => sources.map((s) => ({ label: s.label, amount: Number(pick(s.bonuses) ?? 0) * s.times })).filter((l) => l.amount);

/**
 * { attributes: { strength: { total, lines } … }, maxHp, maxMp, dodge, accuracy, damage, critChance, critDamage,
 *   critResist, critAvoidance, luck, xpGain }. Each: { total, lines: [{ label, amount }] }. Percent-type stats are
 * fractions (0.05 = 5%).
 */
export function statBreakdown(db, who) {
  const d = derive(playerSheet(db, who));
  const a = d.attributes;
  const sources = bonusSources(db, who);
  const fromAttributes = derive({ attributes: a }); // what the attributes alone give (no gear/buff mods)
  const out = { attributes: {} };

  for (const k of Object.keys(ATTRIBUTES)) {
    const base = baseLines(db, who).map((b) => ({ label: b.label, amount: Number(b.attributes[k] ?? (b.label.startsWith('Level') ? 0 : AVERAGE)) }))
      .filter((l, i) => i === 0 || l.amount);
    out.attributes[k] = { total: a[k], lines: [...base, ...lines(sources, (b) => b?.attributes?.[k])] };
  }
  const short = (k) => ATTRIBUTES[k]?.short ?? k;
  out.maxHp = { total: d.maxHp, lines: [{ label: `${short('constitution')} ${a.constitution}`, amount: a.constitution }, ...lines(sources, (b) => b?.hp)] };
  const mpLines = lines(sources, (b) => b?.mp);
  const baseMp = Number(playerSheet(db, who).mp ?? 0) - mpLines.reduce((s, l) => s + l.amount, 0);
  out.maxMp = { total: d.maxMp, lines: [{ label: `${short('intelligence')} ${a.intelligence}`, amount: a.intelligence }, ...(baseMp ? [{ label: 'Base bonus', amount: baseMp }] : []), ...mpLines] };
  const mod = (key, attrLine = null) => ({ total: d[key], lines: [...(attrLine && attrLine.amount ? [attrLine] : []), ...lines(sources, (b) => b?.[key === 'evasion' ? 'dodge' : key === 'damageBonus' ? 'damage' : key])] });
  out.dodge = mod('evasion', { label: `${short('agility')} ${a.agility}`, amount: fromAttributes.evasion });
  out.accuracy = mod('accuracy');
  out.damage = mod('damageBonus');
  out.critChance = mod('critChance', { label: 'Everyone', amount: fromAttributes.critChance });
  out.critDamage = mod('critDamage', { label: 'Everyone', amount: fromAttributes.critDamage });
  out.critResist = mod('critResist');
  out.critAvoidance = mod('critAvoidance');
  out.luck = mod('luck', { label: `${short('charisma')} ${a.charisma}`, amount: (a.charisma - AVERAGE) * 0.001 });
  out.luck.note = 'Never below 0%.';
  out.xpGain = mod('xpGain');
  out.healing = mod('healing');
  out.healingAbsorption = mod('healingAbsorption');
  out.threat = mod('threat');
  out.damageTypes = damageBreakdown(db, who, d, sources);
  out.attributeValues = a;
  return out;
}

/**
 * Where each damage-type stat comes from: { [key]: { [stat]: { total, lines: [{ label, amount }] } } } for every key
 * in DAMAGE_KEYS (all, physical, magical, fire…). Sources: a pet's own creature stats, the race's mob type, class
 * abilities, race bonuses, gear and buffs, and Wisdom's magical resistance. Anything left over (the engine adds a
 * source this list doesn't know about) shows as "Other" so the lines always add up to the total.
 */
function damageBreakdown(db, who, d, sources) {
  const named = [];
  if (who?.isPet) {
    const m = db.monsters?.[db.pets?.[who.template]?.monster];
    const base = creatureSheet(m ?? { id: who.template }, { level: who.stats?.level ?? 0 }).damageTypes;
    if (base) named.push({ label: `${m?.name ?? 'Base'} (base)`, block: base });
  } else {
    const race = who?.race ? db.races?.[who.race] : null;
    const type = race?.mobType && db.mobTypes?.[race.mobType];
    if (type?.damageTypes) named.push({ label: `${type.name ?? race.mobType} (${race.name ?? who.race}'s type)`, block: type.damageTypes });
  }
  for (const src of sources) if (src.bonuses?.damageTypes) named.push({ label: src.label, block: addDamageMods({}, src.bonuses.damageTypes, src.times) });
  const wis = (d.attributes.wisdom - AVERAGE) * WIS_MAGIC_RESIST;
  if (wis) named.push({ label: `${ATTRIBUTES.wisdom?.short ?? 'WIS'} ${d.attributes.wisdom}`, block: { magical: { resistance: wis } } });

  const out = {};
  for (const key of Object.keys(DAMAGE_KEYS)) {
    out[key] = {};
    for (const stat of Object.keys(DAMAGE_STATS)) {
      const total = Number(d.damageTypes?.[key]?.[stat] ?? 0);
      const ls = named.map((n) => ({ label: n.label, amount: Number(n.block?.[key]?.[stat] ?? 0) })).filter((l) => l.amount);
      const rest = total - ls.reduce((sum, l) => sum + l.amount, 0);
      if (Math.abs(rest) > 1e-9) ls.push({ label: 'Other', amount: rest });
      out[key][stat] = { total, lines: ls };
    }
  }
  return out;
}

/**
 * The same breakdown for a monster or NPC (the sidebar's stats popup), from its content entry:
 *   base attributes (its race's, overridden by its own), level gains (×2 elite, ×5 boss), its race's bonuses, its own
 *   innate bonuses, buffs (innate ones outside battle; everything active in battle), and in battle its stance (and a
 *   mount's bonuses). Elite/boss HP and MP multipliers show as their own line.
 * fighter: the battle combatant (its own rolled level gains, buffs, stance), or null outside battle.
 * Returns { breakdown, derived }: derived is what the sheet should show, so the lines always add up.
 */
export function creatureBreakdown(db, entry, { fighter = null, buffs = [] } = {}) {
  const sheet = fighter?.baseSheet ?? creatureSheet(entry ?? { id: '?' });
  const actives = fighter ? fighter.buffs ?? [] : buffs;
  const d = fighter?.derived ?? derive(applyActives(db, sheet, actives));
  const a = d.attributes;
  const name = entry?.name ?? entry?.id ?? 'Creature';
  const race = entry?.race ? db.races?.[entry.race] : null;

  const sources = [];
  if (entry?._raceBonuses) sources.push({ label: `${race?.name ?? entry.race} (race)`, bonuses: entry._raceBonuses, times: 1 });
  if (entry?.bonuses) sources.push({ label: `${name} (innate)`, bonuses: entry.bonuses, times: 1 });
  for (const b of actives) {
    const def = db.buffs?.[b.id];
    if (!def?.bonuses) continue;
    const n = b.stacks ?? 1;
    sources.push({ label: `${def.name ?? b.id}${n > 1 ? ` ×${n}` : ''}`, bonuses: def.bonuses, times: n });
  }
  const stance = fighter?.stance ? db.stances?.[fighter.stance] : null;
  if (stance?.bonuses) sources.push({ label: `${stance.name ?? stance.id} stance`, bonuses: stance.bonuses, times: 1 });
  if (fighter?.stanceRules?.mounted && fighter.mountBonuses) sources.push({ label: 'Mount', bonuses: fighter.mountBonuses, times: 1 });
  if (fighter?.stanceRules?.mounted && fighter.saddleBonuses) sources.push({ label: 'Saddle', bonuses: fighter.saddleBonuses, times: 1 });

  const rank = rankOf(entry);
  const baseAttrs = attributesOf({ attributes: { ...(entry?._raceAttributes ?? {}), ...(entry?.attributes ?? {}) } });
  const gains = fighter?.levelGains ?? sheet.levelGains ?? {};
  const gainLabel = `Level gains (level ${d.level}${rank.multiplier !== 1 ? `, ×${rank.multiplier} ${rank.label.toLowerCase()}` : ''})`;
  const out = { attributes: {} };
  for (const k of Object.keys(ATTRIBUTES)) {
    const ls = [{ label: race ? `Base (${race.name ?? entry.race})` : 'Base', amount: Number(baseAttrs[k] ?? AVERAGE) }];
    if (Number(gains[k])) ls.push({ label: gainLabel, amount: Number(gains[k]) });
    out.attributes[k] = { total: a[k], lines: [...ls, ...lines(sources, (b) => b?.attributes?.[k])] };
  }
  const short = (k) => ATTRIBUTES[k]?.short ?? k;
  const multiplied = (total, ls) => {
    const sum = ls.reduce((t, l) => t + l.amount, 0);
    return rank.multiplier !== 1 && total !== sum ? [...ls, { label: `${rank.label} ×${rank.multiplier}`, amount: total - sum }] : ls;
  };
  out.maxHp = { total: d.maxHp, lines: multiplied(d.maxHp, [{ label: `${short('constitution')} ${a.constitution}`, amount: a.constitution }, ...lines(sources, (b) => b?.hp)]) };
  out.maxMp = { total: d.maxMp, lines: multiplied(d.maxMp, [{ label: `${short('intelligence')} ${a.intelligence}`, amount: a.intelligence }, ...lines(sources, (b) => b?.mp)]) };
  const fromAttributes = derive({ attributes: a });
  const mod = (key, attrLine = null) => ({ total: d[key], lines: [...(attrLine && attrLine.amount ? [attrLine] : []), ...lines(sources, (b) => b?.[key === 'evasion' ? 'dodge' : key === 'damageBonus' ? 'damage' : key])] });
  out.dodge = mod('evasion', { label: `${short('agility')} ${a.agility}`, amount: fromAttributes.evasion });
  out.accuracy = mod('accuracy');
  out.damage = mod('damageBonus');
  out.critChance = mod('critChance', { label: 'Everyone', amount: fromAttributes.critChance });
  out.critDamage = mod('critDamage', { label: 'Everyone', amount: fromAttributes.critDamage });
  out.critResist = mod('critResist');
  out.critAvoidance = mod('critAvoidance');
  out.luck = mod('luck', { label: `${short('charisma')} ${a.charisma}`, amount: (a.charisma - AVERAGE) * 0.001 });
  out.luck.note = 'Never below 0%.';
  out.xpGain = mod('xpGain');
  out.healing = mod('healing');
  out.healingAbsorption = mod('healingAbsorption');
  out.threat = mod('threat');
  // Damage types: its mob type's, its own, then bonuses, then Wisdom's magical resistance.
  const named = [];
  const type = db.mobTypes?.[entry?.type ?? entry?._raceType];
  if (entry?._typeDamage) named.push({ label: `${type?.name ?? 'Creature type'} (type)`, block: entry._typeDamage });
  if (entry?.damageTypes) named.push({ label: `${name} (innate)`, block: entry.damageTypes });
  out.damageTypes = damageLines(d, named, sources);
  out.attributeValues = a;
  return { breakdown: out, derived: d };
}

function applyActives(db, sheet, actives) {
  if (!actives?.length) return sheet;
  const out = { ...sheet, attributes: { ...(sheet.attributes ?? {}) }, mods: { ...(sheet.mods ?? {}) }, damageTypes: addDamageMods({}, sheet.damageTypes) };
  for (const b of actives) { const def = db.buffs?.[b.id]; if (def?.bonuses) addBonuses(out, def.bonuses, b.stacks ?? 1); }
  return out;
}

/** Damage-type lines from named blocks + bonus sources + Wisdom; anything unexplained shows as "Other". */
function damageLines(d, named, sources) {
  const all = [...named];
  for (const src of sources) if (src.bonuses?.damageTypes) all.push({ label: src.label, block: addDamageMods({}, src.bonuses.damageTypes, src.times) });
  const wis = (d.attributes.wisdom - AVERAGE) * WIS_MAGIC_RESIST;
  if (wis) all.push({ label: `${ATTRIBUTES.wisdom?.short ?? 'WIS'} ${d.attributes.wisdom}`, block: { magical: { resistance: wis } } });
  const out = {};
  for (const key of Object.keys(DAMAGE_KEYS)) {
    out[key] = {};
    for (const stat of Object.keys(DAMAGE_STATS)) {
      const total = Number(d.damageTypes?.[key]?.[stat] ?? 0);
      const ls = all.map((n) => ({ label: n.label, amount: Number(n.block?.[key]?.[stat] ?? 0) })).filter((l) => l.amount);
      const rest = total - ls.reduce((sum, l) => sum + l.amount, 0);
      if (Math.abs(rest) > 1e-9) ls.push({ label: 'Other', amount: rest });
      out[key][stat] = { total, lines: ls };
    }
  }
  return out;
}
