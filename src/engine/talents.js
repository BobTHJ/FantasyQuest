// Talents: party-wide bonuses the party unlocks (mostly from achievements, see achievements.js) and slots in.
//
// Content (content/talents/*.json):
//   { "id": "seasoned_travellers", "name": "Seasoned Travellers", "icon": "🥾", "rarity": "uncommon",
//     "description": "…",
//     "bonuses": { "exploreBonus": 0.05, "hp": 2 },     standard stat bonuses (bonuses.js), for every party member
//     "skillBonuses": { "fishing": 1 },                 +levels to a skill for each member (any level lets them use it)
//     "trainedSkillBonuses": { "fishing": 1 },          the same, only for members who have trained a level in it
//     "procs": [ … ] }                                  procs every party member gets (like gear procs)
//
// Every member of the party (the main character, companions in the party, their pets) gets each active talent.
// The party has 3 talent slots (game.json "talentSlots"); the "talentSlot" effect adds more (very rare rewards).
// Talents are unlocked with the "unlockTalent" effect and swapped freely on the Talents screen (not in battle).
//
// Save data: state.talents = { unlocked: { id: true }, active: [ids], extraSlots: n }
// Each party member carries the active ids as member.talents (set by syncParty, party.js), which gearSheet,
// bonusSources and skillLevel read.

import { label } from './effects.js';

export const BASE_TALENT_SLOTS = 3;
export const MAX_TALENT_SLOTS = 8;

export function talentState(state) {
  state.talents ??= {};
  state.talents.unlocked ??= {};
  state.talents.active ??= [];
  state.talents.extraSlots ??= 0;
  return state.talents;
}

/** How many talents the party can have active. */
export function talentSlots(db, state) {
  const base = Number(db.config?.talentSlots ?? BASE_TALENT_SLOTS);
  return Math.max(0, Math.min(MAX_TALENT_SLOTS, base + Number(state.talents?.extraSlots ?? 0)));
}

export const isUnlocked = (state, id) => Boolean(state.talents?.unlocked?.[id]);

/** Unlocked talent ids, in content order. */
export function unlockedTalents(db, state) {
  return Object.keys(db.talents ?? {}).filter((id) => isUnlocked(state, id));
}

/** The active talents that still exist and fit the slots. */
export function activeTalents(db, state) {
  const slots = talentSlots(db, state);
  return (state.talents?.active ?? []).filter((id) => db.talents?.[id] && isUnlocked(state, id)).slice(0, slots);
}

/** Unlock a talent. It goes straight into a free slot if there is one. Returns true if it was new. */
export function unlockTalent(ctx, id) {
  const { db, state } = ctx;
  const t = db.talents?.[id];
  if (!t) return false;
  const ts = talentState(state);
  if (ts.unlocked[id]) return false;
  ts.unlocked[id] = true;
  const free = activeTalents(db, state).length < talentSlots(db, state);
  if (free) ts.active = [...activeTalents(db, state), id];
  ctx.log(`✨ New talent: ${label(t, id)}${free ? ' (active)' : ' — swap it in on the Talents screen'}.`, 'quest', { kind: 'talents', id });
  return true;
}

/** Add talent slots (capped at MAX_TALENT_SLOTS in total). */
export function addTalentSlots(ctx, amount = 1) {
  const ts = talentState(ctx.state);
  const before = talentSlots(ctx.db, ctx.state);
  ts.extraSlots += Math.max(0, Math.round(Number(amount) || 1));
  const after = talentSlots(ctx.db, ctx.state);
  if (after > before) ctx.log(`✨ The party can now have ${after} talents active.`, 'quest');
}

/** Put an unlocked talent in a slot. Returns an error message or null. */
export function activateTalent(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  if (!db.talents?.[id]) return 'Unknown talent.';
  if (!isUnlocked(state, id)) return "The party hasn't unlocked that talent.";
  const active = activeTalents(db, state);
  if (active.includes(id)) return null;
  if (active.length >= talentSlots(db, state)) return 'Every talent slot is full. Remove a talent first.';
  talentState(state).active = [...active, id];
  return null;
}

/** Take a talent out of its slot. */
export function deactivateTalent(db, state, id) {
  if (state.battle) return "Talents can't be changed during a battle.";
  talentState(state).active = activeTalents(db, state).filter((x) => x !== id);
  return null;
}

/** Swap one active talent for an unlocked inactive one (in the same slot). */
export function swapTalent(db, state, outId, inId) {
  if (state.battle) return "Talents can't be changed during a battle.";
  if (!isUnlocked(state, inId) || !db.talents?.[inId]) return "The party hasn't unlocked that talent.";
  const active = activeTalents(db, state);
  const i = active.indexOf(outId);
  if (i < 0) return activateTalent(db, state, inId);
  if (active.includes(inId)) return null;
  active[i] = inId;
  talentState(state).active = active;
  return null;
}

/** Talent definitions on a party member (member.talents is set by syncParty). */
export const memberTalents = (db, who) => (who?.talents ?? []).map((id) => db.talents?.[id]).filter(Boolean);
