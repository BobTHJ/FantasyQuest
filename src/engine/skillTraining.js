// Skill trainers: NPCs who teach skills for gold and the character's time (TU).
//
// On an NPC: "teachesSkills": { "skills": ["skinning", "butchering"], "goldPerLevel": 15,
//   "conditions": [ … ], "lockedText": "…" }   optional: they only teach once the conditions hold (e.g. a quest is done)
//   skills        what they teach
//   goldPerLevel  gold for each level = goldPerLevel × the level being learned (default 15: level 1 = 15, level 3 = 45)
//   The level being learned is the one after the character's TRAINED level. Levels from classes, gear, potions and
//   buffs are bonus levels stacked on top: they don't change what training costs (a Warrior with Butchering 1 from
//   Field Dressing still learns trained level 1 first). Training has no cap: any trainer teaches every level.
//
// Learning a level costs TU too: 10 × the level (level 1 = 10, level 2 = 20, level 5 = 50). A character holds only so
// much TU, so higher levels take several sessions: each session puts in as much TU as the character has, up to what's
// still needed. The gold is paid once, when a level is started. Progress is kept per character and skill
// (pc.skillTraining = { skillId: { level, paid } }), so any trainer of that skill can carry on where another left off.
// When the TU is all paid, the character learns the level.

import { label, discover } from './effects.js';
import { checkAll } from './conditions.js';
import { skillLevel } from './skills.js';
import { accrueTime, spendTu } from './time.js';
import { mainCurrency, formatPrice } from './shop.js';

export const TU_PER_LEVEL = 10;
export const DEFAULT_GOLD_PER_LEVEL = 15;

/** TU needed to learn trained level `level`: 10 × the level. */
export const trainingTu = (level) => TU_PER_LEVEL * Math.max(1, level);

/** The skill-teaching settings of an NPC, or null. */
export function teacherOf(db, npcId) {
  const t = db.npcs?.[npcId]?.teachesSkills;
  return t?.skills?.length ? t : null;
}

/** A character's training in progress: { skillId: { level, paid } }. */
export const trainingOf = (pc) => pc?.skillTraining ?? {};

/**
 * What a trainer can teach this character: [{ skill, learned, level (the one to learn next), tu, paid, gold, goldPaid,
 * reason }]. reason = why they can't train it right now (null if they can).
 */
export function trainingOptions(db, state, pc, npcId) {
  const t = teacherOf(db, npcId);
  if (!t || !pc) return [];
  const currency = mainCurrency(db);
  const have = state.inventory?.[currency] ?? 0;
  const perLevel = Number(t.goldPerLevel ?? DEFAULT_GOLD_PER_LEVEL);
  accrueTime(pc);
  return t.skills.filter((id) => db.skills?.[id]).map((id) => {
    const sl = skillLevel(db, pc, id);
    const learned = sl.learned;
    // Only trained levels count: class, gear and potion levels are bonuses on top.
    const prog = trainingOf(pc)[id];
    const level = learned + 1;
    const tu = trainingTu(level);
    // Training started under an older rule carries its TU over (never past what this level needs).
    const paid = Math.min(prog?.paid ?? 0, tu);
    const goldPaid = Boolean(prog);
    const gold = perLevel * level;
    let reason = null;
    if (t.conditions?.length && !checkAll(state, t.conditions, { db })) reason = t.lockedText ?? `${label(db.npcs[npcId], npcId)} won't teach this yet.`;
    else if (pc.dead) reason = `${pc.name ?? 'They'} can't train while Dead.`;
    else if (!goldPaid && have < gold) reason = `Not enough ${label(db.items?.[currency], currency)} (${formatPrice(db, gold, currency)}).`;
    else if (Math.floor(pc.tu ?? 0) < 1) reason = 'No TU left. TU come back over time (1 per hour).';
    return { skill: id, learned, level, tu, paid, gold, goldPaid, currency, reason };
  });
}

/**
 * One training session: pay the gold if this level isn't started, then put in TU: `amount` TU (e.g. 1 or 5), or all
 * the character has when null; never more than the level still needs. Returns an error message or null.
 */
export function trainSkill(ctx, pc, npcId, skillId, amount = null) {
  const { db, state } = ctx;
  const opt = trainingOptions(db, state, pc, npcId).find((o) => o.skill === skillId);
  if (!opt) return "They don't teach that.";
  if (opt.reason) return opt.reason;
  const name = label(db.skills[skillId], skillId);
  const who = pc.name;
  if (!opt.goldPaid) {
    const left = (state.inventory[opt.currency] ?? 0) - opt.gold;
    if (left > 0) state.inventory[opt.currency] = left; else delete state.inventory[opt.currency];
    (pc.skillTraining ??= {})[skillId] = { level: opt.level, paid: 0 };
    ctx.log(`${who} pays ${formatPrice(db, opt.gold, opt.currency)} to start learning ${name} level ${opt.level}.`, 'system', { kind: 'items', id: opt.currency });
  }
  const prog = pc.skillTraining[skillId];
  prog.level = opt.level; prog.paid = opt.paid;
  const need = opt.tu - prog.paid;
  const want = amount == null ? Infinity : Math.max(1, Math.floor(Number(amount) || 1));
  const pay = Math.min(Math.floor(pc.tu ?? 0), need, want);
  spendTu(pc, pay);
  prog.paid += pay;
  discover(ctx, 'skills', skillId, { quiet: true });
  if (prog.paid >= opt.tu) {
    (pc.skills ??= {})[skillId] = opt.level; // one more trained level (bonus levels stack on top)
    delete pc.skillTraining[skillId];
    if (!Object.keys(pc.skillTraining).length) delete pc.skillTraining;
    const lv = skillLevel(db, pc, skillId).total;
    ctx.log(prog.level === 1
      ? `${who} learns ${name} (level ${lv})! (−${pay} TU)`
      : `${pc.name}'s ${name} improves to level ${lv}! (−${pay} TU)`, 'levelup', { kind: 'skills', id: skillId });
  } else {
    ctx.log(`${who} trains ${name} (−${pay} TU): ${prog.paid}/${opt.tu} TU toward level ${prog.level}. Come back with more TU to finish.`, 'system', { kind: 'skills', id: skillId });
  }
  return null;
}
