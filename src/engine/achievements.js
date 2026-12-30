// Achievements: goals that are always active. Completing one is permanent and often unlocks a Talent (talents.js).
//
// Content (content/achievements/*.json):
//   { "id": "wolf_bane", "name": "Wolfbane", "icon": "🐺", "category": "exploration", "difficulty": "medium",
//     "description": "…", "hidden": false,
//     "goals": [ { "type": "kill", "race": "wolf", "count": 50 } ],
//     "rewards": [ { "type": "unlockTalent", "talent": "pack_hunters" } ] }   (any effects)
//
// category:   character | combat | story | exploration | crafting | reputation
// difficulty: its rarity: common | uncommon | rare | epic | legendary (a badge, and its points: ACH_DIFFICULTIES)
// zone:       optional: the zone it belongs to (the Achievements screen can show one zone's)
// hidden:     secret: its name, goals and rewards show as "???" until it's earned
//
// Every goal is worked out from the save itself (so old saves earn what they already did). Goal types:
//   level        { min }                              a character reaches level min
//   classLevel   { class?, min }                      a character reaches level min in a class (any class if none)
//   classes      { count }                            one character trains count different classes
//   equip        { rarity, count? }                   count pieces of that rarity or better equipped across the party
//   skill        { skill?, min }                      a character reaches level min in a skill (any skill if none)
//   skills       { count, min? }                      one character knows count skills (at level min or more)
//   quest        { quest } | { quests: [], count? } | { count }   quests turned in (listed ones, or any)
//   flag         { flag } | { flags: [], count? }     story flags set (secrets, story arcs)
//   encounter    { encounter, count? } | { encounters: [], count? }   encounters had (times / distinct)
//   win          { encounter, count? }                battle encounters won / Story Challenges passed
//   visit        { location } | { zone?, count }      places visited (one, or count distinct, optionally in a zone)
//   discover     { kind, count }                      discovered entries of a kind (monsters, items, npcs…)
//   eat          { food, count? } | { count }         a food eaten count times, or count different foods eaten
//   pets         { count }                            pets owned
//   companions   { count }                            companions recruited
//   kill         { monster | monsters: [] | family | mobType/race/faction, rank?, count }   creatures defeated, all-time
//   reputation   { faction?, min | max, count? }      standing with a faction (or with count factions) of at least
//                                                     min (a number or rank), or at most max ("hated"…)
//   factionStat  { faction, stat, min }               a faction's tracked stat (e.g. necromancer clues)
//   record       { record, min }                      a record (records.js) of at least min
//   have         { item, count? }                     items carried
//   achievements { count, category? }                 other achievements earned
//   condition    { conditions: [...], text }          anything a condition can test
// Any goal can have "text" to replace its description.
// title: optional: the title earning it unlocks ("Trophy Hunter"; titles.js), shown after the leader's name.
//
// Save data: state.achievements = { id: { at: timestamp } }; state.wins = { encounter id: n } (all-time).

import { applyEffects, describeEffects, label } from './effects.js';
import { checkAll } from './conditions.js';
import { discoveredIds } from './state.js';
import { killMatches } from './quests.js';
import { RANKS, boundValue, rankOf, reputationOf } from './reputation.js';
import { RARITIES } from './rarity.js';
import { skillLevel } from './skills.js';
import { statValue } from './factionStats.js';
import { noteChampions } from './titles.js';

export const ACH_CATEGORIES = {
  character:   { label: 'Character',   icon: '🧍', blurb: 'Levels, gear, classes and skills' },
  combat:      { label: 'Combat',      icon: '⚔️', blurb: 'Creatures, families and bosses defeated' },
  story:       { label: 'Story',       icon: '📖', blurb: 'Quest lines, story arcs and secrets' },
  exploration: { label: 'Exploration', icon: '🧭', blurb: 'Places, isles, foods and pets' },
  crafting:    { label: 'Crafting',    icon: '⚒️', blurb: 'Gathering and crafting skills' },
  reputation:  { label: 'Reputation',  icon: '🏛️', blurb: 'Standing with the factions' },
};

// An achievement's rarity (its "difficulty"): how much play it takes, and what it's worth in points.
//   common     a first step: minutes to an hour            uncommon   a session or two of ordinary play
//   rare       a zone milestone, a storyline, a real grind  epic       a long grind, a zone's hardest boss, Champion
//   legendary  an extreme feat: everything of a kind, cycles of a whole storyline, the very top levels
// (Older content's easy / medium / hard are read as common / uncommon / rare.)
export const ACH_DIFFICULTIES = {
  common:    { label: 'Common',    points: 5,  color: '#b8bcc6' },
  uncommon:  { label: 'Uncommon',  points: 10, color: '#6fcf97' },
  rare:      { label: 'Rare',      points: 20, color: '#5aa9ff' },
  epic:      { label: 'Epic',      points: 35, color: '#c79bff' },
  legendary: { label: 'Legendary', points: 50, color: '#ff9f43' },
};
const OLD_DIFFICULTY = { easy: 'common', medium: 'uncommon', hard: 'rare' };
/** An achievement's rarity entry (older difficulty names mapped). */
export const achRarity = (a) => ACH_DIFFICULTIES[OLD_DIFFICULTY[a?.difficulty] ?? a?.difficulty] ?? ACH_DIFFICULTIES.uncommon;

const RARITY_RANK = Object.fromEntries(Object.keys(RARITIES).map((k, i) => [k, i]));
const pcsOf = (state) => [state.player, ...Object.values(state.companions ?? {})].filter(Boolean);
const max = (xs) => xs.reduce((m, x) => Math.max(m, x), 0);
const n = (v, d = 1) => Math.max(1, Math.round(Number(v ?? d) || d));
const nm = (db, kind, id) => label(db[kind]?.[id], id);
/** "Wolf" → "Wolves", "boss" → "bosses", "Undead" stays. */
export function plural(word) {
  const w = String(word);
  if (/(undead|fish|sheep|deer|folk)$/i.test(w)) return w;
  if (/us$/i.test(w)) return `${w.slice(0, -2)}i`;
  if (/(s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  if (/(wolf|elf|dwarf|half|leaf|thief)$/i.test(w)) return `${w.replace(/f$/i, '')}ves`;
  if (/man$/i.test(w)) return w.replace(/man$/i, 'men');
  return `${w}s`;
}
const repValue = (bound) => boundValue(bound, 'min') ?? 0;
const rankLabel = (bound) => (typeof bound === 'number' ? String(bound) : RANKS.find((r) => r.id === String(bound).toLowerCase().replace(/[\s-]+/g, '_'))?.label ?? bound);

// Each goal type: refs (for the validator), need (the target number), have (progress now), text (description).
export const ACH_GOAL_TYPES = {
  level: {
    label: 'Character level', refs: () => [],
    need: (g) => n(g.min), have: (db, s) => max(pcsOf(s).map((pc) => Number(pc.stats?.level ?? 0))),
    text: (db, g) => `A character reaches level ${n(g.min)}`,
  },
  classLevel: {
    label: 'Class level', refs: (g) => (g.class ? [['classes', g.class]] : []),
    need: (g) => n(g.min),
    have: (db, s, g) => max(pcsOf(s).flatMap((pc) => Object.entries(pc.classes ?? {}).filter(([c]) => !g.class || c === g.class).map(([, e]) => Number(e.level ?? 0)))),
    text: (db, g) => `A character reaches level ${n(g.min)} as ${g.class ? `a ${nm(db, 'classes', g.class)}` : 'any class'}`,
  },
  classes: {
    label: 'Classes trained', refs: () => [],
    need: (g) => n(g.count), have: (db, s) => max(pcsOf(s).map((pc) => Object.values(pc.classes ?? {}).filter((e) => (e.level ?? 0) > 0).length)),
    text: (db, g) => `One character trains ${n(g.count)} different classes`,
  },
  equip: {
    label: 'Gear equipped', refs: () => [],
    need: (g) => n(g.count),
    have: (db, s, g) => {
      const min = RARITY_RANK[g.rarity] ?? 0;
      const all = [...pcsOf(s), ...Object.values(s.pets ?? {})];
      return all.reduce((t, who) => t + Object.values(who.equipment ?? {}).filter((id) => (RARITY_RANK[db.items?.[id]?.rarity ?? 'common'] ?? 0) >= min).length, 0);
    },
    text: (db, g) => `Equip ${n(g.count) > 1 ? `${n(g.count)} pieces` : 'a piece'} of ${RARITIES[g.rarity]?.label ?? g.rarity} gear or better (across the party)`,
  },
  skill: {
    label: 'Skill level', refs: (g) => (g.skill ? [['skills', g.skill]] : []),
    need: (g) => n(g.min),
    have: (db, s, g) => max(pcsOf(s).flatMap((pc) => (g.skill ? [g.skill] : Object.keys(db.skills ?? {})).map((id) => skillLevel(db, pc, id).learned + skillLevel(db, pc, id).classes))),
    text: (db, g) => `A character reaches level ${n(g.min)} in ${g.skill ? nm(db, 'skills', g.skill) : 'any skill'}`,
  },
  skills: {
    label: 'Skills known', refs: () => [],
    need: (g) => n(g.count),
    have: (db, s, g) => max(pcsOf(s).map((pc) => Object.keys(db.skills ?? {}).filter((id) => { const l = skillLevel(db, pc, id); return l.learned + l.classes >= n(g.min); }).length)),
    text: (db, g) => `One character knows ${n(g.count)} skills${n(g.min) > 1 ? ` at level ${n(g.min)} or more` : ''}`,
  },
  quest: {
    label: 'Quests', refs: (g) => [...(g.quest ? [g.quest] : []), ...(g.quests ?? [])].map((q) => ['quests', q]),
    need: (g) => (g.quest ? 1 : g.quests ? n(g.count, g.quests.length) : n(g.count)),
    have: (db, s, g) => {
      const done = (id) => (s.quests?.[id]?.times ?? 0) > 0;
      if (g.quest) return done(g.quest) ? 1 : 0;
      return (g.quests ?? Object.keys(s.quests ?? {})).filter(done).length;
    },
    text: (db, g) => (g.quest ? `Complete ${nm(db, 'quests', g.quest)}`
      : g.quests ? `Complete ${n(g.count, g.quests.length) < g.quests.length ? `${n(g.count, g.quests.length)} of ` : ''}${g.quests.map((q) => nm(db, 'quests', q)).join(', ')}`
        : `Complete ${n(g.count)} different quests`),
  },
  flag: {
    label: 'Story flags', refs: () => [],
    need: (g) => (g.flag ? 1 : n(g.count, (g.flags ?? []).length)),
    have: (db, s, g) => (g.flag ? (s.flags?.[g.flag] ? 1 : 0) : (g.flags ?? []).filter((f) => s.flags?.[f]).length),
    text: () => 'Uncover a secret',
  },
  encounter: {
    label: 'Encounters', refs: (g) => [...(g.encounter ? [g.encounter] : []), ...(g.encounters ?? [])].map((e) => ['encounters', e]),
    need: (g) => (g.encounter ? n(g.count) : n(g.count, (g.encounters ?? []).length)),
    have: (db, s, g) => (g.encounter ? Number(s.seen?.[g.encounter] ?? 0) : (g.encounters ?? []).filter((e) => (s.seen?.[e] ?? 0) > 0).length),
    text: (db, g) => (g.encounter ? `${nm(db, 'encounters', g.encounter)}${n(g.count) > 1 ? ` ×${n(g.count)}` : ''}` : `Find ${n(g.count, (g.encounters ?? []).length)} of: ${(g.encounters ?? []).map((e) => nm(db, 'encounters', e)).join(', ')}`),
  },
  win: {
    label: 'Victories', refs: (g) => [['encounters', g.encounter]],
    need: (g) => n(g.count), have: (db, s, g) => Number(s.wins?.[g.encounter] ?? 0),
    text: (db, g) => `Win ${nm(db, 'encounters', g.encounter)}${n(g.count) > 1 ? ` ${n(g.count)} times` : ''}`,
  },
  visit: {
    label: 'Places visited', refs: (g) => [...(g.location ? [['locations', g.location]] : []), ...(g.zone ? [['zones', g.zone]] : [])],
    need: (g) => (g.location ? 1 : n(g.count)),
    have: (db, s, g) => (g.location ? ((s.visits?.[g.location] ?? 0) > 0 ? 1 : 0)
      : Object.keys(s.visits ?? {}).filter((id) => db.locations?.[id] && (!g.zone || db.locations[id].zone === g.zone)).length),
    text: (db, g) => (g.location ? `Visit ${nm(db, 'locations', g.location)}` : `Visit ${n(g.count)} different places${g.zone ? ` in ${nm(db, 'zones', g.zone)}` : ''}`),
  },
  discover: {
    label: 'Discoveries', refs: () => [],
    need: (g) => n(g.count), have: (db, s, g) => discoveredIds(s, g.kind).filter((id) => db[g.kind]?.[id]).length,
    text: (db, g) => `Discover ${n(g.count)} ${({ monsters: 'kinds of creature', items: 'kinds of item', npcs: 'people', locations: 'places', actions: 'cards' })[g.kind] ?? g.kind}`,
  },
  eat: {
    label: 'Foods eaten', refs: (g) => (g.food ? [['items', g.food]] : []),
    need: (g) => n(g.count),
    have: (db, s, g) => (g.food ? Number(s.foods?.[g.food]?.times ?? 0) : Object.values(s.foods ?? {}).filter((f) => (f.times ?? 0) > 0).length),
    text: (db, g) => (g.food ? `Eat ${nm(db, 'items', g.food)}${n(g.count) > 1 ? ` ${n(g.count)} times` : ''}` : `Eat ${n(g.count)} different foods`),
  },
  // Palates (foods.js): the best character's count.
  palate: {
    label: 'Foods tasted (one character)', refs: () => [], need: (g) => n(g.count),
    have: (db, s) => max(pcsOf(s).map((pc) => Object.values(pc.palate?.foods ?? {}).filter((f) => f.times > 0).length)),
    text: (db, g) => `A character tastes ${n(g.count)} different foods`,
  },
  favoriteFoods: {
    label: 'Favorite foods (one character)', refs: () => [], need: (g) => n(g.count),
    have: (db, s) => max(pcsOf(s).map((pc) => Object.values(pc.palate?.foods ?? {}).filter((f) => f.opinion === 'favorite').length)),
    text: (db, g) => `A character has ${n(g.count)} favorite foods`,
  },
  acquiredTaste: {
    label: 'Acquired tastes', refs: () => [], need: (g) => n(g.count),
    have: (db, s) => max(pcsOf(s).map((pc) => Number(pc.palate?.acquired ?? 0))),
    text: (db, g) => `A character acquires a taste for a food${n(g.count) > 1 ? ` ${n(g.count)} times` : ''}`,
  },
  pets: {
    label: 'Pets', refs: () => [], need: (g) => n(g.count), have: (db, s) => Object.keys(s.pets ?? {}).length,
    text: (db, g) => `Own ${n(g.count)} pet${n(g.count) > 1 ? 's' : ''}`,
  },
  companions: {
    label: 'Companions', refs: () => [], need: (g) => n(g.count), have: (db, s) => Object.keys(s.companions ?? {}).length,
    text: (db, g) => `Recruit ${n(g.count)} companion${n(g.count) > 1 ? 's' : ''}`,
  },
  kill: {
    label: 'Creatures defeated',
    refs: (g) => [...(g.monster ? [['monsters', g.monster]] : []), ...(g.monsters ?? []).map((id) => ['monsters', id]), ...(g.family ? [['monsterFamilies', g.family]] : []), ...(g.race ? [['races', g.race]] : []), ...(g.mobType ? [['mobTypes', g.mobType]] : []), ...(g.faction ? [['factions', g.faction]] : [])],
    need: (g) => n(g.count),
    have: (db, s, g) => Object.entries(s.kills ?? {}).reduce((t, [id, k]) => {
      const m = db.monsters?.[id];
      const any = !g.monster && !g.race && !g.mobType && !g.faction && !g.family && !g.monsters;
      const ok = (any || (g.family ? m?.family === g.family : g.monsters ? g.monsters.includes(id) : killMatches(g, id, m))) && (!g.rank || m?.rank === g.rank);
      return ok ? t + Number(k) : t;
    }, 0),
    text: (db, g) => {
      if (g.family) return `Defeat ${n(g.count)} ${g.rank ? `${g.rank} ` : ''}${nm(db, 'monsterFamilies', g.family)}`;
      if (g.monsters) return `Defeat ${n(g.count)} of: ${g.monsters.map((id) => nm(db, 'monsters', id)).join(', ')}`;
      const what = g.monster ? nm(db, 'monsters', g.monster)
        : [g.rank === 'boss' ? 'boss' : g.rank, g.faction && `${nm(db, 'factions', g.faction)} member`, g.race && nm(db, 'races', g.race), g.mobType && nm(db, 'mobTypes', g.mobType)].filter(Boolean).join(' ') || 'creature';
      return `Defeat ${n(g.count) > 1 ? `${n(g.count)} ` : g.monster ? '' : 'a '}${n(g.count) > 1 && !g.monster ? plural(what) : what}`;
    },
  },
  reputation: {
    label: 'Reputation', refs: (g) => (g.faction ? [['factions', g.faction]] : []),
    need: (g) => (g.faction ? 1 : n(g.count)),
    have: (db, s, g) => {
      const ok = (f) => (g.max != null ? reputationOf(db, s, f) <= boundValue(g.max, 'max') : reputationOf(db, s, f) >= repValue(g.min));
      if (g.faction) return ok(g.faction) ? 1 : 0;
      return Object.keys(db.factions ?? {}).filter((f) => !db.factions[f].hideReputation && ok(f)).length;
    },
    text: (db, g) => {
      const level = g.max != null ? `${rankLabel(g.max)} or worse` : `${rankLabel(g.min)}`;
      return g.faction ? `Reach ${level} with ${nm(db, 'factions', g.faction)}` : `Reach ${level} with ${n(g.count)} factions`;
    },
  },
  factionStat: {
    label: 'Faction stat', refs: (g) => [['factions', g.faction]],
    need: (g) => n(g.min), have: (db, s, g) => Number(statValue(db, s, g.faction, g.stat) ?? 0),
    text: (db, g) => `${g.stat} with ${nm(db, 'factions', g.faction)}: ${n(g.min)}`,
  },
  record: {
    label: 'Record', refs: () => [], need: (g) => n(g.min), have: (db, s, g) => Number(s.records?.[g.record] ?? 0),
    text: (db, g) => `${g.record}: ${n(g.min)}`,
  },
  have: {
    label: 'Items carried', refs: (g) => [['items', g.item]], need: (g) => n(g.count),
    have: (db, s, g) => Number(s.inventory?.[g.item] ?? 0),
    text: (db, g) => `Carry ${n(g.count) > 1 ? `${n(g.count)} ` : ''}${nm(db, 'items', g.item)}`,
  },
  achievements: {
    label: 'Achievements', refs: () => [], need: (g) => n(g.count),
    have: (db, s, g) => Object.keys(s.achievements ?? {}).filter((id) => db.achievements?.[id] && (!g.category || db.achievements[id].category === g.category)).length,
    text: (db, g) => `Earn ${n(g.count)} ${g.category ? `${ACH_CATEGORIES[g.category]?.label ?? g.category} ` : ''}achievements`,
  },
  condition: {
    label: 'Condition', refs: () => [], need: () => 1,
    have: (db, s, g) => (checkAll(s, g.conditions ?? [], { db }) ? 1 : 0),
    text: () => 'Something special',
  },
};

export const isEarned = (state, id) => Boolean(state.achievements?.[id]);

/** [{ text, have, need, done }] for each goal (have is capped at need). */
export function achievementProgress(db, state, id) {
  const a = db.achievements?.[id];
  return (a?.goals ?? []).map((g) => {
    const t = ACH_GOAL_TYPES[g.type];
    if (!t) return { text: `(unknown goal "${g.type}")`, have: 0, need: 1, done: false };
    const need = t.need(g);
    const have = isEarned(state, id) ? need : Math.max(0, Math.min(need, Math.floor(Number(t.have(db, state, g)) || 0)));
    return { text: g.text ?? t.text(db, g), have, need, done: have >= need };
  });
}

/** Overall progress as a fraction 0…1 (the goals' average). */
export function achievementFraction(db, state, id) {
  const p = achievementProgress(db, state, id);
  return p.length ? p.reduce((t, g) => t + g.have / g.need, 0) / p.length : 0;
}

export const achievementPoints = (a) => achRarity(a).points;

/** { earned, total, points, maxPoints } overall, or for one category. */
export function achievementTotals(db, state, category = null) {
  const all = Object.values(db.achievements ?? {}).filter((a) => !category || a.category === category);
  const earned = all.filter((a) => isEarned(state, a.id));
  return { earned: earned.length, total: all.length, points: earned.reduce((t, a) => t + achievementPoints(a), 0), maxPoints: all.reduce((t, a) => t + achievementPoints(a), 0) };
}

export const describeAchievementRewards = (db, a) => describeEffects(db, a?.rewards ?? []).map(({ text, icon, tone }) => ({ text: text.replace(/^Gain /, ''), ...(icon ? { icon } : {}), ...(tone ? { tone } : {}) }));

/**
 * Earn every achievement whose goals are all complete: log it, apply its rewards. Runs after every action (game.js
 * commit), and repeats so achievements for earning achievements follow straight away. Returns the ids earned.
 */
export function checkAchievements(ctx) {
  const { db, state } = ctx;
  const got = [];
  noteChampions(db, state); // Champion titles stay earned (titles.js)
  for (let pass = 0; pass < 5; pass++) {
    let more = false;
    for (const a of Object.values(db.achievements ?? {})) {
      if (isEarned(state, a.id) || !(a.goals ?? []).length) continue;
      if (!achievementProgress(db, state, a.id).every((g) => g.done)) continue;
      (state.achievements ??= {})[a.id] = { at: Date.now() };
      ctx.log(`🏆 Achievement earned: ${label(a, a.id)}${a.description ? ` — ${a.description}` : ''}`, 'achievement', { kind: 'achievements', id: a.id });
      if (a.title) ctx.log(`🎖️ New title: ${a.title}. Wear it from the Achievements screen.`, 'achievement', { kind: 'achievements', id: a.id });
      if (a.rewards?.length) applyEffects(ctx, a.rewards);
      got.push(a.id);
      more = true;
    }
    if (!more) break;
  }
  return got;
}
