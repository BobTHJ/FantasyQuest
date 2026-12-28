// Feats (feats.js): the starfield, feat points (levels, class regions, Star-Charts), lighting, dimming, resetting,
// bonuses on the character's sheet, and companions choosing their own.
import path from 'node:path';
import { db, ok, done, mk, ROOT } from './lib.mjs';
const F = await import(path.join(ROOT, 'src/engine/feats.js'));
const { derive } = await import(path.join(ROOT, 'src/engine/combat/rules.js'));
const { playerSheet } = await import(path.join(ROOT, 'src/engine/gear.js'));
const { procsOf } = await import(path.join(ROOT, 'src/engine/gear.js')).catch(() => ({}));

const stars = Object.values(db.feats);
const keys = stars.filter((s) => s.kind === 'keystone');
ok(stars.length >= 150 && Math.max(...stars.map((s) => s.ring)) === 7, `a big sky: ${stars.length} stars on 7 rings`);
ok(keys.length === 24 && new Set(keys.map((k) => k.name)).size === 24, '24 different keystones');
ok(keys.every((k) => /Drawback/.test(k.description ?? '')), 'every keystone names its drawback');
ok(Object.values(db.classes).every((c) => F.classRegions(c).length >= 1 && F.classRegions(c).length <= 2), 'every class has one or two feat regions');
const charts = Object.values(db.items).filter((i) => i.id.startsWith('star_chart_'));
ok(charts.length === 6 && charts.every((c) => c.rarity === 'epic'), 'six epic Star-Charts, one per region');
ok(charts.every((c) => db.lootTables.rare_treasures.entries.some((e) => e.item === c.id && e.weight === 0.2)) && db.lootTables.rare_treasures.global, 'Star-Charts are global drops, as rare as an epic from the rare-treasure table');

const hero = (level = 6, classes = { warrior: 6 }) => { const g = mk(); g.state.player.stats.level = level; g.state.player.classes = Object.fromEntries(Object.entries(classes).map(([k, v]) => [k, { level: v }])); return g; };
{
  const g = hero(6, { warrior: 6, mage: 3 }); const pc = g.state.player;
  const p = F.featPoints(db, pc);
  ok(p.generic === 6 && p.regions.might === 1 && p.regions.guard === 1 && p.regions.arcana === 1, 'points: 1 per level (6); a two-region class alternates (Warrior 6: Might 1, Guard 1); Mage 3: Arcana 1');
  const q = F.featPoints(db, { stats: { level: 9 }, classes: { paladin: { level: 9 } } });
  ok(q.regions.guard === 2 && q.regions.arcana === 1, 'Paladin 9: Guard at 3 and 9, Arcana at 6');
  const far = stars.find((s) => s.ring === 3 && s.region === 'might');
  ok(F.lightError(db, pc, far.id) === 'It must touch a lit star.', 'a star must touch a lit one');
  const first = stars.find((s) => s.ring === 1 && s.region === 'might');
  ok(g.lightStar(first.id) === null, 'a ring-1 star next to the Origin lights');
  const left = g.featInfo().left;
  ok(left.regions.might === 0 && left.generic === 6, 'a Might star is paid from Might points first');
  const guard1 = stars.find((s) => s.ring === 1 && s.region === 'guard');
  const fort1 = stars.find((s) => s.ring === 1 && s.region === 'fortune');
  g.lightStar(guard1.id); g.lightStar(fort1.id);
  ok(g.featInfo().left.regions.guard === 0 && g.featInfo().left.generic === 5, 'a Guard star uses the Guard point; a Fortune star comes out of the generic points');
}
{ // a keystone: the path, the bonus, the drawback
  const g = hero(20, { warrior: 20 }); const pc = g.state.player;
  const before = derive(playerSheet(db, pc));
  const p = g.featPath('ks_bulwark');
  ok(p && p.stars.at(-1) === 'ks_bulwark' && p.cost >= 10, `the cheapest path to Bulwark: ${p?.stars.length} stars, ${p?.cost} points`);
  for (const id of p.stars) { const e = g.lightStar(id); if (e) { ok(false, `lighting ${id}: ${e}`); break; } }
  const after = derive(playerSheet(db, pc));
  ok(F.litStars(db, pc).includes('ks_bulwark'), 'Bulwark is lit');
  ok(after.maxHp >= before.maxHp + 20 && after.apPerRound < before.apPerRound, `Bulwark: +20 max HP or more (${before.maxHp} → ${after.maxHp}), and less AP each round (the drawback)`);
  ok(F.dimError(db, g.state, pc, p.stars[0]) !== null, 'an inner star with lit stars beyond it cannot be dimmed');
  g.state.inventory.gold = 1000;
  ok(g.dimStar('ks_bulwark') === null && !F.litStars(db, pc).includes('ks_bulwark') && g.state.inventory.gold < 1000, 'an outer star dims for gold, refunding its points');
  ok(g.featInfo().resetCost === 0 && g.resetFeats() === null && F.litStars(db, pc).length === 0, 'the first full reset is free');
  g.lightStar(p.stars[0]);
  ok(g.featInfo().resetCost > 0, 'later resets cost gold');
}
{ // a keystone's proc reaches the battle sheet
  const g = hero(22, { warrior: 21 }); const pc = g.state.player;
  for (const id of g.featPath('ks_executioner').stars) g.lightStar(id);
  ok((playerSheet(db, pc).procs ?? []).some((x) => x.name === "Reaper's Due"), "Executioner's on-kill proc is on the character's sheet");
}
{ // a Star-Chart
  const g = hero(1, {}); g.state.inventory.star_chart_arcana = 1; g.useItem('star_chart_arcana');
  ok(F.featPoints(db, g.state.player).regions.arcana === 1 && !g.state.inventory.star_chart_arcana, 'reading a Star-Chart of Arcana: +1 Arcana point, and the chart is used up');
}
{ // companions choose their own
  const g = hero(1, {});
  const comp = { name: 'Vex', npc: true, stats: { level: 9 }, classes: { mage: { level: 9 } } };
  F.autoLight(db, comp);
  const lit = F.litStars(db, comp).map((id) => db.feats[id]);
  ok(lit.length >= 4 && lit.every((s) => F.starRegions(s).includes('arcana') || s.ring <= 1), `a companion lights its own stars, in its class's region (${lit.length})`);
  ok(F.payFor(db, comp, F.litStars(db, comp)).ok, 'within its points');
}
// ---- Named feats: conditional abilities and ranks ----
const regular = stars.filter((s) => s.kind === 'minor' || s.kind === 'notable');
ok(new Set(stars.map((s) => s.name)).size === stars.length, 'every star has its own name');
ok(regular.every((s) => s.icon && s.description && (s.bonuses || s.procs || s.challengeAttributes || s.onExplore || s.onDoubleExplore || s.gatherExtra || s.skillBonuses || s.trainedSkillBonuses)), 'every feat has an icon, a description and an effect');
ok(regular.filter((s) => s.rank).length >= 80, `many feats level up (${regular.filter((s) => s.rank).length})`);
const byName = (n) => stars.find((s) => s.name === n);
const lightTo = (g, id) => { for (const x of g.featPath(id).stars) { const e = g.lightStar(x); if (e) return e; } return null; };
{ // ranks
  const g = hero(20, { warrior: 20 }); const pc = g.state.player;
  const drills = byName('Weapon Drills');
  ok(lightTo(g, drills.id) === null, 'Weapon Drills lit');
  const pp1 = derive(playerSheet(db, pc)).damageMultiplier;
  const left = g.featInfo().left;
  ok(g.rankUpStar(drills.id) === null && F.starRank(db, pc, drills.id) === 2, 'a lit feat goes up a rank');
  const pp2 = derive(playerSheet(db, pc)).damageMultiplier;
  ok(Math.abs(pp2 - pp1 - 0.02) < 1e-9, 'rank 2 gives the bonus again (+2% physical power more)');
  const left2 = g.featInfo().left; ok((left.generic + left.regions.might + left.regions.guard) - (left2.generic + left2.regions.might + left2.regions.guard) === 1, 'the rank costs a point');
  for (let i = 0; i < 10; i++) g.rankUpStar(drills.id);
  ok(F.starRank(db, pc, drills.id) === 5 && /highest rank/.test(F.rankError(db, pc, drills.id)), 'up to its highest rank (5)');
  g.state.inventory.gold = 5000; g.dimStar(drills.id);
  ok(F.starRank(db, pc, drills.id) === 4, 'dimming a ranked feat lowers it one rank');
  const fearsome = byName('Fearsome'); lightTo(g, fearsome.id);
  ok(F.litStars(db, pc).includes(fearsome.id) && /no ranks/.test(F.rankError(db, pc, fearsome.id) ?? ''), 'a feat without ranks cannot be raised');
}
{ // "+1 STR for each enemy", at battle start
  const g = hero(20, { warrior: 20 }); const pc = g.state.player;
  lightTo(g, byName('Outnumbered').id);
  g.state.location = 'old_hunt_road'; g.startEncounter('ohr_hunt_outriders');
  const foes = g.state.battle.combatants.filter((c) => c.side !== 'player' && c.hp > 0).length;
  const me = g.state.battle.combatants.find((c) => c.side === 'player');
  const st = (me.buffs ?? []).find((b) => b.id === 'feat_str')?.stacks ?? 0;
  ok(foes > 0 && st === foes, `Outnumbered: +1 STR per enemy at battle start (${foes} enemies, ${st} stacks)`);
}
{ // Story Challenges only
  const { attributeOf } = await import(path.join(ROOT, 'src/engine/storyChallenge.js'));
  const g = hero(20, { mage: 20 }); const pc = g.state.player;
  const before = attributeOf(db, pc, 'intelligence'); const sheet = derive(playerSheet(db, pc)).attributes.intelligence;
  lightTo(g, byName('Scholar').id);
  ok(attributeOf(db, pc, 'intelligence') === before + 3 && derive(playerSheet(db, pc)).attributes.intelligence === sheet, 'Scholar: +3 INT in Story Challenges only');
}
{ // finds after an Explore
  const g = hero(20, { rogue: 20 }); const pc = g.state.player;
  lightTo(g, byName('Treasure Nose').id);
  const rolled = []; const real = Math.random; Math.random = () => 0;
  F.exploreFinds({ db, log() {} }, [pc], true, (t) => rolled.push(t)); F.exploreFinds({ db, log() {} }, [pc], false, (t) => rolled.push(t));
  Math.random = real;
  ok(rolled.includes('feat_cache') && rolled.filter((t) => t === 'feat_cache').length === 1, 'Treasure Nose: a cache only when an Explore counts twice');
}

done();
