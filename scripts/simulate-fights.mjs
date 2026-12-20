#!/usr/bin/env node
// Fight simulation for monster balance (see README "Writing content: monsters").
// A reference party (level L, average humans with L class levels: a warrior, a cleric and a mage, each with a plain
// weapon that grows with level and armour giving the HP a set of level-L gear gives; no potions, pets or companions)
// fights each family's monsters on auto-battle, many times over:
//   solo  medium: 1 normal          hard: 2 normals or 1 elite
//   party medium: 3 normals         hard: 1 elite + 2 normals        boss: each boss vs the party, at the boss's level
// Prints win rates by family and flags those far from the targets (medium 95% party / 85% solo, hard 80% / 60%,
// boss 60–70% for a first try). Solo fights use the warrior. Read the rates side by side too: a family far below
// the others is too strong, far above is too weak.
//   node scripts/simulate-fights.mjs [runs=12] [family…]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { createGame } from '../src/engine/game.js';
import { recruitStranger } from '../src/engine/party.js';
import { trainClass } from '../src/engine/classes.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (n.endsWith('.json')) files.push({ path: path.relative(root, f).split(path.sep).join('/'), data: JSON.parse(readFileSync(f, 'utf8')) }); } };
walk(root);
const { db } = buildDatabase(files);
db.achievements = {}; db.quests = {}; // no side effects from wins
const args = process.argv.slice(2);
const RUNS = Number(args.find((a) => /^\d+$/.test(a)) ?? 12);
const only = new Set(args.filter((a) => !/^\d+$/.test(a)));
const POWER = Number(process.env.SIM_POWER ?? 1.25); // scales the reference gear, to calibrate against how strong players really are

/** The reference weapon at a level (average 3 + 0.75·L before Strength). */
const weapon = (L) => {
  const id = `__ref_blade_${L}`;
  db.items[id] ??= { id, name: 'Reference Blade', type: 'gear', slot: 'main_hand', material: 'metal', value: 0,
    attack: { name: 'Slash', damage: [Math.round((2 + 0.6 * L) * POWER), Math.round((4 + 0.9 * L) * POWER)], damageType: 'slashing' } };
  return id;
};
/** The reference armour at a level: the HP and Constitution a set of level-L gear gives, and a little physical resistance. */
const armour = (L) => {
  const id = `__ref_mail_${L}`;
  db.items[id] ??= { id, name: 'Reference Mail', type: 'gear', slot: 'chest', material: 'metal', value: 0,
    bonuses: { hp: Math.round((3 + 1.5 * L) * POWER), attributes: { constitution: Math.round(L / 4) }, damageTypes: { physical: { resistance: 0.1 } } } };
  return id;
};
const ROLES = [['warrior', 'scout'], ['cleric', 'warrior'], ['mage', 'cleric']];
function shape(g, pc, L, role) {
  const a = pc.stats.attributes;
  for (const k of Object.keys(a)) a[k] = 20;
  pc.stats.level = L; pc.classes = {}; pc.levelPoints = L;
  for (let i = 0; i < L; i++) { // a level in the role's class (the next one once it is maxed): its attribute points and abilities
    const id = ROLES[role].find((c) => !db.classes[c].maxLevel || (pc.classes[c]?.level ?? 0) < db.classes[c].maxLevel);
    const r = trainClass(db, pc, id); if (r.error) pc.levelPoints -= 1;
  }
  const w = weapon(L); g.state.inventory[w] = (g.state.inventory[w] ?? 0) + 1;
  const err = g.equipItem(w, 'main_hand', pc); if (err) throw new Error(err);
  const m = armour(L); g.state.inventory[m] = (g.state.inventory[m] ?? 0) + 1; const e2 = g.equipItem(m, 'chest', pc); if (e2) throw new Error(e2);
}
function party(L, size) {
  const g = createGame(db, { log: [] });
  g.newGame({ name: 'Ref', gender: 'male', race: 'human' }); g.repairState();
  shape(g, g.state.player, L, 0);
  for (let i = 1; i < size; i++) {
    g.state.stranger = { name: `Ref${i}`, race: 'human', gender: i % 2 ? 'female' : 'male' };
    recruitStranger({ db, state: g.state, log: () => {} }, { level: 0 });
    const pc = Object.values(g.state.companions).find((c) => c.name === `Ref${i}`);
    shape(g, pc, L, i);
  }
  g.heal();
  return g;
}
/** One battle: true if the party won. */
export function fight(L, size, monsters) {
  const g = party(L, size);
  db.encounters.__sim = { id: '__sim', type: 'battle', text: 'sim', monsters };
  g.startEncounter('__sim');
  if (!g.state.battle) return null;
  const mark = g.state.log.length;
  if (process.env.SIM_DEBUG && size > 1) console.error(JSON.stringify(g.state.battle.combatants.map((c) => [c.name, c.hp, c.side])));
  g.autoBattle();
  for (let k = 0; k < 600 && g.state.battle; k++) { const o = g.battleOptions(); if (!o.length) break; const x = o.find((y) => y.action === 'attack') ?? o.find((y) => y.action === 'advance') ?? o.find((y) => y.action !== 'flee') ?? o[0]; g.act(x.action, x.target); }
  if (process.env.SIM_DEBUG && (size > 1) === (process.env.SIM_DEBUG !== "solo") && monsters.length + (monsters[0].count ?? 1) > 2) { console.error(g.state.log.slice(mark).map((e) => `${e.kind ?? ''} ${e.text}`).join('\n')); process.exit(0); }
  return g.state.log.slice(mark).some((e) => e.kind === 'victory' || /^🏆|\bVictory\b/i.test(e.text ?? ''));
}

/** A family's win rates: { soloMed, soloHard, partyMed, partyHard, boss: [[id, rate]] } (null when it has no such fight). */
export function familyRates(fid, runs = RUNS, { bosses = true } = {}) {
  const ms = Object.values(db.monsters).filter((m) => m.family === fid).sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  const normals = ms.filter((m) => (m.rank ?? 'normal') === 'normal'), elites = ms.filter((m) => m.rank === 'elite'), bossList = ms.filter((m) => m.rank === 'boss');
  const rate = (L, size, monsters) => { let w = 0, n = 0; for (let i = 0; i < runs; i++) { const r = fight(L, size, monsters); if (r == null) continue; n++; if (r) w++; } return n ? w / n : null; };
  const pick = (a, i) => a[i % a.length];
  const r = { soloMed: [], soloHard: [], partyMed: [], partyHard: [], boss: [] };
  normals.slice(0, 4).forEach((m, i) => {
    const L = Math.max(1, m.level ?? 1);
    r.soloMed.push(rate(L, 1, [{ id: m.id, count: 1, level: m.level }]));
    r.soloHard.push(rate(L, 1, [{ id: m.id, count: 2, level: m.level }]));
    r.partyMed.push(rate(L, 3, [{ id: m.id, count: 1, level: m.level }, { id: pick(normals, i + 1).id, count: 2, level: m.level }]));
    if (elites.length) r.partyHard.push(rate(L, 3, [{ id: pick(elites, i).id, count: 1, level: m.level }, { id: m.id, count: 2, level: m.level }]));
  });
  elites.slice(0, 3).forEach((e) => { const L = Math.max(1, e.level ?? 1); r.soloHard.push(rate(L, 1, [{ id: e.id, count: 1, level: e.level }])); });
  if (bosses) for (const b of bossList) r.boss.push([b.id, rate(Math.max(1, b.level ?? 1), 3, [{ id: b.id, count: 1, level: b.level }])]);
  const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  return { family: fid, soloMed: avg(r.soloMed), soloHard: avg(r.soloHard), partyMed: avg(r.partyMed), partyHard: avg(r.partyHard), boss: r.boss };
}
export { db };
const TARGETS = { soloMed: 0.85, soloHard: 0.6, partyMed: 0.95, partyHard: 0.8 };
const pct = (x) => (x == null ? '  - ' : `${String(Math.round(x * 100)).padStart(3)}%`);
const rows = [];
const realConsole = console.log; console.warn = () => {};
const main = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
for (const f of main ? Object.values(db.monsterFamilies) : []) {
  if (only.size && !only.has(f.id)) continue;
  const row = familyRates(f.id);
  if (row.soloMed == null && row.soloHard == null && !row.boss.length) continue;
  rows.push(row);
  const flags = Object.entries(TARGETS).filter(([k, t]) => row[k] != null && (row[k] < t - 0.25 || (row[k] >= 0.999 && k.endsWith('Hard')))).map(([k]) => k);
  realConsole(`${f.id.padEnd(22)} solo ${pct(row.soloMed)} ${pct(row.soloHard)}   party ${pct(row.partyMed)} ${pct(row.partyHard)}   ${row.boss.map(([id, x]) => `${id} ${pct(x)}`).join(', ')}${flags.length ? '   ⚠ ' + flags.join(' ') : ''}`);
}
if (main) {
const med = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
realConsole(`\nmedian  solo medium ${pct(med('soloMed'))} hard ${pct(med('soloHard'))}   party medium ${pct(med('partyMed'))} hard ${pct(med('partyHard'))}`);
const bosses = rows.flatMap((r) => r.boss).filter(([, x]) => x != null);
realConsole(`bosses: ${bosses.length}, under 40%: ${bosses.filter(([, x]) => x < 0.4).map(([id, x]) => `${id} ${pct(x)}`).join(', ') || 'none'}; over 90%: ${bosses.filter(([, x]) => x > 0.9).length}`);
}
