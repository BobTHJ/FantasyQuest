// Talents (talents.js): a points budget, costs by rarity, themes and resonance, and old saves' grids converted.
import path from 'node:path';
import { db, ok, done, mk, ROOT } from './lib.mjs';
const T = await import(path.join(ROOT, 'src/engine/talents.js'));
const { applyEffects } = await import(path.join(ROOT, 'src/engine/effects.js'));
const { derive } = await import(path.join(ROOT, 'src/engine/combat/rules.js'));
const { playerSheet } = await import(path.join(ROOT, 'src/engine/gear.js'));

const talents = Object.values(db.talents).filter((t) => !T.isResonance(t));
const tiers = T.resonanceTiers(db);
ok(talents.every((t) => { const th = T.themesOf(t); return th.length >= 1 && th.length <= 2; }), `every talent has one or two themes (${talents.length})`);
ok(tiers.length === 18 && Object.keys(T.THEMES).every((th) => tiers.filter((x) => x.theme === th).map((x) => x.count).join() === '3,5,7'), 'six themes, each with resonance at 3, 5 and 7');
ok(T.costOf({ rarity: 'common' }) === 1 && T.costOf({ rarity: 'epic' }) === 5 && T.costOf({ rarity: 'legendary' }) === 8, 'costs: common 1 … epic 5, legendary 8');

const unlockAll = (g, ids) => { for (const id of ids) g.state.talents.unlocked[id] = true; };
{
  const g = mk(); T.talentState(g.state);
  ok(T.talentBudget(db, g.state) === 8, 'a new party has 8 talent points');
  const might = talents.filter((t) => T.themesOf(t).includes('might') && t.rarity === 'common').slice(0, 3).map((t) => t.id);
  const extra = talents.filter((t) => T.themesOf(t).includes('might') && t.rarity === 'uncommon').slice(0, 3).map((t) => t.id);
  unlockAll(g, [...might, ...extra]);
  ok(might.length === 3, 'three common Might talents to test with');
  for (const id of might) g.activateTalent(id);
  ok(T.pointsUsed(db, g.state) === 3 && T.activeTalents(db, g.state).includes('resonance_might_3'), '3 Might talents on: Might Resonance 3 applies');
  const pp = (gg) => derive(playerSheet(db, gg.state.player)).damageMultiplier;
  const g2 = mk(); T.talentState(g2.state); unlockAll(g2, might); for (const id of might.slice(0, 2)) g2.activateTalent(id); g2.withSave(() => {});
  g.withSave(() => {});
  ok(pp(g) > pp(g2), 'the resonance bonus reaches the characters (more physical power)');
  g.activateTalent(extra[0]); g.activateTalent(extra[1]);
  ok(T.pointsUsed(db, g.state) === 7, 'two uncommons more: 7 of 8 points');
  const err = g.activateTalent(extra[2]);
  ok(err && /Not enough talent points/.test(err) && !T.chosenTalents(db, g.state).includes(extra[2]), 'a talent that would go over the budget is refused');
  g.deactivateTalent(might[0]);
  ok(!T.activeTalents(db, g.state).includes('resonance_might_3') || T.themeCounts(db, g.state).might >= 3, 'switching one off can drop the resonance');
  g.state.battle = { combatants: [] }; ok(g.activateTalent(might[0]) !== null, 'no changes during a battle'); g.state.battle = null;
}
{ // growth from the old grid rewards
  const g = mk(); T.talentState(g.state);
  g.withSave((ctx) => applyEffects(ctx, [{ type: 'talentGrid', rows: 1 }, { type: 'talentGrid', columns: 1 }]));
  ok(T.talentBudget(db, g.state) === 12, 'each talentGrid reward gives +2 talent points');
}
{ // unlocking switches it on when there's room
  const g = mk(); T.talentState(g.state);
  const leg = talents.find((t) => t.rarity === 'legendary').id; const com = talents.find((t) => t.rarity === 'common').id;
  g.withSave((ctx) => applyEffects(ctx, [{ type: 'unlockTalent', talent: leg }, { type: 'unlockTalent', talent: com }]));
  ok(T.chosenTalents(db, g.state).includes(leg) && !T.chosenTalents(db, g.state).includes(com), 'a new talent is switched on if the points allow, and left off if not');
}
{ // an old save's grid converts
  const g = mk();
  const legs = talents.filter((t) => t.rarity === 'legendary').slice(0, 2).map((t) => t.id);
  const coms = talents.filter((t) => t.rarity === 'common').slice(0, 2).map((t) => t.id);
  g.state.talents = { unlocked: Object.fromEntries([...legs, ...coms].map((id) => [id, true])), placed: [...legs, ...coms].map((id, i) => ({ id, r: i, c: 0, rot: 0 })), extraRows: 1, extraCols: 0 };
  const chosen = T.chosenTalents(db, g.state);
  ok(T.talentBudget(db, g.state) === 10, 'the grid\'s added rows and columns become talent points (8 + 2)');
  ok(chosen.length === 3 && coms.every((id) => chosen.includes(id)) && g.state.talents.trimmed?.length === 1, 'what no longer fits is switched off, rarest first, and listed for the screen');
}
done();
