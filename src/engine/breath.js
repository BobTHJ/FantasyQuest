// ============================================================================
//  BREATH — water-breathing for underwater places (the Coral Throne, the Drowned Court).
// ============================================================================
//
// A location with "underwater": true needs every party member to breathe water: the way down stays shut until they
// all can. "surface": "<location>" names the way back up (always open, and free the moment anyone runs out of breath).
//
// Who breathes:
//   naturally   a race with "aquatic": true (the merrow), a pet or companion template with "aquatic": true, or gear
//               with "waterBreathing": true (the Pearl of the Deep) — "aquatic" members
//   for a while member.breath = Explores of breath left: { "type": "breath", "amount": 10, "party"?: true } (potions,
//               Tidebreath). Each Explore in an underwater place uses one. With none left, a member takes drowning
//               damage (DROWN_SHARE of max HP) each Explore until the party surfaces.
// Pets: a non-aquatic pet with no breath stays behind on the surface (pet.leftAbove) and can't be called into fights
// underwater; it is back as soon as the party surfaces.
// Diving bell: { "type": "breath", "amount": n, "refill": true } on an encounter (a ship's bell lowered on a chain).
// Underwater fighting (combat): fire damage is halved (FIRE_UNDERWATER).

import { derive } from './combat/rules.js';
import { playerSheet } from './gear.js';
import { livingPcs, partyCompanions, partyPets } from './party.js';

export const DROWN_SHARE = 0.12;
export const FIRE_UNDERWATER = 0.5;
export const POTION_BREATH = 10;

export const isUnderwater = (db, locId) => Boolean(db.locations?.[locId]?.underwater);
export const underwaterHere = (db, state) => isUnderwater(db, state?.location);

/** Does this member breathe water by nature (race, template, gear)? */
export function aquatic(db, m) {
  if (!m) return false;
  if (m.template && db.pets?.[m.template] && !db.companions?.[m.template]) return Boolean(db.pets[m.template].aquatic);
  if (db.races?.[m.race]?.aquatic) return true;
  if (m.template && db.companions?.[m.template]?.aquatic) return true;
  return Object.values(m.equipment ?? {}).some((id) => db.items?.[id]?.waterBreathing);
}

/** The people (PCs and companions) and pets in the party. */
const people = (state) => [...livingPcs(state), ...partyCompanions(state).filter((c) => !c.dead)];
const pets = (state) => partyPets(state).filter((p) => !p.dead);

export const canBreathe = (db, m) => aquatic(db, m) || Number(m?.breath ?? 0) > 0;

/** Why the party can't go down to this place (null: it can). Pets don't hold the party back: they stay above. */
export function diveBlocker(db, state, toId) {
  if (!isUnderwater(db, toId)) return null;
  const cant = people(state).filter((m) => !canBreathe(db, m));
  return cant.length ? `${cant.map((m) => m.name).join(', ')} can't breathe underwater. Drink a Potion of Water-breathing (or cast Tidebreath) first.` : null;
}

/** A pet that can't come into a fight here (underwater without breath). */
export const petLeftAbove = (db, state, pet) => underwaterHere(db, state) && !canBreathe(db, pet);

/** Give breath: amount Explores (or top up to it with refill). */
export function giveBreath(ctx, { amount = POTION_BREATH, party = false, who = null, refill = false } = {}) {
  const { db, state } = ctx;
  const targets = party ? [...people(state), ...pets(state)] : [who].filter(Boolean);
  for (const m of targets) {
    if (aquatic(db, m)) continue;
    m.breath = refill ? Math.max(Number(m.breath ?? 0), amount) : Number(m.breath ?? 0) + amount;
  }
  if (targets.length) ctx.log(`🫧 ${party ? '{Party}' : targets[0].name} can breathe underwater (${amount} Explores${refill ? ', topped up' : ''}).`, 'special');
}

/** On every Explore underwater: breath runs down, and those without it start to drown. */
export function burnBreath(ctx) {
  const { db, state } = ctx;
  if (!underwaterHere(db, state)) return;
  for (const p of pets(state)) if (!aquatic(db, p) && Number(p.breath ?? 0) > 0) p.breath -= 1; // pets out of breath just stay above
  for (const m of people(state)) {
    if (aquatic(db, m)) continue;
    if (Number(m.breath ?? 0) > 0) {
      m.breath -= 1;
      if (m.breath === 2) ctx.log(`🫧 ${m.name} is running short of breath (2 Explores left).`, 'system');
      if (m.breath === 0) ctx.log(`🫧 ${m.name} is out of breath! Surface, or drink another potion.`, 'hurt');
      continue;
    }
    const max = derive(playerSheet(db, m)).maxHp;
    const dmg = Math.max(1, Math.round(max * DROWN_SHARE));
    m.hp = Math.max(1, (m.hp ?? max) - dmg);
    ctx.log(`🌊 ${m.name} is drowning: −${dmg} HP.`, 'hurt');
  }
}

/** The way up from an underwater place: free (distance 0) once anyone is out of breath. */
export function surfaceConnections(db, state, locId) {
  const loc = db.locations?.[locId];
  if (!loc?.underwater || !loc.surface || !db.locations?.[loc.surface]) return [];
  const gasping = [...people(state), ...pets(state)].some((m) => !canBreathe(db, m));
  return gasping ? [{ id: loc.surface, distance: 0, alwaysAvailable: true, surface: true }] : [];
}

/** The party's breath, for the status bar: { min, who } (null when nobody needs it, or not underwater). */
export function breathStatus(db, state) {
  if (!underwaterHere(db, state)) return null;
  const needs = people(state).filter((m) => !aquatic(db, m));
  if (!needs.length) return { min: null, aquatic: true };
  const min = Math.min(...needs.map((m) => Number(m.breath ?? 0)));
  return { min, aquatic: false };
}
