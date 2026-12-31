// Caravans (caravans.js) and caravan errands (errands.js).
import { db, ok, done, at2, ctxOf } from './lib.mjs';
const C = await import('../src/engine/caravans.js');
const ER = await import('../src/engine/errands.js');
const { GAME_DAY_MS } = await import('../src/engine/calendar.js');

// ---- Content ----
for (const p of C.CARAVAN_ROUTE.posts) ok(db.locations[p.id], `trading post ${p.id} exists`);
for (const l of C.CARAVAN_ROUTE.legs) {
  for (const a of l.areas) ok(db.locations[a] && db.locations[a].explorable !== false, `${l.name}: area ${a} is explorable`);
  for (const h of l.hazards) for (const s of h.states) ok((db.zones[h.zone]?.states ?? []).some((x) => x.id === s), `${l.name}: hazard ${h.zone}/${s} is a zone state`);
  if (l.captors) ok(db.mobTables[l.captors], `${l.name}: captors table ${l.captors}`);
}
ok(db.skills.caravaneering?.type === 'passive', 'Caravaneering is a skill');
ok(db.npcs.sr3_caravan_master_odalys?.teachesSkills?.skills?.includes('caravaneering'), 'Odalys teaches Caravaneering');
ok(C.legsBetween('isaborne_trade_district', 'sr3_caravan_ground').length === 3 && C.legsBetween('halwards_well', 'sr3_nine_wells').length === 1, 'legs between posts');
for (const [a, b] of [['isaborne_trade_district', 'derricks_mill'], ['isaborne_trade_district', 'sr3_caravan_ground'], ['halwards_well', 'sr3_nine_wells']]) for (const carters of [0, 4]) {
  const p = C.caravanPayoff(db, { flags: {} }, a, b, carters, 0);
  ok(p >= C.CARAVAN_PAYOFF_MIN && p <= C.CARAVAN_PAYOFF_MAX, `payoff ${a} → ${b} with ${carters} carters: ${p} (65–455)`);
}

// ---- Road Safety ----
{
  const g = at2('halwards_well'); const s = g.state; const t = Date.now();
  ok(C.roadSafety(db, s, 'spice_road', t) === C.ROAD_START, 'a road starts at ROAD_START');
  C.changeRoadSafety(s, 'spice_road', 50, t);
  ok(C.roadSafety(db, s, 'spice_road', t) === C.ROAD_START + 50, 'deeds raise it');
  ok(C.roadSafety(db, s, 'spice_road', t + 2 * GAME_DAY_MS) === C.ROAD_START + 50 - 2 * C.ROAD_DECAY, 'it fades day by day');
  C.roadSafetyOnWin(s, 'sr3_spice_road');
  ok(C.roadSafety(db, s, 'spice_road') >= C.ROAD_START + 50 + C.ROAD_PER_WIN - 1, 'a battle won on the road raises it');
  s.zoneStates = { ...(s.zoneStates ?? {}), saltreach: { id: 'sand_tide' } };
  ok(C.legHazard(db, s, C.CARAVAN_ROUTE.legs[2]) === 'sand_tide' && C.roadSafety(db, s, 'spice_road') <= C.ROAD_START + 55 - C.ROAD_HAZARD, 'the Sand Tide makes the Spice Road more dangerous');
  delete s.zoneStates.saltreach;
  s.roadSafety.kings_road = { v: 0, at: t };
  ok(C.roadSafety(db, s, 'kings_road') === 0, 'an abandoned road');
  s.flags.sr3_open_road = true;
  ok(C.roadSafety(db, s, 'kings_road') === C.ROAD_FLOOR_OPEN, 'the Open Road gives every leg a floor');
  const lo = C.caravanRisk(db, s, 'isaborne_trade_district', 'halwards_well', 4, 0, 5);
  const hi = C.caravanRisk(db, s, 'isaborne_trade_district', 'halwards_well', 0, 4, 0);
  ok(lo < hi, `guards and Caravaneering lower the risk (${Math.round(lo * 100)}% vs ${Math.round(hi * 100)}%)`);
}

// ---- The errand ----
{
  const g = at2('halwards_well'); const ctx = ctxOf(g); const s = g.state;
  for (const id of ['isaborne_trade_district', 'derricks_mill', 'halwards_well', 'sr3_nine_wells', 'sr3_caravan_ground']) (s.visits ??= {})[id] = 1;
  s.inventory.gold = 1000;
  s.companions = { ...(s.companions ?? {}), buddy: { ...structuredClone(s.player), id: 'buddy', name: 'Buddy' } }; s.party.members = ['buddy'];
  const pc = s.player; s.party.mainAtHome = true; pc.tu = 30; pc.tuUpdatedAt = Date.now();
  const spec = { type: 'caravan', from: 'halwards_well', to: 'sr3_nine_wells', guards: 2, carters: 1 };
  ok(/Odalys/.test(g.planErrand('p', spec).reason ?? ''), 'no caravans before meeting Odalys');
  (s.discovered.npcs ??= {}).sr3_caravan_master_odalys = true;
  ok(!g.errandChoices('p').caravan.posts.includes('sr3_caravan_ground'), 'the Gates are not a post until the markets open');
  s.flags.sr3_markets_open = true;
  ok(g.errandChoices('p').caravan.posts.includes('sr3_caravan_ground'), '... and are once they do');
  const plan = g.planErrand('p', spec);
  ok(!plan.reason && plan.payoff >= C.CARAVAN_PAYOFF_MIN && plan.fail > 0 && plan.gold === 2 * C.CARAVAN_GUARD_COST + C.CARAVAN_CARTER_COST, `a caravan can be planned (payoff ${plan.payoff}, risk ${Math.round(plan.fail * 100)}%, hires ${plan.gold}) ${plan.reason ?? ''}`);
  s.zoneStates = { ...(s.zoneStates ?? {}), saltreach: { id: 'sirocco_pact' } };
  const tolled = g.planErrand('p', spec);
  ok(tolled.toll > 0 && tolled.payoff < plan.payoff, 'the Sirocco Pact takes a toll');
  delete s.zoneStates.saltreach;
  const err = ER.startErrand(ctx, pc, spec); if (err) console.log('start:', err);
  { const st = g.state; ok(err == null && st.inventory.gold === 1000 - plan.gold && st.player.errand?.type === 'caravan', `hires are paid up front (${st.inventory.gold}, ${st.player.errand?.type}, same state: ${st === s})`); }
  const pc2 = pc; pc2.errand.endsAt = Date.now() - 1; pc2.errand.fail = 0;
  ER.checkErrands({ ...ctx, log() {} }, () => 0.5);
  ok((s.records?.caravanRuns ?? 0) === 1 && (s.errandStash?.items?.gold ?? 0) >= 55 && /home from/.test(pc.errandLog?.[0]?.text ?? ''), `a good run: gold waits in the stash (${pc.errandLog?.[0]?.text})`);
  // A run gone wrong
  pc.errand = { type: 'caravan', from: 'halwards_well', to: 'sr3_nine_wells', location: 'halwards_well', title: 'Caravan', fail: 1, payoff: 300, endsAt: 0, held: {} };
  const seq = [0, 0.3]; let n = 0;
  ER.checkErrands({ ...ctx, log() {} }, () => seq[n++] ?? 0.5);
  ok(pc.stranded?.location === 'sr3_nine_wells', 'scattered: the leader waits at the far post');
}
done();
