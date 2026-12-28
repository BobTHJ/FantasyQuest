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
done();
