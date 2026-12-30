// The Tidewrack's classes, pets, companions, side chains, places only an owned ship reaches, and merrow ships.
import { db, ok, done, at2, settle, driveQuest, ctxOf } from './lib.mjs';
const S = await import('../src/engine/ships.js');

// ---- Classes and trainers ----
for (const [id, max, trainer] of [['tw_corsair', 10, 'tw_salt_annie'], ['tw_reefcaller', 10, 'tw_singer_maru'], ['tw_lightkeeper', 5, 'tw_warden_harrow'], ['tw_harpooner', 3, 'tw_captain_ishma']]) {
  ok(db.classes[id]?.maxLevel === max, `${db.classes[id]?.name}: ${max} levels`);
  ok((db.npcs[trainer]?.trains ?? []).includes(id), `${db.npcs[trainer]?.name} trains ${db.classes[id]?.name}`);
}
ok(db.classes.tw_reefcaller.abilities.some((a) => (a.skills ?? []).some((s) => s.skill === 'tidebreath')) && db.skills.tidebreath.use.effects.some((e) => e.type === 'breath' && e.party), 'Reefcallers learn Tidebreath (the party breathes water)');
// ---- Pets ----
for (const p of ['tw_reef_otter', 'tw_glass_octopus', 'tw_captains_parrot', 'tw_storm_gull_chick']) {
  const src = JSON.stringify([db.encounters, db.quests, db.items]);
  ok(db.pets[p] && src.includes(`"pet":"${p}"`), `${db.pets[p]?.name} can be had`);
}
ok(db.pets.tw_reef_otter.aquatic && db.pets.tw_glass_octopus.aquatic && !db.pets.tw_captains_parrot.aquatic, 'the otter and the octopus breathe water; the parrot does not');
// ---- Companions ----
ok(db.companions.tw_merrow_singer_ylla?.aquatic && db.locations.tw_throne_hall.tavern?.companions.includes('tw_merrow_singer_ylla'), 'Ylla the merrow tidecaller joins at the Throne Hall (aquatic)');
{
  const g = at2('tw_salted_lantern');
  const hire = () => g.tavernInfo().map((x) => x.id);
  ok(!hire().includes('tw_red_hessa_companion'), "Red Hessa isn't for hire unless the party spared her");
  g.state.flags.tw_hessa_spared = true;
  ok(hire().includes('tw_red_hessa_companion'), 'spared, she waits at the Salted Lantern');
}
// ---- Side chains and one-offs ----
for (const id of ['tw_lw_sunk_ships', 'tw_lw_harpoon_irons', 'tw_lw_blood_in_the_water', 'tw_lw_the_hunt', 'tw_lw_the_leviathan',
  'tw_sc_the_empty_chair', 'tw_sc_first_blood', 'tw_sc_the_smugglers_race', 'tw_sc_votes_for_sale', 'tw_sc_the_rigged_vote', 'tw_sc_the_seventh_chair',
  'tw_lh_first_cargo', 'tw_lh_saltfang_spice', 'tw_lh_home_run', 'tw_lh_pirate_waters', 'tw_lh_the_contract',
  'tw_ink_of_the_glass_octopus', 'tw_the_bell_under_the_sand'])
  ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
ok(db.items.tw_soaked_map.startsQuest === 'tw_mb_the_bottle' && ['tw_mb_the_bottle', 'tw_mb_the_stone', 'tw_mb_the_hanged_man', 'tw_mb_the_second_key'].every((id) => db.quests[id].rewards.some((e) => e.type === 'startQuest')), 'Message in a Bottle: a hidden chain from a bottle on the Wrackreef');
ok(db.quests.tw_sc_the_seventh_chair.rewards.some((e) => e.flag === 'tw_seventh_chair_settled') && db.ships.tw_black_wind.conditions.some((c) => c.flag === 'tw_seventh_chair_settled'), 'the Seventh Chair settled: the Black Wind can be bought');
{ // Long Haul contract: trade runs pay more
  const g = at2('tw_salted_lantern'); (g.state.visits ??= {}).tw_harbour = 1; g.state.visits.docks_south_quay = 1;
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Gull', 'tw_harbour');
  g.state.party.mainAtHome = true; g.state.player.tu = 30; g.state.player.tuUpdatedAt = Date.now(); g.state.player.skills = { sailing: 1 };
  const a = g.planErrand('p', { type: 'voyage', ship: ship.id, kind: 'trade', to: 'docks_south_quay' }).payoff;
  g.state.flags.tw_long_haul_contract = true;
  const b = g.planErrand('p', { type: 'voyage', ship: ship.id, kind: 'trade', to: 'docks_south_quay' }).payoff;
  ok(b === Math.round(a * 1.2), `the Penn contract: trade runs pay 20% more (${a} → ${b})`);
}
// ---- Places only an owned ship reaches; rare bosses ----
{
  const g = at2('tw_harbour'); (g.state.visits ??= {}).tw_harbour = 1;
  g.state.quests.tw_the_captains_vouch = { status: 'done', times: 1 };
  ok(g.knownPorts().includes('tw_skerry_of_bones') && g.knownPorts().includes('tw_shattered_fleet'), 'the Skerry of Bones and the Shattered Fleet: owned-ship ports');
}
for (const id of ['tw_leviathan', 'tw_old_ironshell', 'tw_bone_king']) ok(db.monsters[id].rank === 'boss' && db.monsters[id].level >= 26 && db.monsters[id].level <= 29, `${db.monsters[id].name}: rare boss Lv ${db.monsters[id].level}`);
// ---- Merrow ships ----
ok(db.ships.tw_reef_runner.price && !db.ships.tw_reef_runner.kit && db.ships.tw_reef_runner.crewOnly.includes('tw_crew_merrow'), 'the reef-runner: buy-only, merrow crew only');
ok(db.shipCrews.tw_crew_merrow.quarters === false, 'merrow crews need no quarters');
{
  const g = at2('tw_throne_hall'); g.state.inventory.gold = 5000;
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Wreck', 'tw_harbour'); S.sinkShip({ ...ctxOf(g), log() {} }, ship, 'tw_harbour');
  ok(g.raiseInfo(ship.id)?.reason, "the merrow won't raise a wreck below Honored");
  g.state.reputation = { ...(g.state.reputation ?? {}), coral_throne: 3500 };
  const info = g.raiseInfo(ship.id);
  ok(info && !info.reason && info.cost === 1000, 'raising a wreck costs 1,000 gold the first time');
  ok(g.raiseShip(ship.id) === null && !ship.sunk && ship.port === 'tw_harbour', 'the merrow raise her and tow her to the harbour');
  ship.sunk = true; ok(g.raiseInfo(ship.id).cost === 2000, 'and more each time');
}
done();
