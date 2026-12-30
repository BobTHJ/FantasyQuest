// The Tidewrack Isles: the way in (A Chart in Salt), the western run, Port Tidewrack and the Wrackreef.
import { db, ok, done, at2, settle, placesOf, Q, driveQuest } from './lib.mjs';

// The zone's gear as written (before anything in the tests makes gear instances)
const TW_GEAR = Object.values(db.items).filter((i) => i.type === 'gear' && i.id.startsWith('tw_'));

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

// ---- Act 1: Lights in the Dark (phase 2b) ----
{
  const act1 = ['tw_the_guttering_light', 'tw_fouled_oil', 'tw_what_the_light_holds', 'tw_singers_on_gallows_key', 'tw_the_tidecantor', 'tw_light_the_great_lantern', 'tw_the_captains_vouch'];
  ok((db.quests.tw_the_guttering_light.conditions ?? []).some((c) => c.quest === 'tw_port_of_no_crown_hall'), 'Act 1 continues from Asking After the Choir');
  for (let i = 1; i < act1.length; i++) ok((db.quests[act1[i]].conditions ?? []).some((c) => c.type === 'quest' && c.quest === act1[i - 1]), `${db.quests[act1[i]].name} follows ${db.quests[act1[i - 1]].name}`);
  for (const id of act1) ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
  for (const id of ['tw_oil_for_the_lantern', 'tw_wreckers_lights', 'tw_feathers_for_the_fletcher', 'tw_wanted_red_hessa', 'tw_black_market_ledger', 'tw_the_slavers_hold', 'tw_mutiny_on_the_gannet'])
    ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
  ok(db.ships.tw_sloop.conditions.some((c) => c.flag === 'tw_captains_vouch') && db.quests.tw_the_captains_vouch.rewards.some((e) => e.flag === 'tw_captains_vouch'), "the Captains' Vouch unlocks ship purchases");
  const tidecantor = db.monsters.tw_tidecantor;
  ok(tidecantor.rank === 'boss' && tidecantor.level >= 27 - 2, `the Tidecantor is a boss at Lv ${tidecantor.level}`);
}
{ // Zone states: the Guttering Lantern until the Great Lantern is relit
  const { zoneStateOf } = await import('../src/engine/zoneStates.js');
  const g = at2('tw_lanternfall');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'guttering_lantern', 'the isles start under the Guttering Lantern');
  g.state.flags.tw_great_lantern_lit = true;
  g.goTo('tw_beacon_house'); // any commit runs the zone's state rules (once the party has been in the zone)
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'lantern_burns', 'relighting the Great Lantern: the Lantern Burns');
}
{ // Charters between the harbours
  const g = at2('tw_harbour'); g.state.inventory.gold = 100;
  g.interact('tw_harbour_skiffs');
  ok(!g.state.scene.choices.some((c) => /Lanternfall/.test(c.label)), 'no skiff to Lanternfall before Act 1 sends the party');
  g.state.scene = null; g.state.flags.tw_lanternfall_open = true;
  g.interact('tw_harbour_skiffs');
  g.choose(g.state.scene.choices.findIndex((c) => /Lanternfall/.test(c.label))); settle(g);
  ok(g.state.location === 'tw_lanternfall_harbour' && g.state.inventory.gold === 85, 'a skiff charter to Lanternfall (15 gold)');
}
for (const id of ['tw_lanternfall', 'tw_gallows_key']) {
  const always = (db.locations[id].encounters ?? []).filter((r) => !r.conditions && db.encounters[r.id]?.type !== 'path');
  const w = (n) => always.filter((r) => r.weight === n).length;
  ok(always.length >= 30 && w(16) >= 15 && w(4) >= 10 && w(1) >= 5, `${db.locations[id].name}: ${always.length} always-on encounters (15 / 10 / 5)`);
}
ok(db.locations.tw_beacon_house.sanctuary === true, "the Keepers' Beacon House is a sanctuary");
// ---- Gear ----
{
  const { gearStats } = await import('../src/engine/gearLevel.js');
  const gear = TW_GEAR;
  ok(gear.every((i) => Math.abs(gearStats(db, i).level - 6) <= 1), `every Tidewrack gear piece is level 5–7 (${gear.length} pieces)`);
  ok(gear.length >= 60, `${gear.length} Tidewrack gear pieces so far`);
}
done();
