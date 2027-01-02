// The Primal Reach: places, encounters, the way in, the Tides.
import { db, ok, done, at2, ctxOf, mk } from './lib.mjs';
const T = await import('../src/engine/travel.js');
const EV = await import('../src/engine/events.js');
const { GAME_DAY_MS, CALENDAR_EPOCH } = await import('../src/engine/calendar.js');

const locs = Object.values(db.locations).filter((l) => l.zone === 'primal_reach');
const explorable = locs.filter((l) => l.explorable !== false);
ok(explorable.length >= 8, `${explorable.length} explorable areas`);
ok(locs.some((l) => l.sanctuary), 'a sanctuary (the Riftside Camp)');
for (const l of explorable) {
  ok(!(l.npcs?.length) && !(l.objects?.length), `${l.id}: no NPCs or objects on an explorable location`);
  const rows = (l.encounters ?? []).filter((r) => !r.conditions?.length && db.encounters[r.id]?.type !== 'path');
  const c = rows.filter((r) => r.weight >= 12).length, u = rows.filter((r) => r.weight >= 3 && r.weight < 12).length, r = rows.filter((x) => x.weight < 3).length;
  ok(c >= 15 && u >= 10 && r >= 5, `${l.id}: ${c} common, ${u} uncommon, ${r} rare always-on encounters`);
  for (const row of l.encounters) ok(db.encounters[row.id], `${l.id}: encounter ${row.id} exists`);
  for (const cn of T.connectionsOf(l)) {
    const to = db.locations[cn.id];
    if (to?.explorable === false || cn.alwaysAvailable) continue;
    ok(T.discoveryEncounters(db, l.id, cn.id).length > 0, `${l.id} → ${cn.id} is found by exploring`);
  }
}
for (const l of locs.filter((x) => x.explorable === false)) ok(l.npcs?.length || l.objects?.length, `${l.id} has something in it`);

// The way in: only once the Breach has been stabilized.
{
  const g = at2('isaborne_the_breach'); const s = g.state;
  const c = T.connectionsOf(db.locations.isaborne_the_breach).find((x) => x.id === 'pr_breachhead');
  ok(c && !T.connectionOpen(db, s, 'isaborne_the_breach', c), 'the Rift is no doorway until the Breach is closed');
  s.flags.reach_opened = true;
  ok(T.connectionOpen(db, s, 'isaborne_the_breach', c), 'once it is, the way into the Reach is open');
  const back = T.connectionsOf(db.locations.pr_breachhead).find((x) => x.id === 'isaborne_the_breach');
  ok(back?.alwaysAvailable, 'and the way home is always open');
}

// The Kindred
ok(db.factions.kindred_confluence?.startingReputation === -1000, 'the Kindred start Disliked');
ok(db.npcs.pr_orrun_emberhand.shop.items.every((i) => i.conditions?.[0]?.min >= 1000), 'Orrun sells only to friends of the Kindred');

// The Tides: seven in turn, five days each, the same for everyone
{
  const tides = Object.values(db.events).filter((e) => e.id.startsWith('pr_tide_'));
  ok(tides.length === 7, 'seven Tides');
  for (let d = 0; d < 70; d += 1) {
    const t = CALENDAR_EPOCH + (d + 0.5) * GAME_DAY_MS;
    const on = tides.filter((e) => EV.scheduleWindow(e.triggers[0], e.id, t).running);
    if (!ok(on.length === 1, `day ${d}: exactly one Tide is in (${on.map((e) => e.id).join(', ')})`)) break;
  }
  const g = at2('pr_emberdeep'); const ctx = ctxOf(g);
  const fireDay = CALENDAR_EPOCH + 35 * GAME_DAY_MS + GAME_DAY_MS; // second cycle, fire is first
  EV.tickEvents(ctx, fireDay);
  ok(EV.eventRunning(db, g.state, 'pr_tide_fire', fireDay), 'the Fire Tide comes round again after 35 days');
}
// ---- Notice boards: the Reach's events only once the way in is open; the tides as one line (now + next) ----
{
  const { eventNotices } = await import('../src/engine/events.js');
  const st = mk(30).state; const zones = ['isaborne', 'primal_reach'];
  const reach = (l) => /The Primal Reach/.test(l);
  for (let d = 0; d < 60; d += 7) ok(!eventNotices(db, st, zones, { now: Date.UTC(2027, 0, 2) + d * 864e5 }).some(reach), `day ${d}: no Reach events posted before the way in is open`);
  st.flags = { ...(st.flags ?? {}), reach_opened: true };
  for (let d = 0; d < 60; d += 7) {
    const tides = eventNotices(db, st, zones, { now: Date.UTC(2027, 0, 2) + d * 864e5 }).filter((l) => /Tide \(The Primal Reach/.test(l));
    ok(tides.length <= 1, `day ${d}: the tides post as one line (${tides.length})`);
  }
}

done();
