// The game's actions: explore, choose, travel, fight, new game.
// The UI calls these; they change the state, save it, and ask the UI to redraw.

import { statValue } from './factionStats.js';
import { encounterTable } from './mobTables.js';
import { battleMentions } from './combat/logMentions.js';
import { endRun } from './dungeon.js';
import { leaderboardText } from './records.js';
import { equippedCharges, inventoryCharges, spendEquippedCharge, spendInventoryCharge, usableIn } from './itemUse.js';
import { applyUseEffects } from './combat/useItem.js';
import { checkQuestItems } from './questItems.js';
import { abandonQuest, acceptQuest, checkEscorts, deliver, deliveriesHere, checkQuestZones, checkTimers, completeQuest, isReady, noteProgress, npcQuests, partyDefeated, recordEncounter, recordUse } from './quests.js';
import { useNote } from './combat/battle.js';
import { availableActions, deckCounts, minDeckSize, actionSources } from './combat/deck.js';
import { checkLoadoutUnlocks, saveGearLoadout, saveDeckLoadout, deleteLoadout, fitDeck, resaveGearLoadout } from './loadouts.js';
import { abilitiesGainedAt, trainBlocker, trainClass } from './classes.js';
import { ATTRIBUTES } from './combat/rules.js';
import { activeBuffs, equip, fits, gearSheet, playerSheet, slotLayout, unequip, previewEquip } from './gear.js';
import { triggerProcs } from './combat/procs.js';
import { grantedBuffs, isGranted, tickBuffs } from './buffs.js';
import { connectionOpen, connectionsOf } from './travel.js';
import { accrueTime, msUntilNextTu, newParty, newTu, REST_COST, spendTu, TU_MAX, tuMaxOf } from './time.js';
import { applyEffects, discover, giveDrops, label } from './effects.js';
import { rollLootCall } from './loot.js';
import { recallTarget, waypointBlocker } from './recall.js';
import { enchant as enchantPiece, enchantInfo, enchantTargets, registerCraftedModifiers } from './enchanting.js';
import { runHooks } from './hooks.js';
import { dayKey } from './time.js';
import { formatDate, formatHour, gameDate, moonPhase, MONTHS } from './calendar.js';
import { teacherOf, trainingOf, trainingOptions, trainSkill } from './skillTraining.js';
import { ERRAND_TYPES, checkErrands, collectStash, errandChoices, errandPcs, errandStatus, planErrand, recallErrand, startErrand, stashList, areaLevel, travelTu } from './errands.js';
import { attemptStep, chooseOption, stepOptions } from './storyChallenge.js';
import { checkAll, expireFlags, unmetRequirements, weatherHere } from './conditions.js';
import { applyHazards } from './hazards.js';
import { isLost, mazeStep } from './maze.js';
import { hereStateDef, settleZoneStates, stateDescription, stateDistance, stateEncounterRows, stateNpcs, zoneOfLocation, routeClosed } from './zoneStates.js';
import * as ships from './ships.js';
import { burnBreath, diveBlocker, surfaceConnections, breathStatus } from './breath.js';
import { hideoutConnections, enteringHideout, strandedPcs, captivePcs } from './mishaps.js';
import { activeEvents, eventConnections, eventDescriptions, eventEncounterRows, eventNpcs, tickEvents } from './events.js';
import { isHostile, RANK_VALUES } from './reputation.js';
import { checkRaceUnlocks, choosableRaces } from './raceUnlocks.js';
import { buyItem, junkSales, mainCurrency, sellAllJunk, sellItem, shopInfo } from './shop.js';
import { gemsForSocket, insertGem, normalizeGear, pieceOf, registerAllPieces, removeGem, repairInfo, repairPiece } from './gearInstances.js';
import { craft as craftItem, craftInfo, learnBlocker, learnRecipe, gather, gatheringOptions, gatherRemains, knownSkills, patternsFor, registerCrafted, repairCrafted, remainsOptions, skillLevel, skillUseInfo, useSkill as runSkill } from './skills.js';
import { encounterTypes } from './encounters.js';
import { random, weightedPick } from './rng.js';
import { deleteCharacter, isDiscovered, listCharacters, newCharacterSlot, newState, save, selectCharacter } from './state.js';
import { battleRoster, blockedBasics, playerAct, playerOptions, startAutoBattle, startBattle } from './combat/battle.js';
import { creatureSheet, DEFEAT_HP_FRACTION, derive, xpForLevel } from './combat/rules.js';
import { gainXp } from './combat/experience.js';
import { companionBehaviorsOf } from './combat/behaviors.js';
import { GENDERS, newPlayer, regenerate } from './combat/player.js';
import { isFood, eatMeal, palateOf } from './foods.js';
import { fillStranger, rollStranger, strangerChain } from './strangers.js';
import { ripeBlocker, ripeInfo, useRipe } from './ripening.js';
import { checkAchievements } from './achievements.js';
import { narrate } from './narration.js';
import { activateTalent, deactivateTalent, placeTalent, removeTalent, rotateTalent, swapTalent } from './talents.js';
import { objectQuests, objectsHere as objectsAt, sceneEncounter } from './roomObjects.js';
import {
  addToParty, assignPet, checkContracts, companionsAtHome, contractLine, deadMembers, disorganization, fastTravelOptions,
  hireCompanion, hireInfo, homeLocation, isHome, canChangeParty, keyOf, livingPcs, memberByKey, mountCapacity, partyMembers,
  partyPcs as pcsOf, partyPets, payFastTravel, pcKey, petKey, removeFromParty, reviveAll, syncParty, tavernHere,
  companionLeaves, companionFalls, MAIN_ID, leaderOf, setLeader, petIdsOf, petSlotsOf,
  companionsAway, companionsWaitingHere, partyCompanions, partySize, isCompanionNpc, reviveMember,
} from './party.js';

import { companionGearScore, companionLock, companionsVisitTrainers, primaryAttributes } from './companions.js';
import { freeUseSources, freeUsesLeft, freeUsesMax } from './freeUses.js';
import { burnLight, lightBand, lightHere, lightOf } from './light.js';
import { lockOdds, pathfindingBonus, trackOdds } from './partySkills.js';
import { ensurePortraits } from './portraits.js';
import { repairQuests } from './quests.js';
import { currentTitle, earnedTitles, setTitle, titledName } from './titles.js';
import { trophyWallText } from './trophies.js';
import { exploreFinds, rankUp, autoLight, dimStar, featPoints, featPointsLeft, lightStar, pathTo, resetCost, resetFeats } from './feats.js';

/** Basic discoveries: chance per Explore = Explores here since the last discovery ÷ this (398 ≈ 25 Explores on average). */
const DISCOVERY_RAMP = 398;

/** A basic discovery that leads onward to another explorable place is this many times as likely as a sub-location. */
const ONWARD_DISCOVERY_WEIGHT = 2;

/** Does a path to `to` (found at `from`) lead onward: to an explorable place, or through a non-explorable one to another? */
export function leadsOnward(db, to, from) {
  const dest = db.locations?.[to];
  if (!dest) return false;
  if (dest.explorable !== false) return true;
  return connectionsOf(dest).some((c) => c.id !== from && db.locations?.[c.id] && db.locations[c.id].explorable !== false);
}

const LOG_LIMIT = 200;

export function createGame(db, initialState, { onChange } = {}) {
  let state = initialState;

  // What effects and encounter handlers get to work with.
  const ctx = {
    db,
    get state() { return state; },
    // icon = { kind, id } of the content to show beside the text (optional)
    log(text, style = 'narration', icon = null) {
      if (!text) return;
      if (state.sceneStranger) text = fillStranger(db, text, state.sceneStranger); // {name}, {they}… of the stranger this scene is about
      text = narrate(state, text); // {leader}, {he}, {party}… (narration.js)
      const entry = icon ? { text, style, icon } : { text, style };
      // Extra data for the next line only (e.g. a combat action's AP cost); see battle.js perform().
      if (ctx.tagNextLog) { Object.assign(entry, ctx.tagNextLog); ctx.tagNextLog = null; }
      // In a battle: who the line names, so the log can show each one's icon before the name.
      if (state.battle && style !== 'round') { const m = battleMentions(db, state, text); if (m) entry.mentions = m; }
      state.log.push(entry);
      if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
    },
    enterLocation,
    startEncounter,
    travelRemaining: (id) => travelRemaining(id),
  };

  function commit() {
    if (!state.scene && !state.battle && !state.queuedEncounter) delete state.sceneStranger; // that stranger's scene is over
    settleZoneStates(ctx);     // zone states whose change has come due (zoneStates.js)
    tickEvents(ctx);           // world events that start, end or tick (events.js)
    normalizeGear(db, state); // new gear becomes unique pieces (sockets, taint…)
    checkContracts(ctx);      // hired companions whose contract ran out go home (not mid-battle)
    if (!state.creating) checkErrands(ctx); // PCs at Home back from errands (errands.js)
    syncParty(db, state);     // Leadership: Disorganized stacks
    clampToMax();             // (which can lower max HP)
    expireFlags(state); // timed flags (setFlag "days") whose time is up
    if (!state.creating && !state.battle) checkQuestItems(ctx, { acceptQuest, completeQuest, isReady }); // items that start quests; quests that complete by themselves
    noteProgress(ctx); // "Quest: Defeat Wolf 2/3", "… is ready to turn in"
    if (!state.creating) { checkAchievements(ctx); syncParty(db, state); checkRaceUnlocks(ctx); } // achievements can unlock talents
    if (!state.creating) checkLoadoutUnlocks(ctx); // gear loadouts and saved decks (loadouts.js)
    if (!state.creating && !state.battle) for (const c of Object.values(state.companions ?? {})) if (c?.npc) autoLight(db, c); // companions pick their own feats (feats.js)
    save(state);
    onChange?.();
  }

  function currentLocation() {
    return db.locations[state.location];
  }

  // ---- Locations ----

  function enterLocation(id) {
    const loc = db.locations[id];
    if (!loc) return ctx.log(`(Missing location "${id}")`, 'error');
    const from = state.location;
    enteringHideout(db, state, from, id); // mishaps.js: which captives the party came for
    state.location = id;
    if (from && from !== id) state.prevLocation = from; // the Hourglass of the Last Step, the Rope of Retreat
    if (loc.sanctuary) state.lastSanctuary = id; // Waystone Shard
    if (state.lostIn && state.lostIn !== id) state.lostIn = null; // out of the maze, by whatever route
    if (state.dungeon && !loc.dungeon) endRun(ctx, 'left'); // walked out of an Endless Dungeon run
    (state.visits ??= {})[id] = (state.visits[id] ?? 0) + 1; // for "visited" conditions
    state.exploresHere = 0; // travel distances count Explores since arriving
    discover(ctx, 'locations', id, { quiet: true });
    ctx.log(label(loc), 'location', { kind: 'locations', id });
    ships.arriveByShip(ctx, id); // a voyage ends in port (ships.js)
    ctx.log(stateDescription(db, state, id) ?? loc.description);
    for (const extra of eventDescriptions(db, state, id)) ctx.log(extra);
    applyEffects(ctx, loc.onEnter);
    runHooks(ctx, loc, 'enter', { from: from === id ? null : from }); // location event hooks (hooks.js)
    checkQuestZones(ctx); // quests that must stay in one zone
    checkEscorts(ctx); // escort quests whose destination this is
    // Companions may train with a class trainer here (companions.js): only in classes those trainers would teach the party now.
    if (from !== id) companionsVisitTrainers(ctx, [...new Set(npcsHere().flatMap((n) => npcServices(n).trains))]);
    startQueued(); // e.g. an enter hook with a "startEncounter" effect (monsters waiting at a cemetery)
  }

  /** Start an encounter queued by a "startEncounter" effect, if nothing else is going on. */
  function startQueued() {
    const queued = state.queuedEncounter;
    delete state.queuedEncounter;
    if (queued && db.encounters?.[queued] && !state.battle && !state.scene) startEncounter(queued);
  }

  /** Every way out of here: the location's own, events', a voyage's ports (ships.js) and a captors' hideout (mishaps.js). */
  function allConnections() {
    return [...connectionsOf(currentLocation()), ...eventConnections(db, state, state.location),
      ...ships.voyageConnections(db, state, state.location).map((c) => ({ ...c, fixed: true })), ...hideoutConnections(db, state, state.location),
      ...surfaceConnections(db, state, state.location).map((c) => ({ ...c, fixed: true }))]
      // A fixed way (a voyage's port, surfacing) replaces the usual way to the same place.
      .filter((c, _, all) => c.fixed || !all.some((x) => x.fixed && x.id === c.id));
  }

  /** Known destinations from here: [{ id, distance, remaining }] (remaining = Explores still needed). */
  function travelOptions() {
    return allConnections().map((c) => ({ ...c, distance: c.fixed ? c.distance : stateDistance(db, state, state.location, c) }))
      .filter((c) => db.locations[c.id] && connectionOpen(db, state, state.location, c) && !routeClosed(db, state, state.location, c.id) && !isLost(state))
      .map((c) => ({ ...c, remaining: canExplore() ? Math.max(0, c.distance - (state.exploresHere ?? 0)) : 0 }));
  }

  /** Can the party Explore here? Locations with "explorable": false are just places to visit (and leave right away). */
  function canExplore(loc = currentLocation()) {
    return loc?.explorable !== false;
  }

  /** NPCs who are always at the current location ("npcs" on the location), for Talk buttons. */
  function npcsHere() {
    return eventNpcs(db, state, state.location, stateNpcs(db, state, state.location, currentLocation()?.npcs ?? [])).filter((id) => db.npcs?.[id] && checkAll(state, db.npcs[id].conditions, { db }));
  }

  /**
   * An NPC of a faction the party is Hated (or worse) with attacks. With "hostileEncounter" (a battle encounter, e.g.
   * the NPC plus bandits rolled from a table), that fight starts; otherwise the NPC fights alone.
   */
  function hostileNpcAttacks(npc, encounterId) {
    const faction = db.factions[npc.faction];
    ctx.log(`${label(npc, npc.id)} recognizes {party} as an enemy of ${label(faction, npc.faction)} and attacks!`, 'hurt', { kind: 'npcs', id: npc.id });
    if (npc.hostileEncounter && db.encounters[npc.hostileEncounter]?.type === 'battle') return startEncounter(npc.hostileEncounter);
    startBattle(ctx, { foes: [{ kind: 'npcs', id: npc.id }], encounterId });
  }

  /** Companions for hire at this location's tavern who aren't already with the party. */
  function forHire() {
    return (tavernHere(db, state)?.companions ?? []).filter((id) => !state.companions?.[id]);
  }

  /** Talk to a companion for hire: their terms, and a Hire button (see hireTalk). */
  function talkToHire(id) {
    if ((state.scene && !browsing()) || state.battle || !forHire().includes(id)) return;
    state.scene = null; // talking to someone else here: straight over, no Back needed
    const tpl = db.companions[id];
    discover(ctx, 'companions', id, { quiet: true });
    ctx.log(`» Talk to ${label(tpl, id)}`, 'choice');
    ctx.log(tpl.greeting ?? `${label(tpl, id)} looks up as {leader} comes over. "Looking for help? I'm for hire."`, 'narration', { kind: 'companions', id });
    // A companion with an NPC record of the same id ("Companions are NPCs") can offer and take quests while you talk.
    state.scene = { encounterId: null, hire: id, ...(db.npcs?.[id] ? { npc: id } : {}), choices: [{ label: 'Back', echo: false }] };
    commit();
  }

  /** While talking to a companion for hire: their terms ({ id, tpl, price, currency, days, free, freeAt, reason }). */
  function hireTalk() {
    const id = state.scene?.hire;
    return id && db.companions?.[id] ? { id, ...hireInfo(db, state, id) } : null;
  }

  /** Talk to an NPC at this location: a scene with them (their quests, training, shop), without exploring. */
  function talkTo(npcId) {
    if ((state.scene && !browsing()) || state.battle || !npcsHere().includes(npcId)) return;
    state.scene = null; // talking to someone else here: straight over, no Back needed
    const npc = db.npcs[npcId];
    discover(ctx, 'npcs', npcId, { quiet: true });
    if (isHostile(db, state, npc)) {
      hostileNpcAttacks(npc, null);
      commit();
      return;
    }
    ctx.log(`» Talk to ${label(npc, npcId)}`, 'choice');
    // "greetings": [{ "conditions": [...], "text": "…" }] — the first whose conditions pass; else "greeting"
    const greet = (npc.greetings ?? []).find((g) => checkAll(state, g.conditions ?? [], { db }))?.text ?? npc.greeting;
    ctx.log(greet ?? `${label(npc, npcId)} turns to {leader}.`, 'narration', { kind: 'npcs', id: npcId });
    openNpcScene(npcId);
    commit();
  }

  /** Talking to an NPC: their "choices" (those whose conditions pass; same format as a room object's), then Back. */
  function openNpcScene(npcId) {
    const choices = (db.npcs[npcId]?.choices ?? []).filter((c) => checkAll(state, c.conditions, { db }));
    state.scene = { encounterId: null, npc: npcId, choices: [...choices, { label: 'Back', echo: false }] };
  }

  // Leaderboards from the playtest server (every account's characters), by record: set by the UI (main.js), which asks
  // the server every few minutes. Empty offline: boards then show the party and the townsfolk only.
  const onlineBoards = {};

  /** Room objects at this location (roomObjects.js), for the sidebar. */
  const objectsHere = () => objectsAt(db, state);

  /** Interact with a room object here: its text, its choices and a Quests button for what it offers. */
  function interact(objId) {
    if (!canInteract(objId)) return;
    const from = state.scene?.encounterId ? state.scene : null; // an encounter scene the object belongs to: Back goes back to it
    if (!from) state.scene = null; // switching from another NPC or object here
    const obj = db.objects[objId];
    discover(ctx, 'objects', objId, { quiet: true });
    ctx.log(`» ${label(obj, objId)}`, 'choice');
    ctx.log(obj.text ?? obj.description ?? `{Leader} looks over the ${label(obj, objId)}.`, 'narration', { kind: 'objects', id: objId });
    if (obj.leaderboard) ctx.log(leaderboardText(obj.leaderboard, state, titledName(db, state), Date.now(),
      { online: onlineBoards[obj.leaderboard.record] ?? null, slot: listCharacters().active }), 'narration');
    if (obj.trophyWall) ctx.log(trophyWallText(db, state, obj), 'narration');
    openObjectScene(objId, from);
    commit();
  }

  /** The object's choices (those whose conditions pass) as the open scene. */
  function openObjectScene(objId, from = null) {
    const obj = db.objects[objId];
    const choices = (obj.choices ?? []).filter((c) => checkAll(state, c.conditions, { db }));
    state.scene = { encounterId: null, object: objId, choices: [...choices, { label: 'Back', echo: false }], ...(from ? { returnTo: from } : {}) };
  }

  /** Free to interact with this object now? (Nothing else on, or the open encounter is the one it belongs to.) */
  /**
   * Just chatting with someone here or looking at a room object (not a story encounter, a challenge or an object opened
   * from an encounter): the other NPCs' Talk and objects' Interact buttons stay up, and switch straight over.
   */
  function browsing() {
    const s = state.scene;
    if (!s) return true;
    return !s.encounterId && !s.challenge && !s.returnTo && Boolean(s.npc || s.hire || s.object);
  }

  function canInteract(objId) {
    if (state.battle || !objectsHere().includes(objId)) return false;
    if (!state.scene) return true;
    if (browsing()) return state.scene.object !== objId;
    return Boolean(state.scene.encounterId && !state.scene.challenge && (db.encounters[state.scene.encounterId]?.objects ?? []).includes(objId));
  }

  /** Explores still needed to travel to a connected location (null if it isn't connected). */
  function travelRemaining(id) {
    const c = allConnections().find((x) => x.id === id);
    return c ? Math.max(0, (c.fixed ? c.distance : stateDistance(db, state, state.location, c)) - (state.exploresHere ?? 0)) : null;
  }

  function travel(id) {
    const option = travelOptions().find((t) => t.id === id);
    if (state.battle || !option || option.remaining > 0 || (state.scene && !sceneOpen())) return;
    if (state.scene && !leaveOpenScene()) { commit(); return; }
    const dive = diveBlocker(db, state, id); // underwater places: everyone must breathe (breath.js)
    if (dive) { ctx.log(`🫧 ${dive}`, 'error'); commit(); return; }
    if (runHooks(ctx, currentLocation(), 'leave', { to: id })) { commit(); return; } // a hook kept the party here
    state.log = []; // arriving somewhere new starts on a clean screen
    state.remains = null;
    if (!regenTick()) { commit(); return; } // collapsed (e.g. poison) — woke up somewhere else
    enterLocation(id);
    commit();
  }

  // ---- Encounters ----

  function encounterConditions(enc) {
    const def = encounterTypes[enc.type];
    return [
      ...(def?.implicitConditions?.(enc) ?? []),
      ...peacefulConditions(enc),
      ...(enc.once ? [{ type: 'notSeen', encounter: enc.id }] : []),
      ...(enc.oncePerDay ? [{ type: 'notSeenToday', encounter: enc.id }] : []),
      ...(enc.conditions ?? []),
    ];
  }

  /**
   * A faction with "peacefulAt" (e.g. "friendly") doesn't pick fights with a party it likes that much: a battle
   * encounter whose monsters all belong to it only comes up below that standing. Battles marked "provoked": true
   * (caught stealing, an insult…) still happen.
   */
  function peacefulConditions(enc) {
    if (enc.type !== 'battle' || enc.provoked) return [];
    const ids = [...(enc.monsters ?? []).map((m) => m?.id), ...encounterTable(db, enc).map((m) => m?.id), enc.first].filter(Boolean);
    const factions = new Set(ids.map((id) => db.monsters?.[id]?.faction ?? null));
    if (factions.size !== 1) return [];
    const [faction] = factions;
    const at = RANK_VALUES[db.factions?.[faction]?.peacefulAt];
    return faction && at != null ? [{ type: 'reputation', faction, max: at - 1 }] : [];
  }

  /** The location's encounter table, filtered to what can happen right now. */
  function availableEncounters() {
    return eventEncounterRows(db, state, state.location, stateEncounterRows(db, state, state.location, currentLocation()?.encounters ?? [])).filter((row) => {
      const enc = db.encounters[row.id];
      return enc && checkAll(state, row.conditions, { db }) && checkAll(state, encounterConditions(enc), { db });
    });
  }

  /**
   * A basic discovery (a "path" encounter with no conditions of its own) is rare at first and grows likelier with every
   * Explore at this location since the last discovery here: chance = explores ÷ DISCOVERY_RAMP, so about 25 Explores
   * on average (13% within 10, 57% within 25, 99% within 60). Other encounters, conditional discoveries included, are
   * picked by weight as usual.
   */
  function isBasicDiscovery(row) {
    const enc = db.encounters[row.id];
    return enc?.type === 'path' && !(enc.conditions?.length) && !(row.conditions?.length);
  }
  /**
   * Which basic discovery it is: one that leads onward (to another explorable location, or to a non-explorable place such
   * as a city gate that connects to another explorable one) weighs ONWARD_DISCOVERY_WEIGHT, a sub-location weighs 1.
   * The encounter row's own weight doesn't count here.
   */
  function discoveryWeight(row) {
    return leadsOnward(db, db.encounters[row.id]?.to, state.location) ? Number(db.game?.onwardDiscoveryWeight ?? ONWARD_DISCOVERY_WEIGHT) : 1;
  }
  // The same encounter never comes up twice in a row: the last Explore's roll is left out of this one (unless it's
  // the only thing that could happen here).
  function pickExploreEncounter() {
    const all = availableEncounters();
    const last = state.lastExploreRoll;
    const rows = last && all.some((r) => r.id !== last) ? all.filter((r) => r.id !== last) : all;
    const since = (state.sinceDiscovery ??= {});
    const n = (since[state.location] = (since[state.location] ?? 0) + 1);
    const basic = rows.filter(isBasicDiscovery);
    const ramp = Number(db.game?.discoveryRamp ?? DISCOVERY_RAMP);
    const row = basic.length && random() < n / ramp + pathfindingBonus(db, state) ? weightedPick(basic, discoveryWeight) : weightedPick(rows.filter((r) => !isBasicDiscovery(r)));
    if (row && db.encounters[row.id]?.type === 'path') since[state.location] = 0;
    state.lastExploreRoll = row?.id ?? null;
    return row;
  }

  function explore() {
    if (state.battle || !canExplore() || (state.scene && !sceneOpen())) return;
    if (state.scene && !leaveOpenScene()) { commit(); return; } // walking away from a non-blocking encounter
    state.exploresHere = (state.exploresHere ?? 0) + 1; // counts toward travel distances
    // A Wayfarer's Compass and the like: a chance this Explore counts twice toward travel distances (the party's best).
    const twice = Math.max(0, ...pcsOf(state).map((pc) => Number(derive(playerSheet(db, pc)).exploreBonus ?? 0)));
    const madeGoodTime = twice > 0 && random() < twice;
    if (madeGoodTime) state.exploresHere += 1;
    state.party.explores = (state.party.explores ?? 0) + 1; // quest time limits counted in Explores
    (state.explored ??= {})[state.location] = (state.explored[state.location] ?? 0) + 1; // the Archive's Places
    state.log = []; // each Explore starts on a clean screen
    if (madeGoodTime) ctx.log('🧭 {Party} makes good time: this Explore counts twice toward travel distances.', 'system');
    exploreFinds(ctx, pcsOf(state), madeGoodTime, (table) => giveDrops(ctx, rollLootCall(db, { table }, random, 0, state))); // feats (feats.js)
    state.remains = null; // the last battle's remains are left behind
    if (!regenTick()) { commit(); return; } // collapsed (e.g. poison) — woke up somewhere else
    burnLight(ctx); // dark zones: the lamps burn down (light.js)
    burnBreath(ctx); // underwater: breath runs down (breath.js)
    if (mazeStep(ctx)) { commit(); return; } // lost in a maze: this Explore is spent finding the way (maze.js)
    const struck = applyHazards(ctx); // the weather's toll on the road (hazards.js)
    const shelterEnc = struck.find((h) => h.encounter && db.encounters?.[h.encounter])?.encounter;
    const row = shelterEnc ? { id: shelterEnc } : pickExploreEncounter(); // a squall: seek shelter first
    if (row) startEncounter(row.id);
    else ctx.log(currentLocation()?.emptyText ?? '{Party} looks around but finds nothing of interest.', 'system');
    commit();
  }

  function startEncounter(id) {
    const enc = db.encounters[id];
    const def = enc && encounterTypes[enc.type];
    if (!def) return ctx.log(`(Encounter "${id}" is missing or has an unknown type)`, 'error');

    state.seen[id] = (state.seen[id] ?? 0) + 1;
    (state.seenOn ??= {})[id] = dayKey(); // for "oncePerDay" encounters
    state.remains = null;
    recordEncounter(db, state, id); // quest "encounter" goals
    // A random stranger (strangers.js): rolled now, and named in the text and choices, here and in the encounters this one
    // leads into (a test of the recruit, say), including lines logged later in the scene (state.sceneStranger).
    const stranger = enc.stranger ? rollStranger(db, state, typeof enc.stranger === 'object' ? enc.stranger : {})
      : strangerChain(db).has(id) ? state.sceneStranger ?? state.stranger ?? null : null;
    if (stranger) { if (enc.stranger) state.stranger = stranger; state.sceneStranger = stranger; } else delete state.sceneStranger;
    const scene = def.start(ctx, enc);
    if (stranger) {
      scene.text = fillStranger(db, scene.text, stranger);
      scene.choices = (scene.choices ?? []).map((c) => ({ ...c, label: fillStranger(db, c.label, stranger), text: fillStranger(db, c.text, stranger) }));
    }
    ctx.log(scene.text, 'narration', scene.icon ?? { kind: 'encounters', id });
    applyEffects(ctx, enc.effects);
    applyEffects(ctx, scene.effects);

    // An NPC of a faction the party is Hated (or worse) with attacks instead of talking.
    const npc = enc.type === 'story' && scene.npc && db.npcs?.[scene.npc];
    if (npc && isHostile(db, state, npc)) {
      state.scene = null;
      hostileNpcAttacks(npc, id);
      return;
    }

    if (scene.battle) {
      state.scene = null;
      // One on one: the player picks who fights (a single living PC just goes in).
      if (scene.battle.duel) {
        const fighters = livingPcs(state);
        if (fighters.length > 1) {
          state.scene = { encounterId: id, blocking: true, pendingDuel: scene.battle,
            choices: fighters.map((pc) => ({ label: `${pc.name} fights`, duelist: pcKey(pc), echo: false })) };
          ctx.log('Who steps in to fight, alone?', 'system');
          return;
        }
        startBattle(ctx, { ...scene.battle, encounterId: id, duel: fighters[0] ? pcKey(fighters[0]) : 'p' });
        return;
      }
      startBattle(ctx, { ...scene.battle, encounterId: id });
      return;
    }

    // A Story Challenge runs inside the scene, so everything that waits for a scene to end waits for it too.
    if (scene.challenge) {
      state.scene = { encounterId: id, npc: scene.npc ?? null, choices: [], challenge: scene.challenge };
      return;
    }

    const choices = (scene.choices ?? [])
      .filter((c) => checkAll(state, c.conditions, { db }))
      .map(({ conditions, ...choice }) => choice);
    const offered = choices.length ? choices : [{ label: 'Continue', echo: false }];
    state.scene = {
      encounterId: id,
      npc: scene.npc ?? null, // shown in the creature sidebar while the scene lasts
      choices: offered,
      ...(isBlocking(scene.blocking ?? enc.blocking, offered) ? {} : { blocking: false }),
    };
  }

  /**
   * Must the party answer this encounter before exploring or travelling on? "blocking": true / false on the encounter;
   * left out, it's blocking unless one of the choices on offer is a plain way out (no effects, no next encounter, no TU),
   * like "Move on", since leaving then changes nothing.
   */
  function isBlocking(setting, offered) {
    if (setting === true || setting === 'true') return true;
    if (setting === false || setting === 'false') return false;
    return !offered.some((c) => !(c.effects ?? []).length && !c.next && !Number(c.tu ?? 0) && !c.stay);
  }

  /** Is the current scene an encounter the party may simply walk away from (Explore / Travel straight from it)? */
  function sceneOpen() {
    return Boolean(state.scene && state.scene.blocking === false && !state.scene.challenge && !state.battle);
  }

  /** Walk away from a non-blocking encounter, as "Move on" would. False if something else then starts. */
  function leaveOpenScene() {
    if (!sceneOpen()) return !state.scene;
    state.scene = null;
    startQueued();
    return !state.scene && !state.battle;
  }

  function choose(index) {
    const scene = state.scene;
    const choice = scene?.choices[index];
    if (!choice) return;
    // A choice can cost TU ("tu": 1), paid by the party leader.
    const tu = Math.max(0, Number(choice.tu ?? 0));
    if (tu > 0) {
      const payer = leaderOf(state);
      accrueTime(payer);
      if (Math.floor(payer.tu ?? 0) < tu) { ctx.log(`Not enough TU (needs ${tu}). TU come back over time (1 per hour).`, 'error'); commit(); return; }
      spendTu(payer, tu);
    }
    state.scene = null;
    if (choice.duelist && scene.pendingDuel) { // the fighter for a one-on-one bout
      const pc = memberByKey(state, choice.duelist)?.who;
      ctx.log(`» ${pc?.name ?? 'The fighter'} steps in.`, 'choice');
      startBattle(ctx, { ...scene.pendingDuel, encounterId: scene.encounterId, duel: choice.duelist });
      commit();
      return;
    }
    if (choice.echo !== false) ctx.log(`» ${choice.label}`, 'choice');
    ctx.log(choice.text);
    applyEffects(ctx, choice.effects);
    if (choice.next) { delete state.queuedEncounter; startEncounter(choice.next); } else startQueued();
    // "stay": true keeps the object open afterwards (another roll of the dice…).
    if (choice.stay && scene.object && !state.scene && !state.battle && objectsHere().includes(scene.object)) openObjectScene(scene.object, scene.returnTo ?? null);
    if (choice.stay && scene.npc && !scene.encounterId && !state.scene && !state.battle && npcsHere().includes(scene.npc)) openNpcScene(scene.npc);
    // Done with an object opened from an encounter: back to that encounter.
    if (scene.returnTo && !state.scene && !state.battle && db.encounters[scene.returnTo.encounterId]) state.scene = scene.returnTo;
    commit();
  }

  // ---- Story Challenges ----

  /** The running Story Challenge (or null): the run, its encounter, and the current step's options. */
  function challenge() {
    const run = state.scene?.challenge;
    if (!run) return null;
    return { run, enc: db.encounters[run.id], ...stepOptions(ctx, run) };
  }

  /** Attempt the current step with a PC (roster key; optional when only one PC can). */
  function attemptChallenge(key = null) {
    const run = state.scene?.challenge;
    if (run && !run.outcome && attemptStep(ctx, run, key)) commit();
  }

  /** Pick an option of the current decision step. */
  function chooseChallengeOption(index) {
    const run = state.scene?.challenge;
    if (run && !run.outcome && chooseOption(ctx, run, index)) commit();
  }

  /** After a Story Challenge ends: close it (and go on to the encounter it leads to, if any). */
  function finishChallenge() {
    const run = state.scene?.challenge;
    if (!run?.outcome) return;
    state.scene = null;
    // An outcome's "next", else an encounter its effects queued ({ "type": "startEncounter" } in onSuccess/onFailure).
    if (run.next) { delete state.queuedEncounter; startEncounter(run.next); } else startQueued();
    commit();
  }

  // ---- Combat ----

  function battleOptions() {
    return playerOptions(state.battle, db, state);
  }
  /** Quest deliveries the party can hand over here ("🎒 Drop off the satchel"). */
  function deliveries() {
    return state.battle || state.scene ? [] : deliveriesHere(db, state);
  }
  function deliverHere(questId, goalNo) {
    if (state.battle || state.scene) return 'Not now.';
    const err = deliver(ctx, questId, goalNo);
    if (!err) { startQueued(); commit(); } // a hand-over can lead straight into an encounter (startEncounter in its effects)
    return err;
  }
  /** Let the party's behaviors fight the rest of the battle (until it ends or a "stop" behavior hands back control). */
  function autoBattle() {
    if (startAutoBattle(ctx)) { if (!state.battle) startQueued(); commit(); }
  }
  /** Tutorial tips (ui/tutorial.js): mark tip groups as seen; turn tips on (from the start again) or off. */
  function tutorialSeen(keys) {
    const t = (state.tutorial ??= { seen: {} });
    for (const k of keys) (t.seen ??= {})[k] = true;
    commit();
  }
  function setTutorial(on) {
    state.tutorial = on ? { seen: {} } : { ...(state.tutorial ?? {}), off: true };
    commit();
  }
  /** A PC's or pet's behaviors (null = the defaults), and setting them: game.setBehaviors(list, key). */
  function behaviorsFor(key = null) { const w = who(key); return isCompanionNpc(w) ? companionBehaviorsOf(w, db.companions?.[w.template]) : w?.behaviors ?? null; }
  function setBehaviors(list, key = null) {
    const w = who(key);
    if (!w) return;
    if (companionLock(w)) return companionLock(w);
    if (Array.isArray(list) && list.length) w.behaviors = structuredClone(list); else delete w.behaviors;
    commit();
  }
  /** Basic actions that can't be used right now, and why (for greyed-out cards). */
  function blockedActions() {
    return blockedBasics(state.battle, db);
  }

  function act(actionId, targetUid = null) {
    if (playerAct(ctx, actionId, targetUid)) {
      // A battle's "onVictory" can lead into another encounter (a caravan's next ambush, a raid's second wave).
      if (!state.battle) startQueued();
      commit();
    }
  }

  /**
   * Sidebar markers for an NPC or room object: quests to offer, quests ready to finish, and training.
   * { offers, finish, trains: [class names], teaches: true/false, sells: true/false (a shop with wares today) }
   */
  /**
   * What an NPC offers the party right now: { trains: [class ids], teaches, sells }. A class shows only once it is
   * unlocked (its "conditions", and the trainer's "trainsConditions"); skills only once the teacher's "teachesSkills"
   * conditions hold; a shop only while it has something for sale. Locked or empty services aren't shown at all.
   */
  function npcServices(id) {
    const npc = db.npcs?.[id];
    // Only what they'd offer the party in person: someone who isn't around yet (their "conditions") or is hostile offers nothing.
    if (!npc || !checkAll(state, npc.conditions, { db }) || isHostile(db, state, npc)) return { trains: [], teaches: false, sells: false };
    const trains = npc.trains?.length && checkAll(state, npc.trainsConditions, { db })
      ? npc.trains.filter((c) => db.classes?.[c] && checkAll(state, db.classes[c].conditions, { db })) : [];
    const t = teacherOf(db, id);
    const teaches = Boolean(t) && checkAll(state, t.conditions, { db });
    const sells = Boolean(npc.shop) && (shopInfo(db, state, id)?.offers?.length ?? 0) > 0;
    return { trains, teaches, sells };
  }

  function serviceMarks(kind, id) {
    if (kind === 'objects') return { offers: objectQuests(db, state, id).offers.length, finish: 0, trains: [], teaches: false, sells: false };
    const npc = db.npcs?.[id];
    if (!npc || isHostile(db, state, npc)) return null;
    const q = npcQuests(db, state, id);
    const sv = npcServices(id);
    return { offers: q.offers.length, finish: q.turnIns.filter((qid) => isReady(db, state, qid)).length, trains: sv.trains.map((c) => label(db.classes[c], c)), teaches: sv.teaches, sells: sv.sells };
  }

  /** Everyone "in the room", for the sidebar: the battle's combatants, or you (and an NPC you're talking to). */
  function roster() {
    // Party members who are Dead don't fight, but still show (greyed out, marked Dead).
    const deadRows = partyMembers(state).filter((m) => m.dead).map(memberRow);
    // The party leader always comes first (then everyone else in their usual order).
    const lead = keyOf(state, leaderOf(state));
    const leaderFirst = (rows) => { const i = rows.findIndex((r) => r.key === lead); return i > 0 ? [rows[i], ...rows.slice(0, i), ...rows.slice(i + 1)] : rows; };
    if (state.battle) return [...leaderFirst(battleRoster(state.battle)), ...deadRows];
    const list = leaderFirst(partyMembers(state).map(memberRow));
    const npc = state.scene?.npc && db.npcs?.[state.scene.npc];
    if (npc) {
      const d = derive(creatureSheet(npc));
      list.push({ key: 'npc', kind: 'npcs', id: npc.id, name: npc.name ?? npc.id, side: 'neutral', level: d.level, hp: d.maxHp, maxHp: d.maxHp, mp: d.maxMp, maxMp: d.maxMp, buffs: grantedBuffs(npc, { innate: true }), marks: serviceMarks('npcs', npc.id),
        note: npcsHere().includes(npc.id) ? '💬 Talking' : null });
    }
    // NPCs who live here (a location's "npcs"): shown with a Talk button while nothing else is going on.
    for (const id of npcsHere()) {
      if (id === npc?.id) continue;
      const r = db.npcs[id];
      const d = derive(creatureSheet(r));
      list.push({ key: `resident:${id}`, kind: 'npcs', id, name: r.name ?? id, side: 'neutral', level: d.level, hp: d.maxHp, maxHp: d.maxHp, mp: d.maxMp, maxMp: d.maxMp,
        buffs: grantedBuffs(r, { innate: true }), talk: browsing() && state.scene?.npc !== id, note: state.scene?.npc === id && !state.scene.encounterId ? '💬 Talking' : null, marks: serviceMarks('npcs', id) });
    }
    // Room objects here: no stats, just an Interact button (or "Examining" while the party is at it).
    for (const id of objectsHere()) {
      const o = db.objects[id];
      list.push({ key: `object:${id}`, kind: 'objects', id, name: o.name ?? id, side: 'neutral', object: true,
        interact: canInteract(id), note: state.scene?.object === id ? '👀 Examining' : null, marks: serviceMarks('objects', id) });
    }
    // Companions waiting here (back at their own home after falling, or left at Home): they can rejoin.
    for (const pc of companionsWaitingHere(db, state)) {
      const d = derive(playerSheet(db, pc));
      list.push({ key: `waiting:${pc.id}`, kind: 'player', id: pc.id, name: pc.name, side: 'neutral', level: d.level, hp: pc.hp, maxHp: d.maxHp, mp: pc.mp, maxMp: d.maxMp,
        buffs: [], icon: pc.icon, rejoin: !state.battle && !state.scene, note: '⏳ Waiting to rejoin the party' });
    }
    // Companions for hire at a tavern here (not already with the party): talk to them to hire them.
    for (const id of forHire()) {
      const tpl = db.companions[id];
      const d = derive(creatureSheet(tpl));
      const info = hireInfo(db, state, id);
      const talking = state.scene?.hire === id;
      list.push({ key: `hire:${id}`, kind: 'companions', id, name: tpl.name ?? id, side: 'neutral', level: d.level, hp: d.maxHp, maxHp: d.maxHp, mp: d.maxMp, maxMp: d.maxMp,
        buffs: [], talk: browsing() && !talking,
        note: talking ? '💬 Talking' : info.free ? '🤝 Would join for free' : `📜 For hire: ${info.price} ${label(db.items?.[info.currency], info.currency)}` });
    }
    // NPCs travelling with the party (escort quests). They don't fight.
    for (const id of state.party.followers ?? []) {
      const f = db.npcs?.[id];
      if (!f || id === npc?.id) continue;
      const d = derive(creatureSheet(f));
      list.push({ key: `follower:${id}`, kind: 'npcs', id, name: f.name ?? id, side: 'ally', level: d.level, hp: followerHp(id), maxHp: d.maxHp, mp: d.maxMp, maxMp: d.maxMp, buffs: grantedBuffs(f, { innate: true }), status: null, note: '🧭 Following' });
    }
    for (const [i, c] of (state.party.companions ?? []).entries()) {
      const m = db.monsters?.[c.id];
      if (!m) continue;
      const d = derive(creatureSheet(m, { level: c.level }));
      list.push({ key: `companion:${i}`, kind: 'monsters', id: c.id, name: `${m.name ?? c.id} (summoned)`, side: 'ally', level: c.level, hp: Math.min(c.hp ?? d.maxHp, d.maxHp), maxHp: d.maxHp, mp: d.maxMp, maxMp: d.maxMp,
        buffs: grantedBuffs(m, { innate: true }), note: `🐾 ${c.battles} battle${c.battles === 1 ? '' : 's'} left` });
    }
    return list;
  }

  /** A sidebar row for a PC or pet (outside battle, or Dead during one). */
  function memberRow(m) {
    const d = derive(playerSheet(db, m));
    const pet = m.isPet;
    const owner = pet ? partyPcs().find((pc) => petIdsOf(pc).includes(m.id)) : null;
    return {
      key: keyOf(state, m), kind: pet ? 'monsters' : 'player', id: pet ? (db.pets?.[m.template]?.monster ?? m.template) : (m === state.player ? MAIN_ID : m.id),
      name: m.name, side: 'player', level: d.level, hp: m.dead ? 0 : m.hp, maxHp: d.maxHp, mp: m.mp, maxMp: d.maxMp,
      buffs: activeBuffs(db, live(m)), controlled: !m.npc, companionNpc: Boolean(m.npc), pet: pet ? m.id : null, icon: pet ? null : m.icon,
      dead: Boolean(m.dead), status: m.dead ? '💀 Dead' : null,
      // TU, for the sidebar: player characters only (NPC companions and pets don't spend TU).
      tu: pet || m.npc ? null : { tu: Math.floor(m.tu ?? 0), max: tuMaxOf(m), nextIn: msUntilNextTu(m) },
      note: pet && owner ? `🐾 ${owner.name}'s pet` : m.hire ? (m.hire.free ? '🤝 Companion (friend)' : '📜 Companion (hired)') : m.npc ? '🤝 Companion' : null,
    };
  }

  // ---- Followers (escorted NPCs) ----

  const followerMax = (id) => derive(creatureSheet(db.npcs[id])).maxHp;
  /** A follower's current HP (stored after a fight; full if missing). */
  function followerHp(id) {
    const max = followerMax(id);
    return Math.min(max, state.party.followerHp?.[id] ?? max);
  }
  const hurtFollowers = () => (state.party.followers ?? []).filter((id) => db.npcs?.[id] && followerHp(id) < followerMax(id));
  function healFollowers(fully) {
    if (fully) for (const c of state.party.companions ?? []) delete c.hp; // summoned creatures heal fully on a rest
    for (const id of hurtFollowers()) {
      const regen = derive(creatureSheet(db.npcs[id])).hpRegen;
      const hp = fully ? followerMax(id) : Math.min(followerMax(id), followerHp(id) + regen);
      if (hp >= followerMax(id)) delete state.party.followerHp[id];
      else state.party.followerHp[id] = hp;
    }
  }

  // ---- Game ----

  /**
   * Start over. newGame({ create: true }) first shows character creation (name, gender, race) when the content has
   * playable races; createCharacter() then begins the game. newGame() / newGame({ name, gender, race }) begins at once.
   */
  function newGame(choices = {}) {
    // From the menu: a brand-new character in its own save slot (the others are kept).
    if (choices.slot) {
      if (state?.creating) dropUnfinished(); // only one unfinished character at a time
      newCharacterSlot();
    }
    state = newState(db, choices);
    state.driftSeed = Math.random().toString(36).slice(2, 10); // this save's own sky (drift.js)
    if (choices.create && playableRaces().length) { state.creating = true; commit(); return; }
    beginGame();
  }

  function beginGame() {
    if (db.config.intro) ctx.log(db.config.intro, 'system');
    enterLocation(state.location);
    commit();
  }

  // ---- Characters (save slots, see state.js) ----

  /** The saved characters, for the menu: { active, slots: [{ id, name, race, level, location, creating? }] }. */
  const characters = () => listCharacters();

  /** Take up a fresh copy of the save (synced from another device): no saving, just show it. */
  function replaceState(fresh, note = null) {
    if (!fresh) return;
    state = fresh;
    repairState();
    if (note) ctx.log(note, 'system');
    onChange?.();
  }

  /** Forget the active slot if its character was never finished (creation abandoned). */
  function dropUnfinished() {
    const { active } = listCharacters();
    if (active && state?.creating) deleteCharacter(active);
  }

  /** Play another saved character. Returns an error message or null. */
  function switchCharacter(id) {
    const { active, slots } = listCharacters();
    if (id === active) return null;
    if (!slots.some((s) => s.id === id)) return 'Unknown character.';
    if (state?.creating) dropUnfinished(); else save(state);
    const loaded = selectCharacter(id);
    if (!loaded) return "That character's save can't be read.";
    state = loaded;
    repairState();
    commit();
    return null;
  }

  /** Cancel creating a new character: back to the previous one (if there is one). */
  function cancelCreation() {
    if (!state.creating) return null;
    dropUnfinished();
    const next = listCharacters().slots.find((s) => !s.creating);
    if (!next) return 'There is no other character to go back to.';
    const loaded = selectCharacter(next.id);
    if (!loaded) return "That character's save can't be read.";
    state = loaded;
    repairState();
    commit();
    return null;
  }

  /** Delete another saved character for good (not the one being played). */
  function removeCharacter(id) {
    if (id === listCharacters().active) return "The character being played can't be deleted. Switch to another first.";
    deleteCharacter(id);
    onChange?.();
    return null;
  }

  /**
   * Items that were replaced by others: old saves get the new ones. { old id: [new id, how many per old one] }
   * (Throwing Knives, equippable, became the consumable Throwing Knife.)
   */
  const REPLACED_ITEMS = { throwing_knives: ['throwing_knife', 3] };
  function replaceOldItems() {
    const give = (oldId, n) => {
      const [to, per] = REPLACED_ITEMS[oldId];
      if (n > 0 && db.items?.[to]) state.inventory[to] = (state.inventory[to] ?? 0) + n * per;
    };
    const baseOf = (id) => String(id).split('#')[0];
    for (const [id, n] of Object.entries(state.inventory ?? {})) {
      if (!REPLACED_ITEMS[baseOf(id)]) continue;
      delete state.inventory[id];
      delete state.gear?.[id];
      give(baseOf(id), n);
    }
    for (const who of [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})]) {
      for (const [slot, id] of Object.entries(who?.equipment ?? {})) {
        if (!id || !REPLACED_ITEMS[baseOf(id)]) continue;
        delete who.equipment[slot];
        delete who.equipCharges?.[slot];
        delete state.gear?.[id];
        give(baseOf(id), 1);
      }
    }
  }

  /** Races a new character can choose. */
  const playableRaces = () => choosableRaces(db);

  /** Character creation: { name, gender, race } → begins the game. Returns an error message or null. */
  function createCharacter({ name, gender, race } = {}) {
    if (!state.creating) return 'The game has already begun.';
    const n = String(name ?? '').trim();
    if (!n) return 'The character needs a name.';
    if (n.length > 24) return 'That name is too long (24 letters at most).';
    if (!playableRaces().includes(race)) return 'Choose a race.';
    if (db.races[race]?.genderless) gender = null;
    else if (!GENDERS[gender]) return 'Choose a gender.';
    state.player = { ...newPlayer(db, { name: n, gender, race }), tu: state.player.tu, tuUpdatedAt: state.player.tuUpdatedAt };
    delete state.creating;
    beginGame();
    return null;
  }

  // A save can point at content that has since been renamed or removed.
  // ---- Time units & resting ----

  /** Called every minute and on load: add TU earned in real time, and expire timed buffs. */
  function tickTime() {
    const tu = partyPcs().reduce((n, pc) => n + accrueTime(pc), 0) > 0;
    const buffs = !state.battle && tickPlayerBuffs('time');
    const quests = checkTimers(ctx); // quests whose real-time limit ran out
    const contracts = checkContracts(ctx);
    if (tu || buffs || quests || contracts) commit();
  }

  /**
   * One "round" outside battle (on Explore and travel): regenerate HP/MP, tick round-based buffs,
   * then fire "round" procs (poison, regeneration...) just like at the start of a battle round.
   * Returns false if the player collapsed (0 HP) and was sent to the respawn point.
   */
  function regenTick() {
    const alive = partyMembers(state).filter((m) => !m.dead);
    for (const m of alive) regenerate(m, db);
    healFollowers(false);
    tickPlayerBuffs('rounds');
    for (const m of alive) {
      const sheet = playerSheet(db, m);
      if (!sheet.procs.some((proc) => proc.on === 'round')) continue;
      // Procs work on combatant-shaped objects: use a stand-in, then copy the results back.
      withStandIn(m, (me, battle) => triggerProcs(ctx, battle, me, 'round', null), { minHp: 0 });
      if (m.hp > 0) continue;
      // Collapsed outside battle (e.g. poison): like falling in battle.
      if (!m.isPet && m.npc) companionFalls(ctx, m); // a companion recovers at its own home (party.js)
      else { m.dead = true; m.hp = 0; ctx.log(`💀 ${m.name} is Dead until revived.`, 'hurt'); }
    }
    if (livingPcs(state).length || partyPets(state).some((p) => !p.dead)) return true;

    // Everyone collapsed: same as losing a fight.
    partyDefeated(ctx);
    reviveAll(ctx, DEFEAT_HP_FRACTION);
    ctx.log(partyPcs().length > 1 ? 'Some time later the party wakes up at Home, battered but alive.' : `Some time later ${leaderOf(state).name} wakes up, battered but alive.`, 'system');
    enterLocation(homeLocation(db, state));
    return false;
  }

  /** Tick the player's stored buffs outside battle. Returns true if any ran out. */
  function tickPlayerBuffs(unit) {
    let any = false;
    for (const m of partyMembers(state)) {
      const expired = tickBuffs(db, (m.buffs ??= []), unit);
      const whose = `${m.name}'s`;
      for (const x of expired) {
        const name = db.buffs?.[x.id]?.name ?? x.id;
        ctx.log(x.gone ? `${whose} ${name} wears off.` : `${whose} ${name} weakens (−${x.lost} stack${x.lost === 1 ? '' : 's'}).`, 'buff');
      }
      if (expired.length) any = true;
    }
    if (any) clampToMax();
    return any;
  }

  /** The party's player characters (every PC has their own TU). */
  function partyPcs() {
    return pcsOf(state);
  }
  const pcName = (pc) => pc.name;
  const isHurt = (pc) => { const d = derive(playerSheet(db, pc)); return !pc.dead && (pc.hp < d.maxHp || pc.mp < d.maxMp); };
  /** A PC or pet from an id, roster key or object (default: the main character). */
  const who = (x) => (x == null ? leaderOf(state) : memberByKey(state, x)?.who ?? null); // no one named: the party leader
  const inParty = (pc) => Boolean(pc) && partyPcs().includes(pc); // with the party (not left at Home)
  function healPc(pc) {
    const d = derive(playerSheet(db, pc));
    pc.hp = d.maxHp;
    pc.mp = d.maxMp;
  }

  /**
   * Can the party (or one character, pc) rest here, and what would it cost each of them?
   * A party rest costs every PC REST_COST TU (free at a Sanctuary) and heals everyone, escorted NPCs too.
   * A character's own rest (from their character page) costs and heals only them.
   */
  function restInfo(pc = null) {
    const who = pc ? [pc] : livingPcs(state);
    who.forEach((x) => accrueTime(x));
    const sanctuary = Boolean(currentLocation()?.sanctuary);
    const cost = sanctuary ? 0 : REST_COST;
    const healthy = !who.some(isHurt) && (pc || (!hurtFollowers().length && ![...partyPets(state), ...partyCompanions(state)].some(isHurt)));
    const short = who.filter((x) => x.tu < cost);
    let reason = null;
    if (state.battle || state.scene) reason = 'Finish the current encounter first.';
    else if (isCompanionNpc(pc)) reason = `${pc.name} is a companion: they rest when the party rests.`;
    else if (pc?.dead) reason = 'Resting won\'t bring back the Dead.';
    else if (healthy) reason = pc ? 'Already fully rested.' : 'The party is already fully rested.';
    else if (short.length) reason = pc || partyPcs().length === 1
      ? `Not enough time units (need ${cost}).`
      : `${short.map(pcName).join(', ')} ${short.length === 1 ? 'needs' : 'need'} ${cost} TU (they can still rest on their own).`;
    return { ok: !reason, reason, cost, sanctuary };
  }

  function rest(pcIn = null) {
    const pc = pcIn == null ? null : who(pcIn);
    const info = restInfo(pc);
    if (!info.ok) return info.reason;
    const resting = pc ? [pc] : livingPcs(state);
    for (const x of resting) { spendTu(x, info.cost); healPc(x); }
    if (!pc) { healFollowers(true); for (const m of [...partyPets(state), ...partyCompanions(state)]) if (!m.dead) healPc(m); }
    const paid = info.cost ? ` (−${info.cost} TU${resting.length > 1 ? ' each' : ''})` : '';
    if (pc && partyPcs().length > 1) ctx.log(`${pcName(pc)} rests${paid} and is fully restored.`, 'rest');
    else ctx.log(info.sanctuary
      ? '{Party} rests in the safety of the sanctuary and is fully restored.'
      : `{Party} makes camp and rests${paid}, fully restored.`, 'rest');
    commit();
    return null;
  }

  /**
   * At a Sanctuary the party can bring back all its Dead, free: party members, PCs left at Home and every pet.
   * They come back at full health. { dead: [who], reason } (reason = why it can't be done; null with nobody Dead too).
   */
  function sanctuaryReviveInfo() {
    if (!currentLocation()?.sanctuary) return { dead: [], reason: 'Only at a Sanctuary.' };
    const all = new Set([...partyMembers(state), ...companionsAtHome(state), ...Object.values(state.pets ?? {})]);
    const dead = [...all].filter((m) => m?.dead);
    let reason = null;
    if (!dead.length) reason = 'No one is Dead.';
    else if (state.battle || state.scene) reason = 'Finish the current encounter first.';
    return { dead, reason };
  }

  function sanctuaryRevive() {
    const info = sanctuaryReviveInfo();
    if (info.reason) return info.reason;
    for (const m of info.dead) reviveMember(ctx, m, 1);
    ctx.log('🕯️ {Party} prays at the sanctuary, and the Dead rise again.', 'levelup');
    commit();
    return null;
  }

  // ---- Quests ----

  /** The NPC you're talking to (in a conversation scene), or null. */
  function currentNpc() {
    return (state.scene?.npc && db.npcs?.[state.scene.npc]) || null;
  }

  /** Quests the NPC you're talking to has for you: { offers, turnIns, given } (quest ids). */
  function questsHere() {
    const npc = currentNpc();
    if (!npc && state.scene?.object) return objectQuests(db, state, state.scene.object);
    return npc ? npcQuests(db, state, npc.id) : { offers: [], turnIns: [], given: [] };
  }

  /** Accept / complete quests with the NPC you're talking to; abandon from anywhere (not in battle). */
  function questAction(fn) {
    if (state.battle) return 'Not during a battle.';
    const err = fn();
    if (!err) {
      clampToMax();
      // A quest's rewards can lead straight into an encounter ("startEncounter", e.g. a recruit waiting to meet the party):
      // the talk scene closes and the encounter starts.
      if (state.queuedEncounter && !state.battle) { state.scene = null; startQueued(); }
      commit();
    }
    return err;
  }
  const accept = (id) => questAction(() => (questsHere().offers.includes(id) ? acceptQuest(ctx, id) : 'Talk to the quest giver first.'));
  const complete = (id) => questAction(() => (currentNpc() ? completeQuest(ctx, id, currentNpc().id) : 'Talk to the right person first.'));
  const abandon = (id) => questAction(() => abandonQuest(ctx, id));
  // Talents (talents.js): swap them on the Talents screen. Returns an error message or null.
  const talentAction = (fn) => { const err = fn(); if (!err) commit(); return err; };

  // ---- Shops ----

  /** The shop of the NPC you're talking to, or null: { npc, currency, have, offers, sales, … } (see shop.js). */
  function currentShop() {
    const npc = currentNpc();
    return npc?.shop && npcServices(npc.id).sells ? shopInfo(db, state, npc.id) : null; // no shop with nothing for sale
  }
  function shopAction(fn) {
    if (state.battle || !currentShop()) return 'Talk to a shopkeeper first.';
    const err = fn(currentNpc().id);
    if (!err) commit();
    return err;
  }
  const buy = (itemId, opts = {}) => shopAction((npcId) => buyItem(ctx, npcId, itemId, opts)); // opts.special: a modified copy
  const sell = (itemId) => shopAction((npcId) => sellItem(ctx, npcId, itemId));
  const sellJunk = () => shopAction((npcId) => sellAllJunk(ctx, npcId));

  // ---- Skills ----
  // Every skill call takes the character using it (default: the player).

  /** Run battle-style effects on a character outside battle (heal, addBuff…) and story effects. */
  const onPcFor = (pc) => (effects) => asPc(pc, () => onPlayer((me, battle) => applyUseEffects(ctx, battle, me, null, effects), pc));
  /** Run fn with ctx.pc set: story effects ("you" gain a buff, learn a skill…) then work on that character. */
  /** The PC with the best chance to repair this piece now; else the reason nobody can. */
  function bestRepairer(id) {
    const pcs = partyPcs().filter((pc) => !pc.dead);
    const all = pcs.map((pc) => ({ pc, info: repairInfo(db, state, pc, id) }));
    const ready = all.filter((x) => !x.info.reason).sort((a, b) => b.info.chance - a.info.chance);
    if (ready.length) return ready[0];
    const skilled = all.filter((x) => x.info.level >= 1);
    return { reason: (skilled[0] ?? all[0])?.info.reason ?? "That can't be repaired.", skilled: skilled.length > 0 };
  }
  /** Run an action a character performs (gather, craft, use a skill): not for companions, who act on their own. */
  function asActor(pc, fn) {
    return companionLock(pc) ?? asPc(pc, fn);
  }
  function asPc(pc, fn) {
    const before = ctx.pc;
    ctx.pc = pc;
    try { return fn(); } finally { ctx.pc = before; }
  }
  function skillAction(fn) {
    const err = fn();
    if (!err) { clampToMax(); startQueued(); commit(); } // gathering effects can start an encounter
    return err;
  }

  // ---- Classes ----

  /** The NPC you're talking to, if they train any classes (and their "trainsConditions", if any, pass). */
  function currentTrainer() {
    const npc = state.scene?.npc && db.npcs?.[state.scene.npc];
    if (!npc?.trains?.length) return null;
    return npcServices(npc.id).trains.length ? npc : null; // only once one of their classes is unlocked
  }

  /** Why training this class here is impossible right now, or null. */
  function trainingBlocker(classId, pcIn = null) {
    const pc = who(pcIn);
    if (!pc || pc.isPet) return 'Pets can\'t train in classes.';
    if (companionLock(pc)) return `${pc.name} is a companion: they train on their own when the party visits a trainer.`;
    if (state.battle) return "There's no training during a battle.";
    if (!inParty(pc)) return `${pc.name} isn't with the party: they train in person.`;
    const trainer = currentTrainer();
    if (!trainer || !npcServices(trainer.id).trains.includes(classId)) return 'This class needs a trainer who will teach it.';
    const unmet = unmetRequirements(state, db.classes[classId]?.conditions, { db });
    if (unmet.length) return `Requires: ${unmet.join('; ')}.`;
    return trainBlocker(db, pc, classId);
  }

  /** Spend a level point at the current trainer for a level in a class. Returns an error message or null. */
  function train(classId, pcIn = null) {
    const pc = who(pcIn);
    const blocked = trainingBlocker(classId, pc);
    if (blocked) return blocked;
    const cls = db.classes[classId];
    const r = trainClass(db, pc, classId);
    if (r.error) return r.error;
    const short = (k) => ATTRIBUTES[k]?.short ?? k;
    const gains = Object.entries(r.gains).map(([k, v]) => `+${v} ${short(k)}`).join(', ');
    ctx.log(`${pc.name} trains as a ${cls.name ?? classId}: now level ${r.level}.${gains ? ` ${gains}.` : ''}`, 'levelup', { kind: 'classes', id: classId });
    for (const { ability, nth } of abilitiesGainedAt(cls, r.level)) {
      ctx.log(nth > 1 ? `${ability.name ?? 'Ability'} improves (×${nth}).` : `New ability: ${ability.name ?? 'Ability'}.`, 'reward');
    }
    if (cls.onTrain?.length) asPc(pc, () => applyEffects(ctx, cls.onTrain)); // effects of training a level (e.g. what the Guard thinks of it)
    clampToMax();
    commit();
    return null;
  }

  // ---- Using items outside battle ----

  /** Run effects on a character outside battle (via a stand-in combatant), then copy the results back. */
  function onPlayer(run, p = leaderOf(state)) {
    withStandIn(p, run, { minHp: 1 });
  }

  /**
   * A character as they stand right now: in a battle, with their battle buffs (Braced, Bleeding…) in place of the stored
   * ones, so the character sheet's numbers match the fight. Out of battle, the character itself.
   */
  function live(p) {
    if (!state.battle || !p) return p;
    const uid = p === state.player ? 'p' : keyOf(state, p);
    const c = (state.battle.combatants ?? []).find((x) => x.uid === uid);
    return c?.buffs ? { ...p, buffs: c.buffs.filter((b) => !isGranted(b)) } : p;
  }

  /** A combatant-shaped stand-in for a PC or pet (procs and battle effects work on those). */
  function withStandIn(p, run, { minHp = 1 } = {}) {
    const sheet = playerSheet(db, p);
    const d = derive(sheet);
    const main = p === state.player;
    const me = { uid: main ? 'p' : keyOf(state, p), side: 'player', kind: p.isPet ? 'monsters' : 'player', id: main ? MAIN_ID : p.id, name: p.name,
      properName: !main, controlled: true, pet: p.isPet ? p.id : undefined,
      hp: p.hp, maxHp: d.maxHp, mp: p.mp, maxMp: d.maxMp, ap: 0, derived: d, baseSheet: gearSheet(db, p), buffs: activeBuffs(db, p), procs: sheet.procs };
    run(me, { engaged: [], combatants: [me] });
    p.buffs = me.buffs.filter((b) => !isGranted(b));
    p.hp = Math.max(minHp, me.hp);
    p.mp = me.mp;
    clampToMax();
  }

  const revives = (item) => (item?.use?.effects ?? []).some((e) => e?.type === 'revive');
  // A revive with "pets": true (the Pet Refresh potion) only works on Dead pets.
  const revivable = (item) => deadMembers(state).filter((m) => !(item?.use?.effects ?? []).some((e) => e?.type === 'revive' && e.pets) || m.isPet);

  /** Who an inventory item can be used on: [{ key, name }] (party members; the Dead for revive items). */
  // Effects that land on one chosen party member (unless they say "party" or name their own target).
  const TARGETED = new Set(['heal', 'restoreMp', 'addBuff', 'removeBuff', 'dispel', 'learnSpell', 'revive', 'restoreHp', 'cleanse', 'setStance']);
  const targeted = (effects) => (effects ?? []).some((e) => e && ((TARGETED.has(e.type) && !e.party && !e.target)
    || targeted(e.then) || targeted(e.else) || (e.options ?? []).some((o) => targeted(o?.effects)) || targeted(e.effects)));
  /** Does using this item outside battle ask whom to use it on? (Not for things like a map, a quest item or a recall stone.) */
  function useNeedsTarget(itemId) {
    const item = db.items?.[itemId];
    if (!item?.use) return false;
    return revives(item) || targeted(item.use.effects);
  }

  function useTargets(itemId) {
    const item = db.items?.[itemId];
    if (revives(item)) return revivable(item).map((m) => ({ key: keyOf(state, m), name: m.name }));
    return partyMembers(state).filter((m) => !m.dead && (!m.isPet || true)).map((m) => ({ key: keyOf(state, m), name: m === leaderOf(state) ? `${m.name} (leader)` : m.name }));
  }

  /**
   * Use an item from the inventory (not gear) outside battle, on a party member (key; default: the main character,
   * or for revive items the first Dead member). Returns an error message or null.
   */
  function useItem(itemId, targetKey = null) {
    const item = db.items?.[itemId];
    if (state.battle) return 'Use items with the Use Item button during battle.';
    if (item?.type === 'gear') return 'Equip it first: gear can only be used while equipped.';
    if (!usableIn(item, false)) return `The ${item?.name ?? itemId} can't be used here.`;
    const blocked = itemUseBlocker(itemId);
    if (blocked) return blocked;
    const reviving = revives(item);
    const target = targetKey == null ? (reviving ? revivable(item)[0] : leaderOf(state)) : who(targetKey);
    if (reviving && !target?.dead) return revivable(item).length || !(item.use.effects ?? []).some((e) => e?.type === 'revive' && e.pets) ? 'No one in the party is Dead.' : 'No pet in the party is Dead.';
    if (reviving && !revivable(item).includes(target)) return `The ${item.name ?? itemId} only works on pets.`;
    if (!target || (!reviving && target.dead)) return 'They are Dead: revive them first.';
    const spent = spendInventoryCharge(db, state, itemId);
    if (!spent.ok) return spent.reason;
    payUseTu(item);
    const on = target === leaderOf(state) || reviving ? '' : ` on ${target.name}`;
    ctx.log(`{Leader} uses the ${item.name ?? itemId}${on}.${useNote(item, spent)}`, 'special', { kind: 'items', id: itemId });
    if (reviving) {
      ctx.reviveTarget = keyOf(state, target);
      try { applyEffects(ctx, item.use.effects.filter((e) => e?.type === 'revive')); } finally { ctx.reviveTarget = null; }
      const rest = item.use.effects.filter((e) => e?.type !== 'revive');
      if (rest.length && !target.dead) asPc(target, () => onPlayer((me, battle) => applyUseEffects(ctx, battle, me, null, rest), target));
    } else {
      // Bonus healing belongs to whoever uses the item (the leader), not whoever drinks it
      ctx.healingBy = Number(derive(playerSheet(db, leaderOf(state))).healing ?? 0);
      try { asPc(target, () => onPlayer((me, battle) => applyUseEffects(ctx, battle, me, null, item.use.effects), target)); } finally { delete ctx.healingBy; }
    }
    if (isFood(item) && !reviving) { // the eater's palate (foods.js): opinion, taste, variety, milestones, and their buffs
      eatMeal(ctx, itemId, target, null, (fx) => asPc(target, () => onPlayer((me, battle) => applyUseEffects(ctx, battle, me, null, fx), target)));
    }
    useRipe(db, state, itemId);
    recordUse(db, state, itemId);
    if (!state.battle) { const sc = state.scene; state.scene = null; startQueued(); if (!state.battle && !state.scene) state.scene = sc; } // a "startEncounter" effect (e.g. an egg that summons a boss)
    delete state.queuedEncounter;
    commit();
    return null;
  }

  /**
   * Why an item can't be used right now (outside its "use.conditions", e.g. only at the Watch Tower; or still
   * ripening), or null.
   */
  function itemUseBlocker(itemId) {
    const item = db.items?.[itemId];
    if (!item?.use) return null;
    if (item.use.conditions?.length && !checkAll(state, item.use.conditions, { db }))
      return item.use.blockedText ?? `The ${item.name ?? itemId} does nothing here.`;
    if ((state.scene || state.battle) && (item.use.effects ?? []).some((e) => e?.type === 'startEncounter' || e?.type === 'recall')) return 'Finish the current encounter first.';
    for (const e of item.use.effects ?? []) { // a recall that can't go anywhere would waste the item
      if (e?.type === 'recall' && !state.battle) { const t = recallTarget(db, state, e); if (t.error) return t.error; }
      if (e?.type === 'setWaypoint') { const why = waypointBlocker(db, state); if (why) return why; }
    }
    const tu = Math.max(0, Number(item.use.tu ?? 0)); // outside battle, some items cost the party leader TU ("use.tu")
    if (tu && !state.battle) { const payer = leaderOf(state); accrueTime(payer); if (Math.floor(payer.tu ?? 0) < tu) return `Not enough TU: the ${item.name} needs ${tu} TU.`; }
    return ripeBlocker(db, state, itemId);
  }

  /** An item's "use.tu", paid by the party leader (outside battle). */
  function payUseTu(item) {
    const tu = Math.max(0, Number(item?.use?.tu ?? 0));
    if (tu) spendTu(leaderOf(state), tu);
  }

  /** Use a character's equipped gear outside battle. */
  function useEquipped(slotId, pcIn = null) {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    const item = db.items?.[pc?.equipment?.[slotId]];
    if (state.battle) return 'Use items with the Use Item button during battle.';
    if (pc?.dead) return 'They are Dead.';
    if (!usableIn(item, false)) return `The ${item?.name ?? 'item'} can't be used here.`;
    const blocked = itemUseBlocker(item.id);
    if (blocked) return blocked;
    const spent = spendEquippedCharge(db, state, slotId, pc);
    if (!spent.ok) return spent.reason;
    payUseTu(item);
    ctx.log(`${pc.name} uses the ${item.name}.${useNote(item, spent)}`, 'special', { kind: 'items', id: item.id });
    asPc(pc, () => onPlayer((me, battle) => applyUseEffects(ctx, battle, me, null, item.use.effects), pc));
    recordUse(db, state, item.id);
    commit();
    return null;
  }

  // ---- Deck (special actions) ----

  /** { available: {id: copies}, deck: {id: copies}, total, min } for the Deck screen. */
  function deckInfo(pcIn = null) {
    const pc = who(pcIn);
    const available = availableActions(db, pc);
    const deck = deckCounts(db, pc);
    return { available, deck, sources: actionSources(db, pc), total: Object.values(deck).reduce((s, n) => s + n, 0), min: minDeckSize(available) };
  }

  /** Set how many copies of a card are in the deck. Returns an error message or null. */
  function setDeckCount(actionId, count, pcIn = null) {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    if (state.battle) return "Decks can't be changed during a battle.";
    const info = deckInfo(pc);
    const n = Math.max(0, Math.min(info.available[actionId] ?? 0, Math.floor(count)));
    const next = { ...info.deck, [actionId]: n };
    if (!n) delete next[actionId];
    const total = Object.values(next).reduce((s, x) => s + x, 0);
    if (total < info.min) return `A deck needs at least ${info.min} cards.`;
    pc.deck = next;
    commit();
    return null;
  }

  /** Put every card you have back in the deck. */
  function resetDeck(pcIn = null) {
    if (companionLock(who(pcIn))) return companionLock(who(pcIn));
    if (state.battle) return "Decks can't be changed during a battle.";
    delete who(pcIn).deck;
    commit();
    return null;
  }

  // ---- Loadouts (loadouts.js) ----

  /** Put a saved gear loadout back on: each piece from the pack, or from another PC or pet wearing it. */
  function equipLoadout(name, pcIn = null) {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    if (state.battle) return "Gear can't be changed during a battle.";
    const lo = (pc?.gearLoadouts ?? []).find((x) => x.name === name);
    if (!lo) return 'No loadout by that name.';
    normalizeGear(db, state);
    const layout = slotLayout(db, pc);
    const keep = new Set(lo.keep ?? []); // slots left out of the loadout: left as they are
    // Saved slots (a piece, or null: saved empty), less those left out.
    const want = Object.fromEntries(layout.filter((sl) => sl.id in (lo.slots ?? {}) && !keep.has(sl.id)).map((sl) => [sl.id, lo.slots[sl.id] || null]));
    const wearers = [state.player, ...Object.values(state.companions ?? {}).filter((c) => !c.npc), ...Object.values(state.pets ?? {})].filter((w) => w && w !== pc);
    // Off first: whatever is in a slot the loadout fills with something else (so weight limits don't trip midway).
    const missing = [];
    let put = 0;
    for (const [slotId, piece] of Object.entries(want)) if (pc.equipment?.[slotId] && pc.equipment[slotId] !== piece) {
      const was = pc.equipment[slotId];
      const err = unequip(db, state, slotId, pc);
      if (!piece) { if (err) missing.push(`${label(db.items[was], was)} (${err})`); else put += 1; } // saved empty: taken off
    }
    for (const sl of layout) { // the layout's order: main hand before off hand
      const piece = want[sl.id];
      if (!piece || pc.equipment?.[sl.id] === piece) continue;
      // Worn elsewhere on this character (in another slot), or by someone else: take it off them first.
      const mySlot = Object.keys(pc.equipment ?? {}).find((k) => pc.equipment[k] === piece);
      if (mySlot) unequip(db, state, mySlot, pc);
      if (!(state.inventory[piece] > 0)) {
        const w = wearers.find((x) => Object.values(x.equipment ?? {}).includes(piece) && !state.gear?.[piece]?.boundTo);
        const ws = w && Object.keys(w.equipment).find((k) => w.equipment[k] === piece);
        if (ws) unequip(db, state, ws, w);
      }
      const err = state.inventory[piece] > 0 ? equip(db, state, piece, sl.id, pc) : 'gone';
      if (err) missing.push(`${label(db.items[piece], piece)}${err === 'gone' ? '' : ` (${err})`}`); else put += 1;
    }
    ctx.log(`🎒 ${pc.name} puts on the "${lo.name}" loadout${put ? ` (${put} piece${put === 1 ? '' : 's'} changed)` : ': already wearing it'}.${missing.length ? ` Not found or won't fit: ${missing.join(', ')}.` : ''}`, missing.length ? 'system' : 'reward');
    clampToMax(); commit();
    return null;
  }

  /** Load a saved deck (fewer copies of cards the character no longer has). */
  function loadDeck(name, pcIn = null) {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    if (state.battle) return "Decks can't be changed during a battle.";
    const saved = (pc?.deckLoadouts ?? []).find((x) => x.name === name);
    if (!saved) return 'No saved deck by that name.';
    const { deck, short } = fitDeck(db, pc, saved);
    const total = Object.values(deck).reduce((n, x) => n + x, 0);
    const min = minDeckSize(availableActions(db, pc));
    if (total < min) return `Too many of those cards are gone: that deck would have ${total}, and a deck needs at least ${min}.`;
    pc.deck = deck;
    ctx.log(`🃏 ${pc.name} picks up the "${saved.name}" deck (${total} cards)${short.length ? `. Fewer than saved (no longer has them all): ${short.map((id) => label(db.actions[id], id)).join(', ')}` : ''}.`, 'system');
    commit();
    return null;
  }

  /** Save a gear loadout (`keep`: the slots left out) or a deck under a name. */
  const saveLoadout = (kind, name, pcIn = null, keep = []) => {
    const pc = who(pcIn);
    if (!pc) return 'Unknown character.';
    if (companionLock(pc)) return companionLock(pc);
    const err = kind === 'deck' ? saveDeckLoadout(db, state, pc, name) : saveGearLoadout(db, state, pc, name, keep);
    if (!err) commit();
    return err;
  };
  const removeLoadout = (kind, name, pcIn = null) => { const err = deleteLoadout(who(pcIn), kind, name); if (!err) commit(); return err; };
  /** Save a gear loadout (or deck) again from what's worn (or in the deck) now; `keep` = the slots left out. */
  const resaveLoadout = (kind, name, pcIn = null, keep = null) => {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    const err = kind === 'deck' ? saveDeckLoadout(db, state, pc, name) : resaveGearLoadout(db, state, pc, name, keep);
    if (!err) commit();
    return err;
  };

  // ---- Gear ----

  /** Equip an item from the inventory (not during battle). Returns an error message or null. */
  function equipItem(itemId, slotId = null, pcIn = null) {
    const pc = who(pcIn);
    if (companionLock(pc)) return companionLock(pc);
    if (state.battle) return "Gear can't be changed during a battle.";
    if (!pc) return 'Unknown character.';
    normalizeGear(db, state);
    // A plain item id (e.g. "leather_cap") equips the first piece of it the party has.
    if (!(state.inventory[itemId] > 0)) itemId = Object.keys(state.inventory).find((id) => state.gear?.[id]?.base === itemId && state.inventory[id] > 0) ?? itemId;
    const error = equip(db, state, itemId, slotId, pc);
    if (!error) { clampToMax(); commit(); }
    return error;
  }

  /**
   * The Swap screen: what equipping this piece in this slot would change (see previewEquip). `def`: a piece that isn't
   * in the item list yet (a shop's special offer, with its modifiers), compared under the item id given.
   */
  function equipPreview(itemId, slotId, pcIn = null, def = null) {
    const pc = who(pcIn);
    if (!pc) return { error: 'Unknown character.' };
    normalizeGear(db, state);
    return previewEquip(def ? { ...db, items: { ...db.items, [itemId]: def } } : db, state, pc, itemId, slotId);
  }

  /**
   * Gear worn by other PCs and pets (in the party or not; not companions, not anyone's own bound gear) that fits this
   * character's slot: [{ id, wearer, key, slot }].
   */
  function wornElsewhere(slotId, pcIn = null) {
    const pc = who(pcIn);
    const slot = pc && slotLayout(db, pc).find((s) => s.id === slotId);
    if (!slot) return [];
    const wearers = [state.player, ...Object.values(state.companions ?? {}).filter((c) => !c.npc), ...Object.values(state.pets ?? {})].filter((w) => w && w !== pc);
    const out = [];
    for (const w of wearers) for (const [s, id] of Object.entries(w.equipment ?? {})) {
      if (!id || state.gear?.[id]?.boundTo || !db.items[id] || !fits(db.items[id], slot)) continue;
      out.push({ id, wearer: w, key: keyOf(state, w), slot: s });
    }
    return out;
  }

  /**
   * Move a piece straight from another PC or pet to this character's slot. What this character wore there goes to the
   * giver if it fits the slot it came from (a swap), else to the pack. Returns an error message or null.
   */
  function equipFrom(itemId, slotId, pcIn, fromKey) {
    const pc = who(pcIn);
    const from = fromKey == null ? null : memberByKey(state, fromKey)?.who;
    if (state.battle) return "Gear can't be changed during a battle.";
    if (!pc || !from) return 'Unknown character.';
    if (companionLock(pc) || companionLock(from)) return companionLock(pc) ?? companionLock(from);
    const fromSlot = Object.keys(from.equipment ?? {}).find((s) => from.equipment[s] === itemId);
    if (!fromSlot) return `${from.name} isn't wearing that.`;
    const displaced = pc.equipment?.[slotId] ?? null;
    let err = unequip(db, state, fromSlot, from);
    if (err) return err;
    err = equip(db, state, itemId, slotId, pc);
    if (err) { equip(db, state, itemId, fromSlot, from); return err; }
    let swapped = false;
    const back = displaced && state.inventory[displaced] > 0 ? slotLayout(db, from).find((s) => s.id === fromSlot) : null;
    if (back && fits(db.items[displaced], back) && !equip(db, state, displaced, fromSlot, from)) swapped = true;
    const name = label(db.items[itemId], itemId);
    ctx.log(swapped
      ? `🔁 ${pc.name} and ${from.name} swap: ${pc.name} takes the ${name}, ${from.name} the ${label(db.items[displaced], displaced)}.`
      : `🔁 ${pc.name} takes the ${name} from ${from.name}${displaced ? ` (the ${label(db.items[displaced], displaced)} goes to the pack)` : ''}.`, 'system', { kind: 'items', id: itemId });
    clampToMax(); commit();
    return null;
  }

  function unequipSlot(slotId, pcIn = null) {
    if (companionLock(who(pcIn))) return companionLock(who(pcIn));
    if (state.battle) return "Gear can't be changed during a battle.";
    const error = unequip(db, state, slotId, who(pcIn));
    if (!error) { clampToMax(); commit(); }
    return error;
  }

  // Removing +HP gear can lower max HP; keep current HP/MP within the new limits.
  function clampToMax() {
    for (const m of [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})]) {
      const d = derive(playerSheet(db, m));
      m.hp = Math.min(m.hp, d.maxHp);
      m.mp = Math.min(m.mp, d.maxMp);
    }
  }

  // ---- Companions, pets, Home, fast travel (see party.js) ----

  function partyAction(fn) {
    const err = fn();
    if (!err) {
      clampToMax();
      // A quest's rewards can lead straight into an encounter ("startEncounter", e.g. a recruit waiting to meet the party):
      // the talk scene closes and the encounter starts.
      if (state.queuedEncounter && !state.battle) { state.scene = null; startQueued(); }
      commit();
    }
    return err;
  }

  /** The Hire Companions screen here: [{ id, tpl, price, currency, days, free, freeAt, reason }] or null (no tavern). */
  function tavernInfo() {
    const t = tavernHere(db, state);
    return t ? t.companions.map((id) => ({ id, ...hireInfo(db, state, id) })) : null;
  }

  function fastTravel(id) {
    if (isLost(state)) return 'Lost: the way out has to be found first.';
    if (state.scene || state.battle) return 'Finish the current encounter first.';
    if (runHooks(ctx, currentLocation(), 'leave', { to: id })) { commit(); return 'The party stays here for now.'; }
    const r = payFastTravel(db, state, id);
    if (r.error) return r.error;
    state.log = [];
    state.remains = null;
    ctx.log(`🐎 The party rides to ${label(db.locations[id], id)}${r.tu ? ` (−${r.tu} TU each)` : ''}.`, 'system');
    enterLocation(id);
    commit();
    return null;
  }

  /**
   * The game API with one character as the default for character actions (skills, gear, deck, training…), for the
   * character screen: game.as("pc:bram").equipItem(id).
   */
  function as(key) {
    const pc = who(key);
    if (!pc) return api;
    const view = Object.create(api, { pc: { value: pc, enumerable: true } });
    Object.assign(view, {
      characterView: true, // a character's own screen (the root API's pc is the leader, so it can't tell)
      pcKey: keyOf(state, pc),
      featInfo: () => api.featInfo(pc),
      lightStar: (id) => api.lightStar(id, pc),
      dimStar: (id) => api.dimStar(id, pc),
      rankUpStar: (id) => api.rankUpStar(id, pc),
      resetFeats: () => api.resetFeats(pc),
      featPath: (id) => api.featPath(id, pc),
      skillLevel: (id) => api.skillLevel(id, pc),
      knownSkills: () => api.knownSkills(pc),
      skillTrainingOptions: () => api.skillTrainingOptions(pc),
      trainSkill: (id, amount = null) => api.trainSkill(id, pc, amount),
      skillTraining: () => api.skillTraining(pc),
      gatheringOptions: () => api.gatheringOptions(pc),
      gather: (k) => api.gather(k, pc),
      remainsOptions: () => api.remainsOptions(pc),
      gatherRemains: (id) => api.gatherRemains(id, pc),
      craftInfo: (id, chosen = []) => api.craftInfo(id, chosen, pc),
      patternsFor: (skillId) => api.patternsFor(skillId, pc),
      recipeCounts: (skillId) => api.recipeCounts(skillId, pc),
      craft: (id, chosen = []) => api.craft(id, chosen, pc),
      enchantInfo: (id, piece) => api.enchantInfo(id, piece, pc),
      enchant: (id, piece) => api.enchant(id, piece, pc),
      skillUseInfo: (id, opts = {}) => api.skillUseInfo(id, pc, opts),
      freeUses: (id) => api.freeUses(id, pc),
      useSkill: (id, opts = {}) => api.useSkill(id, pc, opts),
      repairInfo: (id) => api.repairInfo(id, pc),
      repair: (id) => api.repair(id, pc),
      deckInfo: () => deckInfo(pc),
      setDeckCount: (id, n) => setDeckCount(id, n, pc),
      resetDeck: () => resetDeck(pc),
      equipItem: (id, slot = null) => equipItem(id, slot, pc),
      equipLoadout: (name) => equipLoadout(name, pc),
      loadDeck: (name) => loadDeck(name, pc),
      saveLoadout: (kind, name, keep = []) => saveLoadout(kind, name, pc, keep),
      removeLoadout: (kind, name) => removeLoadout(kind, name, pc),
      resaveLoadout: (kind, name, keep = null) => resaveLoadout(kind, name, pc, keep),
      equipPreview: (id, slot) => equipPreview(id, slot, pc),
      unequipSlot: (slot) => unequipSlot(slot, pc),
      wornElsewhere: (slot) => wornElsewhere(slot, pc),
      equipFrom: (id, slot, fromKey) => equipFrom(id, slot, pc, fromKey),
      equippedCharges: (slot) => equippedCharges(db, pc, slot),
      useEquipped: (slot) => useEquipped(slot, pc),
      playerSheet: () => playerSheet(db, live(pc)),
      live: () => live(pc),
      timeStatus: () => api.timeStatus(pc),
      trainingBlocker: (id) => trainingBlocker(id, pc),
      train: (id) => train(id, pc),
    });
    return view;
  }

  // The Necromancer storyline became a chain of quests (Act 1) and two quest lines (Act 2). Older saves: a party past the
  // Plague Pits has finished Act 1; one still on the first quest gets its clues counted.
  function migrateNecromancer() {
    if (state.necroV2 || !state.flags) { state.necroV2 = true; return; }
    state.necroV2 = true;
    const q = (state.quests ??= {});
    if (state.flags.necro_pits_cleared) {
      for (const id of ['necro_main', 'necro_deeper', 'necro_door_lore', 'necro_essences', 'necro_bone_key', 'necro_sealed_door']) q[id] = { status: 'done', times: Math.max(1, q[id]?.times ?? 0) };
      state.flags.necro_act1_done = true;
      state.flags.necro_door_found = true;
    } else if (q.necro_main?.status === 'active') {
      q.necro_main.progress = [Math.min(8, statValue(db, state, 'necromancer', 'clues'))];
    }
  }

  // The Brine Choir became a chain of four quests (the old single quest is the last one). Older saves mid-way: past the
  // cellar, they're on the last quest; before it, they start the chain with their omens counted.
  function migrateBrine() {
    if (state.brineV2 || !state.flags) { state.brineV2 = true; return; }
    state.brineV2 = true;
    const q = (state.quests ??= {});
    if (q.brine_main?.status !== 'active') return;
    if (state.flags.found_mission_tunnel) {
      for (const id of ['brine_omens', 'brine_whispers', 'brine_cellar']) q[id] = { status: 'done', times: Math.max(1, q[id]?.times ?? 0) };
    } else {
      delete q.brine_main;
      q.brine_omens = { status: 'active', progress: [Math.min(12, statValue(db, state, 'brine_choir', 'omens'))], times: 0 };
    }
  }

  function repairState() {
    if (!state.player) state.player = newPlayer(db); // saves from before combat existed
    ensurePortraits(db, state); // characters from before portraits get a random one for their race and gender
    repairQuests(db, state); // quests changed so they can't fail late (the Archmage's Escort)
    if (state.home === 'ew_frontier_camp') state.home = 'ew_fc_visitors_camp'; // the camp's bunkhouse moved to its Visitors' Camp
    // "Homeward, Apprentice" was folded into "Ezroth's Missing Apprentice" (find her, then walk her home).
    const homeward = state.quests?.ezroth_apprentice_homeward;
    if (homeward) {
      if (homeward.status !== 'done') {
        const lost = state.quests.ezroth_lost_apprentice ?? {};
        state.quests.ezroth_lost_apprentice = { ...lost, status: 'active', progress: [1, homeward.progress?.[0] ?? 0], ready: false, seen: null };
      }
      delete state.quests.ezroth_apprentice_homeward;
    }
    replaceOldItems();
    // Food opinions moved onto each character (pc.palate, foods.js): build it from the party's record of meals.
    if (state.foods) for (const pc of [state.player, ...Object.values(state.companions ?? {})]) if (pc && !pc.palate && Object.values(state.foods).some((f) => f.by?.[pc.name])) palateOf(state, pc);
    // Water is not food: take waterskin drinks off every palate and the party's meal record.
    for (const id of ['waterskin']) {
      if (state.foods) delete state.foods[id];
      for (const pc of [state.player, ...Object.values(state.companions ?? {})]) {
        if (!pc?.palate) continue;
        delete pc.palate.foods?.[id];
        if (Array.isArray(pc.palate.recent)) pc.palate.recent = pc.palate.recent.filter((r) => (r?.id ?? r) !== id);
      }
    }
    // Isaborne cycles (the Breach's gate) are counted from now on; a city already back at Fragile Peace after one of its
    // endings (or restored to its King) has finished at least one.
    if (!state.records?.isaborne_cycles && (state.zoneStates?.isaborne?.id === 'fragile_peace' || Number(state.records?.isaborne_restorations ?? 0) > 0)) {
      (state.records ??= {}).isaborne_cycles = 1;
    }
    migrateNecromancer();
    migrateBrine();
    // Felling moved from Greenwood Village to the Greenwood Logging Company.
    const oldFelling = state.factionStats?.greenwood_village?.felling;
    if (oldFelling) {
      ((state.factionStats.greenwood_logging_co ??= {}).felling ??= oldFelling);
      delete state.factionStats.greenwood_village.felling;
    }
    state.player.xp ??= 0; // saves from before XP existed
    // XP used to be a running total; it now counts within the current level. Convert older saves once.
    if (!state.xpWithinLevel) {
      for (const pc of [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})]) {
        if (pc?.stats) pc.xp = Math.max(0, Math.round(((pc.xp ?? 0) - xpForLevel(pc.stats.level ?? 0)) * 10000) / 10000);
      }
      state.xpWithinLevel = true;
    }
    state.player.levelPoints ??= 0;
    state.party ??= newParty(db);
    // TU moved from the party to each character: carry an older save's party TU over to the player.
    if (state.player.tu == null) Object.assign(state.player, state.party.tu != null ? { tu: state.party.tu, tuUpdatedAt: state.party.tuUpdatedAt } : newTu(db));
    delete state.party.tu;
    delete state.party.tuUpdatedAt;
    state.player.skills ??= {};
    registerCrafted(db, state.craftedItems); // crafted item variants (masterworks, optional components)
    repairCrafted(db, state);                // …rebuilt if an older version merged their bonuses badly
    registerCraftedModifiers(db, state.craftedModifiers); // masterwork enchantments ("Flaming+")
    state.gear ??= {};
    registerAllPieces(db, state);            // unique gear pieces (sockets, gems, taint, broken)
    normalizeGear(db, state);                // gear from older saves becomes pieces
    state.party.companions ??= [];   // summoned creatures (Call Companion)
    state.tutorial ??= { seen: {}, off: true }; // characters from before tips existed: off (the Menu turns them on)
    // The trail to the Greenwood Forest used to be a discovery encounter; the Old Man's directions open it now.
    if ((state.seen?.village_path_forest ?? 0) > 0 || (state.visits?.forest ?? 0) > 0) {
      const opened = ((state.openedPaths ??= {}).village ??= []);
      if (!opened.includes('forest')) opened.push('forest');
    }
    state.party.members ??= [];      // companion PCs in the party (see party.js)
    state.companions ??= {};
    state.pets ??= {};
    // Leadership and other starting skills from game.json, for saves from before they existed.
    for (const [id, n] of Object.entries(db.config.player?.skills ?? {})) if (db.skills?.[id] && state.player.skills[id] == null) state.player.skills[id] = n;
    state.party.members = state.party.members.filter((id) => state.companions[id]);
    // Companions made before only the main character got the starting Leadership: take back that free level.
    for (const pc of Object.values(state.companions)) {
      const tpl = db.companions?.[pc.template];
      if (tpl && tpl.skills?.leadership == null && pc.skills?.leadership === db.config.player?.skills?.leadership && !pc.leadershipChecked) delete pc.skills.leadership;
      pc.leadershipChecked = true;
    }
    state.exploresHere ??= 0;     // saves from before travel distances existed
    state.player.equipment ??= {}; // saves from before gear existed
    state.player.buffs ??= [];     // saves from before buffs existed
    state.player.classes ??= {};   // saves from before classes existed
    state.quests ??= {};           // saves from before quests existed
    state.shops ??= {};
    state.party.followers ??= [];
    state.party.followerHp ??= {};
    state.party.explores ??= 0;
    tickPlayerBuffs('time');
    for (const pc of [state.player, ...Object.values(state.companions)]) { pc.skills ??= {}; pc.equipment ??= {}; pc.buffs ??= []; pc.classes ??= {}; if (pc.tu == null) Object.assign(pc, newTu(db)); }
    for (const pet of Object.values(state.pets)) { pet.equipment ??= {}; pet.buffs ??= []; }
    for (const pc of [state.player, ...Object.values(state.companions)]) { if (pc.petId && !state.pets[pc.petId]) pc.petId = null; if (pc.extraPets) pc.extraPets = pc.extraPets.filter((id) => state.pets[id]); }
    // Companions from a template are NPCs now (party.js): no pets, can't lead, no hold on their own skills.
    for (const pc of Object.values(state.companions)) {
      if (!pc.template || !db.companions?.[pc.template]) continue;
      pc.npc = true;
      pc.petId = null; delete pc.extraPets;
      if (state.party.leader === pc.id) delete state.party.leader;
      if (pc.dead) { delete pc.dead; const d = derive(playerSheet(db, pc)); pc.hp = d.maxHp; pc.mp = d.maxMp; }
    }
    syncParty(db, state);
    partyPcs().forEach((pc) => accrueTime(pc));
    if (state.battle && !state.battle.combatants?.length) state.battle = null;
    if (!db.locations[state.location]) {
      ctx.log('(The party\'s location no longer exists — returning to the start.)', 'error');
      state.scene = null;
      enterLocation(db.config.startLocation);
    }
    // Visits (for "visited" conditions), for saves from before they were counted: the current location, and anywhere
    // with an encounter the party has seen.
    if (!state.visits) {
      state.visits = {};
      for (const [lid, l] of Object.entries(db.locations)) {
        if (lid === state.location || (l.encounters ?? []).some((r) => (state.seen?.[r.id] ?? 0) > 0)) state.visits[lid] = 1;
      }
    }
    // Places the current location reveals on arrival ("discover" in its onEnter), for saves made before they existed.
    for (const e of currentLocation()?.onEnter ?? []) {
      if (e?.type === 'discover' && db[e.kind]?.[e.id]) discover(ctx, e.kind, e.id, { quiet: true });
    }
    // A scene whose encounter is gone is dropped (a talk with an NPC at a location has no encounter: it stays while the NPC exists).
    if (state.scene && !(state.scene.encounterId ? db.encounters[state.scene.encounterId]
      : state.scene.hire ? db.companions?.[state.scene.hire] : state.scene.object ? db.objects?.[state.scene.object] : db.npcs?.[state.scene.npc])) state.scene = null;
    // A per-character seed (room objects' daily picks differ between characters).
    state.seed ??= Math.floor(Math.random() * 1e9).toString(36);
  }

  const api = {
    db,
    createCharacter,
    playableRaces,
    characters,
    switchCharacter,
    cancelCreation,
    removeCharacter,
    get creating() { return Boolean(state.creating); },
    get state() { return state; },
    get pc() { return leaderOf(state); }, // the party leader (character actions default to them)
    pcKey: 'p',
    as,
    member: (key) => memberByKey(state, key),
    // Companions, pets, Home, Leadership, fast travel
    tavernInfo,
    hire: (id) => partyAction(() => {
      const err = hireCompanion(ctx, id);
      if (!err && state.scene?.hire === id) state.scene = null; // hired: the talk is over
      return err;
    }),
    talkToHire,
    hireTalk,
    isHome: () => isHome(db, state),
    canChangeParty: () => canChangeParty(db, state),
    // Errands (errands.js): PCs at Home working while the party is away. Usable from anywhere.
    errandTypes: ERRAND_TYPES,
    errandPcs: () => { if (checkErrands(ctx)) commit(); return errandPcs(state); },
    errandStatus: (key) => { const pc = who(key); return pc ? errandStatus(pc) : null; },
    errandChoices: (key) => { const pc = who(key); return pc ? errandChoices(db, state, pc) : null; },
    planErrand: (key, spec) => { const pc = who(key); return pc ? planErrand(db, state, pc, spec) : null; },
    startErrand: (key, spec) => partyAction(() => { const pc = who(key); return pc ? startErrand(ctx, pc, spec) : 'Nobody.'; }),
    recallErrand: (key) => partyAction(() => { const pc = who(key); return pc ? recallErrand(ctx, pc) : 'Nobody.'; }),
    errandStash: () => stashList(state),
    collectStash: () => partyAction(() => collectStash(ctx)),
    areaLevel: (id) => areaLevel(db, id),
    errandTravelTu: (id) => travelTu(areaLevel(db, id)),
    homeLocation: () => homeLocation(db, state),
    companionsAtHome: () => companionsAtHome(state),
    companionsAway: () => companionsAway(state),
    companionsWaitingHere: () => companionsWaitingHere(db, state),
    partyCompanions: () => partyCompanions(state),
    isCompanion: (pc) => isCompanionNpc(who(pc)),
    companionLock: (pc) => companionLock(who(pc)),
    primaryAttributes: (pc) => primaryAttributes(db, who(pc)),
    companionGearScore: (pc, itemId) => companionGearScore(db, who(pc), itemId, state),
    /** A companion waiting here (after falling) joins the party again. */
    rejoin: (id) => partyAction(() => addToParty(ctx, id)),
    addToParty: (id) => partyAction(() => addToParty(ctx, id)),
    removeFromParty: (id) => partyAction(() => removeFromParty(ctx, id)),
    setLeader: (id) => partyAction(() => setLeader(ctx, id)),
    /** The living PCs in the party, leader first (for "who does this?" choices: gathering, crafting…). */
    partyPcList: () => { const lead = leaderOf(state); const pcs = livingPcs(state); return [lead, ...pcs.filter((p) => p !== lead)].filter((p) => pcs.includes(p)); },
    leader: () => leaderOf(state),
    contractLine: (pc) => contractLine(db, state, who(pc)),
    pets: () => Object.values(state.pets ?? {}),
    petOwner: (petId) => [state.player, ...Object.values(state.companions ?? {})].find((pc) => petIdsOf(pc).includes(petId)) ?? null,
    assignPet: (pcKeyArg, petId, slot = 0) => partyAction(() => assignPet(ctx, pcKeyArg, petId, slot)),
    petSlots: (pcArg = null) => petSlotsOf(db, who(pcArg)),
    petIdsOf: (pcArg = null) => petIdsOf(who(pcArg)),
    disorganization: () => disorganization(db, state),
    mountCapacity: () => mountCapacity(db, state),
    fastTravelOptions: () => fastTravelOptions(db, state),
    fastTravel,
    useTargets,
    useNeedsTarget,
    deadMembers: () => deadMembers(state),
    pcKeyOf: (m) => keyOf(state, m),
    currentLocation,
    availableEncounters,
    travelOptions,
    canExplore,
    npcsHere,
    objectsHere,
    interact,
    talkTo,
    explore,
    choose,
    challenge,
    attemptChallenge,
    chooseChallengeOption,
    finishChallenge,
    travel,
    newGame,
    repairState,
    replaceState,
    battleOptions,
    blockedActions,
    autoBattle,
    sceneOpen,
    deliveries,
    deliver: deliverHere,
    behaviorsFor,
    tutorialSeen,
    setTutorial,
    setBehaviors,
    act,
    roster,
    // Ships (ships.js) and errand mishaps (mishaps.js)
    ships: () => ships.shipsOf(state),
    shipStats: (id) => ships.shipStats(db, ships.shipById(state, id)),
    shipyardHere: () => ships.shipyardHere(db, state),
    hullOffers: () => ships.hullOffers(db, state),
    buyHull: (hull, name, opts) => partyAction(() => ships.buyHull(ctx, hull, name, opts)),
    renameShip: (id, name) => partyAction(() => ships.renameShip(ctx, id, name)),
    upgradeOffers: (id, slot) => ships.upgradeOffers(db, state, ships.shipById(state, id), slot),
    installUpgrade: (id, slot, up, opts) => partyAction(() => ships.installUpgrade(ctx, id, slot, up, opts)),
    crewOffers: (id) => ships.crewOffers(db, state, ships.shipById(state, id)),
    hireCrew: (id, crew) => partyAction(() => ships.hireCrew(ctx, id, crew)),
    dismissCrew: (id) => partyAction(() => ships.dismissCrew(ctx, id)),
    repairCost: (id) => ships.repairCost(db, state, ships.shipById(state, id)),
    repairShip: (id) => partyAction(() => ships.repairShip(ctx, id)),
    raiseInfo: (id) => ships.raiseInfo(db, state, ships.shipById(state, id)),
    raiseShip: (id) => partyAction(() => ships.raiseShip(ctx, id)),
    sailBlocker: (id) => ships.sailBlocker(db, state, ships.shipById(state, id)),
    knownPorts: () => ships.knownPorts(db, state),
    portName: (id) => ships.portName(db, id),
    voyageLegs: (id, to) => { const sh = ships.shipById(state, id); return sh?.port ? ships.legsFor(db, sh, sh.port, to) : null; },
    crewCost: (id) => ships.crewCost(db, ships.shipById(state, id)),
    setSail: (id, to) => partyAction(() => { const err = ships.setSail(ctx, id, to); return err; }),
    voyage: () => state.voyage ?? null,
    shipBattle: () => ships.shipBattleView(db, state),
    shipOdds: () => ships.shipOdds(db, state),
    bestSailor: () => ships.bestSailor(db, state),
    strandedPcs: () => strandedPcs(state),
    captivePcs: () => captivePcs(state),
    // Admin / testing helpers (also handy from the browser console)
    startEncounter: (id) => { state.scene = null; state.battle = null; state.log = []; startEncounter(id); commit(); },
    goTo: (id) => { state.scene = null; state.battle = null; enterLocation(id); commit(); },
    // ---- Time units & resting ----
    restInfo,
    refresh: () => onChange?.(), // redraw without changing anything (UI-only toggles)
    useItem,
    useEquipped,
    itemCharges: (id) => inventoryCharges(db, state, id),
    itemUseBlocker,
    ripeInfo: (id) => ripeInfo(db, state, id),
    equippedCharges: (slotId, pc = null) => equippedCharges(db, who(pc), slotId),
    deckInfo,
    setDeckCount,
    resetDeck,
    currentTrainer,
    // Skills
    skillLevel: (id, pc = null) => skillLevel(db, who(pc), id),
    knownSkills: (pc = null) => knownSkills(db, who(pc)),
    // Skill trainers (skillTraining.js): the NPC being talked to, if they teach skills.
    skillTeacher: () => (state.scene?.npc && !state.battle && npcServices(state.scene.npc).teaches ? state.scene.npc : null),
    npcServices,
    // Only from a teacher who would teach the party in person now, and only for PCs who are with the party.
    skillTrainingOptions: (pc = null) => (state.scene?.npc && !state.battle && npcServices(state.scene.npc).teaches && inParty(who(pc)) ? trainingOptions(db, state, who(pc), state.scene.npc) : []),
    trainSkill: (skillId, pc = null, amount = null) => {
      if (companionLock(who(pc))) return companionLock(who(pc));
      if (state.battle || !state.scene?.npc || !teacherOf(db, state.scene.npc) || !npcServices(state.scene.npc).teaches) return 'Talk to a skill trainer who will teach you first.';
      if (!inParty(who(pc))) return `${who(pc)?.name ?? 'They'} isn't with the party: lessons are in person.`;
      return partyAction(() => trainSkill(ctx, who(pc), state.scene.npc, skillId, amount));
    },
    skillTraining: (pc = null) => trainingOf(who(pc)),
    gatheringOptions: (pc = null) => gatheringOptions(db, state, who(pc)),
    gather: (key, pc = null) => skillAction(() => asActor(who(pc), () => gather(ctx, who(pc), key))),
    remainsOptions: (pc = null) => remainsOptions(db, state, who(pc)),
    gatherRemains: (skillId, pc = null) => skillAction(() => asActor(who(pc), () => gatherRemains(ctx, who(pc), skillId))),
    patternsFor: (skillId, pc = null) => patternsFor(db, state, skillId, who(pc)),
    /** Recipe counts for a character's crafting skill: { known, ready } (ready: all components in the pack). */
    recipeCounts: (skillId, pc = null) => {
      const p = who(pc);
      const known = (p?.recipes ?? []).filter((id) => db.items?.[id]?.pattern?.skill === skillId).length;
      const ready = patternsFor(db, state, skillId, p).filter((id) => { const i = craftInfo(db, state, p, id); return i?.pattern?.result || i?.pattern?.enchant ? !i.missing.length && (!i.pattern.enchant || enchantTargets(db, state, id).length) : false; }).length;
      return { known, ready };
    },
    /** Who in the party could learn this recipe item: [{ key, name, reason }] (reason null = can learn now). */
    recipeLearners: (itemId) => partyPcs().filter((pc) => !pc.dead).map((pc) => ({ key: keyOf(state, pc), name: pc.name, reason: learnBlocker(db, pc, itemId) })),
    learnRecipe: (itemId, pc = null) => partyAction(() => (state.battle ? 'Not during a battle.' : learnRecipe(ctx, who(pc), itemId))),
    /** The best PC in the party to repair a broken piece now: { pc, info } or { reason }. */
    bestRepairer: (id) => bestRepairer(id),
    /** Repair a broken piece (anyone's, companions' too) with the party's best repairer. */
    repairWithBest: (id) => skillAction(() => { const b = bestRepairer(id); return b.pc ? repairPiece(ctx, b.pc, id) : b.reason; }),
    craftInfo: (patternId, chosen = [], pc = null) => craftInfo(db, state, who(pc), patternId, chosen),
    craft: (patternId, chosen = [], pc = null) => skillAction(() => asActor(who(pc), () => craftItem(ctx, who(pc), patternId, chosen))),
    enchantInfo: (patternId, pieceId, pc = null) => enchantInfo(db, state, who(pc), patternId, pieceId),
    enchantTargets: (patternId) => enchantTargets(db, state, patternId),
    enchant: (patternId, pieceId, pc = null) => skillAction(() => asActor(who(pc), () => enchantPiece(ctx, who(pc), patternId, pieceId))),
    skillUseInfo: (skillId, pc = null, opts = {}) => skillUseInfo(db, state, who(pc), skillId, opts),
    /** Free uses of a skill today: { max, left, sources: [{ label, n }] } (freeUses.js). */
    freeUses: (skillId, pc = null) => ({ max: freeUsesMax(db, who(pc), skillId), left: freeUsesLeft(db, who(pc), skillId), sources: freeUseSources(db, who(pc), skillId) }),
    useSkill: (skillId, pc = null, opts = {}) => skillAction(() => (who(pc)?.dead ? 'They are Dead.' : asActor(who(pc), () => runSkill(ctx, who(pc), skillId, onPcFor(who(pc)), undefined, opts)))),
    currentNpc,
    // Gear pieces: sockets, gems, repairs
    piece: (id) => pieceOf(state, id),
    gemsForSocket: (id, index) => gemsForSocket(db, state, id, index),
    insertGem: (id, index, gemId) => skillAction(() => insertGem(ctx, id, index, gemId)),
    removeGem: (id, index) => skillAction(() => removeGem(ctx, id, index)),
    repairInfo: (id, pc = null) => repairInfo(db, state, who(pc), id),
    repair: (id, pc = null) => skillAction(() => companionLock(who(pc)) ?? repairPiece(ctx, who(pc), id)),
    currentShop,
    /** The NPC you're talking to runs the Auction House (auctionClient.js does the trading). */
    auctioneer: () => (!state.battle && !state.creating && currentNpc()?.auction ? currentNpc() : null),
    /** Change the save from outside the game's own actions (the Auction House's replies arrive later), then save. */
    withSave: (fn) => { const r = fn(ctx); commit(); return r; },
    buy,
    sell,
    /** "Sell all useless items": sell-only items (shop.js isSellOnly) to the shop being visited. */
    sellJunk,
    junkSales: () => (state.scene?.npc ? junkSales(db, state, state.scene.npc) : { lines: [], count: 0, total: 0 }),
    questsHere,
    acceptQuest: accept,
    completeQuest: complete,
    abandonQuest: abandon,
    // ---- Feats (feats.js): each character's starfield ----
    /** A character's feat points: { earned: { generic, regions }, left: { generic, regions } }. */
    featInfo: (pc = state.player) => ({ earned: featPoints(db, pc), left: featPointsLeft(db, pc), resetCost: resetCost(db, pc) }),
    lightStar: (id, pc = state.player) => talentAction(() => lightStar(db, state, pc, id)),
    dimStar: (id, pc = state.player) => talentAction(() => dimStar(db, state, pc, id)),
    rankUpStar: (id, pc = state.player) => talentAction(() => rankUp(db, state, pc, id)),
    resetFeats: (pc = state.player) => talentAction(() => resetFeats(db, state, pc)),
    featPath: (id, pc = state.player) => pathTo(db, pc, id),
    // ---- Titles (titles.js) ----
    /** The titles the party has earned: [{ id, title, from }]. */
    titles: () => earnedTitles(db, state),
    /** The title worn now (its text), or null. */
    title: () => currentTitle(db, state),
    /** Wear a title by its id (null: none). Returns an error, or null. */
    setTitle: (id) => talentAction(() => setTitle(db, state, id)),
    /** The leader's name with the title worn: "Ash, Trophy Hunter". */
    titledName: (name) => titledName(db, state, name),
    activateTalent: (id) => talentAction(() => activateTalent(db, state, id)),
    deactivateTalent: (id) => talentAction(() => deactivateTalent(db, state, id)),
    swapTalent: (outId, inId) => talentAction(() => swapTalent(db, state, outId, inId)),
    placeTalent: (id, r, c, rot) => talentAction(() => placeTalent(db, state, id, r, c, rot)),
    removeTalent: (id) => talentAction(() => removeTalent(db, state, id)),
    rotateTalent: (id) => talentAction(() => rotateTalent(db, state, id)),
    trainingBlocker,
    train,
    equipItem,
    equipLoadout,
    loadDeck,
    saveLoadout: (kind, name, keep = [], pcIn = null) => saveLoadout(kind, name, pcIn, keep),
    removeLoadout,
    resaveLoadout: (kind, name, keep = null, pcIn = null) => resaveLoadout(kind, name, pcIn, keep),
    equipPreview,
    wornElsewhere,
    equipFrom,
    partyMembers: () => partyMembers(state),
    unequipSlot,
    playerSheet: (pc = null) => playerSheet(db, live(who(pc))),
    /** Every record a room leaderboard shows (for the UI to ask the server about). */
    leaderboardRecords: () => [...new Set(Object.values(db.objects ?? {}).map((o) => o.leaderboard?.record).filter(Boolean))],
    /** The server's list for one leaderboard record (see records.js leaderboardRows), or null to forget it. */
    setOnlineBoard: (record, data) => { if (data) onlineBoards[record] = data; else delete onlineBoards[record]; },
    /** The character as they stand right now (battle buffs included): for the character sheet. */
    live: (pc = null) => live(who(pc)),
    addBuff: (id, stacks = 1) => { applyEffects(ctx, [{ type: 'addBuff', buff: id, stacks }]); clampToMax(); commit(); }, // admin / console testing
    rest,
    sanctuaryReviveInfo,
    sanctuaryRevive,
    tickTime,
    // Time units of one character (default: the player).
    /** The game calendar and the weather where the party is (calendar.js). */
    clock: (now = Date.now()) => { const d = gameDate(now); return { ...d, moonPhase: moonPhase(d.dayNumber), dateText: formatDate(d), hourText: formatHour(d), monthAbout: d.dark ? 'The five Dark Days between one year and the next, which belong to no month.' : MONTHS[d.month - 1].about, weather: weatherHere(state, db), zone: db.zones?.[zoneOfLocation(db, state.location)] ?? null, zoneState: hereStateDef(db, state), events: activeEvents(db, state, zoneOfLocation(db, state.location)), light: lightHere(db, state) ? { value: lightOf(db, state), band: lightBand(db, state) } : null, breath: breathStatus(db, state) }; },
    timeStatus: (pcArg = null) => { const pc = who(pcArg) ?? leaderOf(state); return { tu: pc.tu ?? 0, max: tuMaxOf(pc), bonus: pc.tuBonus ?? 0, nextIn: pc.isPet ? null : msUntilNextTu(pc) }; },
    addTu: (n = 1, pc = null) => { const p = who(pc); p.tu = Math.min(tuMaxOf(p), p.tu + Number(n)); commit(); }, // admin / console testing
    partyPcs,
    giveXp: (amount, pc = null) => { gainXp(ctx, Number(amount), '', pc ? who(pc).name : null, who(pc)); commit(); }, // admin / console testing
    heal: () => { for (const m of partyMembers(state)) { if (m.dead) continue; healPc(m); } healFollowers(true); commit(); },
    // Admin / console testing: give a pet or a companion.
    givePet: (id, name = null) => { applyEffects(ctx, [{ type: 'gainPet', pet: id, ...(name ? { name } : {}) }]); commit(); },
    giveCompanion: (id) => { applyEffects(ctx, [{ type: 'gainCompanion', companion: id }]); commit(); },
  };
  return api;
}
