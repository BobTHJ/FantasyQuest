// The Breach (the Primal Reach's way in): a game-wide scheduled event, gated on an Isaborne cycle, with seven bindings.
import { db, ok, done, at2, ctxOf, settle, inv } from './lib.mjs';
const EV = await import('../src/engine/events.js');
const { GAME_DAY_MS, CALENDAR_EPOCH } = await import('../src/engine/calendar.js');

const ev = db.events.the_breach;
const trig = ev.triggers.find((t) => t.type === 'schedule');
const ELEMENTS = ['fire', 'frost', 'shock', 'wind', 'earth', 'light', 'dark'];

// ---- Content ----
ok(ev && trig && trig.days >= 30, 'the Breach is a scheduled event');
ok(db.locations.isaborne_the_breach?.explorable === false && db.objects.pr_the_rift, 'the Breach sub-location and its Rift');
for (const el of ELEMENTS) {
  ok(db.items[`orb_of_${el}`], `Orb of ${el}`);
  ok(db.mobTables[`pr_breach_${el}`]?.entries.length >= 5, `${el} terrors table has 5+ mobs`);
  ok(db.encounters[`pr_bind_${el}`]?.first && db.monsters[db.encounters[`pr_bind_${el}`].first]?.rank === 'boss', `binding ${el} summons a boss`);
  const boss = db.monsters[db.encounters[`pr_bind_${el}`].first];
  const epic = boss.extraLoot.find((x) => x.table === `pr_breach_epic_${el}`);
  ok(epic && epic.chance === 0.25 && db.items[db.lootTables[epic.table].entries[0].item]?.rarity === 'epic', `${boss.name} drops an epic 25% of the time`);
  ok(db.items[db.lootTables[epic.table].entries[0].item].procs?.some((p) => JSON.stringify(p).includes(`attuned_${el}`)), `its epic gains ${el} attunement`);
}

// ---- The schedule: the same windows for everyone, 40 days long, 103–293 days apart ----
{
  let t = CALENDAR_EPOCH; let prevEnd = null; const seen = [];
  for (let i = 0; i < 12; i++) {
    const w = EV.scheduleWindow(trig, ev.id, t);
    if (i === 0) ok(w.start === CALENDAR_EPOCH + trig.firstDay * GAME_DAY_MS, 'the first Breach opens on day ' + trig.firstDay);
    ok(w.end - w.start === trig.days * GAME_DAY_MS, `window ${i} lasts ${trig.days} days`);
    if (prevEnd != null) { const gap = (w.start - prevEnd) / GAME_DAY_MS; ok(gap >= 103 && gap <= 293, `gap ${i}: ${gap} days`); }
    ok(JSON.stringify(EV.scheduleWindow(trig, ev.id, w.start + 1)) === JSON.stringify({ ...w, running: true }), `window ${i} is the same from inside it`);
    seen.push(w.start); prevEnd = w.end; t = w.end;
  }
  ok(new Set(seen).size === 12, 'windows never repeat');
}

// ---- Gated on an Isaborne cycle ----
const w0 = EV.scheduleWindow(trig, ev.id, CALENDAR_EPOCH);
const inside = w0.start + 2 * GAME_DAY_MS;
{
  const g = at2('isaborne_palace_district'); const ctx = ctxOf(g); const s = g.state;
  EV.tickEvents(ctx, inside);
  ok(EV.eventRunning(db, s, 'the_breach', inside), 'it runs for everyone');
  ok(!EV.eventActive(db, s, 'the_breach', inside), 'but a party that has not finished an Isaborne cycle does not see it');
  ok(!EV.eventNotices(db, s, ['isaborne'], { now: inside }).some((l) => l.includes('Breach')), 'and no notice board mentions it');
  s.records = { ...(s.records ?? {}), isaborne_cycles: 1 };
  ok(EV.eventActive(db, s, 'the_breach', inside), 'after one cycle the party sees it');
  ok(EV.eventNotices(db, s, ['isaborne'], { now: inside }).some((l) => l.includes('NOW') && l.includes('Breach')), 'notice board: NOW');
  const before = w0.start - 3 * GAME_DAY_MS;
  const g2 = at2('isaborne_palace_district'); g2.state.records = { isaborne_cycles: 1 };
  ok(EV.eventNotices(db, g2.state, ['isaborne'], { now: before }).some((l) => l.includes('COMING') && l.includes('Breach')), 'notice board: COMING a few days ahead');
  ok(ev.places.isaborne_palace_district.encounters.filter((r) => r.id.startsWith('pr_bf_')).length === 7, 'all seven elements in the Palace District');
  ok(ev.places.isaborne_docks.encounters.some((r) => r.id === 'pr_bf_docks_frost' && db.encounters[r.id].threatFactor === 1.25), 'the Docks get frost terrors, with extra threat');
}

// ---- Fragile Peace counts a cycle; old saves are repaired ----
{
  const fp = db.zones.isaborne.states.find((x) => x.id === 'fragile_peace');
  ok(fp.onEnter[0].type === 'record' && fp.onEnter[0].record === 'isaborne_cycles', 'returning to Fragile Peace counts a cycle');
}

// ---- Binding all seven ----
{
  const g = at2('isaborne_the_breach'); const ctx = ctxOf(g); const s = g.state;
  s.records = { isaborne_cycles: 1 };
  const realNow = Date.now;
  // (the engine reads Date.now for "event" conditions: run the event in the window that holds the real present)
  const wNow = EV.scheduleWindow(trig, ev.id, realNow());
  const start = wNow.running ? wNow.start : realNow() - GAME_DAY_MS;
  s.events = { the_breach: { start, end: start + trig.days * GAME_DAY_MS, endedAt: null, times: 1 } };
  ok(EV.eventActive(db, s, 'the_breach'), 'the Breach is open');
  ok(EV.eventEncounterRows(db, s, 'isaborne_palace_district', []).filter((r) => r.id.startsWith('pr_bf_')).length === 7, 'the Palace District rolls terrors of all seven elements');
  for (const el of ELEMENTS) s.inventory[`orb_of_${el}`] = 10;
  s.visits = { ...(s.visits ?? {}), isaborne_the_breach: 1 };
  for (const el of ELEMENTS) {
    g.interact('pr_the_rift');
    const k = g.state.scene.choices.findIndex((c) => c.label.startsWith(`Bind ${el[0].toUpperCase()}`));
    ok(k >= 0 && !g.state.scene.choices[k].disabled, `the ${el} circle can be bound`);
    const had = inv(g, `orb_of_${el}`);
    g.choose(k);
    ok(inv(g, `orb_of_${el}`) === had - 10, `binding ${el} spends its ten orbs`);
    settle(g);
    ok(s.flags[`breach_bound_${el}`], `${el} is bound`);
  }
  ok(s.flags.breach_stabilized && s.flags.reach_opened, 'all seven bound: the Rift is stable and the Reach is open');
  EV.tickEvents(ctx);
  ok(!EV.eventRunning(db, s, 'the_breach'), 'the Breach ends for this party');
  EV.tickEvents(ctx);
  ok(!EV.eventRunning(db, s, 'the_breach'), 'and does not start again in the same window');
  // The next Breach reopens the circles.
  const next = EV.scheduleWindow(trig, ev.id, s.events.the_breach.end + 1);
  EV.tickEvents(ctx, next.start + 1);
  ok(EV.eventRunning(db, s, 'the_breach', next.start + 1) && !s.flags.breach_bound_fire && !s.flags.breach_stabilized, 'the next Breach reopens the circles');
  ok(s.flags.reach_opened, 'but the way into the Reach stays open');
}

done();
