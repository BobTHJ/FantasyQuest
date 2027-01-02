// Reputation: the party's standing with each faction, from -10000 to +11000 (Champion starts at 10000; the last 1000
// are a cushion, so a small loss doesn't drop a Champion a rank).
//
// Factions are content (content/factions/*.json):
//   { "id": "greenwood_village", "name": "Greenwood Village", "icon": "🏘️", "description": "…", "startingReputation": 0 }
// NPCs (and monsters) can belong to one: "faction": "greenwood_village". NPCs of a faction the party is Hated or worse
// with are hostile: talking to them starts a fight.
//
// Changing it: the "reputation" effect { "type": "reputation", "faction": "greenwood_village", "amount": 250 }
// (quest rewards, story choices…), and killing monsters/NPCs with "reputation": [{ "faction": "…", "amount": -100 }].
// Testing it: the "reputation" condition { "type": "reputation", "faction": "…", "min": "friendly" } (min/max: a number or a rank).
//
// Save data: state.reputation = { faction id: value } (factions never changed use their startingReputation).
//
// Home zones: a faction with "homeZones": ["elderwild"] and "awayCap": 999 only lets reputation GAINS take the party
// as high as the cap while the party is outside those zones (losses always count). The Greenwood Logging Company
// works this way: little standing to be had with it outside the Elderwild.

import { discover, label } from './effects.js';
import { diplomacyFactor } from './partySkills.js';

export const REP_MIN = -10000;
export const REP_MAX = 11000; // Champion (10000) plus a 1000-point cushion

// Ranks from the top down. A value has the first rank whose test it passes. Negative ranks start at their
// threshold and go down (-3000 or lower = Hated); positive ranks start at theirs and go up (1000 or higher = Friendly).
export const RANKS = [
  { id: 'champion',    label: 'Champion',     min: 10000, color: '#ff9f43' },
  { id: 'close_ally',  label: 'Close Ally',   min: 5000,  color: '#c79bff' },
  { id: 'honored',     label: 'Honored',      min: 3000,  color: '#5aa9ff' },
  { id: 'friendly',    label: 'Friendly',     min: 1000,  color: '#6fcf97' },
  { id: 'neutral',     label: 'Neutral',      min: -999,  color: '#b8bcc6' },  // -999 … 999
  { id: 'disliked',    label: 'Disliked',     min: -2999, color: '#e0b44c' },  // -2999 … -1000
  { id: 'hated',       label: 'Hated',        min: -4999, color: '#ff8a5c' },        // -4999 … -3000
  { id: 'enemy',       label: 'Enemy',        min: -9999, color: '#ff5c5c' },        // -9999 … -5000
  { id: 'arch_nemesis', label: 'Arch-nemesis', min: -Infinity, color: '#d22' },      // -10000
];

/** The value at which each rank begins (for conditions like "min": "friendly" or "max": "hated"). */
export const RANK_VALUES = {
  champion: 10000, close_ally: 5000, honored: 3000, friendly: 1000, neutral: 0,
  disliked: -1000, hated: -3000, enemy: -5000, arch_nemesis: -10000,
};

/** Hated or worse: NPCs of the faction attack the party. */
export const HOSTILE_AT = RANK_VALUES.hated;

export const clampRep = (v) => Math.max(REP_MIN, Math.min(REP_MAX, Math.round(Number(v) || 0)));

export function reputationOf(db, state, factionId) {
  const stored = state.reputation?.[factionId];
  return clampRep(stored ?? db.factions?.[factionId]?.startingReputation ?? 0);
}

export function rankOf(value) {
  return RANKS.find((r) => value >= r.min) ?? RANKS[RANKS.length - 1];
}

/**
 * A condition bound: a number, or a rank id/label. For "min" a rank means "at least that rank"; for "max" it means
 * "that rank or worse" (so "max": "hated" is any value up to -3000, and "max": "neutral" is up to 999).
 */
export function boundValue(bound, which) {
  if (typeof bound === 'number') return bound;
  const key = String(bound ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!(key in RANK_VALUES)) return null;
  if (which === 'min') return RANK_VALUES[key];
  // max: the top of that rank
  const i = RANKS.findIndex((r) => r.id === key);
  return i <= 0 ? REP_MAX : RANKS[i - 1].min - 1;
}

export const isRank = (bound) => boundValue(bound, 'min') !== null;

/** Is the party hostile with this NPC/monster's faction? */
export function isHostile(db, state, entry) {
  return Boolean(entry?.faction && db.factions?.[entry.faction]) && reputationOf(db, state, entry.faction) <= HOSTILE_AT;
}

/** Change reputation, logging the change and any new rank. */
export function changeReputation(ctx, factionId, amount) {
  const { db, state } = ctx;
  let n = Math.round(Number(amount) || 0);
  if (!n || !db.factions?.[factionId]) return;
  if (n > 0 && !ctx.noDiplomacy) n = Math.round(n * diplomacyFactor(db, state)); // Diplomacy: bigger gains (partySkills.js)
  const before = reputationOf(db, state, factionId);
  let after = clampRep(before + n);
  const f = db.factions[factionId];
  const zone = db.locations?.[state.location]?.zone;
  const away = n > 0 && Array.isArray(f.homeZones) && f.homeZones.length && f.awayCap != null && !f.homeZones.includes(zone);
  if (away) after = Math.max(before, Math.min(after, Number(f.awayCap)));
  (state.reputation ??= {})[factionId] = after;
  discover(ctx, 'factions', factionId, { quiet: true });
  const name = label(db.factions[factionId], factionId);
  const icon = { kind: 'factions', id: factionId };
  if (after === before) {
    const where = away ? ` here: ${name} only rewards its friends in ${f.homeZones.map((z) => db.zones?.[z]?.name ?? z).join(' or ')}` : '';
    ctx.log(where ? `{Party}'s reputation with ${name} can't rise any further${where}.` : `{Party}'s reputation with ${name} can't go any ${n > 0 ? 'higher' : 'lower'}.`, 'reputation', icon);
    return;
  }
  ctx.tagNextLog = { factionChange: { faction: name, delta: after - before } }; // the action popups sum these up into one
  ctx.log(`${after > before ? '+' : '−'}${Math.abs(after - before)} reputation with ${name}.`, 'reputation', icon);
  const r0 = rankOf(before);
  const r1 = rankOf(after);
  if (r0 !== r1) {
    ctx.log(`{Party} is now ${r1.label} with ${name}.`, after > before ? 'reward' : 'hurt', icon);
    if (after <= HOSTILE_AT && before > HOSTILE_AT) ctx.log(`Members of ${name} will now attack {party} on sight!`, 'hurt');
    if (after > HOSTILE_AT && before <= HOSTILE_AT) ctx.log(`Members of ${name} are no longer hostile.`, 'reward');
  }
}

/**
 * Reputation changes for killing a monster/NPC: "reputation": [{ faction, amount, zones? }]. With "zones", it only counts
 * when the kill happens in one of those zones (Greenwood Village thanks the party for wolves near the village, not for
 * wolves out of a crate at the Isaborne docks).
 */
export function applyKillReputation(ctx, entry) {
  const zone = ctx.db?.locations?.[ctx.state?.location]?.zone;
  for (const r of entry?.reputation ?? []) {
    if (Array.isArray(r.zones) && r.zones.length && !r.zones.includes(zone)) continue;
    changeReputation(ctx, r.faction, r.amount);
  }
}

/**
 * A zone's law (zone "killReputation"): killing certain kinds of creature there changes standing with a faction, e.g. a
 * city watch that frowns on killing townsfolk but not bandits:
 *   "killReputation": [{ "faction": "city_guard", "amount": -60, "mobTypes": ["humanoid"],
 *                        "exceptFactions": ["nestors_bandits", "thornfang_bandits"] }]
 * Optional filters: "mobTypes", "factions" (only monsters of these), "exceptFactions".
 */
export function applyZoneKillReputation(ctx, entry) {
  const { db, state } = ctx;
  const loc = db.locations?.[state.location];
  const zone = db.zones?.[loc?.zone];
  if (!entry || !zone?.killReputation?.length || loc?.lawless || entry.outlaw) return; // "outlaw" monsters (smugglers, cultists): nobody minds // "lawless" places (a fighting pit) escape the zone's law
  const type = db.races?.[entry.race]?.mobType ?? entry.type;
  for (const rule of zone.killReputation) {
    if (rule.mobTypes?.length && !rule.mobTypes.includes(type)) continue;
    if (rule.factions?.length && !rule.factions.includes(entry.faction)) continue;
    if (rule.exceptFactions?.length && rule.exceptFactions.includes(entry.faction)) continue;
    changeReputation(ctx, rule.faction, Number(rule.amount ?? 0));
  }
}

/** Progress within the current rank, for a bar: { rank, next, from, to, share } (next is null at the ends). */
export function rankProgress(value) {
  const rank = rankOf(value);
  const ordered = [...RANKS].reverse(); // worst → best
  const i = ordered.indexOf(rank);
  const next = ordered[i + 1] ?? null;
  const from = Math.max(REP_MIN, rank.min === -Infinity ? REP_MIN : rank.min);
  const to = next ? next.min : REP_MAX;
  return { rank, next, from, to, share: to > from ? (value - from) / (to - from) : 1 };
}

/** "Friendly with Greenwood Village", "at least Friendly…", for showing requirements. */
export function describeRepCondition(db, c) {
  const name = label(db.factions?.[c.faction], c.faction);
  const show = (b, which) => {
    if (typeof b === 'number') return `${b}`;
    return rankOf(boundValue(b, which))?.label ?? String(b);
  };
  if (c.min !== undefined && c.max !== undefined) return `between ${show(c.min, 'min')} and ${show(c.max, 'max')} with ${name}`;
  if (c.min !== undefined) return `${show(c.min, 'min')} or better with ${name}`;
  if (c.max !== undefined) return `${show(c.max, 'max')} or worse with ${name}`;
  return `known to ${name}`;
}
