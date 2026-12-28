// Game-wide features: Story Challenge ease, attribute draughts, once-a-night challenges, the combat log.
import { db, ok, done, at2, mk, settle, placesOf, inv } from './lib.mjs';

// ---- Story Challenge ease (gear, buffs) ----
{
  const target = (g) => { g.state.scene = null; g.startEncounter('ohr_hq_gentling'); const t = g.challenge()?.who?.[0]?.target; g.state.scene = null; return t; };
  const g = at2('old_hunt_road', 20); const base = target(g);
  g.state.inventory.riddlers_knot = 1; g.equipItem('riddlers_knot');
  ok(target(g) === base - 5, `the Riddler's Knot takes 5 off a Story Challenge target (${base} → ${target(g)})`);
  const h = at2('old_hunt_road', 20); h.state.inventory.clear_head_tea = 1; h.useItem('clear_head_tea');
  ok(target(h) === base - 5, 'Clear-Head Tea takes 5 off');
}

// ---- Attribute draughts: +5 for an hour, with an alchemy pattern each ----
for (const a of ['strength', 'agility', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma', 'perception']) {
  const b = db.buffs[`draught_${a}`];
  ok(b?.bonuses?.attributes?.[a] === 5 && b.duration?.type === 'time' && b.duration.amount === 60, `draught_${a}: +5 for 60 minutes`);
  ok(db.items[`pattern_${a}_draught`]?.pattern?.result === `${a}_draught` && db.items[`pattern_${a}_draught`].pattern.skill === 'alchemy', `${db.items[`${a}_draught`].name} has an alchemy pattern`);
  const g = mk(); g.state.inventory[`${a}_draught`] = 1; g.useItem(`${a}_draught`);
  ok(JSON.stringify(g.state.player).includes(`draught_${a}`) && !g.state.inventory[`${a}_draught`], `drinking ${db.items[`${a}_draught`].name} gives the buff`);
}

// ---- Midnight at the King's bed: once a game day, for each faction (a weak party fails, and must wait for the next night) ----
for (const f of ['radiant_order', 'azure_conclave', 'gilded_chamber']) {
  const g = at2(placesOf('objects', 'royal_infirmary')[0], 1); g.state.quests[`throne_${f}`] = { status: 'active', progress: db.quests[`throne_${f}`].goals.map(() => 0), times: 0 };
  const labels = () => { g.state.scene = null; g.interact('royal_infirmary'); const l = (g.state.scene?.choices ?? []).map((c) => c.label); return l; };
  ok(labels().some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: Midnight at the King's bed is offered`);
  g.state.scene = null; g.startEncounter(`throne_${f}_night`); settle(g);
  const after = labels();
  ok(after.some((l) => /not again tonight/.test(l)) && !after.some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: not again the same game day`);
  g.state.seenOn[`throne_${f}_night`] = '0-01-01'; // the next day
  ok(labels().some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: offered again the next game day`);
}

// ---- The combat log: no "the" before named creatures ----
{
  const g = at2('kedric_valley_road' in db.locations ? 'kedric_valley_road' : placesOf('encounters', 'rb_bloodmane')[0] ?? 'forest');
  g.startEncounter('rb_bloodmane_battle'); settle(g);
  const log = JSON.stringify(g.state.log ?? []);
  ok(log.includes('Bloodmane') && !/\b[Tt]he Bloodmane\b/.test(log), 'named creatures have no "the" in the combat log');
}
// ---- Masterworker: crafting a masterwork (not a plain craft, nor a "+1 charge") earns it ----
{
  const S = await import(new URL('../src/engine/skills.js', import.meta.url));
  const pid = 'pattern_rift_iron_blade'; const pat = db.items[pid].pattern;
  const setup = () => { const g = mk(); const pc = g.state.player; pc.recipes = [pid]; pc.skills = { ...(pc.skills ?? {}), blacksmithing: 10 }; for (const c of pat.components) g.state.inventory[c.item] = c.count; return [g, pc]; };
  const has = (g, id) => Object.keys(g.state.inventory).some((k) => k === id || k.startsWith(`${id}#`)); // gear pieces are "id#n"
  const [p, ppc] = setup(); const odds = S.craftInfo(db, p.state, ppc, pid).odds;
  p.withSave((ctx) => S.craft(ctx, ppc, pid, [], () => (odds.masterwork + odds.success) / 2));
  ok(has(p, 'rift_iron_blade') && !p.state.achievements?.masterworker, 'a plain craft does not earn Masterworker');
  const [m, mpc] = setup(); m.withSave((ctx) => S.craft(ctx, mpc, pid, [], () => 0));
  ok(has(m, 'rift_iron_blade~mw') && m.state.achievements?.masterworker, 'crafting a masterwork earns Masterworker');
}

done();
