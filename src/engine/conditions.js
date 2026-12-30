// Conditions decide whether something is available: an encounter in a table,
// a choice in an encounter, etc. In content they look like:
//   "conditions": [ { "type": "flag", "flag": "met_elder" } ]
// A list of conditions passes only if ALL of them pass.
//
// To add a new condition type, add an entry here (and to schemas/common.schema.json).
// `refs` lists the content it points at, so the validator can catch typos.
//
// Each check gets (state, condition, env). env = { db, self, other }: in a proc, self is the creature
// whose proc it is and other is the creature on the other side; elsewhere self is the player.

import { skillLevel } from './skills.js';
import { averagePartyLevel } from './combat/experience.js';

/** Seats on the party's living flying mounts, and how many need carrying (the party's PCs and NPC companions). */
export function flyingSeats(db, s) {
  if (!db) return { seats: 0, riders: 0 };
  const inParty = new Set(s.party?.members ?? []);
  const pcs = [...(s.party?.mainAtHome ? [] : [s.player]), ...Object.values(s.companions ?? {}).filter((c) => c && inParty.has(c.id))];
  let seats = 0;
  for (const pc of pcs) for (const id of [pc?.petId, ...(pc?.extraPets ?? [])].filter(Boolean)) {
    const pet = s.pets?.[id];
    const m = pet ? mountOf(db, pet) : null;
    if (pet && !pet.dead && m?.flying) seats += Math.max(0, Number(m.capacity ?? 0) + Number(db.items?.[pet.equipment?.saddle]?.mountCapacity ?? 0));
  }
  return { seats, riders: pcs.length };
}
import { isDiscovered } from './state.js';
import { goalProgress, goalTarget, isAvailable, isReady } from './quests.js';
import { dayKey } from './time.js';
import { GAME_DAY_MS, gameDate, MONTHS, moonPhase, MOON_PHASES, WEATHER, WEEKDAYS as WEEKDAY_DEFS, weatherAt, weekKey } from './calendar.js';
import { zoneOfLocation, zoneStateOf } from './zoneStates.js';
import { eventActive, setEventHooks } from './events.js';
import { setZoneStateHooks } from './zoneStates.js';
import { mountOf } from './party.js';

/** The weather where the party is now (or in the given zone). */
export function weatherHere(state, db, zoneId = null) {
  const loc = db?.locations?.[state?.location];
  const z = zoneId ?? loc?.zone ?? null;
  if (!zoneId && (loc?.indoors || db?.zones?.[z]?.indoors)) return WEATHER.indoors; // underground, the Endless Dungeon…
  return weatherAt(db?.zones?.[z] ?? z ?? 'world');
}
import { boundValue, describeRepCondition, reputationOf } from './reputation.js';
import { statValue } from './factionStats.js';
import { recordOf } from './records.js';
import { connectionOpen, connectionsOf, setTravelHooks } from './travel.js';
import { driftOverhead, setDriftHooks } from './drift.js';
import { lightOf, lightBand, lightStreak } from './light.js';

/** Today's pick (0 … of-1) for a key: seeded by the day, the key and the character, so the same all day. */
export function dailyPickOf(state, key, of, now = Date.now()) { return pickOf(dayKey(now), state, key, of); }

/** This game week's pick (0 … of-1) for a key, the same all week: Lady Vessaline's weekly soirée theme. */
export function weeklyPickOf(state, key, of, now = Date.now()) { return pickOf(weekKey(now), state, key, of); }

function pickOf(period, state, key, of) {
  const n = Math.max(1, Math.floor(Number(of) || 1));
  let h = 2166136261;
  for (const ch of `${period}:${key}:${state.seed ?? ''}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) % n;
}

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; // old keys: game weekdays Solday … Starsday

/** How many of an item the party carries, unworn gear pieces of it included. */
export const carriedCount = (s, item) => (s.inventory?.[item] ?? 0)
  + Object.keys(s.inventory ?? {}).filter((k) => s.gear?.[k]?.base === item).reduce((n, k) => n + Number(s.inventory[k] ?? 0), 0);
import { creatureTags, locationTags } from './tags.js';

/** The party leader (party.js leaderOf, repeated here to keep this module free of imports from party.js). */
const pcsIn = (s) => { const comps = (s.party?.members ?? []).map((id) => s.companions?.[id]).filter(Boolean); return s.party?.mainAtHome && comps.length ? comps : [s.player, ...comps]; };
const leaderIn = (s) => { const pcs = pcsIn(s); const id = s.party?.leader; const pc = id === 'player' ? s.player : id ? s.companions?.[id] : null; return pc && pcs.includes(pc) && !pc.dead ? pc : pcs.includes(s.player) && !s.player.dead ? s.player : pcs.find((p) => !p.dead) ?? pcs[0]; };

export const conditionTypes = {
  flag:          { check: (s, c) => flagOn(s, c.flag) },
  // The party is at its Home (state.home, else game.json's respawn/start location): { "type": "atHome" }
  atHome: { check: (s, c, env) => Boolean(env?.db) && s.location === (s.home && env.db.locations?.[s.home] ? s.home : env.db.config?.respawnLocation ?? env.db.config?.startLocation) },
  notFlag:       { check: (s, c) => !flagOn(s, c.flag) },

  discovered:    { check: (s, c) => isDiscovered(s, c.kind, c.id), refs: (c) => [[c.kind, c.id]] },
  notDiscovered: { check: (s, c) => !isDiscovered(s, c.kind, c.id), refs: (c) => [[c.kind, c.id]] },

  // Gear pieces ("rusty_sword#3") in the bag count as their base item; worn gear doesn't.
  hasItem:   { check: (s, c) => carriedCount(s, c.item) >= (c.count ?? 1), refs: (c) => [['items', c.item]] },
  // Any item of a type (e.g. any gem): { "type": "hasItemOfType", "itemType": "gem", "count": 1 }
  // or with a tag (e.g. any food): { "type": "hasItemOfType", "tag": "food" } (both: must match both)
  hasItemOfType: { check: (s, c, env) => countOfType(env?.db, s, c.itemType, c.tag) >= (c.count ?? 1) },
  // Once-a-day encounters (encounter "oncePerDay": true)
  notSeenToday: { check: (s, c) => s.seenOn?.[c.encounter] !== dayKey(), refs: (c) => [['encounters', c.encounter]] },
  lacksItem: { check: (s, c) => (s.inventory[c.item] ?? 0) < (c.count ?? 1), refs: (c) => [['items', c.item]] },

  // Visits to a location (counted on arrival): { "type": "visited", "location": "training_ground", "count": 1 }
  visited:    { check: (s, c) => (s.visits?.[c.location] ?? 0) >= (c.count ?? 1), refs: (c) => [['locations', c.location]] },
  atLocation: { check: (s, c) => s.location === c.location, refs: (c) => [['locations', c.location]] }, // the party is there now
  notVisited: { check: (s, c) => !(s.visits?.[c.location] > 0), refs: (c) => [['locations', c.location]] },

  seen:    { check: (s, c) => (s.seen[c.encounter] ?? 0) >= (c.count ?? 1), refs: (c) => [['encounters', c.encounter]] },
  // Ships (ships.js): at sea on the party's own ship; owning a ship (any, or of one hull); a PC held captive from where
  // the party came into the captors' hideout (mishaps.js).
  onVoyage: { check: (s) => Boolean(s.voyage) },
  ownsShip: { check: (s, c) => Object.values(s.ships ?? {}).some((sh) => !sh.sunk && (!c.hull || sh.hull === c.hull)), refs: (c) => (c.hull ? [['ships', c.hull]] : []) },
  // A ship of the party's with this fitting effect ({ "type": "shipHas", "effect": "bell" }): any ship, sunk or not excluded.
  shipHas: { check: (s, c, env) => Object.values(s.ships ?? {}).some((sh) => !sh.sunk && (sh.slots ?? []).some((x) => x && Number(env?.db?.shipUpgrades?.[x.upgrade]?.tiers?.[(x.tier ?? 1) - 1]?.[c.effect] ?? 0) > 0)) },
  // A PC of this race in the party: { "type": "partyRace", "race": "merrow" }
  partyRace: { check: (s, c) => [s.player, ...Object.values(s.companions ?? {})].some((pc) => pc && pc.race === c.race && (pc === s.player ? !s.party?.mainAtHome : (s.party?.members ?? []).includes(pc.id))), refs: (c) => [['races', c.race]] },
  shipCrossings: { check: (s, c) => Number(s.shipCrossings ?? 0) >= Number(c.min ?? 1) },
  notOwnsShip: { check: (s) => !Object.values(s.ships ?? {}).some((sh) => !sh.sunk) },
  captivesHere: { check: (s) => [s.player, ...Object.values(s.companions ?? {})].some((pc) => pc?.captive && pc.captive.near === s.hideoutFrom) },
  notSeen: { check: (s, c) => (s.seen[c.encounter] ?? 0) === 0, refs: (c) => [['encounters', c.encounter]] },
  // { "type": "wayUnknown", "to": "isaborne_west_gate" }: the way from here to there isn't open yet (path discoveries:
  // no need to find a way the party already knows, e.g. into a district it came in by through the gate).
  wayUnknown: { check: (s, c, env) => { const db = env?.db; if (!db) return true; const conn = connectionsOf(db.locations?.[s.location]).find((x) => x.id === c.to); return !conn || !connectionOpen(db, s, s.location, conn); }, refs: (c) => [['locations', c.to]] },
  hasFollower: { check: (s, c) => (s.party?.followers ?? []).includes(c.npc), refs: (c) => [['npcs', c.npc]] }, // an NPC travelling with the party (escorts)

  chance: { check: (s, c) => Math.random() < c.chance },

  // Tags. { "type": "locationTag", "tag": "outdoor" }: the current location (or its zone) has the tag.
  locationTag: { check: (s, c, env) => Boolean(env?.db) && locationTags(env.db, s.location).has(c.tag), refs: (c) => [['tags', c.tag]] },
  // { "type": "creatureTag", "tag": "beast", "target": "other" }: self (default) or other has the tag.
  creatureTag: {
    check: (s, c, env) => Boolean(env?.db) && creatureTags(env.db, s, c.target === 'other' ? env.other : env.self).has(c.tag)
      && (c.target !== 'other' || Boolean(env.other)),
    refs: (c) => [['tags', c.tag]],
  },
  // { "type": "creatureRace", "races": ["skeleton", "risen_corpse"], "target": "other" }: self (default) or other is one
  // of these races (a proc that only fires against the undead…).
  creatureRace: {
    check: (s, c, env) => { const who = c.target === 'other' ? env?.other : env?.self; const race = who?.race ?? env?.db?.[who?.kind]?.[who?.id]?.race;
      return Boolean(race) && [].concat(c.races ?? c.race ?? []).includes(race); },
    refs: (c) => [].concat(c.races ?? c.race ?? []).map((r) => ['races', r]),
  },
  // { "type": "hasBuff", "buff": "scorched", "target": "self" | "other", "min"?: 2 }: in battle, a creature has (at least
  // min stacks of) a buff. Outside battle "self" is the main character.
  hasBuff: {
    check: (s, c, env) => { const who = c.target === 'other' ? env?.other : (env?.self ?? leaderIn(s)); return (who?.buffs ?? []).filter((b) => b.id === c.buff).reduce((n, b) => n + (b.stacks ?? 1), 0) >= (c.min ?? 1); },
    refs: (c) => [['buffs', c.buff]],
  },
  // { "type": "skill", "skill": "fishing", "min": 4 }: someone in the party has the skill at that level or more.
  skill: {
    check: (s, c, env) => Boolean(env?.db) && pcsIn(s).filter(Boolean)
      .some((pc) => skillLevel(env.db, pc, c.skill).total >= (c.min ?? 1)),
    refs: (c) => [['skills', c.skill]],
  },
  // { "type": "equipped", "item": "wayfinding_compass" }: someone in the party has the item equipped.
  equipped: {
    check: (s, c) => pcsIn(s).filter(Boolean).some((pc) => Object.values(pc.equipment ?? {}).some((id) => id && String(id).split('#')[0] === c.item)),
    refs: (c) => [['items', c.item]],
  },
  // { "type": "equippedTag", "tag": "magic" }: the player has equipped an item with the tag.
  equippedTag: {
    check: (s, c, env) => Object.values(leaderIn(s)?.equipment ?? {}).some((id) => (env?.db?.items?.[id]?.tags ?? []).includes(c.tag)),
    refs: (c) => [['tags', c.tag]],
  },

  // Quests. { "type": "quest", "quest": "wolf_cull", "status": "done" }
  // status: "done" (completed at least once, default), "active" (accepted, not turned in), "ready" (active, all goals met)
  // "failed" (last attempt failed) or "none" (never accepted). Wrap in "not" for the opposite.
  // A step of an active quest that isn't finished yet (or, with "done": true, that is):
  // { "type": "questGoal", "quest": "nestor_collect_debt", "goal"?: 1 }  goal = 1-based; without it, any unfinished
  // "progress" goal. Use it on encounters that advance a step, so they stop turning up once that step is done.
  questGoal: {
    check: (s, c, env) => {
      const quest = env?.db?.quests?.[c.quest];
      if (!quest || s.quests?.[c.quest]?.status !== 'active') return false;
      const progress = goalProgress(env.db, s, c.quest);
      const goals = quest.goals ?? [];
      const idx = c.goal != null ? [Number(c.goal) - 1] : goals.map((g, i) => (g.type === 'progress' ? i : -1)).filter((i) => i >= 0);
      const open = idx.some((i) => goals[i] && (progress[i] ?? 0) < goalTarget(goals[i]));
      return c.done ? !open : open;
    },
    refs: (c) => [['quests', c.quest]],
  },
  quest: {
    check: (s, c, env) => {
      const q = s.quests?.[c.quest];
      const status = c.status ?? 'done';
      if (status === 'active') return q?.status === 'active';
      if (status === 'ready') return q?.status === 'active' && Boolean(env?.db) && isReady(env.db, s, c.quest);
      if (status === 'none') return !q;
      if (status === 'available') return Boolean(env?.db) && isAvailable(env.db, s, c.quest); // could be taken now
      if (status === 'failed') return q?.status === 'failed';
      return (q?.times ?? 0) > 0;
    },
    refs: (c) => [['quests', c.quest]],
  },

  // Reputation. { "type": "reputation", "faction": "greenwood_village", "min": "friendly" }  (min and/or max:
  // a number or a rank: arch_nemesis, enemy, hated, disliked, neutral, friendly, honored, close_ally, champion)
  // A faction's tracked stat (factionStats.js): { "type": "factionStat", "faction", "stat": "suspicion", "min"?: 40, "max"?: 20 }
  factionStat: {
    check: (s, c, env) => {
      if (!env?.db) return false;
      const v = statValue(env.db, s, c.faction, c.stat);
      return (c.min == null || v >= Number(c.min)) && (c.max == null || v <= Number(c.max));
    },
    refs: (c) => [['factions', c.faction]],
  },
  reputation: {
    check: (s, c, env) => {
      if (!env?.db) return false;
      const v = reputationOf(env.db, s, c.faction);
      const lo = c.min === undefined ? null : boundValue(c.min, 'min');
      const hi = c.max === undefined ? null : boundValue(c.max, 'max');
      return (lo === null || v >= lo) && (hi === null || v <= hi);
    },
    refs: (c) => [['factions', c.faction]],
  },
  // The party's standing with a faction has changed at all (gained or lost), e.g. they've crossed its members' path.
  reputationChanged: {
    check: (s, c) => s.reputation?.[c.faction] !== undefined,
    refs: (c) => [['factions', c.faction]],
  },

  // Combinators: { "type": "any", "conditions": [...] } / { "type": "not", "conditions": [...] }
  // Endless Dungeon runs (dungeon.js)
  inDungeon:    { check: (s) => Boolean(s.dungeon) },
  dungeonFloor: { check: (s, c) => {
    const f = s.dungeon?.floor;
    if (!f) return false;
    if (c.min != null && f < c.min) return false;
    if (c.max != null && f > c.max) return false;
    if (c.every && f % c.every !== 0) return false;
    if (c.notEvery && f % c.notEvery === 0) return false;
    return true;
  } },
  dungeonStairs: { check: (s, c) => Boolean(s.dungeon) && Boolean(s.dungeon.stairs) === (c.found ?? true) },
  // Records (records.js): { "record": "dungeon_depth", "min"?, "max"? }
  record: { check: (s, c) => { const v = recordOf(s, c.record); return (c.min == null || v >= c.min) && (c.max == null || v <= c.max); } },
  // Once a day: a "markToday" effect with the same key sets it (resets at the start of each game day: every 4 real hours).
  doneToday:    { check: (s, c) => s.today?.[c.key] === dayKey() },
  // This game week's tally from a "weeklyCount" effect: { "type": "weeklyCount", "key": "pk_shards", "min": 3, "max"? }
  weeklyCount: { check: (s, c) => { const t = s.weekly?.[c.key]; const n = t && t.week === weekKey() ? Number(t.n) : 0; return (c.min == null || n >= Number(c.min)) && (c.max == null || n <= Number(c.max)); } },
  notDoneToday: { check: (s, c) => s.today?.[c.key] !== dayKey() },
  // One of several things is "on" each day, the same all day: { "key": "ships", "of": 5, "is": 2 } is true on days
  // when today's pick (0 … of-1) for that key is 2. E.g. which ship is in port, which trader is in town.
  dailyPick: { check: (s, c) => dailyPickOf(s, c.key, c.of) === Number(c.is ?? 0) },
  // The same for the game week: { "type": "weeklyPick", "key": "salon_theme", "of": 12, "is": 3 }.
  weeklyPick: { check: (s, c) => weeklyPickOf(s, c.key, c.of) === Number(c.is ?? 0) },
  // The game day of the week (calendar.js): { "days": ["moonday", "faeday"] } (old keys "mon", "fri"… still work)
  // The real-world calendar date on the player's device: { "type": "realDate", "month": 12, "day": 25 } (day optional).
  // A timer set with the setTimer effect: { "type": "timer", "timer": "nestor_protection" } while it runs; "running": false once it's over (or never set).
  timer: { check: (s, c) => (Number(s.timers?.[c.timer] ?? 0) > Date.now()) === (c.running ?? true) },
  realDate: { check: (s, c) => { const d = new Date(); return d.getMonth() + 1 === Number(c.month) && (c.day == null || d.getDate() === Number(c.day)); } },
  weekday: { check: (s, c) => { const d = gameDate(); return (c.days ?? []).map((x) => String(x).toLowerCase()).some((x) => x === d.weekday || x.slice(0, 3) === d.weekdayKey); } },
  // ---- The game calendar and weather (calendar.js) ----
  // { "type": "weather", "weather": ["thunderstorms", "rainy"], "zone"? }  the current weather where the party is (or in a zone)
  weather: { check: (s, c, env) => (c.weather ?? []).includes(weatherHere(s, env?.db, c.zone).id) },
  // { "type": "season", "seasons": ["winter"] }   winter / spring / summer / autumn (the Dark Days count as winter)
  season: { check: (s, c) => (c.seasons ?? []).includes(gameDate().season) },
  // { "type": "month", "months": ["hearthmoon", "dark_days"] }
  month: { check: (s, c) => (c.months ?? []).includes(gameDate().monthId) },
  // { "type": "hour", "min": 21, "max": 4 }   game hour 0–23 (min > max wraps past midnight)
  hour: { check: (s, c) => { const h = gameDate().hour; const lo = Number(c.min ?? 0); const hi = Number(c.max ?? 23); return lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi; } },
  // { "type": "timeOfDay", "times": ["night", "dawn"] }   night (21–4), dawn (5–6), morning (7–11), afternoon (12–16), evening (17–20)
  timeOfDay: { check: (s, c) => (c.times ?? []).includes(gameDate().timeOfDay) },
  // { "type": "moon", "phases": ["full", "waxing_gibbous"] }  the moon's phase (calendar.js: new, waxing_crescent,
  // first_quarter, waxing_gibbous, full, waning_gibbous, last_quarter, waning_crescent)
  moon: { check: (s, c) => (c.phases ?? []).includes(moonPhase().id) },
  // { "type": "darkDays" }  one of the five Dark Days at the end of the year
  darkDays: { check: () => gameDate().dark },
  // Zone states (zoneStates.js): { "type": "zoneState", "states": ["gilded_throne"], "zone"? } (the party's zone if none given)
  // World events (events.js): { "type": "event", "event": "wolf_winter" } is on (and visible to the party). "seasonalEvent" is the old name.
  event: { check: (s, c, env) => Boolean(env?.db) && eventActive(env.db, s, c.event), refs: (c) => [['events', c.event]] },
  seasonalEvent: { check: (s, c, env) => Boolean(env?.db) && eventActive(env.db, s, c.event), refs: (c) => [['events', c.event]] },
  zoneState: { check: (s, c, env) => { const db = env?.db; if (!db) return false; const z = c.zone ?? zoneOfLocation(db, s.location); return (c.states ?? []).includes(zoneStateOf(db, s, z)); }, refs: (c) => (c.zone ? [['zones', c.zone]] : []) },
  // { "type": "zoneStateDays", "zone": "hellscar", "min"?: 50, "max"? }  game days since the zone's current state began
  zoneStateDays: { check: (s, c, env) => { const db = env?.db; if (!db) return false; const z = c.zone ?? zoneOfLocation(db, s.location); const rec = s.zoneStates?.[z]; if (!rec) return false; const now = Date.now(); const since = rec.next && rec.at != null && rec.at <= now ? rec.at : rec.since ?? now; const d = (now - since) / GAME_DAY_MS; return d >= (c.min ?? 0) && (c.max == null || d < c.max); }, refs: (c) => (c.zone ? [['zones', c.zone]] : []) },
  // { "type": "sceneMark", "key": "lockOpened", "not"?: true }: something already happened in the current encounter (a
  // lock picked: skills.js). "not": true while it hasn't, e.g. to hide "Break the lock" once it's been picked.
  sceneMark: { check: (s, c) => { const ok = Boolean(s.scene?.marks?.[c.key ?? 'lockOpened']); return c.not ? !ok : ok; } },
  any: { check: (s, c, env) => (c.conditions ?? []).some((x) => checkCondition(s, x, env)) },
  // All of a group (useful inside "any"): { "type": "all", "conditions": [...] }
  all: { check: (s, c, env) => checkAll(s, c.conditions, env) },
  not: { check: (s, c, env) => !checkAll(s, c.conditions, env) },
  // Achievements and talents (achievements.js, talents.js): { "type": "achievement", "achievement": "wolf_bane" },
  // { "type": "talent", "talent": "pack_hunters", "active": true } (active: only while it's switched on)
  // In battle: how many enemies have the creature (env.self, e.g. a proc's owner) as their melee target.
  // { "type": "meleeAttackers", "max": 1 } = not flanked (a duel); "min": 2 = surrounded.
  meleeAttackers: { check: (s, c, env) => { const me = env?.self; const b = s.battle; if (!me || !b) return false; const n = b.combatants.filter((x) => x.meleeTarget === me.uid && x.side !== me.side && x.hp > 0 && !x.fled).length; return (c.min == null || n >= c.min) && (c.max == null || n <= c.max); } },
  // The party owns at least "min" pets (default 1): { "type": "hasPet" }
  // { "type": "partyLevel", "min": 8, "max"? }  the living PCs' average level (at least 1)
  partyLevel: { check: (s, c) => { const v = averagePartyLevel({ state: s }); return (c.min == null || v >= Number(c.min)) && (c.max == null || v <= Number(c.max)); } },
  hasPet: { check: (s, c) => Object.keys(s.pets ?? {}).length >= Number(c.min ?? 1) },
  // { "type": "riding" }: someone in the party has a living mount with them (a pet that can carry a rider).
  riding: { check: (s, c, env) => {
    const db = env?.db; if (!db) return false;
    const inParty = new Set(s.party?.members ?? []);
    const pcs = [...(s.party?.mainAtHome ? [] : [s.player]), ...Object.values(s.companions ?? {}).filter((x) => x && inParty.has(x.id))];
    return pcs.some((pc) => [pc?.petId, ...(pc?.extraPets ?? [])].filter(Boolean).some((id) => { const pet = s.pets?.[id]; return pet && !pet.dead && mountOf(db, pet); }));
  } },
  // Flying mounts (a pet whose "mount" has "flying": true). { "type": "flying" } = someone in the party rides one;
  // { "type": "flying", "all": true } = the flying mounts carry the whole party (their seats, saddles included).
  // Floating isles (drift.js): { "type": "overhead", "isle": "st_rookery_isle", "over"?: "st_thunder_downs" }: the isle
  // is over that place now (without "over": over anywhere it can be boarded). "not": true for the opposite.
  overhead: {
    check: (s, c, env) => { const ok = driftOverhead(env?.db, s, c.isle, c.over ?? null); return c.not ? !ok : ok; },
    refs: (c) => [['locations', c.isle], ...(c.over ? [['locations', c.over]] : [])],
  },
  flying: { check: (s, c, env) => { const f = flyingSeats(env?.db, s); return c.all ? f.seats > 0 && f.seats >= f.riders : f.seats > 0; } },
  // The party's Light in a dark zone (light.js): { "type": "light", "min"?, "max"? }; { "type": "lightBand", "bands": ["dark", "dim", "bright"] }
  light: { check: (s, c, env) => { const v = lightOf(env?.db, s); return (c.min == null || v >= Number(c.min)) && (c.max == null || v <= Number(c.max)); } },
  lightBand: { check: (s, c, env) => (c.bands ?? []).includes(lightBand(env?.db, s).id) },
  // { "type": "lightStreak", "streak": "bright" | "dark", "min": 3, "here"?: true }: Explores in a row at Light 9+ / 0 (light.js)
  lightStreak: { check: (s, c) => lightStreak(s, c.streak ?? 'dark', Boolean(c.here)) >= Number(c.min ?? 1) },
  achievement: { check: (s, c) => Boolean(s.achievements?.[c.achievement]), refs: (c) => [['achievements', c.achievement]] },
  talent: { check: (s, c) => (c.active ? [...(s.talents?.placed ?? []).map((p) => p.id), ...(s.talents?.active ?? [])].includes(c.talent) : Boolean(s.talents?.unlocked?.[c.talent])), refs: (c) => [['talents', c.talent]] },
};

/**
 * A short requirement text for conditions players can act on ("Friendly or better with Greenwood Village",
 * "Complete Wolf Cull"), or null for ones better left hidden (flags, chance…).
 */
export function describeCondition(db, c) {
  if (c?.type === 'reputation') return describeRepCondition(db, c);
  if (c?.type === 'factionStat') {
    const name = (db.factions?.[c.faction]?.stats ?? []).find((s) => s.id === c.stat)?.name ?? c.stat;
    const f = db.factions?.[c.faction]?.name ?? c.faction;
    return `${name} with ${f}${c.min != null ? ` at least ${c.min}` : ''}${c.max != null ? `${c.min != null ? ' and' : ''} at most ${c.max}` : ''}`;
  }
  if (c?.type === 'quest' && (c.status ?? 'done') === 'done') return `Complete "${db.quests?.[c.quest]?.name ?? c.quest}"`;
  if (c?.type === 'reputationChanged') return `Once the party has gained or lost standing with the ${db?.factions?.[c.faction]?.name ?? c.faction}`;
  if (c?.type === 'realDate') return `Only on ${c.day != null ? `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(c.month) - 1] ?? c.month} ${c.day}` : `in ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(c.month) - 1] ?? c.month}`} (real-world date)`;
  if (c?.type === 'weekday') return `Only on ${(c.days ?? []).map((d) => { const w = WEEKDAY_DEFS.find((x) => x.id === String(d).toLowerCase() || x.key === String(d).slice(0, 3).toLowerCase()); return w ? `${w.name}s` : d; }).join(' and ')}`;
  if (c?.type === 'weather') return `Only in ${(c.weather ?? []).map((w) => WEATHER[w]?.name?.toLowerCase() ?? w).join(' or ')} weather`;
  if (c?.type === 'season') return `Only in ${(c.seasons ?? []).join(' or ')}`;
  if (c?.type === 'month') return `Only in ${(c.months ?? []).map((m) => (m === 'dark_days' ? 'the Dark Days' : MONTHS.find((x) => x.id === m)?.name ?? m)).join(' or ')}`;
  if (c?.type === 'timeOfDay') return `Only at ${(c.times ?? []).join(' or ')}`;
  if (c?.type === 'darkDays') return 'Only on the Dark Days';
  if (c?.type === 'moon') return `Only at the ${(c.phases ?? []).map((m) => MOON_PHASES.find((x) => x.id === m)?.name ?? m).join(' or ')}`;
  if (c?.type === 'achievement') return `Earn the achievement "${db.achievements?.[c.achievement]?.name ?? c.achievement}"`;
  if (c?.type === 'talent') return `${c.active ? 'Have the talent' : 'Unlock the talent'} "${db.talents?.[c.talent]?.name ?? c.talent}"${c.active ? ' active' : ''}`;
  if (c?.type === 'notDoneToday') return 'Once a day (come back tomorrow)';
  if (c?.type === 'weeklyCount' && c.min != null) return `${c.min} this week`;
  if (c?.type === 'hasItem') return `Have ${db.items?.[c.item]?.name ?? c.item}${(c.count ?? 1) > 1 ? ` ×${c.count}` : ''}`;
  return null;
}

/** Requirement texts for the conditions that fail right now. */
export function unmetRequirements(state, conditions = [], env = {}) {
  return (conditions ?? []).filter((c) => !checkCondition(state, c, env)).map((c) => describeCondition(env.db, c) ?? 'Requirements not met');
}

/** Is a flag set? A flag set with "days" (setFlag) is unset once its time is up. */
export function flagOn(state, flag) {
  if (!state.flags?.[flag]) return false;
  const until = state.flagExpiry?.[flag];
  return !(until != null && until <= Date.now());
}

/** Forget flags whose time is up (commit calls this). */
export function expireFlags(state) {
  for (const [f, until] of Object.entries(state.flagExpiry ?? {})) if (until <= Date.now()) { delete state.flags?.[f]; delete state.flagExpiry[f]; }
}

export function checkCondition(state, condition, env = {}) {
  const def = conditionTypes[condition?.type];
  if (!def) {
    console.warn(`Unknown condition type "${condition?.type}"`);
    return false;
  }
  return def.check(state, condition, env);
}

export function checkAll(state, conditions = [], env = {}) {
  return (conditions ?? []).every((c) => checkCondition(state, c, env));
}

/** Does an item match a type and/or tag filter (either may be left out)? */
export const itemMatches = (item, itemType, tag) => !!item && (!itemType || item.type === itemType) && (!tag || (item.tags ?? []).includes(tag)) && !!(itemType || tag);

/** How many items of a type ("gem", "consumable"…) and/or with a tag ("food") the party has (stacks, not gear pieces). */
export function countOfType(db, state, itemType, tag) {
  if (!db) return 0;
  return Object.entries(state.inventory ?? {}).reduce((n, [k, c]) => (itemMatches(db.items?.[k], itemType, tag) ? n + Number(c ?? 0) : n), 0);
}

setEventHooks({ conditions: (state, conditions, env) => checkAll(state, conditions, env) });
setZoneStateHooks({ conditions: (state, conditions, env) => checkAll(state, conditions, env) });
setTravelHooks({ conditions: (state, conditions, env) => checkAll(state, conditions, env) });
setDriftHooks({ conditions: (state, conditions, env) => checkAll(state, conditions, env) });
