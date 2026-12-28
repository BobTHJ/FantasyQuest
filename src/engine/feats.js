// Feats: each character's own bonuses, lit as stars on a shared starfield (content/feats/*.json).
//
// A star: { "id", "name", "kind": "origin" | "minor" | "notable" | "keystone", "region": "might" (one of the six
//   talent themes), "regions"?: ["might", "guard"] (a keystone between two regions: either region's points pay),
//   "ring": 1…7, "x", "y" (map position, the Origin at 0,0), "cost", "links": [star ids], "description",
//   "bonuses"?, "skillBonuses"?, "trainedSkillBonuses"?, "procs"? (a proc's "perRank": "chance" (default) or "amount"),
//   "challengeAttributes"?: { "intelligence": 3 } (added to that attribute in Story Challenge rolls only),
//   "onExplore"? / "onDoubleExplore"?: { "chance": 0.03, "table": "feat_cache" } (after any Explore / one that counts
//   twice: a chance to roll that loot table), "gatherExtra"?: 0.05 (a chance of one more of what is gathered),
//   "rank"?: { "max": 3, "cost": 1 } (feats that level up: each rank past the first costs "cost" more points and gives
//   the whole bonus again — bonuses ×rank, a proc's chance ×rank (or its amounts and buff stacks, "perRank": "amount"),
//   challenge attributes, explore and gather chances ×rank) }
// Every star but the Origin must connect back to it; links run both ways.
//
// FEAT POINTS (per character):
//   - generic: 1 per character level; spent on any star.
//   - by region: a class with "featRegion" gives 1 point for that region every REGION_STEP class levels
//     (level 3, 6, 9…); a class with two regions ("featRegion": ["might", "guard"]) alternates between them, the first
//     region first; a Star-Chart ("featPoint" effect: { "type": "featPoint", "region": "arcana" }) gives 1 more.
//     Region points pay for stars of that region first; what they can't cover comes out of the generic points.
// LIGHTING: a star can be lit when it touches a lit star (the Origin is always lit) and the points cover it.
// DIMMING: an outer star (one whose loss leaves every other lit star connected) can be dimmed for gold
//   (DIM_GOLD × cost × ring). A full reset is free once per character, then RESET_GOLD per point spent.
//
// Save data (on each PC): pc.feats = { lit: [star ids], charts: { region: n }, resets: n, ranks: { id: n } } (rank 1 if absent).

import { label } from './effects.js';
import { THEMES } from './talents.js';

export const REGION_STEP = 3;
export const DIM_GOLD = 10;
export const RESET_GOLD = 25;
export const ORIGIN = 'origin';

export const featStar = (db, id) => db.feats?.[id];
/** A class's feat regions: "featRegion" is one region or a list (they take turns giving points). */
export const classRegions = (cls) => (Array.isArray(cls?.featRegion) ? cls.featRegion : cls?.featRegion ? [cls.featRegion] : []);
/** The regions a star's cost can be paid from. */
export const starRegions = (s) => (s?.regions?.length ? s.regions : s?.region ? [s.region] : []);

export function featState(pc) {
  pc.feats ??= {};
  const f = pc.feats;
  f.lit = Array.isArray(f.lit) ? f.lit : [];
  f.charts ??= {};
  f.resets ??= 0;
  f.ranks ??= {};
  return f;
}
/** Lit star ids (the Origin not counted), those that still exist. */
export const litStars = (db, pc) => (pc?.feats?.lit ?? []).filter((id) => id !== ORIGIN && db.feats?.[id]);
const isLit = (db, pc, id) => id === ORIGIN || litStars(db, pc).includes(id);

/** A lit star's rank (1 … its max). */
export const starRank = (db, pc, id) => (litStars(db, pc).includes(id) ? Math.max(1, Math.min(rankMax(db.feats[id]), Number(pc.feats?.ranks?.[id] ?? 1))) : 0);
export const rankMax = (s) => Math.max(1, Math.floor(Number(s?.rank?.max ?? 1)));
export const rankCost = (s) => Math.max(1, Math.floor(Number(s?.rank?.cost ?? s?.cost ?? 1)));
/** What a lit star costs in all, with its ranks. */
const spentOn = (db, pc, s, extraRank = 0) => Number(s.cost ?? 1) + (Math.max(1, Number(pc.feats?.ranks?.[s.id] ?? 1)) - 1 + extraRank) * rankCost(s);

/** A character's feat points: { generic, regions: { might: n, … } } (earned, before spending). */
export function featPoints(db, pc) {
  const generic = Math.max(0, Math.floor(Number(pc?.stats?.level ?? 1)));
  const regions = Object.fromEntries(Object.keys(THEMES).map((r) => [r, 0]));
  for (const [cid, entry] of Object.entries(pc?.classes ?? {})) {
    const rs = classRegions(db.classes?.[cid]).filter((r) => regions[r] != null);
    const n = Math.floor(Number(entry?.level ?? 0) / REGION_STEP);
    for (let k = 0; k < n && rs.length; k++) regions[rs[k % rs.length]] += 1; // two regions: they take turns (level 3 the first, 6 the second…)
  }
  for (const [r, n] of Object.entries(pc?.feats?.charts ?? {})) if (regions[r] != null) regions[r] += Math.max(0, Math.floor(Number(n) || 0));
  return { generic, regions };
}

/**
 * How a set of stars is paid for: region points first (single-region stars, then two-region keystones from
 * whichever region has more left), the rest from generic points. { ok, generic: used, regions: { r: used }, left }.
 */
export function payFor(db, pc, ids, extra = {}) {
  const pts = featPoints(db, pc);
  const regionLeft = { ...pts.regions };
  const regionsUsed = Object.fromEntries(Object.keys(pts.regions).map((r) => [r, 0]));
  let generic = 0;
  const stars = ids.map((id) => db.feats?.[id]).filter((s) => s && s.id !== ORIGIN);
  const pay = (s, rs) => {
    let cost = spentOn(db, pc, s, extra[s.id] ?? 0);
    for (const r of [...rs].sort((a, b) => (regionLeft[b] ?? 0) - (regionLeft[a] ?? 0))) {
      const take = Math.min(cost, Math.max(0, regionLeft[r] ?? 0));
      regionLeft[r] -= take; regionsUsed[r] += take; cost -= take;
    }
    generic += cost;
  };
  for (const s of stars.filter((x) => starRegions(x).length <= 1)) pay(s, starRegions(s));
  for (const s of stars.filter((x) => starRegions(x).length > 1)) pay(s, starRegions(s));
  return { ok: generic <= pts.generic, generic, regions: regionsUsed, left: { generic: pts.generic - generic, regions: regionLeft }, points: pts };
}

/** Points still free to spend: { generic, regions }. */
export const featPointsLeft = (db, pc) => payFor(db, pc, litStars(db, pc)).left;

/** Why a star can't be lit now, or null. */
export function lightError(db, pc, id) {
  const s = db.feats?.[id];
  if (!s || id === ORIGIN) return 'Unknown star.';
  if (isLit(db, pc, id)) return 'Already lit.';
  if (!(s.links ?? []).some((l) => isLit(db, pc, l))) return 'It must touch a lit star.';
  if (!payFor(db, pc, [...litStars(db, pc), id]).ok) return `Not enough feat points: it costs ${s.cost ?? 1}.`;
  return null;
}

/** Why a lit star can't go up a rank now, or null. */
export function rankError(db, pc, id) {
  const s = db.feats?.[id];
  if (!s || !litStars(db, pc).includes(id)) return 'Light it first.';
  if (starRank(db, pc, id) >= rankMax(s)) return rankMax(s) > 1 ? 'Already at its highest rank.' : 'This feat has no ranks.';
  if (!payFor(db, pc, litStars(db, pc), { [id]: 1 }).ok) return `Not enough feat points: the next rank costs ${rankCost(s)}.`;
  return null;
}
/** Raise a lit star a rank. */
export function rankUp(db, state, pc, id) {
  if (state.battle) return "Feats can't be changed during a battle.";
  const err = rankError(db, pc, id);
  if (err) return err;
  const f = featState(pc);
  f.ranks[id] = starRank(db, pc, id) + 1;
  return null;
}

/** Light a star. Returns an error, or null. */
export function lightStar(db, state, pc, id) {
  if (state.battle) return "Feats can't be changed during a battle.";
  const err = lightError(db, pc, id);
  if (err) return err;
  featState(pc).lit.push(id);
  return null;
}

/** Would every lit star still reach the Origin without this one? */
function connectedWithout(db, pc, without) {
  const lit = new Set(litStars(db, pc).filter((id) => id !== without));
  const seen = new Set([ORIGIN]); const stack = [ORIGIN];
  while (stack.length) for (const n of db.feats?.[stack.pop()]?.links ?? []) if (lit.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
  return [...lit].every((id) => seen.has(id));
}
/** Gold to dim a star. */
export const dimCost = (db, id) => { const s = db.feats?.[id]; return s ? DIM_GOLD * Number(s.cost ?? 1) * Number(s.ring ?? 1) : 0; };
/** Why a star can't be dimmed now, or null. */
export function dimError(db, state, pc, id) {
  if (state.battle) return "Feats can't be changed during a battle.";
  if (!litStars(db, pc).includes(id)) return 'That star is not lit.';
  if ((pc.feats?.ranks?.[id] ?? 1) <= 1 && !connectedWithout(db, pc, id)) return 'Other lit stars depend on it: dim the outer ones first.';
  if ((state.inventory?.gold ?? 0) < dimCost(db, id)) return `It costs ${dimCost(db, id)} gold to dim.`;
  return null;
}
/** Dim one outer star (for gold), refunding its points. */
export function dimStar(db, state, pc, id) {
  const err = dimError(db, state, pc, id);
  if (err) return err;
  state.inventory.gold -= dimCost(db, id);
  if (!state.inventory.gold) delete state.inventory.gold;
  const f = featState(pc);
  if ((f.ranks[id] ?? 1) > 1) { f.ranks[id] -= 1; return null; } // a ranked feat dims one rank at a time
  f.lit = f.lit.filter((x) => x !== id); delete f.ranks[id];
  return null;
}
/** What a full reset costs now (free the first time). */
export function resetCost(db, pc) {
  if (!(pc?.feats?.resets > 0)) return 0;
  return RESET_GOLD * litStars(db, pc).reduce((s, id) => s + spentOn(db, pc, db.feats[id]), 0);
}
/** Dim every star. Returns an error, or null. */
export function resetFeats(db, state, pc) {
  if (state.battle) return "Feats can't be changed during a battle.";
  if (!litStars(db, pc).length) return 'No stars are lit.';
  const cost = resetCost(db, pc);
  if ((state.inventory?.gold ?? 0) < cost) return `A reset costs ${cost} gold.`;
  if (cost) { state.inventory.gold -= cost; if (!state.inventory.gold) delete state.inventory.gold; }
  const f = featState(pc);
  f.lit = []; f.ranks = {}; f.resets += 1;
  return null;
}

/** The cheapest way to reach a star: the unlit stars to light, in order, and their total cost (null: unreachable). */
export function pathTo(db, pc, id) {
  if (!db.feats?.[id]) return null;
  if (isLit(db, pc, id)) return { stars: [], cost: 0 };
  const dist = new Map(); const prev = new Map();
  const lit = [ORIGIN, ...litStars(db, pc)];
  const queue = lit.map((x) => [0, x]); for (const x of lit) dist.set(x, 0);
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, u] = queue.shift();
    if (d > (dist.get(u) ?? Infinity)) continue;
    if (u === id) break;
    for (const v of db.feats[u]?.links ?? []) {
      if (isLit(db, pc, v)) continue;
      const nd = d + Number(db.feats[v]?.cost ?? 1);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); queue.push([nd, v]); }
    }
  }
  if (!dist.has(id)) return null;
  const stars = []; for (let x = id; x && !isLit(db, pc, x); x = prev.get(x)) stars.unshift(x);
  return { stars, cost: dist.get(id) };
}

/** Lit stars on a character with their ranks: [{ star, rank }] (for its sheet: bonuses ×rank, skill bonuses, procs). */
export const memberFeats = (db, who) => litStars(db, who).map((id) => ({ star: db.feats[id], rank: starRank(db, who, id) }));

/** A star's procs at a rank: the chance ×rank (capped at 1), or with "perRank": "amount" the amounts and buff stacks. */
export function rankedProcs(star, rank = 1) {
  return (star?.procs ?? []).map((p) => {
    if (rank <= 1) return { ...p, source: star.name ?? star.id };
    if (p.perRank === 'amount') {
      const scale = (a) => (Array.isArray(a) ? a.map((x) => Number(x) * rank) : a == null ? a : Number(a) * rank);
      return { ...p, source: star.name ?? star.id, effects: (p.effects ?? []).map((e) => (e.type === 'addBuff' ? { ...e, stacks: Number(e.stacks ?? 1) * rank } : { ...e, amount: scale(e.amount) })) };
    }
    return { ...p, source: star.name ?? star.id, chance: Math.min(1, Number(p.chance ?? 1) * rank) };
  });
}

/** The sum of a number field over a character's lit stars, ×rank ("gatherExtra"); for an object field, one key of it. */
export function featSum(db, pc, field, key = null) {
  let n = 0;
  for (const { star, rank } of memberFeats(db, pc)) {
    const v = key ? star[field]?.[key] : star[field];
    if (typeof v === 'number') n += v * rank;
  }
  return n;
}

/** After an Explore: each character's lit "onExplore" (and, when it counted twice, "onDoubleExplore") stars may find something. */
export function exploreFinds(ctx, pcs, doubled, roll) {
  for (const pc of pcs) for (const { star, rank } of memberFeats(ctx.db, pc)) {
    for (const hook of [star.onExplore, doubled ? star.onDoubleExplore : null]) {
      if (!hook?.table || Math.random() >= Number(hook.chance ?? 0) * rank) continue;
      ctx.log(`${star.icon ?? '✨'} ${star.name}: ${pc.name} spots something.`, 'reward');
      roll(hook.table);
    }
  }
}

/** Give a character a region feat point (a Star-Chart). */
export function addFeatPoint(ctx, pc, region) {
  if (!pc || !THEMES[region]) return;
  const f = featState(pc);
  f.charts[region] = (f.charts[region] ?? 0) + 1;
  ctx.log(`🗺️ ${pc.name ?? 'The reader'} studies the chart: +1 feat point for ${THEMES[region].label} stars.`, 'levelup');
}

/** One line for a star: its name, cost and what it does. */
export const starLine = (db, id) => { const s = db.feats?.[id]; return s ? `${label(s, id)} (${s.cost ?? 1}): ${s.description ?? ''}` : id; };

/**
 * Companions choose their own feats: towards the nearest keystone of the region they have the most points for (their
 * classes' region), lighting the next star on the way while the points allow, else the cheapest star they can light in
 * that region. Returns how many stars were lit.
 */
export function autoLight(db, pc) {
  if (!db.feats?.origin) return 0;
  featState(pc);
  const pts = featPoints(db, pc);
  const region = Object.entries(pts.regions).sort((a, b) => b[1] - a[1])[0]?.[1] > 0
    ? Object.entries(pts.regions).sort((a, b) => b[1] - a[1])[0][0]
    : classRegions(db.classes?.[Object.keys(pc.classes ?? {})[0]])[0] ?? 'might';
  let lit = 0;
  for (let guard = 0; guard < 60; guard++) {
    const keys = Object.values(db.feats).filter((s) => s.kind === 'keystone' && starRegions(s).includes(region) && !litStars(db, pc).includes(s.id));
    const goal = keys.map((k) => ({ k, p: pathTo(db, pc, k.id) })).filter((x) => x.p).sort((a, b) => a.p.cost - b.p.cost)[0];
    let next = goal && goal.p.stars.find((id) => !lightError(db, pc, id));
    if (next && next !== goal.p.stars[0]) next = null; // only the next star on the path
    if (!next) {
      next = Object.values(db.feats).filter((s) => starRegions(s).includes(region) && !lightError(db, pc, s.id))
        .sort((a, b) => Number(a.cost) - Number(b.cost) || Number(a.ring) - Number(b.ring))[0]?.id;
    }
    if (!next) break;
    featState(pc).lit.push(next); lit += 1;
  }
  return lit;
}
