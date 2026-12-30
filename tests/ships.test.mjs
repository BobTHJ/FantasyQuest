// Ships (ships.js), ship errands (errands.js) and errand mishaps (mishaps.js).
import { db, ok, done, at2, settle, inv, ctxOf } from './lib.mjs';
const S = await import('../src/engine/ships.js');
const ER = await import('../src/engine/errands.js');
const MH = await import('../src/engine/mishaps.js');

const visit = (g, ...ids) => { for (const id of ids) (g.state.visits ??= {})[id] = 1; };
const rich = (g, n = 100000) => { g.state.inventory.gold = n; };

// ---- Content ----
ok(db.ships.tw_sloop?.price === 2000 && db.ships.tw_sloop.crew === 0 && db.ships.tw_sloop.slots.length === 2, 'the sloop: 2,000 gold, no crew, two slots');
{
  const full = db.ships.tw_sloop.price + db.ships.tw_sloop.slots.length * [800, 1600, 2600].reduce((a, b) => a + b, 0);
  ok(full === 12000, `a sloop with two tier-3 upgrades costs 12,000 gold in all (${full})`);
}
const buyOnly = Object.values(db.ships).filter((h) => h.price != null && !h.kit);
const craftOnly = Object.values(db.ships).filter((h) => h.price == null && h.kit);
const both = Object.values(db.ships).filter((h) => h.price != null && h.kit);
ok(buyOnly.length >= 1 && craftOnly.length >= 1 && both.length >= 2, `hulls: ${buyOnly.length} buy-only, ${craftOnly.length} craft-only, ${both.length} both`);
for (const c of Object.values(db.shipCrews)) for (const h of Object.values(db.ships).filter((x) => x.crew > 0)) {
  const cost = S.crewCost(db, { hull: h.id, crew: c.id, slots: [] });
  ok(cost >= 50 && cost <= 250, `${c.name} on a ${h.name}: ${cost} gold a voyage (50–250)`);
}
for (const h of Object.values(db.ships)) {
  for (const to of ['docks_south_quay', 'saltfang_landing']) {
    const p = ER.voyagePayoff(db, { hull: h.id, slots: [] }, 'tw_harbour', to, 'trade');
    ok(p >= 100 && p <= 700, `${h.name} trade run to ${to}: ${p} gold (100–700)`);
  }
}
ok(db.skills.sailing?.type === 'passive', 'Sailing is a skill');
ok((db.npcs.tw_sailing_master_teague.teachesSkills?.skills ?? []).includes('sailing'), 'Sailing Master Teague teaches Sailing');
ok((db.locations.tw_open_sea.encounters ?? []).filter((r) => !r.conditions).length >= 30, 'the open sea has 30+ encounters');

// ---- Buying, naming, upgrading ----
{
  const g = at2('tw_shipwright'); rich(g);
  ok(g.hullOffers().find((o) => o.id === 'tw_sloop')?.canBuy === false, 'no sloop for sale before the Captains vouch');
  g.state.flags.tw_captains_vouch = true;
  ok(g.buyHull('tw_sloop', 'Saucy Gull') === null, 'buys a sloop once the Captains vouch');
  const ship = g.ships()[0];
  ok(ship?.name === 'Saucy Gull' && ship.port === 'tw_harbour' && [98000, 98100].includes(g.state.inventory.gold), 'christened, tied up in Tidewrack Harbour, 2,000 gold paid (100 back from the Captain achievement)');
  ok(g.buyHull('tw_brigantine', 'X') !== null, 'no brigantine below Honored');
  ok(g.renameShip(ship.id, 'Dame Fortune') === null && g.ships()[0].name === 'Dame Fortune', 'ships can be renamed');
  const offers = g.upgradeOffers(ship.id, 0);
  ok(offers.some((o) => o.upgrade === 'tw_up_sails') && !offers.some((o) => o.upgrade === 'tw_up_plating'), 'deck slot: sails yes, plating (below) no');
  ok(g.installUpgrade(ship.id, 0, 'tw_up_sails') === null, 'fits sails');
  ok(g.shipStats(ship.id).speed === 5, 'sails I: speed 4 → 5');
  ok(g.installUpgrade(ship.id, 0, 'tw_up_sails') === null && g.shipStats(ship.id).speed === 5.5, 'sails II replace I');
  // Crafted kit launch
  g.state.inventory.tw_kit_sloop = 1;
  ok(g.buyHull('tw_sloop', 'Kitty', { kit: true }) === null && g.ships().length === 2 && !g.state.inventory.tw_kit_sloop, 'launches a sloop from a crafted kit');
  ok(db.items.pattern_tw_kit_cutter && db.ships.tw_cutter.price == null, 'the cutter is craft-only (pattern)');
}

// ---- A voyage ----
{
  const g = at2('tw_harbour'); rich(g, 5000);
  g.state.flags.tw_captains_vouch = true;
  visit(g, 'tw_harbour', 'docks_south_quay');
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Gull', 'tw_harbour');
  ok(g.setSail(ship.id, 'docks_south_quay') !== null, 'nobody can sail her without Sailing');
  g.state.player.skills = { ...(g.state.player.skills ?? {}), sailing: 1 };
  ok(g.knownPorts().includes('docks_south_quay') && g.knownPorts().includes('tw_harbour'), 'known ports');
  ok(g.voyageLegs(ship.id, 'docks_south_quay') === 3, `Tidewrack to Isaborne: 3 sea encounters for a sloop (${g.voyageLegs(ship.id, 'docks_south_quay')})`);
  ok(g.setSail(ship.id, 'docks_south_quay') === null && g.state.location === 'tw_open_sea', 'sets sail onto the open sea');
  const opts = g.travelOptions().map((o) => o.id);
  ok(opts.includes('docks_south_quay') && opts.includes('tw_harbour'), 'the way on, and the way back');
  for (let i = 0; i < 10 && g.travelOptions().find((o) => o.id === 'docks_south_quay')?.remaining > 0; i++) { g.explore(); settle(g); if (g.state.location !== 'tw_open_sea') break; }
  if (g.state.location === 'tw_open_sea') { g.state.scene = null; g.travel('docks_south_quay'); }
  ok(['docks_south_quay', 'tw_harbour', 'tw_salted_lantern'].includes(g.state.location) && !g.state.voyage, `the voyage ends in port (${g.state.location})`);
  if (g.state.location === 'docks_south_quay' && !g.ships()[0].sunk) ok(g.ships()[0].port === 'docks_south_quay' && g.state.shipCrossings === 1, `the ship stays where she arrived; one crossing counted (${g.ships()[0].port}, ${g.state.shipCrossings})`);
}

// ---- Ship combat ----
{
  const g = at2('tw_open_sea'); visit(g, 'tw_harbour', 'docks_south_quay');
  g.state.player.skills = { sailing: 3 };
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Gull', 'tw_harbour');
  ship.port = null; g.state.voyage = { ship: ship.id, from: 'tw_harbour', to: 'docks_south_quay', legs: 3 };
  g.startEncounter('tw_os_corsair_brig');
  ok(g.state.scene?.choices?.some((c) => /Broadside/.test(c.label)), 'ship combat offers a broadside');
  const before = g.shipBattle().enemy.hull;
  g.choose(g.state.scene.choices.findIndex((c) => /Broadside/.test(c.label)));
  ok(!g.state.shipBattle || g.state.shipBattle.enemy.hull < before || g.state.battle, 'the broadside hits');
  // Auto: plays it out
  if (g.state.scene?.choices) g.choose(g.state.scene.choices.findIndex((c) => /Leave it to/.test(c.label)));
  ok(!g.state.shipBattle, 'auto plays the fight to its end');
  // Losing the ship
  const g2 = at2('tw_open_sea'); visit(g2, 'tw_harbour', 'docks_south_quay');
  const s2 = S.grantShip(ctxOf(g2), 'tw_sloop', 'Doomed', 'tw_harbour'); s2.port = null; s2.durability = 1;
  g2.state.voyage = { ship: s2.id, from: 'tw_harbour', to: 'docks_south_quay', legs: 3 };
  g2.startEncounter('tw_os_kraken');
  for (let i = 0; i < 30 && g2.state.shipBattle; i++) { const k = g2.state.scene?.choices?.findIndex((c) => /Patch/.test(c.label)); if (k == null || k < 0) break; s2.durability = 1; g2.choose(k); if (g2.state.battle) break; }
  ok(s2.sunk || g2.state.battle, 'a ship at 1 hull goes down (or is boarded)');
  if (s2.sunk) ok(!g2.state.voyage && g2.state.location !== 'tw_open_sea', `the party washes ashore (${g2.state.location})`);
}

// ---- Repairs ----
{
  const g = at2('tw_harbour'); rich(g, 1000);
  const ship = S.grantShip(ctxOf(g), 'tw_sloop', 'Gull', 'tw_harbour');
  ship.durability = 30; ship.damaged = true;
  ok(g.sailBlocker(ship.id)?.includes('damaged'), 'a damaged ship can\'t sail');
  const cost = g.repairCost(ship.id);
  ok(cost === 140, `repairs cost 2 gold a point (${cost})`);
  ok(g.repairShip(ship.id) === null && ship.durability === 100 && !ship.damaged, 'repaired in port');
}

// ---- Ship errands, stranding and kidnapping ----
{
  const g = at2('tw_salted_lantern'); rich(g, 2000);
  visit(g, 'tw_harbour', 'docks_south_quay');
  const ctx = ctxOf(g);
  const ship = S.grantShip(ctx, 'tw_sloop', 'Gull', 'tw_harbour');
  const pc = g.state.player;
  g.state.party.mainAtHome = true; // the main character stays home to run errands
  pc.tu = 30; pc.tuUpdatedAt = Date.now();
  pc.skills = { sailing: 1 };
  const plan = g.planErrand('p', { type: 'voyage', ship: ship.id, kind: 'trade', to: 'docks_south_quay' });
  ok(!plan.reason && plan.payoff >= 100 && plan.fail > 0, `a trade run can be planned (payoff ${plan.payoff}, risk ${Math.round(plan.fail * 100)}%)`);
  ok(g.planErrand('p', { type: 'voyage', ship: ship.id, kind: 'fish', to: 'docks_south_quay' }).reason?.includes('nets'), 'a fishing run needs nets');
  const s3 = ER.voyageRisk(db, ship, 3); const s1 = ER.voyageRisk(db, ship, 1);
  ok(s3 < s1, 'Sailing lowers the risk');
  // Stranding: force a sinking
  pc.errand = { type: 'voyage', ship: ship.id, kind: 'trade', to: 'docks_south_quay', location: 'tw_harbour', title: 'Trading run', fail: 1, payoff: 300, endsAt: 0, held: {} };
  ship.errand = 'p';
  const seq = [0, 0.7]; let n = 0; // fail, then "sunk" (row 2 of the weighted list)
  ER.checkErrands({ ...ctx, log() {} }, () => seq[n++] ?? 0.5);
  ok(ship.sunk || ship.damaged || pc.stranded || pc.captive, 'a failed run damages, sinks, strands or loses the captain');
  if (pc.stranded) {
    ok(!MH.strandedPcs(g.state).every((x) => x !== pc) && !g.companionsAtHome().includes(pc), 'a stranded PC is not at Home');
    g.state.location = pc.stranded.location;
    ok(g.addToParty('p') === null && !pc.stranded, 'picked up where they were stranded');
  }
}
{ // Kidnapping on a land errand that fails in hostile humanoid ground
  const g = at2('tw_salted_lantern');
  const ctx = { ...ctxOf(g), log() {} };
  const pc = g.state.player; g.state.party.mainAtHome = true;
  ok(MH.captorsAt(db, g.state, 'tw_port_tidewrack') !== null, 'Port Tidewrack\'s toughs could take someone');
  ok(MH.maybeKidnap(ctx, pc, 'tw_port_tidewrack', { chance: 1 }) && pc.captive?.near === 'tw_port_tidewrack', 'taken captive');
  ok(!g.companionsAtHome().includes(pc), 'a captive is not at Home');
  g.state.party.mainAtHome = false; // someone else leads; here the test just walks the main character over
  g.state.location = 'tw_port_tidewrack'; g.state.scene = null;
  ok(g.travelOptions().some((o) => o.id === 'captors_hideout'), 'a way to the captors\' hideout opens');
  const g2 = at2('tw_port_tidewrack'); const rescuer = g2.state.player;
  // A second PC to be the captive
  const cap = { ...JSON.parse(JSON.stringify(rescuer)), id: 'friend', name: 'Friend' };
  g2.state.companions = { friend: cap };
  cap.captive = { near: 'tw_port_tidewrack', table: 'tw_port_toughs' };
  g2.state.scene = null; g2.state.exploresHere = 5; g2.travel('captors_hideout');
  ok(g2.state.location === 'captors_hideout' && (g2.state.battle || g2.state.scene), 'the rescue fight starts in the hideout');
  settle(g2);
  ok(!cap.captive && g2.state.party.members.includes('friend'), 'winning frees the captive, who joins the party');
  ok(g2.travelOptions().some((o) => o.id === 'tw_port_tidewrack'), 'the way back out');
}
done();
