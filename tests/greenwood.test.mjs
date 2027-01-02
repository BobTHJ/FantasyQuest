// The Greenwood and its expansion, The Wild Hunt: the lead-in, the events, the hidden quest line, the cemetery.
import { db, ok, done, at2, settle, placesOf, EV, ctxOf, Q } from './lib.mjs';
const run = (g, loc, enc, n = 12, until = () => false) => { for (let i = 0; i < n && !until(); i++) { g.state.location = loc; g.state.scene = null; g.state.battle = null; g.startEncounter(enc); settle(g); } };
const wh = Object.values(db.quests).filter((q) => q.category === 'The Wild Hunt' || q._file === 'quests/wild_hunt.json');

// ---- The lead-in ----
ok(placesOf('npcs', 'huntswarden_fenwick').includes('derricks_millwheel_inn'), 'the Wild Hunt starts from Huntswarden Fenwick in Derrick\'s Mill');
ok(!JSON.stringify(wh.map((q) => q.conditions ?? [])).match(/"type":"(level|partyLevel|minLevel)"/), 'no Wild Hunt quest is gated on party level');
for (const [a, b] of [['gw_hunt_dream', 'gw_hunt_tracks'], ['gw_hunt_tracks', 'gw_hunt_ezroth'], ['gw_hunt_ezroth', 'gw_hunt_stone'], ['gw_hunt_stone', 'gw_hunt_road'], ['gw_bk_diggers', 'gw_bk_barrow_door'], ['gw_bk_barrow_door', 'gw_bk_halls'], ['gw_bk_halls', 'gw_bk_kingmound'], ['gw_ak_waystones', 'gw_ak_ride'], ['gw_ak_ride', 'gw_ak_king'], ['gw_ak_king', 'gw_ak_choice']])
  ok((db.quests[b].conditions ?? []).some((c) => c.type === 'quest' && c.quest === a && c.status === 'done'), `${db.quests[b].name} follows ${db.quests[a].name}`);
{ // the chain is offered in order: only the first link, then the next once it's done
  const g = at2('derricks_millwheel_inn');
  ok(Q.isAvailable(db, g.state, 'gw_hunt_dream') && !Q.isAvailable(db, g.state, 'gw_hunt_tracks'), 'only the first link is offered at the start');
  g.state.quests.gw_hunt_dream = { status: 'done', times: 1 };
  ok(Q.isAvailable(db, g.state, 'gw_hunt_tracks'), 'the next link is offered once the first is done');
  g.state.quests.gw_hunt_tracks = { status: 'done', times: 1 };
  ok(Q.isAvailable(db, g.state, 'gw_hunt_ezroth') && !Q.isAvailable(db, g.state, 'gw_hunt_stone'), 'Tobin sends the party to Ezroth with a quest');
  g.state.quests.gw_hunt_stone = { status: 'active' };
  ok(!Q.isAvailable(db, g.state, 'gw_hunt_ezroth'), "a save that already took the stone step isn't sent back to Ezroth");
}

// ---- Events ----
for (const id of ['hunt_in_full_cry', 'mere_flood_tide', 'barrow_wake']) ok(db.events[id]?.expansion === 'The Wild Hunt', `${db.events[id]?.name}: a Wild Hunt event`);
{
  const g = at2('old_hunt_road'); Object.assign(g.state.flags, { gw_hunt_unlocked: true, gw_seen_hollowmere: true });
  g.state.quests.gw_bk_barrow_door = { status: 'done', progress: [1], times: 1 };
  for (const [id, loc, enc] of [['hunt_in_full_cry', 'old_hunt_road', 'hfc_full_cry'], ['mere_flood_tide', 'hollowmere', 'ft_eel_run'], ['barrow_wake', 'barrow_halls', 'bw_wake_procession']]) {
    EV.startEvent(ctxOf(g), id, { start: Date.now() - 1000, end: Date.now() + 3600e3 });
    ok(EV.eventActive(db, g.state, id), `${id} runs`);
    g.state.location = loc; ok(g.availableEncounters().some((r) => r.id === enc), `${id}: ${enc} at ${loc}`);
  }
}
ok(db.events.hunt_in_full_cry.triggers[0].conditions.some((c) => c.flag === 'gw_hunt_bound' && c.type === 'notFlag'), 'the Hunt in Full Cry stops once the Hunt is bound');
ok(db.events.mere_flood_tide.notInStates.greenwood.includes('drained_mere'), 'no Flood-Tide on a drained mere');

// ---- The hidden quest line: the Riderless Mare ----
ok(db.monsters.gw_hunt_outrider.extraLoot.some((x) => x.table === 'gw_mist_bridle_drop' && x.chance <= 0.02), 'the Bridle of Mist is a rare drop');
{
  const q = at2('old_hunt_road'); q.state.flags.gw_hunt_unlocked = true; q.state.inventory.gw_mist_bridle = 1;
  q.startEncounter('ohr_hunt_outriders'); settle(q);
  ok(q.state.quests.gw_hq_bridle?.status === 'active', 'carrying the bridle starts A Bridle of Mist');
  run(q, 'old_hunt_road', 'ohr_hq_grey_mare', 1);
  ok(q.state.quests.gw_hq_bridle.status === 'done' && q.state.quests.gw_hq_gentle?.status === 'active', 'the grey mare flees north: Gentling the Mist-Mare starts');
  run(q, 'hollowmere', 'hm_hq_moon_reeds', 3); run(q, 'old_hunt_road', 'ohr_hq_gentling', 25, () => q.state.quests.gw_hq_gentle.status === 'done');
  ok(q.state.quests.gw_hq_gentle.status === 'done' && JSON.stringify(q.state).includes('gw_mist_mare_bridle'), 'the reward: the Mist-Mare\'s Bridle');
}
for (const e of ['ohr_hq_grey_mare', 'hm_hq_moon_reeds', 'ohr_hq_gentling']) ok(db.encounters[e].conditions.some((c) => c.type === 'timeOfDay'), `${e}: only at night`);
ok(db.items.gw_mist_mare_bridle.unique && db.items.gw_mist_mare_bridle.bonuses.challengeEase === 3, 'the Mist-Mare\'s Bridle is unique');
ok(db.lootTables.gw_mist_bridle_drop.entries[0].conditions.length === 2, 'no second bridle drops once she is tamed, or while one is carried');

// ---- The Woodland Cemetery ----
{
  const g = at2('forest'); g.goTo('woodland_cemetery');
  ok(!g.state.battle, 'no fight on arriving at the Woodland Cemetery');
  g.state.quests.ghastly_surprise = { status: 'active', progress: [0], times: 0 };
  g.startEncounter('cem_rattling_bones'); settle(g);
  ok(Q.isReady(db, g.state, 'ghastly_surprise'), 'A Ghastly Surprise is done at the end of the first cemetery fight');
}

// ---- The Rusty Crow's back room (Isaborne's Sea Caves) ----
const conn = (id) => db.locations[id].connections.map((c) => c.id);
ok(!conn('docks_sea_caves').includes('slums_rusty_crow_back'), 'the Sea Caves: no straight way to the back room');
{
  const r = at2('sea_caves_tunnel_mouth'); r.state.flags.nestor_contact = true; r.interact('smugglers_tunnel');
  r.choose(r.state.scene.choices.findIndex((c) => /Follow/.test(c.label))); r.state.scene = null;
  ok(r.state.location === 'slums_rusty_crow_back' && r.travelOptions().some((o) => o.id === 'docks_sea_caves'), 'once the tunnel is followed, the back room leads straight to the Sea Caves');
  r.state.location = 'docks_sea_caves'; ok(!r.travelOptions().some((o) => o.id === 'slums_rusty_crow_back'), 'and only one way');
}
done();
