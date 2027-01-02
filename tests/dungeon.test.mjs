// The Endless Dungeon: floor themes, their encounters, the stairs' share, shared traps and boons, Krunk's gear, guardians.
import { db, ok, done, at2, mk } from './lib.mjs';
import { monsterLootCalls } from '../src/engine/loot.js';
import { rollLootCall } from '../src/engine/loot.js';
import { gearStats } from '../src/engine/gearLevel.js';

const floors = Object.values(db.locations).filter((l) => l.dungeon);
const SHARED = new Set(['dungeon_stairs_found', 'dungeon_chest', 'dungeon_spring', 'dungeon_trap', 'dungeon_mother_hubb', 'ed_mega_chest']);
const shared = (id) => SHARED.has(id) || id.startsWith('ed_trap_') || id.startsWith('ed_boon_');
ok(floors.length === 17, `17 floor themes (${floors.length})`);
for (const l of floors) {
  const on = l.encounters.filter((e) => !shared(e.id) && !e.id.endsWith('_guardian'));
  const c = on.filter((e) => e.weight >= 4).length, u = on.filter((e) => e.weight === 1).length, r = on.filter((e) => e.weight < 1).length;
  ok(c >= 9 && u >= 4 && r >= 1, `${l.name}: ${c} common, ${u} uncommon, ${r} rare on-theme encounters`);
  const tot = l.encounters.filter((e) => !e.id.endsWith('_guardian')).reduce((s, e) => s + e.weight, 0);
  const st = l.encounters.find((e) => e.id === 'dungeon_stairs_found')?.weight ?? 0;
  ok(st / tot > 0.17 && st / tot < 0.21, `${l.name}: the stairs turn up ${(100 * st / tot).toFixed(1)}% of the time (about as before)`);
  ok(l.encounters.some((e) => e.id.endsWith('_guardian')), `${l.name} has a guardian`);
  ok(l.extraLoot?.some((c) => c.table === 'krunks_dungeon_gear' && c.chance === 0.01), `${l.name}: 1% Krunk's gear per kill`);
}
// on-theme encounters appear on their own floor only
const where = {};
for (const l of floors) for (const e of l.encounters) (where[e.id] ??= new Set()).add(l.id);
ok(Object.entries(where).every(([id, s]) => shared(id) || s.size === 1), 'on-theme encounters appear on one floor theme only');
ok([...Object.keys(where)].filter((id) => id.startsWith('ed_trap_')).length === 12, '12 new traps, on every floor');
ok([...Object.keys(where)].filter((id) => id.startsWith('ed_boon_')).length === 5, '5 helpful encounters, on every floor');
// Krunk's gear
const krunks = Object.values(db.items).filter((i) => i.type === 'gear' && i.name?.startsWith("Krunk's"));
ok(krunks.length === 100 && krunks.every((i) => i.rarity !== 'common'), `100 pieces of Krunk's gear, uncommon and up (${krunks.length})`);
const st = mk(20).state; st.location = 'dungeon_crypt';
for (const floor of [1, 20]) {
  st.dungeon = { floor, stairs: false };
  const call = monsterLootCalls(db, db.monsters.rattling_skeleton, db.locations.dungeon_crypt, st).find((c) => c.table === 'krunks_dungeon_gear');
  let max = 0;
  for (let i = 0; i < 20000; i++) for (const r of rollLootCall(db, { table: 'krunks_dungeon_gear' }, Math.random, 0, st)) max = Math.max(max, gearStats(db, db.items[r.item]).level);
  ok(call && max <= Math.ceil(floor / 8), `floor ${floor}: Krunk's gear up to level ${max} (cap ${Math.ceil(floor / 8)})`);
}
// guardians and their epic drops
for (const l of floors) {
  const g = db.encounters[l.encounters.find((e) => e.id.endsWith('_guardian')).id];
  const m = db.monsters[g.first];
  const epic = m?.extraLoot?.find((x) => x.chance === 0.05)?.entries?.[0]?.item;
  ok(m && db.items[epic]?.rarity === 'epic', `${l.name}'s guardian (${m?.name}) has a 5% epic of its own (${db.items[epic]?.name})`);
  ok(g.onVictory.some((x) => x.record === `dungeon_boss_${l.id}`), `${l.name}'s guardian counts for the achievement`);
}
ok(db.achievements.ed_every_floor?.goals.length === 17 && db.achievements.ed_every_guardian?.goals.length === 17, 'achievements for every floor theme and every guardian');
// checks get harder with depth; descending records the theme
{
  const g = at2('dungeon_library'); g.state.dungeon = { floor: 11, stairs: false };
  g.startEncounter('ed_trap_pit');
  ok(g.state.scene?.challenge?.mods?.rest === 10, 'floor 11: every Story Challenge check is 10 harder');
  g.state.scene = null; g.state.dungeon = { floor: 3, stairs: true };
  const D = await import('../src/engine/dungeon.js');
  g.withSave((ctx) => D.descend(ctx));
  ok(g.state.records?.dungeon_floor_dungeon_library === 1, 'taking the stairs down records the floor theme');
}
done();
