// The Tidewrack Isles: the way in (A Chart in Salt), the western run, Port Tidewrack and the Wrackreef.
import { db, ok, done, at2, settle, placesOf, Q, driveQuest } from './lib.mjs';

// ---- The way in ----
ok(db.zones.tidewrack?.level === 22, 'the Tidewrack Isles are a level 22 zone');
const chain = ['tw_chart_in_salt', 'tw_price_of_passage', 'tw_western_run', 'tw_port_of_no_crown', 'tw_port_of_no_crown_hall'];
for (let i = 1; i < chain.length; i++) ok((db.quests[chain[i]].conditions ?? []).some((c) => c.type === 'quest' && c.quest === chain[i - 1]), `${db.quests[chain[i]].name} follows ${db.quests[chain[i - 1]].name}`);
ok(!JSON.stringify(Object.values(db.quests).filter((q) => q.id.startsWith('tw_')).map((q) => q.conditions ?? [])).match(/"type":"(level|partyLevel|minLevel)"/), 'no Tidewrack quest is gated on party level');
{
  const g = at2('docks_harbourmaster');
  ok(!Q.isAvailable(db, g.state, 'tw_chart_in_salt'), 'the chart is not offered before the Brine Choir is beaten');
  g.state.flags.brine_choir_ever_defeated = true;
  ok(Q.isAvailable(db, g.state, 'tw_chart_in_salt'), 'Harbourmaster Quill offers A Chart in Salt once the Choir has been beaten');
}
for (const id of ['tw_chart_in_salt', 'tw_price_of_passage']) ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
{ // The western run: board at the South Quay, sail three Explores, make port, report to Doss
  const g = at2('docks_south_quay');
  for (const q of ['tw_chart_in_salt', 'tw_price_of_passage']) g.state.quests[q] = { status: 'done', times: 1 };
  g.state.quests.tw_western_run = { status: 'active', progress: [0], times: 0 };
  ok(g.objectsHere().includes('tw_south_berth_west'), 'the western berth is at the South Quay');
  g.interact('tw_south_berth_west');
  const k = g.state.scene.choices.findIndex((c) => /Sail west/.test(c.label)); g.choose(k); settle(g);
  ok(g.state.location === 'tw_sea_venn', "the party sails on the Gull's Wager");
  for (let i = 0; i < 6 && g.travelOptions().find((o) => o.id === 'tw_harbour')?.remaining; i++) { g.state.scene = null; g.state.battle = null; g.explore(); settle(g); g.state.location = 'tw_sea_venn'; }
  g.state.scene = null; g.state.battle = null; g.travel('tw_harbour'); settle(g);
  ok(g.state.location === 'tw_harbour', 'the ship makes port at Tidewrack Harbour');
  ok(Q.goalProgress(db, g.state, 'tw_western_run')[0] >= 1, 'making port completes the western run');
}
for (const id of ['tw_port_of_no_crown', 'tw_port_of_no_crown_hall']) ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);

// ---- Places ----
const explorable = ['tw_sea_venn', 'tw_port_tidewrack', 'tw_wrackreef'];
for (const id of explorable) {
  const always = (db.locations[id].encounters ?? []).filter((r) => !r.conditions && db.encounters[r.id]?.type !== 'path');
  ok(always.length >= 30, `${db.locations[id].name}: ${always.length} always-on encounters (30+)`);
  const w = (n) => always.filter((r) => r.weight === n).length;
  ok(w(16) >= 15 && w(4) >= 10 && w(1) >= 5, `${db.locations[id].name}: 15 common, 10 uncommon, 5 rare`);
}
ok(db.locations.tw_salted_lantern.sanctuary === true, 'the Salted Lantern is a sanctuary');
ok(Object.values(db.locations).filter((l) => l.zone === 'tidewrack' && l.explorable !== false).every((l) => !(l.npcs?.length || l.objects?.length)), 'no NPCs or room objects on explorable places');
// ---- One-off quests ----
for (const id of ['tw_barnacle_bounty', 'tw_lantern_cellar', 'tw_pressed_into_service', 'tw_bird_saw_it', 'tw_debts_in_brine', 'tw_tide_pool_tonics', 'tw_marigold_manifest'])
  ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
// ---- Gear ----
{
  const { gearStats } = await import('../src/engine/gearLevel.js');
  const gear = Object.values(db.items).filter((i) => i.type === 'gear' && i.id.startsWith('tw_'));
  ok(gear.every((i) => Math.abs(gearStats(db, i).level - 6) <= 1), `every Tidewrack gear piece is level 5–7 (${gear.length} pieces)`);
}
done();
