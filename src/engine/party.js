// ============================================================================
//  PARTY — companions (extra player characters), pets, mounts, Home, Leadership and Fast Travel.
// ============================================================================
//
// THE PARTY is the main character (state.player, unless state.party.mainAtHome) + the companions in
// state.party.members + each of those characters' chosen pet. The player is the party, not any one character: the
// main character can wait at Home like anyone else (the party always keeps at least one PC). Every player character (PC) has its own TU, gear, skills, classes and deck; the player
// controls all of them (and their pets) in battle. Inventory and money are shared.
//
// COMPANIONS (content/companions/) are NPCs, not PCs: they travel and fight with the party for longer than an escort,
//   but the game runs them. The player can look at their deck, gear, behaviors and skills but not change them; they
//   fight on their own behaviors, gain XP (a full share) and level up, train classes and get gear on their own
//   (companions.js). They have no TU and no pets, can't lead, and count as half a member for Leadership and threat.
//   pc.npc = true marks one. RECRUITED STRANGERS (recruitStranger) are PCs: they live in state.companions too, but
//   without a template or the npc mark, and the player controls them like the main character.
//   Templates:
//   { "id": "bram", "name": "Bram", "icon": "🪓", "description": "…", "level": 2,
//     "attributes": { "strength": 26 }, "classes": { "warrior": 1 }, "skills": { "leadership": 1 },
//     "equipment": ["rusty_sword"], "faction": "greenwood_village", "freeAt": "honored",
//     "hire": { "price": 40, "currency": "gold", "days": 3 } }
//   - Hired at a TAVERN: a location with "tavern": { "companions": ["bram", …] }. Those companions show in the sidebar
//     there; talking to one shows their terms and a Hire (or Join) button.
//     A hired companion stays for "days" real-time days (default 3), then returns to the tavern. Its starting gear
//     belongs to it (it can't be unequipped and leaves with it).
//   - Free: with "faction" set, once the party's reputation with that faction reaches "freeAt" (a rank or a number,
//     default "honored") the companion joins for free and stays as long as the reputation stays that high.
//   - Permanent: the effect { "type": "gainCompanion", "companion": "bram" } (quest chains, story choices).
//   - Killed: a companion goes back to its own home (companionHome: the template's "home", else its tavern, else where
//     it joined), healed, and waits there (pc.waitAt); the party can pick it up again there, free (a hired one while its
//     contract runs). A PC is Dead until revived (the "revive" effect: items, the Resurrection skill) or until the
//     whole party falls (everyone wakes up at Home).
//   - HOME (state.home, set by a "setHome" effect; else game.json "respawnLocation", else the start location): where the party wakes up after a defeat. There
//     the party can be changed: companions taken out wait at Home until they're added back.
//
// PETS (content/pets/): animals and other creatures. No skills, classes or level points; they gain XP and level up.
//   { "id": "pony", "name": "Pony", "monster": "wolf", "bodyType": "quadruped", "level": 1,
//     "mount": { "capacity": 2, "bonuses": { "accuracy": 0.05 } } }
//   Stats, attack, cards and innate buffs come from the "monster" at the pet's level. Gear slots come from the body
//   type (content/bodyTypes/: { "id": "quadruped", "name": "Four-legged", "slots": ["head", "neck", "chest", "back"] }).
//   Gained with { "type": "gainPet", "pet": "pony", "name": "Biscuit" } (quests, items, abilities). Each PC can have
//   one chosen pet; while that PC is in the party, so is the pet.
//
// MOUNTS: a pet with "mount". Its PC starts battles in the Mounted stance (moves with the mount: no Advance/Flee of
//   its own, follows its melee target, flees with it; the Dismount action or any card that moves it ends it).
//   The mount's "bonuses" apply to the rider while mounted. FAST TRAVEL: when the party's mounts' total capacity
//   covers everyone who isn't a pet (PCs and escorted NPCs), the party can travel straight to any discovered location
//   it can reach, for 1 TU from each PC per FAST_TRAVEL_EXPLORES (5) Explores the trip would normally take (rounded up).
//
// LEADERSHIP (a passive skill): the first PC is free; every PC beyond that and beyond the best Leadership level among
//   them gives every member a stack of the "disorganized" debuff (−1 to all attributes per stack):
//   stacks = ⌊PCs + companions ÷ 2 − 1 − best Leadership⌋ (companions count half). Pets don't count. Only the main character starts with Leadership 1
//   (game.json "player": { "skills": { "leadership": 1 } }); companions have only the skills their entry gives.
//
// Save data: state.companions = { id: pc }, state.party.members = [companion ids in the party],
//            state.pets = { pet id: pet }, pc.petId = the chosen pet, pc.extraPets = [more pets, one per extra pet slot],
//            pc.dead / pet.dead. A PC has 1 pet slot, plus class abilities' "petSlots" (Houndmaster 8: +1).

import { checkAll } from './conditions.js';
import { discover, label } from './effects.js';
import { ATTRIBUTES, creatureSheet, derive, PLAYER_START, primaryAttributes as primaryAttributesOf } from './combat/rules.js';
import { ANIMAL_OTHER_PER_LEVEL, ANIMAL_PRIMARY_PER_LEVEL } from './partySkills.js';
import { equip, handsFreedBy, playerSheet, slotLayout, fits } from './gear.js';
import { createPiece } from './gearInstances.js';
import { trainClass } from './classes.js';
import { newTu, spendTu, accrueTime } from './time.js';
import { boundValue, rankOf, reputationOf, RANK_VALUES } from './reputation.js';
import { returnCopyCharges } from './itemUse.js';
import { connectionOpen, connectionsOf } from './travel.js';
import { isDiscovered } from './state.js';
import { skillLevel } from './skills.js';
import { stateDistance } from './zoneStates.js';
import { eventConnections } from './events.js';
const TIMEBENDING_SKILL = 'timebending';

import { activeTalents } from './talents.js';
import { timesReceived } from './classes.js';
export const MAIN_ID = 'player';
export { GAME_DAY_MS as DAY_MS } from './calendar.js'; // hired companions' contracts run in game days
import { GAME_DAY_MS as DAY_MS } from './calendar.js';
import { pickPortrait } from './portraits.js';
export const DEFAULT_CONTRACT_DAYS = 3;
export const DEFAULT_FREE_AT = 'honored';
export const FAST_TRAVEL_EXPLORES = 5;
export const LEADERSHIP = 'leadership';
export const COMPANION_WEIGHT = 0.5; // a companion counts as half a party member (Leadership, threat)
export const DISORGANIZED = 'disorganized';
export const REVIVE_HP = 0.25; // share of max HP a revived character comes back with

// ---- Who is who ----

/** Roster / view keys: "p" (main character), "pc:<companion id>", "pet:<pet id>". */
export const pcKey = (pc) => (!pc || pc.id === MAIN_ID || pc.id == null ? 'p' : `pc:${pc.id}`);
export const petKey = (pet) => `pet:${pet.id}`;

/** A PC by id, key or object (null = the main character). */
export function pcById(state, x) {
  if (x && typeof x === 'object') return x;
  if (x == null || x === MAIN_ID || x === 'p') return state.player;
  const id = String(x).startsWith('pc:') ? String(x).slice(3) : x;
  return state.companions?.[id] ?? null;
}

/** A PC or pet by roster key: { type: 'pc' | 'pet', who } or null. */
export function memberByKey(state, key) {
  if (key && typeof key === 'object') return { type: key.isPet ? 'pet' : 'pc', who: key };
  if (String(key).startsWith('pet:')) {
    const pet = state.pets?.[String(key).slice(4)];
    return pet ? { type: 'pet', who: pet } : null;
  }
  const pc = pcById(state, key);
  return pc ? { type: 'pc', who: pc } : null;
}

export const isMain = (state, pc) => pc === state.player;
/** A PC's name (everyone is named in the third person). */
export const pcName = (state, pc) => pc?.name ?? '?';

// ---- The party leader ----
// The PC the story is told about: narration names them ("Ash pushes the door open"), and story checks that don't
// name a character use them. Any PC in the party can lead; pick one at Home. Shown first in the sidebar.
// Save data: state.party.leader = companion id, or absent for the main character.

/** The party leader (the main character unless a companion in the party was made leader). */
export function leaderOf(state) {
  const pcs = partyPcs(state);
  const id = state.party?.leader;
  const chosen = id === MAIN_ID ? state.player : id ? state.companions?.[id] : null;
  if (chosen && pcs.includes(chosen) && !chosen.dead) return chosen;
  // Otherwise the main character if they're along, else the first living PC in the party.
  if (pcs.includes(state.player) && !state.player.dead) return state.player;
  return pcs.find((pc) => !pc.dead) ?? pcs[0] ?? state.player;
}

/** Make a PC the leader (at Home, outside battles and scenes). id: a companion id, or 'player' / null for the main character. */
export function setLeader(ctx, id) {
  const { db, state } = ctx;
  if (state.battle || state.scene) return 'Finish the current encounter first.';
  if (!canChangeParty(db, state)) return 'The party leader can only be changed at a Sanctuary.';
  const pc = !id || id === MAIN_ID ? state.player : state.companions?.[id];
  if (!pc || !partyPcs(state).includes(pc)) return 'Only a character in the party can lead it.';
  if (pc.dead) return `${pc.name} is Dead.`;
  if (pc === state.player) { state.party.leader = MAIN_ID; ctx.log(`${pc.name} leads the party.`, 'system'); return null; }
  if (pc.isPet) return 'A pet can\'t lead the party.';
  state.party.leader = id;
  ctx.log(`${pc.name} leads the party.`, 'system');
  return null;
}

/** "he" / "she" / "they" forms for a character. */
export function pronounsOf(pc) {
  if (pc?.gender === 'male') return { he: 'he', him: 'him', his: 'his', hers: 'his', himself: 'himself', plural: false };
  if (pc?.gender === 'female') return { he: 'she', him: 'her', his: 'her', hers: 'hers', himself: 'herself', plural: false };
  return { he: 'they', him: 'them', his: 'their', hers: 'theirs', himself: 'themself', plural: true };
}

/** The party, as a subject: the leader's name alone, or "the party" when there are several PCs. Takes singular verbs. */
export const partyName = (state, cap = false) => (partySize(state) > 1 ? (cap ? 'The party' : 'the party') : leaderOf(state).name);
export const keyOf = (state, who) => (who?.isPet ? petKey(who) : pcKey(who));

/** Is the main character with the party (not waiting at Home)? */
export const mainInParty = (state) => Boolean(state.player) && !state.party?.mainAtHome;

/** Is this an NPC companion (not a PC: the game runs it)? */
export const isCompanionNpc = (pc) => Boolean(pc && !pc.isPet && pc.npc);

/** The party's PCs: the main character first (if not at Home), then recruited PCs in the party (dead ones too). */
export function partyPcs(state) {
  const comps = (state.party?.members ?? []).map((id) => state.companions?.[id]).filter((pc) => pc && !pc.npc);
  if (!mainInParty(state) && comps.length) return comps;
  return [state.player, ...comps]; // (a party is never empty: with nobody else, the main character comes along)
}
/** NPC companions travelling with the party. */
export const partyCompanions = (state) => (state.party?.members ?? []).map((id) => state.companions?.[id]).filter(isCompanionNpc);
/** PCs and companions in the party (everyone but pets). */
export const partyPeople = (state) => [...partyPcs(state), ...partyCompanions(state)];
/** How many people the party has, for "the party" vs a name in narration. */
export const partySize = (state) => partyPcs(state).length + partyCompanions(state).length;
export const livingPcs = (state) => partyPcs(state).filter((pc) => !pc.dead);

/** Pets in the party: each party PC's chosen pet. */
export function partyPets(state) {
  return partyPcs(state).flatMap((pc) => petIdsOf(pc).map((id) => state.pets?.[id])).filter(Boolean);
}
/** Everyone in the party: PCs, companions and the PCs' pets. */
export const partyMembers = (state) => [...partyPcs(state), ...partyCompanions(state), ...partyPets(state)];

/** The PC whose chosen pet this is, or null. */
export function ownerOf(state, petId) {
  return [state.player, ...Object.values(state.companions ?? {})].find((pc) => petIdsOf(pc).includes(petId)) ?? null;
}

/** Companions waiting at Home (owned, not in the party). */
export function companionsAtHome(state) {
  const inParty = new Set(state.party?.members ?? []);
  // Stranded at a far dock or held captive (mishaps.js): not at Home.
  const away = (pc) => pc.stranded || pc.captive;
  const waiting = Object.values(state.companions ?? {}).filter((pc) => !inParty.has(pc.id) && !pc.waitAt && !away(pc));
  return partyPcs(state).includes(state.player) || away(state.player) ? waiting : [state.player, ...waiting];
}

/** NPC companions waiting somewhere other than Home (back at their own home after falling): [pc]. */
export const companionsAway = (state) => Object.values(state.companions ?? {}).filter((pc) => pc.waitAt && !(state.party?.members ?? []).includes(pc.id));

/** Companions waiting at this location (Home or their own home): they can rejoin here. */
export function companionsWaitingHere(db, state) {
  return Object.values(state.companions ?? {}).filter((pc) => isCompanionNpc(pc) && !(state.party?.members ?? []).includes(pc.id)
    && (pc.waitAt ?? homeLocation(db, state)) === state.location);
}

/** Where a companion goes when it falls: the template's "home", else its tavern, else where it joined, else Home. */
export function companionHome(db, state, pc) {
  const tpl = db.companions?.[pc?.template];
  for (const id of [tpl?.home, pc?.hire?.tavern, pc?.joinedAt]) if (id && db.locations?.[id]) return id;
  return homeLocation(db, state);
}

/** A companion fell in battle: it is carried back to its home, healed, and waits there to rejoin. */
export function companionFalls(ctx, pc) {
  const { db, state } = ctx;
  const home = companionHome(db, state, pc);
  state.party.members = state.party.members.filter((x) => x !== pc.id);
  delete pc.dead;
  const d = derive(playerSheet(db, pc));
  pc.hp = d.maxHp; pc.mp = d.maxMp;
  if (home === homeLocation(db, state)) delete pc.waitAt; else pc.waitAt = home;
  ctx.log(`💀 ${pc.name} has fallen. They are carried back to ${label(db.locations?.[home], home)} to recover, and can rejoin the party there.`, 'hurt', { kind: 'companions', id: pc.template ?? pc.id });
}

// A character can make another place Home with the effect { "type": "setHome" } (e.g. signing a guild register): state.home.
export const homeLocation = (db, state = null) => (state?.home && db.locations?.[state.home] ? state.home : db.config.respawnLocation ?? db.config.startLocation);
export const isHome = (db, state) => state.location === homeLocation(db, state);
/** The party can be changed (who comes along, who leads) at Home or any Sanctuary. */
export const canChangeParty = (db, state) => isHome(db, state) || Boolean(db.locations?.[state.location]?.sanctuary);

// ---- Pets ----

export const petTemplate = (db, pet) => db.pets?.[pet?.template] ?? null;
export const petMonster = (db, pet) => db.monsters?.[petTemplate(db, pet)?.monster] ?? null;
// A pet's "mount", if it can carry anyone yet: "mount": { …, "minLevel": 10 } is a pet that grows into a mount (a
// griffon chick carries no one until pet level 10).
export const mountOf = (db, pet) => {
  const m = petTemplate(db, pet)?.mount ?? null;
  return m && Number(pet?.stats?.level ?? 0) >= Number(m.minLevel ?? 0) ? m : null;
};
export const isMount = (db, pet) => Number(mountOf(db, pet)?.capacity ?? 0) > 0 || Boolean(mountOf(db, pet));

/** A pet's stat block before gear and buffs: its monster at the pet's level. */
export function petBaseSheet(db, pet) {
  const m = petMonster(db, pet) ?? { id: pet?.template ?? 'pet' };
  const sheet = creatureSheet(m, { level: pet?.stats?.level ?? 0 });
  return { ...sheet, level: pet?.stats?.level ?? sheet.level ?? 0 };
}

/** Gain a pet (effect "gainPet"). The first pet is given to the main character if they have none. */
export function gainPet(ctx, templateId, name = null) {
  const { db, state } = ctx;
  const tpl = db.pets?.[templateId];
  if (!tpl) return null;
  state.pets ??= {};
  state.petSeq = (state.petSeq ?? 0) + 1;
  const id = `${templateId}#${state.petSeq}`;
  const monster = db.monsters?.[tpl.monster];
  const level = Math.max(0, Math.floor(Number(tpl.level ?? monster?.level ?? 0)));
  const pet = {
    id, isPet: true, template: templateId,
    name: name ?? tpl.name ?? monster?.name ?? templateId,
    stats: { level },
    xp: 0, // XP within the current level
    equipment: {},
    buffs: [],
  };
  const d = derive(playerSheet(db, pet));
  pet.hp = d.maxHp;
  pet.mp = d.maxMp;
  state.pets[id] = pet;
  discover(ctx, 'pets', templateId, { quiet: true });
  if (tpl.monster) discover(ctx, 'monsters', tpl.monster, { quiet: true });
  ctx.log(`🐾 ${pet.name} joins {party} as a pet${isMount(db, pet) ? ' (a mount)' : ''}!`, 'reward', { kind: 'pets', id: templateId });
  if (!state.player.petId) state.player.petId = id;
  return id;
}

/** A PC's pets, by id: the chosen pet first, then any in extra pet slots. */
export const petIdsOf = (pc) => [pc?.petId, ...(pc?.extraPets ?? [])].filter(Boolean);

/** How many pets a PC can have: 1, plus class abilities with "petSlots" (very rare: Houndmaster level 8). */
export function petSlotsOf(db, pc) {
  let n = 1;
  for (const [classId, entry] of Object.entries(pc?.classes ?? {})) for (const ab of db.classes?.[classId]?.abilities ?? []) if (ab.petSlots) n += Number(ab.petSlots) * timesReceived(ab, entry.level ?? 0);
  return Math.max(1, n);
}

/** Put a pet in one of a PC's pet slots (0 = the main slot; null pet = empty it). A pet belongs to one PC at a time. */
export function assignPet(ctx, pcIdOrKey, petId, slot = 0) {
  if (isCompanionNpc(pcById(ctx.state, pcIdOrKey))) return 'Companions don\'t keep pets.';
  const { db, state } = ctx;
  if (state.battle) return 'Not during a battle.';
  const pc = pcById(state, pcIdOrKey);
  if (!pc) return 'Unknown character.';
  if (petId && !state.pets?.[petId]) return 'Unknown pet.';
  const slots = petSlotsOf(db, pc);
  const i = Math.max(0, Math.floor(Number(slot) || 0));
  if (i >= slots) return `${pc.name} only has ${slots} pet slot${slots === 1 ? '' : 's'}.`;
  if (petId) for (const other of [state.player, ...Object.values(state.companions ?? {})]) {
    if (other.petId === petId) other.petId = null;
    if (other.extraPets) other.extraPets = other.extraPets.map((x) => (x === petId ? null : x));
  }
  if (i === 0) pc.petId = petId || null;
  else { pc.extraPets ??= []; while (pc.extraPets.length < i) pc.extraPets.push(null); pc.extraPets[i - 1] = petId || null; }
  if (pc.extraPets) { pc.extraPets = pc.extraPets.slice(0, slots - 1); while (pc.extraPets.length && !pc.extraPets.at(-1)) pc.extraPets.pop(); if (!pc.extraPets.length) delete pc.extraPets; }
  const pet = petId && state.pets[petId];
  ctx.log(pet ? `${pet.name} is now ${pc.name}'s pet.` : `${pc.name} has one pet fewer now.`, 'system');
  return null;
}

// ---- Companions ----

/** A new PC from a companion template. Gear is created as pieces; hired companions' gear is bound to them. */
export function createCompanion(db, state, tpl, { bound = false } = {}) {
  const level = Math.max(0, Math.floor(Number(tpl.level ?? 0)));
  const stats = {
    level,
    mp: tpl.mp ?? PLAYER_START.mp,
    attributes: { ...PLAYER_START.attributes, ...(db.races?.[tpl.race]?.attributes ?? {}), ...(tpl.attributes ?? {}) },
    attack: { ...PLAYER_START.attack, ...(tpl.attack ?? {}) },
  };
  const pc = {
    id: tpl.id, template: tpl.id, npc: true, joinedAt: state.location ?? null,
    race: tpl.race && db.races?.[tpl.race] ? tpl.race : null,
    gender: tpl.gender ?? null,
    name: tpl.name ?? tpl.id,
    icon: tpl.icon ?? '🧑',
    stats,
    xp: 0, // XP within the current level
    levelPoints: 0,
    equipment: {},
    buffs: [],
    classes: {},
    skills: { ...(tpl.skills ?? {}) }, // only the main character starts with game.json's starting skills (Leadership 1)
    petId: null,
    ...newTu(db),
  };
  if (Array.isArray(tpl.behaviors) && tpl.behaviors.length) pc.behaviors = structuredClone(tpl.behaviors); // their auto-battle start
  for (const [classId, n] of Object.entries(tpl.classes ?? {})) {
    for (let i = 0; i < Math.floor(Number(n) || 0); i++) { pc.levelPoints += 1; if (trainClass(db, pc, classId).error) pc.levelPoints -= 1; }
  }
  pc.levelPoints += Math.max(0, Math.floor(Number(tpl.levelPoints ?? 0)));
  for (const itemId of tpl.equipment ?? []) {
    const item = db.items?.[itemId];
    if (item?.type !== 'gear') continue;
    const slot = slotLayout(db, pc).find((s) => fits(item, s) && !pc.equipment[s.id]);
    if (!slot) continue;
    if (handsFreedBy(db, pc, item, slot).length) continue; // a two-handed weapon and something in the other hand
    const pieceId = createPiece(db, state, itemId);
    if (bound) state.gear[pieceId].boundTo = tpl.id;
    pc.equipment[slot.id] = pieceId;
  }
  const d = derive(playerSheet(db, pc));
  pc.hp = d.maxHp;
  pc.mp = d.maxMp;
  return pc;
}

/** Reputation needed for a companion to join for free (null if it never does). */
export function freeJoinValue(tpl) {
  if (!tpl?.faction) return null;
  const v = boundValue(tpl.freeAt ?? DEFAULT_FREE_AT, 'min');
  return v ?? RANK_VALUES[DEFAULT_FREE_AT];
}
/** Does the party's reputation let this companion join (and stay) for free? */
export function joinsFree(db, state, tpl) {
  const need = freeJoinValue(tpl);
  return need != null && Boolean(db.factions?.[tpl.faction]) && reputationOf(db, state, tpl.faction) >= need;
}

export const hireTerms = (db, tpl) => ({
  price: Math.max(0, Math.floor(Number(tpl?.hire?.price ?? 0))),
  currency: tpl?.hire?.currency ?? db.config.currency ?? 'gold',
  days: Math.max(0.01, Number(tpl?.hire?.days ?? DEFAULT_CONTRACT_DAYS)),
});

/** The tavern here: the companions it offers, or null. */
export function tavernHere(db, state) {
  const t = db.locations?.[state.location]?.tavern;
  if (!t) return null;
  // A companion template's "conditions" (Red Hessa, only if the party spared her) keep it off the tavern's list until they pass.
  return { companions: (t.companions ?? []).filter((id) => db.companions?.[id] && (!db.companions[id].conditions?.length || checkAll(state, db.companions[id].conditions, { db }))) };
}

/** Everything the Hire Companions screen needs for one companion: terms and why it can't be hired. */
export function hireInfo(db, state, id) {
  const tpl = db.companions?.[id];
  if (!tpl) return null;
  const terms = hireTerms(db, tpl);
  const free = joinsFree(db, state, tpl);
  const have = state.inventory[terms.currency] ?? 0;
  let reason = null;
  if (state.battle || (state.scene && state.scene.hire !== id)) reason = 'Finish the current encounter first.';
  else if (state.companions?.[id]) reason = state.party.members.includes(id) ? 'Already in the party.' : `Already with the party (waiting at ${label(db.locations?.[state.companions[id].waitAt ?? homeLocation(db, state)], 'Home')}).`;
  else if (!free && have < terms.price) reason = `Not enough ${label(db.items?.[terms.currency], terms.currency)}.`;
  return { tpl, ...terms, free, freeAt: freeJoinValue(tpl), reason };
}

/** Hire a companion at the tavern here. Returns an error message or null. */
export function hireCompanion(ctx, id) {
  const { db, state } = ctx;
  const tavern = tavernHere(db, state);
  if (!tavern?.companions.includes(id)) return 'They are not here.';
  const info = hireInfo(db, state, id);
  if (info.reason) return info.reason;
  if (!info.free && info.price > 0) {
    const left = (state.inventory[info.currency] ?? 0) - info.price;
    if (left > 0) state.inventory[info.currency] = left; else delete state.inventory[info.currency];
  }
  const pc = createCompanion(db, state, info.tpl, { bound: true });
  pc.hire = info.free
    ? { tavern: state.location, free: true, faction: info.tpl.faction }
    : { tavern: state.location, until: Date.now() + info.days * DAY_MS };
  addCompanion(ctx, pc);
  discover(ctx, 'companions', id, { quiet: true });
  const name = info.tpl.name ?? id;
  ctx.log(info.free
    ? `${name} joins the party for free, as a friend of ${label(db.factions?.[info.tpl.faction], info.tpl.faction)}.`
    : `{Leader} hires ${name} for ${info.price} ${label(db.items?.[info.currency], info.currency)}: ${formatDays(info.days)}.`, 'reward', { kind: 'companions', id });
  return null;
}

/** A companion joins permanently (effect "gainCompanion"). */
export function gainCompanion(ctx, id) {
  const { db, state } = ctx;
  const tpl = db.companions?.[id];
  if (!tpl) return;
  const existing = state.companions?.[id];
  if (existing && !existing.hire) return; // already a permanent companion
  if (existing) { delete existing.hire; ctx.log(`${existing.name} decides to stay with the party for good.`, 'reward', { kind: 'companions', id }); return; }
  addCompanion(ctx, createCompanion(db, state, tpl));
  discover(ctx, 'companions', id, { quiet: true });
  ctx.log(`${tpl.name ?? id} joins the party!`, 'reward', { kind: 'companions', id });
}

/**
 * The stranger the party just met (state.stranger, see strangers.js) joins as a new PC: effect
 * { "type": "recruitStranger", "level": 0 }.
 */
export function recruitStranger(ctx, e = {}) {
  const { db, state } = ctx;
  const s = state.stranger;
  if (!s) return;
  state.strangerSeq = (state.strangerSeq ?? 0) + 1;
  const id = `stranger_${state.strangerSeq}`;
  const race = db.races?.[s.race];
  const pc = createCompanion(db, state, { id, name: s.name, race: s.race, gender: s.gender, icon: race?.icon ?? '🧑', level: Math.max(0, Math.floor(Number(e.level ?? 0))) });
  delete pc.template; delete pc.npc; delete pc.joinedAt; // a PC, not an NPC companion from a template
  const portrait = pickPortrait(db, s.race, s.gender); // a random portrait for their race and gender (portraits.js)
  if (portrait) pc.portrait = portrait;
  addCompanion(ctx, pc);
  delete state.stranger;
  ctx.log(`${pc.name} joins the party!`, 'reward');
}

function addCompanion(ctx, pc) {
  const { state } = ctx;
  (state.companions ??= {})[pc.id] = pc;
  if (!state.party.members.includes(pc.id)) state.party.members.push(pc.id);
}

/** A companion leaves for good (contract over, killed while hired…): gear back to the party (theirs goes with them). */
export function companionLeaves(ctx, id, message) {
  const { db, state } = ctx;
  const pc = state.companions?.[id];
  if (!pc) return;
  for (const [slot, itemId] of Object.entries(pc.equipment ?? {})) {
    if (!itemId) continue;
    if (state.gear?.[itemId]?.boundTo === id) { delete state.gear[itemId]; continue; } // theirs: it leaves with them
    returnCopyCharges(db, state, itemId, pc.equipCharges?.[slot]);
    state.inventory[itemId] = (state.inventory[itemId] ?? 0) + 1;
  }
  delete state.companions[id];
  state.party.members = state.party.members.filter((x) => x !== id);
  if (message) ctx.log(message, 'system', { kind: 'companions', id: pc.template ?? id });
  // The last one out with the main character waiting at Home: the main character takes over the party again.
  if (state.party.mainAtHome && !state.party.members.length) { delete state.party.mainAtHome; delete state.player.stranded; delete state.player.captive; ctx.log(`${state.player.name} rejoins the party.`, 'system'); }
}

const tavernName = (db, pc) => label(db.locations?.[pc.hire?.tavern], pc.hire?.tavern ?? 'the tavern');

/**
 * Contracts and free companions: a contract that ran out ends (unless reputation now lets them stay for free);
 * a free companion leaves when the reputation drops. Not during a battle. Returns true if anything changed.
 */
export function checkContracts(ctx, now = Date.now()) {
  const { db, state } = ctx;
  if (state.battle) return false;
  let changed = false;
  for (const pc of Object.values(state.companions ?? {})) {
    if (!pc.hire) continue;
    const tpl = db.companions?.[pc.template];
    if (pc.hire.free) {
      if (tpl && joinsFree(db, state, tpl)) continue;
      companionLeaves(ctx, pc.id, `${pc.name} is no longer welcome among the party\'s friends and returns to ${tavernName(db, pc)}.`);
      changed = true;
    } else if (now >= pc.hire.until) {
      if (tpl && joinsFree(db, state, tpl)) {
        pc.hire = { tavern: pc.hire.tavern, free: true, faction: tpl.faction };
        ctx.log(`${pc.name}'s contract is over, but as a friend of ${label(db.factions?.[tpl.faction], tpl.faction)} they stay for free.`, 'reward');
      } else companionLeaves(ctx, pc.id, `${pc.name}'s contract is over. They return to ${tavernName(db, pc)}.`);
      changed = true;
    }
  }
  return changed;
}

/** "2 days", "1 day 6 h", "5 h", "20 min" */
export function formatDays(days) {
  const mins = Math.round(days * 24 * 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  const rest = h % 24;
  return `${d} day${d === 1 ? '' : 's'}${rest ? ` ${rest} h` : ''}`;
}

/** One line about how long a companion stays: "Contract: 2 days 3 h left", "Stays while Honored with …". */
export function contractLine(db, state, pc) {
  if (!pc?.hire) return pc && pc !== state.player ? 'Permanent companion' : pc === state.player ? 'Founding member' : null;
  if (pc.hire.free) {
    const tpl = db.companions?.[pc.template];
    const need = freeJoinValue(tpl);
    return `Stays for free while the party is ${need != null ? rankOf(need).label : 'friendly'} or better with ${label(db.factions?.[pc.hire.faction], pc.hire.faction)}`;
  }
  return `Contract: ${formatDays(Math.max(0, pc.hire.until - Date.now()) / DAY_MS)} left (then back to ${tavernName(db, pc)})`;
}

// ---- Home: changing the party ----

export function addToParty(ctx, id) {
  const { db, state } = ctx;
  if (state.battle || state.scene) return 'Finish the current encounter first.';
  const npc = state.companions?.[id];
  if (isCompanionNpc(npc) && npc.waitAt) {
    // A companion back at its own home after falling: picked up there.
    if (state.party.members.includes(id)) return 'Already in the party.';
    if (state.location !== npc.waitAt) return `${npc.name} is waiting at ${label(db.locations?.[npc.waitAt], npc.waitAt)}.`;
    delete npc.waitAt;
    state.party.members.push(id);
    ctx.log(`${npc.name} rejoins the party.`, 'system', { kind: 'companions', id: npc.template ?? id });
    return null;
  }
  const who = id === MAIN_ID || id === 'p' ? state.player : state.companions?.[id];
  if (who?.captive) return `${who.name} is held captive near ${label(db.locations?.[who.captive.near], who.captive.near)}: rescue them first.`;
  if (who?.stranded) {
    // Stranded at a far dock (mishaps.js): picked up there.
    if (state.location !== who.stranded.location) return `${who.name} is stranded at ${label(db.locations?.[who.stranded.location], who.stranded.location)}.`;
    delete who.stranded;
    if (who === state.player) delete state.party.mainAtHome; else if (!state.party.members.includes(id)) state.party.members.push(id);
    ctx.log(`⚓ ${who.name} is picked up and rejoins the party.`, 'system');
    return null;
  }
  if (!canChangeParty(db, state)) return 'The party can only be changed at a Sanctuary.';
  if (who?.errand) return `${who.name} is out on an errand: recall them first.`;
  if (id === MAIN_ID || id === 'p') {
    if (mainInParty(state) || partyPcs(state).includes(state.player)) return 'Already in the party.';
    delete state.party.mainAtHome;
    ctx.log(`${state.player.name} rejoins the party.`, 'system');
    return null;
  }
  const pc = state.companions?.[id];
  if (!pc) return 'Unknown companion.';
  if (state.party.members.includes(id)) return 'Already in the party.';
  state.party.members.push(id);
  ctx.log(`${pc.name} rejoins the party.`, 'system');
  return null;
}

export function removeFromParty(ctx, id) {
  const { db, state } = ctx;
  if (state.battle || state.scene) return 'Finish the current encounter first.';
  if (!canChangeParty(db, state)) return 'The party can only be changed at a Sanctuary.';
  if (id === MAIN_ID || id === 'p') {
    if (!partyPcs(state).includes(state.player)) return 'Not in the party.';
    if (partyPcs(state).length <= 1) return 'Someone has to go adventuring: the party needs at least one character.';
    state.party.mainAtHome = true;
    if (state.party.leader === MAIN_ID) delete state.party.leader;
    ctx.log(`${state.player.name} stays behind at Home.`, 'system');
    return null;
  }
  const pc = state.companions?.[id];
  if (!pc || !state.party.members.includes(id)) return 'Not in the party.';
  if (partyPcs(state).length <= 1) return 'Someone has to go adventuring: the party needs at least one character.';
  state.party.members = state.party.members.filter((x) => x !== id);
  if (state.party.leader === id) delete state.party.leader; // the main character leads again
  ctx.log(`${pc.name} stays behind at Home.`, 'system');
  return null;
}

// ---- Dead and revived ----

/** Everyone in the party who is Dead (PCs, then pets). */
export const deadMembers = (state) => partyMembers(state).filter((m) => m.dead);

/** Bring a dead PC or pet back with a share of max HP. */
export function reviveMember(ctx, who, fraction = REVIVE_HP) {
  const { db } = ctx;
  if (!who?.dead) return false;
  delete who.dead;
  const d = derive(playerSheet(db, who));
  who.hp = Math.max(1, Math.ceil(d.maxHp * Math.max(0.01, Math.min(1, Number(fraction) || REVIVE_HP))));
  who.mp = Math.min(who.mp ?? 0, d.maxMp);
  ctx.log(`✨ ${who.name} is revived!`, 'levelup');
  return true;
}

/**
 * Effect { "type": "revive", "hp": 0.25 }: revives the chosen member (ctx.reviveTarget) or the first Dead one.
 * "pets": true only revives pets (the Pet Refresh potion).
 */
export function reviveEffect(ctx, e) {
  const { state } = ctx;
  const ok = (m) => m && (!e.pets || m.isPet);
  const chosen = ctx.reviveTarget && memberByKey(state, ctx.reviveTarget)?.who;
  const target = (ok(chosen) && chosen) || deadMembers(state).find(ok);
  if (!target?.dead) { ctx.log('There is no one to revive.', 'system'); return; }
  reviveMember(ctx, target, e.hp ?? REVIVE_HP);
}

/** A whole-party defeat: everyone (Dead or not) wakes up. */
export function reviveAll(ctx, fraction) {
  const { db, state } = ctx;
  const wake = (m) => {
    delete m.dead;
    const d = derive(playerSheet(db, m));
    m.hp = Math.max(1, Math.ceil(d.maxHp * fraction));
    m.mp = Math.min(m.mp ?? 0, d.maxMp);
  };
  const inParty = new Set(partyMembers(state));
  for (const m of inParty) wake(m);
  // Waking up at Home also brings back anyone dead who wasn't with the party: pets not in use, PCs left at Home.
  const benched = [...Object.values(state.pets ?? {}), ...companionsAtHome(state)].filter((m) => m && !inParty.has(m) && m.dead);
  for (const m of benched) wake(m);
  if (benched.length) ctx.log(`${benched.map((m) => m.name).join(', ')} ${benched.length === 1 ? 'is' : 'are'} back on their feet at Home too.`, 'system');
}

// ---- Leadership ----

/** How many PCs the party has beyond its best Leadership: the stacks of "disorganized" everyone gets. */
export function disorganization(db, state) {
  const pcs = partyPcs(state);
  const companions = partyCompanions(state).length;
  const lead = Math.max(0, ...livingPcs(state).map((pc) => skillLevel(db, pc, LEADERSHIP).total));
  // The first character is free: stacks = ⌊PCs + companions ÷ 2 − 1 − best Leadership⌋ (pets don't count).
  const size = pcs.length + companions * COMPANION_WEIGHT;
  return { pcs: pcs.length, companions, size, leadership: lead, stacks: db.buffs?.[DISORGANIZED] ? Math.max(0, Math.floor(size - 1 - lead)) : 0 };
}

/** Store each member's Disorganized stacks (shown as an ongoing debuff; see activeBuffs). */
export function syncParty(db, state) {
  const { stacks } = disorganization(db, state);
  const inParty = new Set(partyMembers(state));
  // Gear "partyBuffs": ongoing buffs the wearer gives every pet and hired companion in the party (Shepherd's Bell).
  const auras = [];
  for (const m of inParty) for (const id of Object.values(m.equipment ?? {})) for (const b of db.items?.[id]?.partyBuffs ?? []) if (db.buffs?.[b]) auras.push({ id: b, from: db.items[id].name ?? id });
  // Timebending: each level is 1 more TU a day (and a higher TU cap) for that character (time.js).
  for (const m of [state.player, ...Object.values(state.companions ?? {})]) {
    if (!m || m.isPet || m.template) continue;
    const tb = skillLevel(db, m, TIMEBENDING_SKILL).total;
    if (tb > 0) m.tuBonus = tb; else delete m.tuBonus;
  }
  for (const m of [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})]) {
    const n = inParty.has(m) ? stacks : 0;
    if (n) m.disorganized = n; else delete m.disorganized;
    const mine = inParty.has(m) && (m.isPet || m.npc) ? auras : [];
    if (mine.length) m.partyAuras = mine; else delete m.partyAuras;
    if (!m.isPet && m.extraPets?.length) { const keep = petSlotsOf(db, m) - 1; if (m.extraPets.length > keep) m.extraPets = m.extraPets.slice(0, Math.max(0, keep)); if (!m.extraPets.length) delete m.extraPets; }
    // Class abilities with "petBonuses" (Houndmaster): the owner's class makes their pet stronger.
    if (m.isPet) {
      const owner = ownerOf(state, m.id);
      const pb = [];
      for (const [classId, entry] of Object.entries(owner?.classes ?? {})) for (const ab of db.classes?.[classId]?.abilities ?? []) {
        const times = ab.petBonuses ? timesReceived(ab, entry.level ?? 0) : 0;
        if (times) pb.push({ label: `${owner.name}'s ${ab.name ?? db.classes[classId].name}`, bonuses: ab.petBonuses, times });
      }
      // Animal Handling (partySkills.js): +1 to the pet's three primary attributes and +0.5 to the other five per level.
      const ah = owner ? skillLevel(db, owner, 'animal_handling').total : 0;
      if (ah > 0) {
        const tpl = db.monsters?.[db.pets?.[m.template]?.monster] ?? null;
        const prim = primaryAttributesOf(tpl ? { ...tpl, attributes: { ...(tpl._raceAttributes ?? {}), ...(tpl.attributes ?? {}) } } : {});
        const attributes = Object.fromEntries(Object.keys(ATTRIBUTES).map((k) => [k, prim.includes(k) ? ANIMAL_PRIMARY_PER_LEVEL : ANIMAL_OTHER_PER_LEVEL]));
        pb.push({ label: `${owner.name}'s Animal Handling`, bonuses: { attributes }, times: ah });
      }
      if (pb.length) m.ownerBonuses = pb; else delete m.ownerBonuses;
    }
    // Talents (talents.js): every party member gets the party's active talents.
    const tal = inParty.has(m) ? activeTalents(db, state) : [];
    if (tal.length) m.talents = tal; else delete m.talents;
  }
}

// ---- Fast travel ----

/** Capacity of the party's (living) mounts, and how many need carrying (PCs + escorted NPCs). */
export function mountCapacity(db, state) {
  // A saddle's "mountCapacity" adds (or takes away) seats on its mount.
  const seats = (p) => (mountOf(db, p) ? Math.max(0, Number(mountOf(db, p)?.capacity ?? 0) + Number(db.items?.[p.equipment?.saddle]?.mountCapacity ?? 0)) : 0);
  const capacity = partyPets(state).filter((p) => !p.dead).reduce((s, p) => s + seats(p), 0);
  const riders = partySize(state) + (state.party?.followers ?? []).filter((id) => db.npcs?.[id]).length;
  return { capacity, riders, ok: capacity > 0 && capacity >= riders };
}

/**
 * Discovered places the party could ride to: [{ id, explores, tu, reason }]. explores = the Explores the trip would
 * normally take (shortest route through discovered places, minus Explores already made here); tu = from each PC.
 */
export function fastTravelOptions(db, state) {
  const here = state.location;
  const dist = new Map([[here, 0]]);
  const queue = [here];
  // Dijkstra on a tiny graph (simple scan is plenty).
  const done = new Set();
  while (queue.length) {
    queue.sort((a, b) => dist.get(a) - dist.get(b));
    const at = queue.shift();
    if (done.has(at)) continue;
    done.add(at);
    for (const c of [...connectionsOf(db.locations?.[at]), ...eventConnections(db, state, at)]) {
      if (!db.locations?.[c.id] || !isDiscovered(state, 'locations', c.id) || !connectionOpen(db, state, at, c)) continue;
      const cd = stateDistance(db, state, at, c);
      const step = at === here ? Math.max(0, cd - (state.exploresHere ?? 0)) : cd;
      const d = dist.get(at) + step;
      if (!dist.has(c.id) || d < dist.get(c.id)) { dist.set(c.id, d); queue.push(c.id); }
    }
  }
  const mounts = mountCapacity(db, state);
  const pcs = partyPcs(state);
  return [...dist].filter(([id]) => id !== here).map(([id, explores]) => {
    const tu = Math.ceil(explores / FAST_TRAVEL_EXPLORES);
    pcs.forEach((pc) => accrueTime(pc));
    const short = pcs.filter((pc) => pc.tu < tu);
    let reason = null;
    if (state.battle || state.scene) reason = 'Finish the current encounter first.';
    else if (!mounts.ok) reason = `The mounts carry ${mounts.capacity}; the party needs room for ${mounts.riders}.`;
    else if (short.length) reason = `${short.map((pc) => pcName(state, pc)).join(', ')} ${short.length === 1 ? 'needs' : 'need'} ${tu} TU.`;
    return { id, explores, tu, reason };
  }).sort((a, b) => a.explores - b.explores);
}

/** Pay the fast-travel TU. Returns { error } or { tu }. (The game moves the party.) */
export function payFastTravel(db, state, id) {
  const opt = fastTravelOptions(db, state).find((o) => o.id === id);
  if (!opt) return { error: "The party can't ride there from here." };
  if (opt.reason) return { error: opt.reason };
  for (const pc of partyPcs(state)) spendTu(pc, opt.tu);
  return { tu: opt.tu, explores: opt.explores };
}
