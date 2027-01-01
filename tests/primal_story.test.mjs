// The Primal Reach's stories: the three court chains, the Seven Thrones, the Heart-Well, the endings and the cycle.
import { db, ok, done, at2, ctxOf, driveQuest, settle } from './lib.mjs';
const EV = await import('../src/engine/events.js');
const ZS = await import('../src/engine/zoneStates.js');
const Q = await import('../src/engine/quests.js');

const ids = Object.keys(db.quests).filter((q) => q.startsWith('pr_'));
ok(ids.length >= 30, `${ids.length} Primal Reach quests`);
for (const id of ids) { const r = driveQuest(id); ok(r == null, `${id} can be finished${r ? `: ${r}` : ''}`); }

// Each court chain opens with the faction's Isaborne contact, once the Reach is open
for (const [npc, q, fac] of [['magister_selwyn', 'pr_lh_through_the_tear', 'azure_conclave'], ['prelate_maudra', 'pr_ob_banner_crosses', 'radiant_order'], ['orrin_vale', 'pr_ge_tent_of_velvet', 'gilded_chamber']]) {
  ok(db.npcs[npc].offersQuests.includes(q), `${npc} offers ${q}`);
  const g = at2('isaborne_palace_district'); const s = g.state;
  ok(!Q.isAvailable(db, s, q), `${q} waits for the Reach`);
  s.flags.reach_opened = true; (s.reputation ??= {})[fac] = 1500;
  ok(Q.isAvailable(db, s, q), `${q} opens once the Breach is closed (Friendly with the faction)`);
}
// The ways into the Confluence: one per chain's last quest, the rest from the Thrones
const ways = new Set();
for (const q of ids) for (const e of [...(db.quests[q].onAccept ?? []), ...(db.quests[q].rewards ?? [])]) if (e.type === 'setFlag' && e.flag.startsWith('pr_way_')) ways.add(e.flag);
ok(['fire', 'frost', 'shock', 'wind', 'earth', 'light', 'dark'].every((e) => ways.has(`pr_way_${e}`)), 'every realm has a way into the Confluence');

// An ending, and the next Breach
{
  const g = at2('pr_heart_well'); const ctx = ctxOf(g); const s = g.state;
  s.visits = { ...(s.visits ?? {}), pr_heart_well: 1, pr_breachhead: 1 };
  s.flags.pr_chain_order = true; s.flags.pr_unbound_beaten_cycle = true;
  for (const e of ['fire', 'frost', 'shock', 'wind', 'earth', 'light', 'dark']) s.flags[`pr_way_${e}`] = true;
  s.quests.pr_hw_the_unbound = { status: 'done', times: 1 }; s.quests.pr_st_waystone_warning = { status: 'done', times: 1 }; s.quests.pr_st_fire = { status: 'done', times: 1 };
  g.interact('pr_heart_well_rim');
  const ch = g.state.scene.choices;
  ok(!ch.some((c) => c.label.startsWith('Face the Unbound') && !c.disabled), 'the Unbound can\'t be fought twice in a cycle');
  ok(!ch.some((c) => c.label.includes('Ley Harvest') && !c.disabled), 'no Conclave ending without its chain');
  const k = ch.findIndex((c) => c.label.includes('Radiant Dawn'));
  ok(k >= 0 && !ch[k].disabled, 'the Order ending is offered');
  g.choose(k);
  ok(ZS.zoneStateOf(db, s, 'primal_reach') === 'radiant_dawn', 'the Reach becomes the Radiant Dawn');
  ok((s.records?.reach_cycles ?? 0) === 1, 'a cycle is counted');
  // The next Breach stirs the Unbound
  s.records.isaborne_cycles = 1;
  const trig = db.events.the_breach.triggers[0];
  const w = EV.scheduleWindow(trig, 'the_breach', Date.now() + 400 * 24 * 3600e3);
  EV.startEvent(ctx, 'the_breach', { start: w.start, end: w.end });
  ok(ZS.zoneStateOf(db, s, 'primal_reach') === 'unbound_stirs', 'a new Breach: the Unbound Stirs');
  ok(!s.flags.pr_unbound_beaten_cycle && !s.flags.pr_way_fire && !s.quests.pr_st_fire && !s.quests.pr_hw_the_unbound, 'the Thrones and the Heart-Well start over');
  ok(s.flags.pr_way_light, 'but the Order\'s own way stays open');
  ok(Q.isAvailable(db, s, 'pr_st_fire'), 'the Throne of Ash can be faced again');
}
done();
