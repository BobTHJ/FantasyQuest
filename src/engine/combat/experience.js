// Experience and leveling for player characters. The numbers are in rules.js.

import { playerSheet } from '../gear.js';
import { leaderOf, partyMembers } from '../party.js';
import { companionLeveledUp } from '../companions.js';
import { derive, FLED_CREATURE_XP, FLED_MEMBER_SHARE, formatXp, LEVEL_POINTS_PER_LEVEL, MONSTER_RANKS, QUEST_XP_BASE, STORY_XP_BASE, xpForKill as baseXp, xpForLevel } from './rules.js';

// Elites are worth 2× XP and bosses 5× (MONSTER_RANKS).
const xpForKill = (c) => baseXp(c.level) * (MONSTER_RANKS[c.rank]?.multiplier ?? 1);

const round4 = (x) => Math.round(x * 10000) / 10000; // keeps fractional XP precise without float noise
const standing = (c) => c.hp > 0 && !c.fled;

/**
 * At the end of a battle: XP for every enemy killed (full) or fled (half), shared by the party.
 * Logs "Experience: 5 XP (2 defeated, 1 fled at half XP), split 2 ways." then one line per member:
 * "You: +2.5 XP", "Ally: +1.3 XP (half share: fled)" or "Ally: 0 XP (defeated)".
 */
export function awardBattleXp(ctx, battle) {
  const enemies = battle.combatants.filter((c) => c.side === 'enemy' && !c.summoned); // summons give no XP
  const killed = enemies.filter((c) => c.hp <= 0);
  const fledFoes = enemies.filter((c) => c.hp > 0 && c.fled);
  const total = round4(killed.reduce((s, c) => s + xpForKill(c), 0) + fledFoes.reduce((s, c) => s + xpForKill(c) * FLED_CREATURE_XP, 0));
  if (!(total > 0)) return;

  const members = battle.combatants.filter((c) => c.side === 'player');
  const stayed = members.filter(standing);
  const fled = members.filter((c) => c.hp > 0 && c.fled);
  const what = [killed.length && `${killed.length} defeated`, fledFoes.length && `${fledFoes.length} fled at half XP`].filter(Boolean).join(', ');

  // Nobody left standing: the battle wasn't won, so nobody earns anything.
  if (!stayed.length) {
    ctx.log(`No experience: the party didn't win the battle (${what}).`, 'xp');
    return;
  }

  // One share each for everyone who didn't die; fled members keep only part of theirs,
  // and the part they lose is split among the members who stayed.
  const share = total / (stayed.length + fled.length);
  const fledAmount = share * FLED_MEMBER_SHARE;
  const stayedAmount = share + (fled.length * (share - fledAmount)) / stayed.length;

  ctx.log(`Experience: ${formatXp(total)} XP (${what})${stayed.length + fled.length > 1 ? `, shared by ${stayed.length + fled.length}` : ''}.`, 'xp');
  for (const member of members) {
    const who = member.name;
    if (member.hp <= 0) {
      ctx.log(`${who}: 0 XP (defeated)`, 'xp-none');
      continue;
    }
    const amount = round4(standing(member) ? stayedAmount : fledAmount);
    const note = standing(member) ? '' : ' (half share: fled)';
    const character = characterOf(ctx.state, member); // PCs and pets keep their XP; NPC allies and summons don't
    if (character) gainXp(ctx, amount, note, who, character);
    else ctx.log(`${who}: +${formatXp(amount)} XP${note}`, 'xp-gain');
  }
}

/** The saved character behind a battle combatant (a PC or a pet), or null. */
export function characterOf(state, c) {
  if (c?.kind === 'player') return c.id === 'player' ? state.player : state.companions?.[c.id] ?? null;
  if (c?.pet) return state.pets?.[c.pet] ?? null;
  return null;
}

/**
 * Story XP (the giveXp effect). If one character is acting (ctx.pc: a potion, a skill, a challenge step) it all goes to
 * them. Otherwise the living party shares it equally (PCs and their pets, like battle XP; the Dead get none):
 * "Experience: 10 XP, shared by 2." then "You: +5 XP", "Kestrel: +5 XP".
 */
export function shareXp(ctx, amount) {
  if (!(amount > 0)) return;
  if (ctx.pc) { gainXp(ctx, amount, '', ctx.pc.name, ctx.pc); return; }
  const members = partyMembers(ctx.state).filter((m) => !m.dead);
  if (members.length <= 1) { gainXp(ctx, amount, '', null, members[0] ?? leaderOf(ctx.state)); return; }
  const each = round4(amount / members.length);
  ctx.log(`Experience: ${formatXp(amount)} XP, shared by ${members.length}.`, 'xp');
  for (const m of members) gainXp(ctx, each, '', m.name, m);
}

/** The living PCs' average level, at least 1 (the baseline for non-combat XP). */
export function averagePartyLevel(ctx) {
  const pcs = partyMembers(ctx.state).filter((m) => !m.dead && !m.isPet && !m.npc);
  const avg = pcs.length ? pcs.reduce((n, m) => n + Number(m.stats?.level ?? 0), 0) / pcs.length : 0;
  return Math.max(1, avg);
}

/**
 * How much XP a giveXp effect is worth here: { "scale": 1.5 } → average party level × baseline × 1.5 (the baseline is
 * QUEST_XP_BASE inside a quest's rewards, else STORY_XP_BASE). A plain { "amount": n } (old content, admin) is n.
 */
export function storyXp(ctx, e) {
  if (e?.scale == null) return Number(e?.amount ?? 0);
  const base = ctx.xpBase === 'quest' ? QUEST_XP_BASE : STORY_XP_BASE;
  return round4(averagePartyLevel(ctx) * base * Number(e.scale));
}

/** Add XP to a character (default: the main character) and apply any level-ups. Pets get no level points. */
export function gainXp(ctx, amount, note = '', who = null, p = ctx.pc ?? leaderOf(ctx.state)) {
  // Races (Human +5%) and other "xpGain" bonuses.
  const boost = derive(playerSheet(ctx.db, p)).xpGain ?? 0;
  if (boost && amount > 0) amount *= 1 + boost;
  if (!(amount > 0)) return;
  p.xp = round4((p.xp ?? 0) + amount);
  ctx.log(`${who ? `${who}: ` : ''}+${formatXp(amount)} XP${note}`, who ? 'xp-gain' : 'reward');

  // XP counts within the level: each level-up spends what it costs and keeps the rest.
  let level = p.stats.level ?? 0;
  const before = level;
  while (p.xp >= xpForLevel(level + 1)) {
    p.xp = round4(p.xp - xpForLevel(level + 1));
    level += 1;
    if (p.isPet) { ctx.log(`Level up! ${p.name} is now level ${level}.`, 'levelup'); continue; }
    p.levelPoints = (p.levelPoints ?? 0) + LEVEL_POINTS_PER_LEVEL;
    ctx.log(p.npc ? `Level up! ${p.name} is now level ${level}.` : `Level up! ${p.name} is now level ${level} and gained a level point to train in a class.`, 'levelup');
  }
  p.stats.level = level;
  if (p.npc && level > before) companionLeveledUp(ctx, p, level - before); // a companion finds gear as it grows (companions.js)
}

/** XP progress for display: { level, xp (within this level), next (what the next level costs), needed, fraction } */
export function xpProgress(player) {
  const level = player.stats.level ?? 0;
  const xp = player.xp ?? 0;
  const next = xpForLevel(level + 1);
  return { level, xp, current: 0, next, into: xp, needed: next, fraction: Math.min(1, Math.max(0, xp / next)) };
}
