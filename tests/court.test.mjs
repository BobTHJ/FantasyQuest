// The Drowned Court (Tidewrack Act 3): the trench by own ship, the palaces and bargains, Thalgorr, the endings, the cycle.
import { db, ok, done, at2, settle, driveQuest, ctxOf } from './lib.mjs';
const S = await import('../src/engine/ships.js');
const { zoneStateOf } = await import('../src/engine/zoneStates.js');

ok(db.locations.tw_trench_anchorage.port?.ownShipOnly, 'the Trench Anchorage is reached only by an owned ship');
{
  const g = at2('tw_harbour'); (g.state.visits ??= {}).tw_harbour = 1;
  ok(!g.knownPorts().includes('tw_trench_anchorage'), 'no anchorage before Act 3');
  g.state.flags.tw_act3_ready = true;
  ok(g.knownPorts().includes('tw_trench_anchorage'), 'Act 3: the anchorage is a known port without visiting it');
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Gull', 'tw_harbour'); g.state.player.skills = { sailing: 2 };
  ok(g.setSail(ship.id, 'tw_trench_anchorage') === null && g.state.voyage?.to === 'tw_trench_anchorage', 'sail your own ship to the trench');
  ok(!db.locations.tw_harbour.objects.some((o) => JSON.stringify(db.objects[o]).includes('tw_trench_anchorage')), 'no charter goes to the trench');
}
for (const id of ['tw_dc_the_trench', 'tw_dc_the_five_palaces', 'tw_dc_the_drowned_father', 'tw_dc_last_light', 'tw_mosaic_of_the_fallen_court'])
  ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
ok(db.monsters.tw_thalgorr.level === 29 && db.monsters.tw_thalgorr.rank === 'boss', 'Thalgorr: boss Lv 29 (7 above the zone)');
for (const id of ['tw_brood_of_nerul', 'tw_gilded_reef_golem', 'tw_pearl_warden', 'tw_stormwake_herald', 'tw_sixth_throne'])
  ok(db.monsters[id].rank === 'boss' && db.monsters[id].level >= 26 && db.monsters[id].level <= 29, `${db.monsters[id].name}: boss Lv ${db.monsters[id].level}`);
{ // One bargain at a time
  const g = at2('tw_palace_nerul');
  g.state.flags.tw_dc_guardian_nerul_down = true; g.state.flags.tw_bargain_korrath = true;
  g.interact('tw_throne_nerul');
  const k = g.state.scene.choices.findIndex((c) => /Accept the bargain/.test(c.label)); g.choose(k);
  ok(g.state.flags.tw_bargain_nerul && !g.state.flags.tw_bargain_korrath, 'a new bargain breaks the old one');
}
{ // Endings and the cycle
  const g = at2('tw_palace_thalgorr'); (g.state.visits ??= {}).tw_palace_thalgorr = 1;
  Object.assign(g.state.flags, { tw_great_lantern_lit: true, tw_grey_light_rebuilt: true, tw_dc_begun: true, tw_dc_thalgorr_down: true, tw_bargain_vaela: true });
  g.state.quests.tw_dc_last_light = { status: 'active', progress: [0], times: 0 };
  g.interact('tw_throne_thalgorr');
  g.choose(g.state.scene.choices.findIndex((c) => /court's heart/.test(c.label)));
  ok(g.state.scene?.choices?.some((c) => /Free the Pearl/.test(c.label)) && !g.state.scene.choices.some((c) => /Break the Drowned/.test(c.label)), 'with the Pearl\'s bargain: free her, or renew the seals (no breaking without the unbound win)');
  g.choose(g.state.scene.choices.findIndex((c) => /Free the Pearl/.test(c.label)));
  ok(g.state.flags.tw_end_freed_vaela && g.state.player.buffs.some((b) => (b.id ?? b.buff) === 'tw_boon_vaela'), 'freeing a god gives the party its boon');
  g.goTo('tw_palace_thalgorr');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'freed_vaela', "the zone takes the Pearl's tide");
  // Seven game days later, the court stirs: the act 3 flags reset, and the boon ends
  const { GAME_DAY_MS } = await import('../src/engine/calendar.js');
  g.state.zoneStates.tidewrack.since -= 8 * GAME_DAY_MS;
  g.goTo('tw_palace_thalgorr');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'court_stirs', 'some game days after an ending, the Court Stirs');
  ok(!g.state.flags.tw_end_freed_vaela && !g.state.flags.tw_dc_thalgorr_down && !g.state.quests.tw_dc_last_light, 'the act 3 flags and quests reset');
  ok(!g.state.player.buffs.some((b) => (b.id ?? b.buff) === 'tw_boon_vaela'), 'the boon ends with the cycle');
  ok((g.state.factionStats?.lantern_keepers?.court_cycles?.value ?? 0) === 1, 'the cycle is counted');
  g.goTo('tw_palace_thalgorr');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'court_stirs', 'the Court Stirs lasts until the next ending');
}
{ // Breaking Thalgorr needs the unbound win
  const g = at2('tw_palace_thalgorr');
  Object.assign(g.state.flags, { tw_dc_thalgorr_down: true, tw_dc_unbound_won: true });
  g.state.quests.tw_dc_last_light = { status: 'active', progress: [0], times: 0 };
  g.interact('tw_throne_thalgorr'); g.choose(g.state.scene.choices.findIndex((c) => /court's heart/.test(c.label)));
  g.choose(g.state.scene.choices.findIndex((c) => /Break the Drowned/.test(c.label)));
  ok(g.state.flags.tw_end_broken, 'Thalgorr can be broken after beating him with no god\'s help');
  ok(db.locations.tw_drowned_court.connections.some((c) => c.id === 'tw_thalgorr_ruin' && c.conditions?.some((x) => x.flag === 'tw_end_broken')), 'his palace becomes a ruin to delve');
}
ok(db.factions.lantern_keepers.stats.some((s) => s.id === 'hymn' && s.rise?.whileFlag === 'tw_dc_begun'), 'the Hymn rises while the court is awake');
{
  const always = (db.locations.tw_drowned_court.encounters ?? []).filter((r) => !r.conditions && db.encounters[r.id]?.type !== 'path' && !db.encounters[r.id]?.conditions);
  ok(always.length >= 30, `the Drowned Court: ${always.length} always-on encounters`);
}
done();
