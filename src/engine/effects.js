// Effects are things that happen: show text, set a flag, give an item, discover
// something, move the player. In content they look like:
//   "effects": [ { "type": "giveItem", "item": "herb", "count": 2 } ]
//
// To add a new effect type, add an entry here (and to schemas/common.schema.json).
// `refs` lists the content it points at, so the validator can catch typos.

import { addFeatPoint } from './feats.js';
import { mountTrophy } from './trophies.js';
import { connectionOpen, connectionsOf } from './travel.js';
import { skyChart } from './drift.js';
import { changeLight } from './light.js';
import { GAME_DAY_MS, weekKey } from './calendar.js';
import { trimCharges } from './itemUse.js';
import { addBuff, removeBuff, resistChance } from './buffs.js';
import { playerSheet } from './gear.js';
import { derive, formatXp } from './combat/rules.js';
import { random } from './rng.js';
import { MAX_SPELL_COPIES } from './combat/deck.js';
import { gainXp, shareXp, storyXp } from './combat/experience.js';
import { changeReputation, reputationOf } from './reputation.js';
import { changeFactionStat, statDef } from './factionStats.js';
import { luckOf, noteLuck, partyLuck, rollLucky } from './luck.js';
import { learnSkill, masterworkOf, summonCompanion } from './skills.js';
import { isDiscovered, markDiscovered } from './state.js';
import { gainCompanion, companionLeaves, gainPet, homeLocation, leaderOf, partyMembers, partyPcs, partyPeople, recruitStranger, reviveEffect } from './party.js';
import { eatMeal } from './foods.js';
import { noteDroppedGear } from './gearModifiers.js';
import { noteGot } from './ripening.js';
import { acceptQuest, advanceQuest, endEscort, failQuest } from './quests.js';
import { checkAll, itemMatches } from './conditions.js';
import { accrueTime, dayKey, spendTu } from './time.js';
import { setZoneState as setZoneStateNow, routeClosed, setZoneStateHooks } from './zoneStates.js';
import { endEvent, eventNotices, neighborZones, setEventHooks, startEvent } from './events.js';
import { zoneOfLocation } from './zoneStates.js';
import { record } from './records.js';
import { addTalentSlots, growTalentGrid, unlockTalent } from './talents.js';
import { descend, endRun, foundStairs, setCheckpoint, startRun, DUNGEON_EXIT } from './dungeon.js';
import { MAX_WAYPOINTS, recallTarget, waypointBlocker } from './recall.js';
import { homecoming } from './combat/homecoming.js';
import { changeRoadSafety, roadReport } from './caravans.js';
import { isEnvironmental, survivalOf } from './partySkills.js';
import { costBlocker, firstAid as runFirstAid, pay, skillLevel, trackQuarry as runTrackQuarry } from './skills.js';
import { lockOdds } from './partySkills.js';
import * as shipsMod from './ships.js';
import { freeCaptives } from './mishaps.js';
import { giveBreath } from './breath.js';

// Effects on "you" outside battle work on ctx.pc when it's set (the character using an item or skill), else on the
// main character.
const me = (ctx) => ctx.pc ?? leaderOf(ctx.state); // story effects on "the hero" land on the party leader
const you = (ctx, youText, theyText) => theyText.replace('{name}', me(ctx).name); // everyone is named (third person)

export const effectTypes = {
  // Ship combat (ships.js): one round of the running "shipBattle" encounter ({ "type": "shipAction", "action": "broadside" |
  // "board" | "evade" | "repair" | "auto" }). Until it's decided the encounter comes round again.
  shipAction: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const b = state.shipBattle;
      if (!b) return;
      const enc = db.encounters?.[b.enc];
      const out = shipsMod.shipRound(ctx, e.action);
      if (!out) { state.queuedEncounter = b.enc; return; }
      delete state.shipBattle;
      const ship = shipsMod.shipById(state, b.ship);
      if (out === 'board') {
        if (enc?.enemy?.board && db.encounters?.[enc.enemy.board]) state.queuedEncounter = enc.enemy.board;
      } else if (out === 'sunk') {
        ctx.log(`🌊 ${b.enemy.name} heels over and goes down.`, 'reward');
        applyEffects(ctx, enc?.enemy?.sinkEffects);
      } else if (out === 'lost' && ship) {
        const port = shipsMod.nearestPort(db, state);
        shipsMod.sinkShip(ctx, ship, port);
        ctx.log(`{Party} clings to wreckage until the tide carries everyone ashore near ${shipsMod.portName(db, port)}.`, 'hurt');
        delete state.voyage;
        const where = db.locations?.[port]?.port?.sanctuary ?? port;
        if (db.locations?.[where]) ctx.enterLocation(where);
      }
    },
  },
  // The party's ship at sea takes damage, or gets some back ({ "amount": [10, 20] } / { "amount": 15 }). Never sinks her.
  shipDamage: {
    apply(ctx, e) {
      const ship = shipsMod.shipById(ctx.state, ctx.state.voyage?.ship); if (!ship) return;
      const a = Array.isArray(e.amount) ? e.amount : [e.amount, e.amount];
      const n = Math.round(Number(a[0]) + Math.random() * (Number(a[1]) - Number(a[0])));
      ship.durability = Math.max(1, ship.durability - n);
      ctx.log(`🪵 ${ship.name} takes ${n} damage (hull ${ship.durability}/${shipsMod.shipStats(ctx.db, ship).maxDurability}).`, 'hurt');
    },
  },
  shipRepair: {
    apply(ctx, e) {
      const ship = shipsMod.shipById(ctx.state, ctx.state.voyage?.ship); if (!ship) return;
      const max = shipsMod.shipStats(ctx.db, ship).maxDurability;
      const n = Math.min(max - ship.durability, Number(e.amount ?? 10));
      if (n <= 0) return;
      ship.durability += n;
      ctx.log(`🔧 ${ship.name} is patched up: +${n} hull (${ship.durability}/${max}).`, 'system');
    },
  },
  // Water-breathing (breath.js): { "type": "breath", "amount": 10, "party"?: true, "refill"?: true } (on the user, or everyone)
  breath: { apply: (ctx, e) => giveBreath(ctx, { amount: Number(e.amount ?? 10), party: Boolean(e.party), refill: Boolean(e.refill), who: ctx.pc ?? me(ctx) }) },
  // Rescue won (mishaps.js): the captives held from where the party came in go free and join it.
  freeCaptives: { apply: (ctx) => { freeCaptives(ctx); } },
  // A ship as a reward: { "type": "giveShip", "hull": "tw_sloop", "name": "Gull", "port": "tw_harbour" }
  giveShip: {
    apply(ctx, e) {
      const { db, state } = ctx;
      if (!db.ships?.[e.hull]) return;
      shipsMod.grantShip(ctx, e.hull, e.name, e.port ?? state.location);
    },
    refs: (e) => [['ships', e.hull], ...(e.port ? [['locations', e.port]] : [])],
  },
  // A feat point for one region of the starfield (feats.js; Star-Charts): { "type": "featPoint", "region": "arcana" }
  featPoint: { apply: (ctx, e) => addFeatPoint(ctx, me(ctx), e.region) },
  // The Trophy Wall (trophies.js): { "type": "mountTrophy", "item": "bloodmane_skull" }
  mountTrophy: {
    apply: (ctx, e) => mountTrophy(ctx, e.item),
    refs: (e) => [['items', e.item]],
  },
  text: {
    apply: (ctx, e) => ctx.log(e.text, e.style ?? 'narration'),
  },
  // { "type": "setFlag", "flag": "x", "value"?: …, "days"?: 60 }: with "days", the flag clears itself after that many
  // game days (state.flagExpiry; flagOn in conditions.js treats it as unset from then).
  setFlag: {
    apply: (ctx, e) => {
      ctx.state.flags[e.flag] = e.value ?? true;
      if (e.days != null) (ctx.state.flagExpiry ??= {})[e.flag] = Date.now() + Number(e.days) * GAME_DAY_MS;
      else if (ctx.state.flagExpiry) delete ctx.state.flagExpiry[e.flag];
    },
  },
  clearFlag: {
    apply: (ctx, e) => { delete ctx.state.flags[e.flag]; if (ctx.state.flagExpiry) delete ctx.state.flagExpiry[e.flag]; },
  },
  // Change a zone's state (zoneStates.js): { "zone": "isaborne", "state": "restoration", "then"?: "fragile_peace", "days"?: 3 }
  setZoneState: {
    apply: (ctx, e) => setZoneStateNow(ctx, e.zone, e.state, { then: e.then ?? null, days: e.days ?? 0 }),
    refs: (e) => [['zones', e.zone]],
  },
  // End a seasonal event early this season (zoneStates.js): { "zone": "greenwood", "event": "wolf_winter" }
  endSeasonalEvent: { apply: (ctx, e) => endEvent(ctx, e.event), refs: (e) => [['events', e.event]] }, // (old name)
  // World events (events.js): { "type": "startEvent" / "endEvent", "event": "falling_star" }
  // { "type": "startEvent", "event", "days"? }: "days" overrides the event's own length (e.g. a longer flood after a lost
  // battle). On an event already running, "days" only sets when it ends (from now); without it, nothing happens.
  startEvent: {
    apply: (ctx, e) => {
      const r = ctx.state.events?.[e.event];
      const running = r && r.endedAt == null && !(r.end != null && r.end <= Date.now());
      const end = e.days != null ? Date.now() + Number(e.days) * GAME_DAY_MS : undefined;
      if (!running) startEvent(ctx, e.event, end !== undefined ? { end } : {});
      else if (end !== undefined) r.end = end;
    },
    refs: (e) => [['events', e.event]],
  },
  endEvent: { apply: (ctx, e) => endEvent(ctx, e.event), refs: (e) => [['events', e.event]] },
  // Start a storyline over (a city restored to peace…): forget its flags, faction stats, quests, records and items.
  // { "flags": [...], "flagPrefixes": ["secret_"], "factionStats": ["gilded_chamber", "necromancer.dread"],
  //   "quests": [...], "questPrefixes": ["throne_"], "records": [...], "items": [...],
  //   "paths": [{ "from", "to" }] (close routes opened by "openPath"), "seen": [encounter ids] (forget discovery
  //   encounters, so their routes close again), "visits": [location ids] (forget sub-locations the party has been in) }
  resetStoryline: {
    apply(ctx, e) {
      const s = ctx.state;
      for (const f of e.flags ?? []) delete s.flags[f];
      for (const p of e.flagPrefixes ?? []) for (const f of Object.keys(s.flags)) if (f.startsWith(p)) delete s.flags[f];
      for (const x of e.factionStats ?? []) { const [f, st] = String(x).split('.'); if (!s.factionStats?.[f]) continue; if (st) delete s.factionStats[f][st]; else delete s.factionStats[f]; }
      for (const q of e.quests ?? []) delete s.quests?.[q];
      for (const p of e.questPrefixes ?? []) for (const q of Object.keys(s.quests ?? {})) if (q.startsWith(p)) delete s.quests[q];
      for (const r of e.records ?? []) delete s.records?.[r];
      for (const i of e.items ?? []) delete s.inventory?.[i];
      for (const p of e.paths ?? []) { const list = s.openedPaths?.[p?.from]; if (list) s.openedPaths[p.from] = list.filter((x) => x !== p.to); }
      for (const id of e.seen ?? []) if (s.seen) delete s.seen[id];
      for (const id of e.visits ?? []) if (s.visits) delete s.visits[id];
    },
  },
  discover: {
    apply: (ctx, e) => discover(ctx, e.kind, e.id),
    refs: (e) => [[e.kind, e.id]],
  },
  // "count" can be a number or a range, [2, 4] (rolled each time).
  giveItem: {
    apply(ctx, e) {
      const count = Array.isArray(e.count) ? Number(e.count[0]) + Math.floor(random() * (Number(e.count[1]) - Number(e.count[0]) + 1)) : Number(e.count ?? 1);
      if (!(count > 0)) return;
      const inv = ctx.state.inventory;
      inv[e.item] = (inv[e.item] ?? 0) + count;
      noteGot(ctx.db, ctx.state, e.item, count); // items that ripen start their clock (ripening.js)
      discover(ctx, 'items', e.item, { quiet: true });
      ctx.log(`{Party} receives ${label(ctx.db.items[e.item], e.item)}${count > 1 ? ` ×${count}` : ''}.`, 'reward', { kind: 'items', id: e.item, count });
    },
    refs: (e) => [['items', e.item]],
  },
  takeItem: {
    apply(ctx, e) {
      const inv = ctx.state.inventory;
      let need = e.count ?? 1;
      const plain = Math.min(need, inv[e.item] ?? 0);
      const left = (inv[e.item] ?? 0) - plain;
      if (left > 0) inv[e.item] = left;
      else delete inv[e.item];
      need -= plain;
      // Then unworn gear pieces of that item ("sunheart#4"): the piece goes (any gems in it come back to the bag).
      for (const k of Object.keys(inv)) {
        if (need <= 0) break;
        const piece = ctx.state.gear?.[k];
        if (piece?.base !== e.item) continue;
        for (const so of piece.sockets ?? []) if (so.gem) inv[so.gem] = (inv[so.gem] ?? 0) + 1;
        delete inv[k]; delete ctx.state.gear[k]; delete ctx.db.items[k];
        need -= 1;
      }
      trimCharges(ctx.state, e.item); // forget charges of copies that are gone
      // Say what left the pack (encounters that hand things over: "Give her 3 herbs"), unless "quiet".
      const taken = (e.count ?? 1) - need;
      if (taken > 0 && !e.quiet) ctx.log(`{Party} hands over ${label(ctx.db.items[e.item], e.item)}${taken > 1 ? ` ×${taken}` : ''}.`, 'system', { kind: 'items', id: e.item, count: taken });
    },
    refs: (e) => [['items', e.item]],
  },
  // Roll on a loot table: { "type": "rollLoot", "table": "forest_finds", "rolls": 1, "extraRollChance": 0.2, "chance": 1 }
  rollLoot: {
    apply: (ctx, e) => {
      const drops = rollLucky(ctx.db, e, partyLuck(ctx.db, ctx.state), ctx.state); // the party's best Luck
      noteLuck(ctx, drops.lucky);
      giveDrops(ctx, drops);
    },
    refs: (e) => (e.table ? [['lootTables', e.table]] : []),
  },
  // Give the player an extra gear slot: { "type": "addGearSlot", "slot": "ring", "name": "Ring (blessing)" }
  addGearSlot: {
    apply(ctx, e) {
      const p = me(ctx);
      const extra = (p.extraSlots ??= []);
      const id = e.id ?? `${e.slot}_extra${extra.length + 1}`;
      if (extra.some((s) => s.id === id)) return;
      extra.push({ id, type: e.slot, ...(e.name ? { name: e.name } : {}) });
      ctx.log(`${you(ctx, 'You', '{name}')} gained a new gear slot: ${e.name ?? e.slot}.`, 'reward');
    },
  },
  // Buffs on the player (outside battle): { "type": "addBuff", "buff": "blessed", "stacks": 1 }
  // { "type": "addBuff", "buff": "well_fed", "party": true }: "party" gives it to every living character in the party.
  addBuff: {
    apply(ctx, e) {
      if (e.party && !ctx.forOnePc) {
        for (const pc of partyPeople(ctx.state).filter((p) => !p.dead)) effectTypes.addBuff.apply({ ...ctx, pc, forOnePc: true }, e);
        return;
      }
      const def = ctx.db.buffs?.[e.buff];
      // Survival (partySkills.js): +2% per level to shrug off an environmental debuff (heat, cold, spores…).
      if (isEnvironmental(def) && def.kind === 'debuff' && !me(ctx)?.isPet && random() < survivalOf(ctx.db, me(ctx)).avoid) {
        ctx.log(`🏕️ ${you(ctx, 'You know', '{name} knows')} how to weather it: ${def?.name ?? e.buff} has no hold.`, 'resist', { kind: 'buffs', id: e.buff });
        return;
      }
      if (random() < resistChance(def, derive(playerSheet(ctx.db, me(ctx))))) {
        ctx.log(`${you(ctx, 'You resist', '{name} resists')} ${def?.name ?? e.buff}!`, 'resist', { kind: 'buffs', id: e.buff });
        return;
      }
      const r = addBuff(ctx.db, (me(ctx).buffs ??= []), e.buff, Math.max(1, Number(e.stacks ?? 1)), { durationScale: e.durationScale ?? 1 });
      if (!r.stacks) return;
      ctx.log(`${you(ctx, 'You are', '{name} is')} affected by ${def?.name ?? e.buff}${r.stacks > 1 ? ` (×${r.stacks})` : ''}.`, 'buff', { kind: 'buffs', id: e.buff });
    },
    refs: (e) => [['buffs', e.buff]],
  },
  // { "type": "removeBuff", "buff": "poisoned" } (all stacks) or with "stacks": 1
  // { "type": "removeBuff", "buff": "bleeding", "party": true } clears it from every living party member.
  removeBuff: {
    apply(ctx, e) {
      if (e.party) {
        const cleared = partyMembers(ctx.state).filter((m) => !m.dead && removeBuff(m.buffs ?? [], e.buff, e.stacks ?? null));
        if (cleared.length) ctx.log(`${cleared.map((m) => m.name).join(', ')} ${cleared.length > 1 ? 'are' : 'is'} no longer affected by ${ctx.db.buffs?.[e.buff]?.name ?? e.buff}.`, 'buff');
        return;
      }
      if (removeBuff(me(ctx).buffs ?? [], e.buff, e.stacks ?? null)) {
        ctx.log(`${you(ctx, 'You are', '{name} is')} no longer affected by ${ctx.db.buffs?.[e.buff]?.name ?? e.buff}.`, 'buff');
      }
    },
    refs: (e) => [['buffs', e.buff]],
  },
  // Learn a spell from a scroll: { "type": "learnSpell", "action": "flame_dart", "scroll": "scroll_flame_dart" }. The character
  // using it gains a copy of the card for good (up to MAX_SPELL_COPIES); a saved deck gets the new copy too. Pets can't
  // learn spells, and a character who already knows it as often as they can keeps the scroll ("scroll" is given back).
  learnSpell: {
    apply(ctx, e) {
      const pc = me(ctx); const def = ctx.db.actions?.[e.action];
      if (!pc || !def) return;
      const refund = (why) => { ctx.log(why, 'system'); if (e.scroll) ctx.state.inventory[e.scroll] = (ctx.state.inventory[e.scroll] ?? 0) + 1; };
      if (pc.isPet) return refund(`${pc.name} can't learn spells from a scroll.`);
      const have = Number(pc.spells?.[e.action] ?? 0);
      if (have >= MAX_SPELL_COPIES) return refund(`${pc.name} already knows ${def.name} by heart. The scroll is kept.`);
      (pc.spells ??= {})[e.action] = have + 1;
      if (pc.deck) pc.deck[e.action] = (pc.deck[e.action] ?? 0) + 1;
      ctx.log(`📜 ${pc.name} studies the scroll as it crumbles to dust, and learns ${def.icon ?? ''} ${def.name}${have ? ' (a second copy)' : ''}.`, 'reward');
    },
    refs: (e) => [['actions', e.action], ...(e.scroll ? [['items', e.scroll]] : [])],
  },
  // XP: { "type": "giveXp", "scale": 1 } gives the party's average level (at least 1) × the baseline × scale: the
  // baseline is 1 for an encounter, challenge, room object or NPC and 4 for a quest's rewards (rules.js). Scale is the
  // difficulty: 0.5 simple, 1 normal, 2–3 very hard (quests up to 5). { "amount": 10 } is a fixed amount (old content).
  // When one character is acting (drinking a potion, using a skill, attempting a challenge step) it's theirs; otherwise
  // (encounter choices, quest rewards, a challenge's outcome) the party shares it equally, like battle XP: every living
  // PC and pet gets an even share (the Dead get none).
  giveXp: {
    apply: (ctx, e) => shareXp(ctx, storyXp(ctx, e)),
  },
  // Gain or lose standing with a faction: { "type": "reputation", "faction": "greenwood_village", "amount": 250 }
  reputation: {
    apply: (ctx, e) => changeReputation(ctx, e.faction, e.amount),
    refs: (e) => [['factions', e.faction]],
  },
  // Learn a skill, or raise it a level: { "type": "learnSkill", "skill": "alchemy", "levels": 1 } (skill potions)
  // Talents (talents.js): { "type": "unlockTalent", "talent": "pack_hunters" }; { "type": "talentSlot", "amount": 1 }
  unlockTalent: {
    apply: (ctx, e) => { unlockTalent(ctx, e.talent); },
    refs: (e) => [['talents', e.talent]],
  },
  talentSlot: { // older content: more talent points (as talentGrid)
    apply: (ctx, e) => addTalentSlots(ctx, e.amount ?? 1),
  },
  // More talent points: { "type": "talentGrid", "rows": 1 } (or "columns": 1; the old grid's names): +2 points each (talents.js).
  talentGrid: {
    apply: (ctx, e) => growTalentGrid(ctx, { rows: e.rows ?? 0, columns: e.columns ?? 0 }),
  },
  learnSkill: {
    apply: (ctx, e) => learnSkill(ctx, me(ctx), e.skill, e.levels ?? 1),
    refs: (e) => [['skills', e.skill]],
  },
  // Call a monster from this location to fight for the party for a few battles (Call Companion):
  // { "type": "summonCompanion", "battles": 3 }. Its level is the skill's level.
  summonCompanion: {
    apply: (ctx, e) => summonCompanion(ctx, e),
  },
  // A meal that isn't an item (see foods.js): { "type": "eatFood", "food": "village_feast", "name": "Village Feast", "icon": "🍲",
  //   "description"?, "flavors"?: ["meat", "bread"], "party": true }
  eatFood: {
    apply: (ctx, e) => {
      const eaters = e.party ? partyPeople(ctx.state).filter((p) => !p.dead) : [me(ctx)];
      for (const pc of eaters) eatMeal(ctx, e.food, pc, e, (fx) => applyEffects({ ...ctx, pc, forOnePc: true }, fx));
    },
  },
  // A new pet for the party: { "type": "gainPet", "pet": "pony", "name": "Biscuit" } (see party.js)
  gainPet: {
    apply: (ctx, e) => { gainPet(ctx, e.pet, e.name ?? null); },
    refs: (e) => [['pets', e.pet]],
  },
  // A companion joins the party for good: { "type": "gainCompanion", "companion": "bram" }
  gainCompanion: {
    apply: (ctx, e) => gainCompanion(ctx, e.companion),
    refs: (e) => [['companions', e.companion]],
  },
  // A companion leaves the party for good (taking their own bound gear): { "type": "loseCompanion", "companion": "espin", "text"? }
  loseCompanion: {
    apply: (ctx, e) => companionLeaves(ctx, e.companion, e.text ?? null),
    refs: (e) => [['companions', e.companion]],
  },
  // Bring a Dead party member back: { "type": "revive", "hp": 0.25 } (share of max HP; outside battle)
  revive: {
    apply: (ctx, e) => reviveEffect(ctx, e),
  },
  // Damage outside battle (a fall, a trap): { "type": "hurt", "amount": [3, 6], "damageType": "bludgeoning", "text"? }.
  // Hits the character the effect is for; it can't take them below 1 HP.
  hurt: {
    apply(ctx, e) {
      const pc = me(ctx);
      if (!pc || pc.dead) return;
      const [lo, hi] = Array.isArray(e.amount) ? e.amount : [e.amount ?? 1, e.amount ?? 1];
      const n = Math.min(Math.max(0, (pc.hp ?? 0) - 1), Math.floor(Number(lo) + Math.random() * (Number(hi) - Number(lo) + 1)));
      pc.hp = (pc.hp ?? 0) - n;
      const who = `${pc.name} takes`;
      ctx.log(`${who} ${n} ${e.damageType ? `${e.damageType} ` : ''}damage.`, 'hurt');
    },
  },
  // The stranger met in this encounter ("stranger": true on it) joins as a new PC: { "type": "recruitStranger", "level": 0 }
  recruitStranger: {
    apply: (ctx, e) => recruitStranger(ctx, e),
  },
  // Open a route for good (a map, a key, directions): { "type": "openPath", "from": "forest", "to": "thornfang_cave" }.
  // The "from" location must have a connection to "to"; this makes it travelable without its discovery encounter.
  openPath: {
    apply(ctx, e) {
      const list = ((ctx.state.openedPaths ??= {})[e.from] ??= []);
      if (list.includes(e.to)) return; // already open (directions heard twice): nothing new to say
      list.push(e.to);
      discover(ctx, 'locations', e.to, { quiet: true });
      ctx.log(`A new path opens from ${label(ctx.db.locations?.[e.from], e.from)} to ${label(ctx.db.locations?.[e.to], e.to)}.`, 'reward', { kind: 'locations', id: e.to });
    },
    refs: (e) => [['locations', e.from], ['locations', e.to]],
  },
  // Start an encounter once the current action is done (e.g. from using an item):
  // { "type": "startEncounter", "encounter": "watch_tower_gorgoroth" }
  // Lose time: the party leader spends TU (as many as they have, up to the amount): { "type": "spendTu", "amount": 1 }.
  // Not allowed in content (the validator refuses it): TU are never taken without warning. Use a choice's "tu" cost.
  spendTu: {
    apply: (ctx, e) => {
      const who = leaderOf(ctx.state); if (!who) return;
      accrueTime(who); const n = Math.min(Math.max(0, Number(e.amount ?? 1)), Math.floor(who.tu ?? 0));
      if (n > 0) { spendTu(who, n); ctx.log(`⏳ ${n} TU lost.`, 'time'); }
    },
  },
  // Skills (skills.js, partySkills.js): First Aid's tending and Tracking's quarry, run by the skill's "use".
  firstAid: { apply: (ctx) => runFirstAid(ctx) },
  trackQuarry: { apply: (ctx) => runTrackQuarry(ctx) },
  // A locked chest: { "type": "pickLock", "item": "locked_chest_rare", "level": 8, "table": "chest_rare", "rolls": 2 }.
  // The character using it tries the lock with Lockpicking (lockOdds in partySkills.js) for 1 TU: only with a level in it.
  // Opened, it rolls the table and the chest is gone; still shut (or no TU), it stays in the pack to try again later.
  // (Chests are "charges": "unlimited", "consumable": false, so using one never spends it: this effect takes it.)
  pickLock: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const pc = me(ctx);
      const tu = Math.max(0, Number(e.tu ?? 1));
      if (skillLevel(db, pc, 'lockpicking').total <= 0) { ctx.log(`${pc.name} doesn't know Lockpicking: someone with at least a level in it has to try this lock.`, 'system'); return; }
      const blocked = costBlocker(state, pc, tu);
      if (blocked) { ctx.log(`${pc.name} can't work the lock now: ${blocked}`, 'system'); return; }
      pay(pc, tu);
      const level = skillLevel(db, pc, 'lockpicking').total;
      const odds = lockOdds(level, Number(e.level ?? 1));
      const what = label(db.items?.[e.item], e.item ?? 'chest');
      if (random() >= odds) {
        ctx.log(`🔒 ${pc.name} works at the ${what}'s lock, but it holds (−${tu} TU, ${Math.round(odds * 100)}% chance). Try again later.`, 'hurt', { kind: 'skills', id: 'lockpicking' });
        return;
      }
      ctx.log(`🔓 ${pc.name} picks the ${what}'s lock (−${tu} TU).`, 'reward', { kind: 'skills', id: 'lockpicking' });
      if (e.item) applyEffects(ctx, [{ type: 'takeItem', item: e.item, count: 1, quiet: true }]); // the chest, opened, is gone
      const drops = rollLucky(db, { table: e.table, rollChance: 1, rolls: Math.max(1, Math.floor(Number(e.rolls ?? 1))) }, luckOf(db, pc), state);
      noteLuck(ctx, drops.lucky, pc === state.player ? null : pc.name);
      if (drops.length) giveDrops(ctx, drops); else ctx.log('It was empty.', 'system');
    },
    refs: (e) => [['lootTables', e.table], ...(e.item ? [['items', e.item]] : [])],
  },
  startEncounter: {
    apply: (ctx, e) => { ctx.state.queuedEncounter = e.encounter; },
    refs: (e) => [['encounters', e.encounter]],
  },
  // The Sky Chart (drift.js): where each floating isle will be for the next "days" game days.
  skyChart: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const days = Math.max(1, Number(e.days ?? 3));
      const rows = skyChart(db, state, days);
      ctx.log(`🗺️ The Sky Chart, the next ${days} days:`, 'system');
      for (const r of rows) {
        const where = r.days.map((loc, i) => `${i === 0 ? 'today' : `day ${i + 1}`}: ${loc ? label(db.locations[loc], loc) : 'far off'}`).join(' · ');
        ctx.log(`☁️ ${label(db.locations[r.isle], r.isle)} — ${where}`, 'special');
      }
    },
  },
  travel: {
    apply: (ctx, e) => ctx.enterLocation(e.location),
    refs: (e) => [['locations', e.location]],
  },
  // Magic travel for the whole party (recall.js has the destinations). No travel time and no leave hooks; a maze (Lost)
  // or a dungeon run is left behind. In battle (Scroll of Homecoming) the party escapes to Home, Exhausted.
  recall: {
    apply(ctx, e) {
      const { db, state } = ctx;
      if (state.battle) { homecoming(ctx, e); return; }
      const t = recallTarget(db, state, e);
      if (t.error) { ctx.log(t.error, 'system'); return; }
      if (t.bind) {
        (state.boundPlaces ??= {})[e.key ?? 'recall'] = state.location;
        ctx.log((e.bindText ?? 'It binds itself to {place}.').replaceAll('{place}', label(db.locations[state.location], state.location)), 'special', { kind: 'locations', id: state.location });
        return;
      }
      if (t.menu) { // the Wayfinding Compass: choose a waypoint
        const tu = Math.max(0, Number(e.tu ?? 0));
        state.scene = {
          encounterId: null,
          choices: [
            ...t.menu.map((id) => ({ label: `🧭 ${label(db.locations[id], id)}${tu ? ` (${tu} TU)` : ''}`, tu, echo: false,
              effects: [{ type: 'recall', to: 'place', location: id, text: e.text, mark: e.mark }] })),
            { label: 'Put the compass away', echo: false },
          ],
        };
        ctx.log(e.menuText ?? '🧭 The compass needle swings between the waypoints it remembers.', 'special');
        return;
      }
      if (e.mark) (state.today ??= {})[e.mark] = dayKey(); // a once-a-day item (the cooldown starts on a trip, not a binding)
      if (e.text) ctx.log(e.text, 'special');
      state.remains = null;
      if (t.dungeon) { endRun(ctx, 'left', DUNGEON_EXIT); return; }
      state.lostIn = null;
      ctx.enterLocation(t.to);
    },
  },
  // A Waypoint Needle: { "type": "setWaypoint" } (or, from its own menu, "replace": index)
  setWaypoint: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const why = waypointBlocker(db, state);
      if (why) { ctx.log(why, 'system'); return; }
      const list = (state.waypoints ??= []);
      const here = label(db.locations[state.location], state.location);
      if (e.replace != null && list[e.replace]) list[e.replace] = state.location;
      else if (list.length < MAX_WAYPOINTS) list.push(state.location);
      else {
        state.scene = {
          encounterId: null,
          choices: [
            ...list.map((id, i) => ({ label: `Replace the waypoint at ${label(db.locations[id], id)}`, effects: [{ type: 'setWaypoint', replace: i }] })),
            { label: 'Keep the old waypoints', text: 'The needle goes back in its case.', effects: [{ type: 'giveItem', item: e.item ?? 'waypoint_needle', quiet: true }] },
          ],
        };
        ctx.log(`📍 The compass already holds ${MAX_WAYPOINTS} waypoints. Which one should ${here} replace?`, 'special');
        return;
      }
      ctx.log(`📍 The needle sinks into the compass face with a click: ${here} is a waypoint.`, 'special', { kind: 'locations', id: state.location });
    },
  },
  // { "type": "seekShelter" }: the party hurries to the nearest place it knows (by open routes) marked "shelter": true
  // or "indoors": true, in the same zone. If it knows none, it has to weather the storm where it is.
  seekShelter: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const zoneOf = (id) => db.locations?.[id]?.zone;
      const here = state.location; const zone = zoneOf(here);
      const isShelter = (id) => id !== here && zoneOf(id) === zone && (db.locations[id]?.shelter || db.locations[id]?.indoors);
      // Cheapest route first (distance in Explores; a step costs at least 1).
      const best = new Map([[here, 0]]); const queue = [[here, 0]];
      let found = null;
      while (queue.length) {
        queue.sort((a, b) => a[1] - b[1]);
        const [id, cost] = queue.shift();
        if (isShelter(id)) { found = id; break; }
        for (const c of connectionsOf(db.locations?.[id])) {
          if (!db.locations?.[c.id] || zoneOf(c.id) !== zone || !connectionOpen(db, state, id, c) || routeClosed(db, state, id, c.id)) continue;
          const n = cost + Math.max(1, Number(c.distance ?? 0));
          if (n < (best.get(c.id) ?? Infinity)) { best.set(c.id, n); queue.push([c.id, n]); }
        }
      }
      if (!found) { ctx.log(e.noneText ?? '{Party} knows of no shelter near enough, and has to weather the storm in the open.', 'system'); return; }
      ctx.log(e.text ?? `{Party} hurries for shelter at ${db.locations[found].name}.`, 'system');
      ctx.enterLocation(found);
    },
  },
  // One of several buffs, at random: { "type": "addRandomBuff", "options": [{ "buff": "fae_luck", "weight": 2 }, …] }
  addRandomBuff: {
    apply(ctx, e) {
      const opts = (e.options ?? []).filter((o) => ctx.db.buffs?.[o.buff] && Number(o.weight ?? 1) > 0);
      const total = opts.reduce((s, o) => s + Number(o.weight ?? 1), 0);
      let r = random() * total;
      const pick = opts.find((o) => (r -= Number(o.weight ?? 1)) < 0) ?? opts[opts.length - 1];
      if (pick) effectTypes.addBuff.apply(ctx, { buff: pick.buff, stacks: pick.stacks ?? e.stacks });
    },
    refs: (e) => (e.options ?? []).map((o) => ['buffs', o.buff]),
  },
  // A faction's tracked stat (factionStats.js): { "type": "factionStat", "faction", "stat": "suspicion", "amount": 10 } or "set": 0
  // Road Safety on a caravan leg (caravans.js): { "type": "roadSafety", "leg": "spice_road", "amount": 10 }.
  roadSafety: { apply: (ctx, e) => changeRoadSafety(ctx.state, e.leg, Number(e.amount ?? 0)) },
  // Read out every leg's Road Safety (the Caravan Board): { "type": "roadReport" }.
  roadReport: {
    apply: (ctx) => {
      const lines = roadReport(ctx.db, ctx.state).map((r) => `${r.icon} ${r.name[0].toUpperCase()}${r.name.slice(1)}: ${r.value}/100${r.hazard ? ` (${label(ctx.db.zones && Object.values(ctx.db.zones).flatMap((z) => z.states ?? []).find((s) => s.id === r.hazard), r.hazard)})` : ''}`);
      ctx.log(`Road Safety, by the Caravan Board's chalk: ${lines.join(' · ')}.`, 'system');
    },
  },
  factionStat: {
    apply: (ctx, e) => changeFactionStat(ctx, e.faction, e.stat, { amount: e.amount, set: e.set }, (effs) => applyEffects(ctx, effs)),
    refs: (e) => [['factions', e.faction]],
  },
  // Working both sides (the Elderwild's Suspicion):
  //   { "type": "doubleDeal", "rivals": [{ "faction": "druidic_enclave", "base": 5 }], "minRep": 500, "stat": "suspicion" }
  // Each rival the party stands well with (reputation ≥ minRep, default 500) grows more suspicious: base × 2^(earlier
  // double-deals against it), counted in the record "doubleDeal:<faction>" (set that record to 0 when the party proves its
  // loyalty). Rivals who barely know the party don't care.
  doubleDeal: {
    apply(ctx, e) {
      const min = Number(e.minRep ?? 500); const st = e.stat ?? 'suspicion';
      for (const r of e.rivals ?? []) {
        if (reputationOf(ctx.db, ctx.state, r.faction) < min || !statDef(ctx.db, r.faction, st)) continue;
        const key = `doubleDeal:${r.faction}`; const n = Number(ctx.state.records?.[key] ?? 0);
        record(ctx.state, key, 1, 'add');
        changeFactionStat(ctx, r.faction, st, { amount: Number(r.base ?? 5) * 2 ** Math.min(n, 5) }, (effs) => applyEffects(ctx, effs));
      }
    },
    refs: (e) => (e.rivals ?? []).map((r) => ['factions', r.faction]),
  },
  // Set reputation outright: { "type": "setReputation", "faction", "value": -1000, "onlyIfHigher"?: true }
  // (onlyIfHigher: only ever lowers it, e.g. losing your standing when a faction exposes you).
  setReputation: {
    apply(ctx, e) {
      const cur = reputationOf(ctx.db, ctx.state, e.faction);
      const target = Number(e.value ?? 0);
      if (e.onlyIfHigher && cur <= target) return;
      changeReputation(ctx, e.faction, target - cur);
    },
    refs: (e) => [['factions', e.faction]],
  },
  // Make a place the party's Home (where they wake up after a defeat and can change the party):
  // { "type": "setHome", "location"?: "trade_guild_hall" } (default: where the party is now)
  setHome: {
    apply(ctx, e) {
      const loc = e.location ?? ctx.state.location;
      if (!ctx.db.locations?.[loc] || ctx.state.home === loc) return;
      ctx.state.home = loc;
      ctx.log(`🏠 ${label(ctx.db.locations[loc], loc)} is now the party's Home: the party wakes up here after a defeat, and can change its members and leader here.`, 'reward', { kind: 'locations', id: loc });
    },
    refs: (e) => (e.location ? [['locations', e.location]] : []),
  },
  // The NPC in the current scene leaves the room (e.g. a stray that joins you as a pet when its quest is done):
  // { "type": "dismissNpc", "npc"?: "stray_hound", "text"?: "…" }. The scene's other choices go too (just Continue).
  dismissNpc: {
    apply(ctx, e) {
      const sc = ctx.state.scene;
      if (!sc?.npc || (e.npc && e.npc !== sc.npc)) return;
      sc.npc = null;
      sc.choices = [{ label: 'Continue', echo: false }];
      if (e.text) ctx.log(e.text, 'narration');
    },
    refs: (e) => (e.npc ? [['npcs', e.npc]] : []),
  },
  // Turn items into others, e.g. smelting: { "type": "convertItems", "from": "copper_ore", "to": "copper_bar",
  //   "max": 10, "fromCount": 1, "toCount": 1 }   (up to "max" batches; each takes fromCount and gives toCount)
  convertItems: {
    apply(ctx, e) {
      const per = Math.max(1, Math.floor(Number(e.fromCount ?? 1)));
      const give = Math.max(1, Math.floor(Number(e.toCount ?? 1)));
      const have = Math.floor((ctx.state.inventory[e.from] ?? 0) / per);
      const batches = Math.min(have, e.max == null ? have : Math.max(0, Math.floor(Number(e.max))));
      const fromName = label(ctx.db.items?.[e.from], e.from);
      if (batches <= 0) { ctx.log(`{Party} doesn't have any ${fromName}.`, 'error'); return; }
      effectTypes.takeItem.apply(ctx, { item: e.from, count: batches * per });
      effectTypes.giveItem.apply(ctx, { item: e.to, count: batches * give });
    },
    refs: (e) => [['items', e.from], ['items', e.to]],
  },
  // One of several outcomes, picked by weight: { "type": "random", "outcomes": [
  //   { "weight": 20, "text": "The coin bounces away…", "effects": [{ "type": "addBuff", "buff": "unlucky" }] },
  //   { "weight": 80, "text": "Plunk." } ] }   (weights are relative: 20 + 80 = a 20% / 80% split)
  // Restore the living party's HP and MP: { "type": "heal", "fraction": 0.5 } (of max; default 1 = fully).
  heal: {
    apply(ctx, e) {
      const f = Math.max(0, Number(e.fraction ?? 1));
      for (const m of partyMembers(ctx.state)) {
        if (m.dead) continue;
        const d = derive(playerSheet(ctx.db, m));
        m.hp = Math.min(d.maxHp, (m.hp ?? 0) + Math.ceil(d.maxHp * f));
        m.mp = Math.min(d.maxMp, (m.mp ?? 0) + Math.ceil(d.maxMp * f));
      }
    },
  },
  // The party's Light (light.js): { "type": "light", "amount": 3 } or { "type": "light", "set": 10 }
  light: {
    apply: (ctx, e) => { changeLight(ctx, { amount: Number(e.amount ?? 0), set: e.set ?? null, why: e.why ?? '' }); },
  },
  // Branch: { "type": "if", "conditions": [...], "then": [effects], "else": [effects] }
  if: {
    apply: (ctx, e) => applyEffects(ctx, checkAll(ctx.state, e.conditions, { db: ctx.db }) ? e.then ?? [] : e.else ?? []),
  },
  // Once-a-day things: pairs with the "doneToday" / "notDoneToday" conditions.
  // A timer that runs for some game days (4 real hours each): { "type": "setTimer", "timer": "nestor_protection", "days": 4 }.
  // Checked with the "timer" condition; setting it again restarts it.
  setTimer: {
    apply: (ctx, e) => {
      if (!e.timer) return;
      (ctx.state.timers ??= {})[e.timer] = Date.now() + Math.max(0, Number(e.days ?? 1)) * GAME_DAY_MS;
    },
  },
  markToday: {
    apply: (ctx, e) => { (ctx.state.today ??= {})[e.key] = dayKey(); },
  },
  // A personal record or tally (records.js): { "record": "arena_wins", "value": 1, "mode": "add" | "max" | "set" }
  record: {
    apply: (ctx, e) => { record(ctx.state, e.record, e.value ?? 1, e.mode ?? 'add'); },
  },
  // A tally that starts again every game week: { "type": "weeklyCount", "key": "pk_shards", "amount": 1 }
  // (condition { "type": "weeklyCount", "key": "pk_shards", "min": 3 } reads this week's count).
  // A masterwork of an item (a smith's commission): { "type": "giveMasterwork", "item": "frostsilver_blade" }
  giveMasterwork: {
    apply(ctx, e) {
      if (!ctx.db.items?.[e.item]) return;
      const id = masterworkOf(ctx.db, ctx.state, e.item);
      ctx.state.inventory[id] = (ctx.state.inventory[id] ?? 0) + 1;
      discover(ctx, 'items', id, { quiet: true });
      ctx.log(`Got ${label(ctx.db.items[id], id)}!`, 'reward', { kind: 'items', id });
    },
  },
  weeklyCount: {
    apply: (ctx, e) => {
      const w = weekKey(); const t = ((ctx.state.weekly ??= {})[e.key] ??= { week: w, n: 0 });
      if (t.week !== w) { t.week = w; t.n = 0; }
      t.n += Number(e.amount ?? 1);
    },
  },
  // The Endless Dungeon (dungeon.js)
  dungeonStart: { apply: (ctx, e) => startRun(ctx, e.from ?? 'start') },
  dungeonStairs: { apply: (ctx) => foundStairs(ctx) },
  dungeonDescend: { apply: (ctx) => descend(ctx) },
  dungeonCheckpoint: { apply: (ctx) => setCheckpoint(ctx) },
  dungeonLeave: {
    apply: (ctx, e) => endRun(ctx, 'left', e.to ?? (ctx.db.locations?.[DUNGEON_EXIT] ? DUNGEON_EXIT : null)),
    refs: (e) => (e.to ? [['locations', e.to]] : []),
  },
  // A notice board's posting of world events: those running now and seasonal ones coming soon, in this zone (or "zone")
  // and, with "neighbors": true, the zones next to it. { "type": "eventNotices", "neighbors": true, "horizonDays"?: 45,
  // "noneText"?: "…" }
  eventNotices: {
    apply(ctx, e) {
      const { db, state } = ctx;
      const home = e.zone ?? zoneOfLocation(db, state.location);
      if (!home) return;
      const zones = [home, ...(e.neighbors ? neighborZones(db, home) : [])];
      const lines = eventNotices(db, state, zones, { horizonDays: Number(e.horizonDays ?? 45) });
      if (!lines.length) { if (e.noneText !== '') ctx.log(e.noneText ?? 'No fairs, festivals or troubles are posted for the city or the lands around it.', 'narration'); return; }
      for (const line of lines) ctx.log(line, 'narration');
    },
    refs: (e) => (e.zone ? [['zones', e.zone]] : []),
  },
  random: {
    apply(ctx, e) {
      // Outcomes with "conditions" only count while those pass (e.g. only paths not yet found).
      const opts = (e.outcomes ?? []).filter((o) => Number(o?.weight ?? 1) > 0 && checkAll(ctx.state, o.conditions, { db: ctx.db }));
      const total = opts.reduce((s, o) => s + Number(o.weight ?? 1), 0);
      if (!total) return;
      let r = random() * total;
      const pick = opts.find((o) => (r -= Number(o.weight ?? 1)) < 0) ?? opts[opts.length - 1];
      if (pick.text) ctx.log(pick.text, pick.style ?? 'narration');
      applyEffects(ctx, pick.effects ?? []);
    },
  },
  // Hand over items of a type and/or tag: { "type": "takeItemOfType", "itemType": "gem", "tag"?: "food", "count": 1, "prefer": "cheapest" | "dearest" }
  takeItemOfType: {
    apply(ctx, e) {
      const { db, state } = ctx;
      let need = Math.max(1, Number(e.count ?? 1));
      const stacks = Object.keys(state.inventory ?? {}).filter((k) => itemMatches(db.items?.[k], e.itemType, e.tag) && state.inventory[k] > 0)
        .sort((a, b) => (Number(db.items[a].value ?? 0) - Number(db.items[b].value ?? 0)) * (e.prefer === 'dearest' ? -1 : 1));
      for (const k of stacks) {
        if (need <= 0) break;
        const n = Math.min(need, state.inventory[k]);
        state.inventory[k] -= n; need -= n;
        if (state.inventory[k] <= 0) delete state.inventory[k];
        ctx.log(`{Party} hands over ${db.items[k].name ?? k}${n > 1 ? ` ×${n}` : ''}.`, 'system', { kind: 'items', id: k });
      }
    },
  },
  // Advance an active quest's "progress" goal: { "type": "questProgress", "quest": "shrine_water", "amount"?: 1, "goal"?: 1 }
  // (goal = which goal by number; default the first unfinished progress goal). Does nothing if the quest isn't active.
  questProgress: {
    apply: (ctx, e) => { advanceQuest(ctx.db, ctx.state, e.quest, e.goal ?? null, e.amount ?? 1); },
    refs: (e) => [['quests', e.quest]],
  },
  // Someone else takes over an escort: { "type": "endEscort", "quest": "ew_archmage_escort", "npc"?: "archmage_quist",
  // "text"?: "…" }. The quest's escort goals for that NPC count as done and the NPC leaves the party (quests.js endEscort).
  endEscort: {
    apply: (ctx, e) => { endEscort(ctx, e.quest, e.npc ?? null, e.text ?? null); },
    refs: (e) => [['quests', e.quest], ...(e.npc ? [['npcs', e.npc]] : [])],
  },
  // Take on a quest straight away (no NPC needed): { "type": "startQuest", "quest": "lost_woodcutter" }
  // Fail an active quest (a mystery solved the other way, a bargain broken): { "type": "failQuest", "quest", "reason"? }
  failQuest: {
    apply: (ctx, e) => { if (ctx.state.quests?.[e.quest]?.status === 'active') failQuest(ctx, e.quest, e.reason ?? 'events overtook it'); },
    refs: (e) => [['quests', e.quest]],
  },
  startQuest: {
    apply(ctx, e) {
      const err = acceptQuest(ctx, e.quest);
      if (err) ctx.log(`(${err})`, 'system');
    },
    refs: (e) => [['quests', e.quest]],
  },
};

export function applyEffects(ctx, effects = []) {
  for (const effect of effects) {
    const def = effectTypes[effect?.type];
    if (!def) {
      console.warn(`Unknown effect type "${effect?.type}"`);
      continue;
    }
    def.apply(ctx, effect);
  }
}

/** Mark something as discovered. Returns true if it was new. */
export function discover(ctx, kind, id, { quiet = false } = {}) {
  if (isDiscovered(ctx.state, kind, id)) return false;
  markDiscovered(ctx.state, kind, id);
  // Meeting a faction's member introduces the faction (it appears under Menu → Reputation).
  const faction = (kind === 'npcs' || kind === 'monsters') && ctx.db[kind]?.[id]?.faction;
  if (faction && ctx.db.factions?.[faction]) markDiscovered(ctx.state, 'factions', faction);
  if (!quiet) ctx.log(`New discovery: ${label(ctx.db[kind]?.[id], id)}`, 'discovery', { kind, id });
  return true;
}

/** Display name, falling back to the id. (Icons are drawn separately by the UI.) */
/**
 * A short, player-facing summary of what a list of effects does: [{ text, icon?, tone?, personal? }] where tone is 'good' or
 * 'bad', and personal marks effects on one character (buffs, XP, skills) rather than the party (items, loot, reputation).
 * Behind-the-scenes effects (story text, flags, discovering things other than places) are left out.
 */
export function describeEffects(db, effects = [], { state = null, quest = false } = {}) {
  const out = [];
  const n = (x, d = 1) => Number(x ?? d);
  const times = (x) => (n(x) > 1 ? ` ×${n(x)}` : '');
  for (const e of effects ?? []) {
    switch (e?.type) {
      case 'recall': out.push({ text: { home: 'Returns the party Home', bound: 'Binds to a place, then returns the party there', place: `Takes the party to ${label(db.locations?.[e.location], e.location)}`, sanctuary: 'Returns the party to the last Sanctuary visited', previous: 'Takes the party back to the place before this one', entrance: 'Leads the party out of a maze or dungeon', waypoints: 'Takes the party to a waypoint' }[e.to] ?? 'Moves the party', tone: 'good' }); break;
      case 'setWaypoint': out.push({ text: 'Sets a waypoint here', tone: 'good' }); break;
      case 'giveMasterwork': out.push({ text: `Gain a Masterwork ${label(db.items?.[e.item], e.item)}`, icon: { kind: 'items', id: e.item }, tone: 'good' }); break;
      case 'giveItem': out.push({ text: `Gain ${label(db.items?.[e.item], e.item)}${times(e.count)}`, icon: { kind: 'items', id: e.item }, tone: 'good' }); break;
      case 'featPoint': out.push({ text: `+1 feat point for ${({ might: 'Might', guard: 'Guard', arcana: 'Arcana', road: 'Road', craft: 'Craft', fortune: 'Fortune' })[e.region] ?? e.region} stars`, tone: 'good' }); break;
      case 'mountTrophy': out.push({ text: `Mount ${label(db.items?.[e.item], e.item)} on the Trophy Wall`, icon: { kind: 'items', id: e.item }, tone: 'good' }); break;
      case 'takeItem': out.push({ text: `Lose ${label(db.items?.[e.item], e.item)}${times(e.count)}`, icon: { kind: 'items', id: e.item }, tone: 'bad' }); break;
      case 'rollLoot': out.push({ text: `Loot: ${label(db.lootTables?.[e.table], 'a random find')}${times(e.rolls)}`, tone: 'good' }); break;
      case 'giveXp': {
        // With the game state at hand, the XP it would give now; without, just its scale ("XP ×1.5").
        const amount = e.scale == null ? n(e.amount) : state ? storyXp({ state, xpBase: quest ? 'quest' : null }, e) : null;
        out.push(amount == null ? { text: `XP ×${e.scale}`, tone: 'good' } : { text: `${amount >= 0 ? '+' : ''}${formatXp(amount)} XP`, tone: amount >= 0 ? 'good' : 'bad' });
        break;
      }
      case 'addBuff': {
        const b = db.buffs?.[e.buff];
        out.push({ text: `${b?.kind === 'debuff' ? 'Debuff' : b?.kind === 'neutral' ? 'Effect' : 'Buff'}: ${label(b, e.buff)}${times(e.stacks)}${e.party ? ' (whole party)' : ''}`, icon: { kind: 'buffs', id: e.buff },
          tone: b?.kind === 'debuff' ? 'bad' : b?.kind === 'neutral' ? null : 'good' });
        break;
      }
      case 'removeBuff': {
        const b = db.buffs?.[e.buff];
        out.push({ text: `Removes ${label(b, e.buff)}`, icon: { kind: 'buffs', id: e.buff }, tone: b?.kind === 'debuff' ? 'good' : 'bad' });
        break;
      }
      case 'reputation': out.push({ text: `${n(e.amount) >= 0 ? '+' : ''}${e.amount} reputation with ${label(db.factions?.[e.faction], e.faction)}`, icon: { kind: 'factions', id: e.faction }, tone: n(e.amount) >= 0 ? 'good' : 'bad' }); break;
      case 'unlockTalent': out.push({ text: `Talent: ${label(db.talents?.[e.talent], e.talent)}`, icon: { kind: 'talents', id: e.talent }, tone: 'good' }); break;
      case 'talentSlot': out.push({ text: `+${n(e.amount ?? 1) * 2} talent points`, tone: 'good' }); break;
      case 'talentGrid': out.push({ text: `+${(Number(e.rows ?? 0) + Number(e.columns ?? 0)) * 2} talent points`, tone: 'good' }); break;
      case 'learnSkill': out.push({ text: `Learn ${label(db.skills?.[e.skill], e.skill)}${n(e.levels) > 1 ? ` (+${e.levels} levels)` : ''}`, icon: { kind: 'skills', id: e.skill }, tone: 'good' }); break;
      case 'addGearSlot': out.push({ text: `New gear slot: ${e.name ?? e.slot}`, tone: 'good' }); break;
      case 'gainPet': out.push({ text: `New pet: ${e.name ?? label(db.pets?.[e.pet], e.pet)}`, icon: { kind: 'pets', id: e.pet }, tone: 'good' }); break;
      case 'gainCompanion': out.push({ text: `${label(db.companions?.[e.companion], e.companion)} joins the party`, icon: { kind: 'companions', id: e.companion }, tone: 'good' }); break;
      case 'summonCompanion': out.push({ text: 'A creature joins the fight', tone: 'good' }); break;
      case 'revive': out.push({ text: e.pets ? 'Revives a Dead pet' : 'Revives a Dead party member', tone: 'good' }); break;
      case 'addRandomBuff': out.push({ text: 'A random blessing', tone: 'good', personal: true }); break;
      case 'takeItemOfType': out.push({ text: `Hand over ${e.count > 1 ? `${e.count} items` : 'an item'} (${[e.itemType, e.tag].filter(Boolean).join(', ')})`, tone: 'bad' }); break;
      case 'hurt': out.push({ text: `Hurt: ${Array.isArray(e.amount) ? e.amount.join('–') : e.amount ?? 1} damage`, tone: 'bad', personal: true }); break;
      case 'startEncounter': break;
      case 'pickLock': out.push({ text: `Pick the lock (Lockpicking, lock level ${e.level ?? 1}, 1 TU); opened: ${label(db.lootTables?.[e.table], 'loot')}`, tone: 'good' }); break;
      case 'firstAid': out.push({ text: 'Bandage the hurt and treat debuffs', tone: 'good' }); break;
      case 'trackQuarry': out.push({ text: 'Find the tracked creature', tone: 'good' }); break;
      case 'recruitStranger': out.push({ text: 'They join the party', tone: 'good' }); break;
      case 'openPath': out.push({ text: `Path to ${label(db.locations?.[e.to], e.to)}`, icon: { kind: 'locations', id: e.to }, tone: 'good' }); break;
      case 'random': out.push({ text: 'One of several outcomes' }); break;
      case 'dismissNpc': break;
      case 'doubleDeal': out.push({ text: `Suspicion with ${(e.rivals ?? []).map((r) => label(db.factions?.[r.faction], r.faction)).join(', ')} (if friendly)`, tone: 'bad' }); break;
      case 'light': out.push({ text: e.set != null ? `Light set to ${e.set}` : `${Number(e.amount) >= 0 ? '+' : ''}${e.amount} Light`, tone: (e.set != null ? Number(e.set) >= 5 : Number(e.amount) >= 0) ? 'good' : 'bad' }); break;
      case 'factionStat': { const d = statDef(db, e.faction, e.stat); out.push({ text: e.set != null ? `${d?.name ?? e.stat} with ${label(db.factions?.[e.faction], e.faction)} set to ${e.set}` : `${Number(e.amount) >= 0 ? '+' : ''}${e.amount} ${d?.name ?? e.stat} with ${label(db.factions?.[e.faction], e.faction)}`, tone: Number(e.amount) > 0 ? 'bad' : 'good', icon: { kind: 'factions', id: e.faction } }); break; }
      case 'setReputation': out.push({ text: `${label(db.factions?.[e.faction], e.faction)} reputation ${e.onlyIfHigher ? 'drops to' : 'set to'} ${e.value}`, tone: 'bad', icon: { kind: 'factions', id: e.faction } }); break;
      case 'convertItems': out.push({ text: `${label(db.items?.[e.from], e.from)} → ${label(db.items?.[e.to], e.to)}${e.max ? ` (up to ${e.max})` : ''}`, icon: { kind: 'items', id: e.to } }); break;
      case 'endEscort': out.push({ text: `${label(db.npcs?.[e.npc], 'The escort')} is taken safely home`, icon: { kind: 'quests', id: e.quest } }); break;
      case 'questProgress': out.push({ text: `Advances ${label(db.quests?.[e.quest], e.quest)}`, icon: { kind: 'quests', id: e.quest } }); break;
      case 'startQuest': out.push({ text: `New quest: ${label(db.quests?.[e.quest], e.quest)}`, icon: { kind: 'quests', id: e.quest } }); break;
      case 'travel': out.push({ text: `Go to ${label(db.locations?.[e.location], e.location)}`, icon: { kind: 'locations', id: e.location } }); break;
      case 'discover': if (e.kind === 'locations') out.push({ text: `Directions to ${label(db.locations?.[e.id], e.id)}`, icon: { kind: 'locations', id: e.id }, tone: 'good' }); break;
      default: break; // text, flags…: nothing to show
    }
    if (['addBuff', 'removeBuff', 'giveXp', 'learnSkill'].includes(e?.type) && out.length) out[out.length - 1].personal = true;
  }
  return out;
}

export function label(entry, fallback = '???') {
  return entry?.name ?? entry?.id ?? fallback;
}

/** Hand out loot drops ([{ item, count }]) as "Ash receives …" lines. */
export function giveDrops(ctx, drops) {
  for (const d of drops) {
    noteDroppedGear(ctx.db, ctx.state, d.item, d.count); // dropped gear can roll modifiers (gearModifiers.js)
    effectTypes.giveItem.apply(ctx, { item: d.item, count: d.count });
  }
}

setEventHooks({ effects: (ctx, effects) => applyEffects(ctx, effects ?? []) });
setZoneStateHooks({ effects: (ctx, effects) => applyEffects(ctx, effects ?? []) });
