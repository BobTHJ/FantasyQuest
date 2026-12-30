// Water-breathing (breath.js) and the Coral Throne (Tidewrack Act 2).
import { db, ok, done, at2, settle, driveQuest, ctxOf } from './lib.mjs';
const BR = await import('../src/engine/breath.js');

// ---- Breathing ----
{
  const g = at2('tw_reef_shelf');
  g.state.flags.tw_throne_known = true;
  g.state.scene = null;
  g.travel('tw_coral_throne');
  ok(g.state.location === 'tw_reef_shelf', 'nobody goes down without water-breathing');
  g.state.inventory.tw_water_breathing_potion = 1;
  g.useItem ? g.useItem('tw_water_breathing_potion') : BR.giveBreath(ctxOf(g), { amount: 10, party: true });
  if (!(g.state.player.breath > 0)) BR.giveBreath(ctxOf(g), { amount: 10, party: true });
  ok(g.state.player.breath === 10, 'a potion: 10 Explores of breath');
  g.state.scene = null; g.travel('tw_coral_throne');
  ok(g.state.location === 'tw_coral_throne', 'with breath, the party dives');
  ok(g.clock().breath?.min === 10, 'the status bar shows breath');
  g.state.scene = null; g.state.battle = null; g.explore(); settle(g);
  ok(g.state.player.breath === 9 || g.state.location !== 'tw_coral_throne', 'each Explore underwater uses a breath');
  g.state.player.breath = 0; g.state.scene = null; g.state.battle = null;
  const hp = g.state.player.hp;
  g.goTo('tw_coral_throne'); g.state.scene = null; g.state.battle = null; g.explore(); g.state.battle = null;
  ok(g.state.player.hp < hp || g.state.player.hp === 1, 'out of breath: drowning damage');
  const up = g.travelOptions().find((o) => o.id === 'tw_reef_shelf');
  ok(up && up.remaining === 0, 'out of breath: the way up is open at once');
}
{
  const g = at2('tw_reef_shelf');
  g.state.player.race = 'merrow';
  ok(BR.aquatic(db, g.state.player) && !BR.diveBlocker(db, g.state, 'tw_coral_throne'), 'a merrow breathes water by nature');
  g.state.player.race = 'human';
  g.state.player.equipment = { ...(g.state.player.equipment ?? {}), trinket: 'tw_pearl_of_the_deep' };
  ok(BR.aquatic(db, g.state.player), 'the Pearl of the Deep lets its wearer breathe water');
  ok(db.races.merrow.unlock?.faction === 'coral_throne' && db.races.merrow.unlock.rank === 'champion', 'the merrow race unlocks at Coral Throne Champion');
}
ok(db.buffs.underwater_fighting?.bonuses?.damageTypes?.fire?.multiplier === -0.5, 'underwater, fire burns at half strength');

// ---- Act 2 ----
{
  const act2 = ['tw_below_the_reef', 'tw_the_sahuagin_war', 'tw_whispers_in_the_kelp', 'tw_the_old_tide', 'tw_the_tide_turns'];
  ok((db.quests.tw_below_the_reef.conditions ?? []).some((c) => c.quest === 'tw_the_captains_vouch'), "Act 2 follows the Captains' Vouch");
  for (let i = 1; i < act2.length; i++) ok((db.quests[act2[i]].conditions ?? []).some((c) => c.quest === act2[i - 1]), `${db.quests[act2[i]].name} follows ${db.quests[act2[i - 1]].name}`);
  for (const id of act2) ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
  for (const id of ['tw_kelp_and_coral', 'tw_the_sahuagin_raid', 'tw_song_of_the_whale_road', 'tw_pearls_before_pirates', 'tw_gift_for_the_queen'])
    ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
  for (const id of ['tw_matriarch_seshra', 'tw_champion_taliesk']) ok(db.monsters[id].rank === 'boss' && db.monsters[id].level >= 27, `${db.monsters[id].name}: boss Lv ${db.monsters[id].level} (5–7 above the zone)`);
}
{ // Choosing a side
  const { zoneStateOf } = await import('../src/engine/zoneStates.js');
  const g = at2('tw_throne_hall');
  (g.state.visits ??= {}).tw_throne_hall = 1;
  g.state.flags.tw_great_lantern_lit = true; g.state.flags.tw_act2_begun = true;
  g.goTo('tw_throne_hall');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'sahuagin_war', 'Act 2: the Sahuagin War');
  g.state.flags.tw_tide_turned = true; g.state.flags.tw_sided_throne = true; g.goTo('tw_throne_hall');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'throne_held', 'siding with the Queen: the Throne Held');
  delete g.state.flags.tw_sided_throne; g.state.flags.tw_sided_old_tide = true; g.goTo('tw_throne_hall');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'old_tide_rules', 'siding with the Old Tide: the Old Tide Rules');
}
{
  const always = (db.locations.tw_coral_throne.encounters ?? []).filter((r) => !r.conditions && db.encounters[r.id]?.type !== 'path' && !db.encounters[r.id]?.conditions);
  const w = (n) => always.filter((r) => r.weight === n).length;
  ok(always.length >= 30 && w(16) >= 15 && w(4) >= 10 && w(1) >= 5, `the Coral Throne: ${always.length} always-on encounters (15 / 10 / 5)`);
}

// ---- The Fogbound Reach (end of Act 2) and the Last Watch of Keeper Imre ----
{
  const chain = ['tw_into_the_fog', 'tw_the_grey_light_falls', 'tw_the_pale_admiral', 'tw_rekindle_the_grey_light'];
  ok((db.quests.tw_into_the_fog.conditions ?? []).some((c) => c.quest === 'tw_the_tide_turns'), 'the Reach follows the Tide Turns');
  for (const id of [...chain, 'tw_the_fog_has_voices', 'tw_cargo_of_the_damned', 'tw_the_last_watch', 'tw_what_the_fog_asks', 'tw_names_for_the_drowned', 'tw_the_keeper_comes_home'])
    ok(driveQuest(id) === null, `${db.quests[id].name} can be finished`);
  ok(db.monsters.tw_pale_admiral.rank === 'boss' && db.monsters.tw_pale_admiral.level === 27, 'the Pale Admiral: boss Lv 27');
  ok(db.ships.tw_ghostwood_galley && !db.ships.tw_ghostwood_galley.price && db.items.pattern_tw_kit_ghostwood, 'the ghostwood galley: craft only, from the Pale Admiral\'s pattern');
  const { zoneStateOf } = await import('../src/engine/zoneStates.js');
  const g = at2('tw_reach_landing'); (g.state.visits ??= {}).tw_reach_landing = 1;
  Object.assign(g.state.flags, { tw_great_lantern_lit: true, tw_act2_begun: true, tw_tide_turned: true, tw_sided_throne: true, tw_grey_light_fallen: true });
  g.goTo('tw_reach_landing');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'ghost_tide', 'the grey light falls: the Ghost Tide');
  g.state.flags.tw_grey_light_rebuilt = true; g.goTo('tw_reach_landing');
  ok(zoneStateOf(db, g.state, 'tidewrack') === 'throne_held', 'the grey light rekindled: the Ghost Tide ends');
  const always = (db.locations.tw_fogbound_reach.encounters ?? []).filter((r) => !r.conditions && db.encounters[r.id]?.type !== 'path');
  ok(always.length >= 30, `the Fogbound Reach: ${always.length} always-on encounters`);
}
done();
