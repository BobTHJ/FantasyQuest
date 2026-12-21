#!/usr/bin/env node
// Checks every monster against the stat curve for its level, rank and role (see README "Writing content: monsters").
//   node scripts/balance-monsters.mjs            list monsters far off the curve (under ×0.5 or over ×2 of their target)
//   node scripts/balance-monsters.mjs --soft     also list the ones outside ±25% (often on purpose: a glass cannon, a sponge)
//   node scripts/balance-monsters.mjs --all      list every monster
//   node scripts/balance-monsters.mjs --fix      pull the far-off ones to ×0.6 / ×1.6 of their target: HP through CON,
//                                                damage through the basic attack's damage range. Writes the files.
//   node scripts/balance-monsters.mjs --summary  median and spread of the ratios by rank and role
//   node scripts/balance-monsters.mjs --fit <file or ids>   set new monsters exactly on the curve (bosses too), e.g.
//                                                --fit monsters/hellscar.json, or --fit imp_ember imp_ash. A monster's
//                                                own "curve": { "hp": 1.2, "damage": 0.9 } shifts its target.
// Pets, and monsters without a role, are skipped. --fix leaves bosses alone: tune them with the fight simulation.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { creatureSheet, derive } from '../src/engine/combat/rules.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (n.endsWith('.json')) files.push({ path: path.relative(root, f).split(path.sep).join('/'), data: JSON.parse(readFileSync(f, 'utf8')) }); } };
walk(root);
const { db } = buildDatabase(files);
const args = process.argv.slice(2);

// The curve: normal-rank HP and basic-attack damage per hit at a level; rank and role multipliers.
export const curveHp = (L) => 14 + 2.2 * L;
export const curveDmg = (L) => 1.3 + 0.7 * L;
const RANK = { normal: [1, 1], elite: [2.6, 1.4], boss: [9, 2] };
const ROLE = { brute: [1.3, 0.9], tank: [1.5, 0.7], skirmisher: [0.9, 1.1], assassin: [0.75, 1.3], archer: [0.8, 1.1], caster: [0.7, 0.7], healer: [0.8, 0.6], support: [1, 0.8], swarm: [0.6, 0.7] };
const SOFT = 0.25, HARD_LO = 0.5, HARD_HI = 2, EDGE_LO = 0.6, EDGE_HI = 1.6;

const rows = [];
for (const m of Object.values(db.monsters)) {
  if (!m.role || /^pet_/.test(m.id)) continue;
  const sheet = creatureSheet(m); const d = derive(sheet);
  const [rh, rd] = RANK[m.rank ?? 'normal'] ?? RANK.normal; const [oh, od] = ROLE[m.role] ?? [1, 1];
  const L = Number(m.level ?? 0);
  const hp = d.maxHp, hpT = curveHp(L) * rh * oh * (m.curve?.hp ?? 1);
  const dmg = ((m.attack?.damage?.[0] ?? 0) + (m.attack?.damage?.[1] ?? 0)) / 2 * d.damageMultiplier, dmgT = curveDmg(L) * rd * od * (m.curve?.damage ?? 1);
  rows.push({ m, L, baseCon: sheet.attributes.constitution - (sheet.levelGains?.constitution ?? 0), hp, hpT, dmg, dmgT, rh: hp / hpT, rd: dmg / dmgT, mult: sheet.hpMultiplier ?? 1, dm: d.damageMultiplier });
}
const soft = (r) => Math.abs(r - 1) > SOFT;
const off = (r) => r < HARD_LO || r > HARD_HI;
if (args.includes('--summary')) {
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
  const groups = {};
  for (const r of rows) for (const k of [r.m.rank ?? 'normal', r.m.role]) (groups[k] ??= []).push(r);
  for (const [k, g] of Object.entries(groups)) console.log(`${k.padEnd(11)} ${String(g.length).padStart(4)}  HP ×${med(g.map((r) => r.rh)).toFixed(2)}  dmg ×${med(g.map((r) => r.rd)).toFixed(2)}  far off: ${g.filter((r) => off(r.rh) || off(r.rd)).length}`);
  process.exit(0);
}
if (args.includes('--fit')) {
  const what = args.slice(args.indexOf('--fit') + 1).filter((a) => !a.startsWith('--'));
  const pick = rows.filter((r) => what.some((w) => (w.endsWith('.json') ? r.m._file === w : r.m.id === w)));
  const byFile = new Map();
  for (const r of pick) {
    const f = r.m._file; if (!byFile.has(f)) byFile.set(f, JSON.parse(readFileSync(path.join(root, f), 'utf8')));
    const e = [byFile.get(f)].flat().find((x) => x.id === r.m.id);
    const delta = Math.round(r.hpT / r.mult - r.hp / r.mult);
    e.attributes = { ...(e.attributes ?? {}), constitution: Math.max(4, Math.round(r.baseCon + delta)) };
    if (e.attack?.damage) { const mid = r.dmgT / r.dm, spread = Math.max(1, Math.round(mid * 0.3)); e.attack = { ...e.attack, damage: [Math.max(1, Math.round(mid - spread)), Math.max(2, Math.round(mid + spread))] }; }
  }
  for (const [f, data] of byFile) writeFileSync(path.join(root, f), JSON.stringify(data, null, 2) + '\n');
  console.log(`Fitted ${pick.length} monsters to the curve.`);
  process.exit(0);
}
const show = args.includes('--all') ? rows : rows.filter((r) => off(r.rh) || off(r.rd) || (args.includes('--soft') && (soft(r.rh) || soft(r.rd))));
if (!args.includes('--fix')) {
  for (const r of show.sort((a, b) => a.L - b.L)) console.log(`${r.m.id.padEnd(30)} L${String(r.L).padEnd(3)} ${(r.m.rank ?? 'normal').padEnd(6)} ${r.m.role.padEnd(10)} HP ${String(r.hp).padStart(4)} / ${r.hpT.toFixed(0).padStart(4)} (×${r.rh.toFixed(2)})   dmg ${r.dmg.toFixed(1).padStart(5)} / ${r.dmgT.toFixed(1).padStart(5)} (×${r.rd.toFixed(2)})`);
  console.log(`\n${show.length} of ${rows.length} monsters listed.`);
  process.exit(0);
}

// --fix: edit the monster files.
const byFile = new Map();
let nh = 0, nd = 0;
for (const r of rows) {
  if ((!off(r.rh) && !off(r.rd)) || r.m.rank === 'boss') continue;
  const f = r.m._file; if (!byFile.has(f)) byFile.set(f, JSON.parse(readFileSync(path.join(root, f), 'utf8')));
  const data = byFile.get(f); const e = (Array.isArray(data) ? data : [data]).find((x) => x.id === r.m.id);
  if (off(r.rh)) {
    const want = r.hpT * (r.rh > 1 ? EDGE_HI : EDGE_LO);
    const delta = Math.round(want / r.mult - r.hp / r.mult); // HP = CON × multiplier
    e.attributes = { ...(e.attributes ?? {}) }; e.attributes.constitution = Math.max(4, Math.round(r.baseCon + delta)); nh++;
  }
  if (off(r.rd) && e.attack?.damage) {
    const want = r.dmgT * (r.rd > 1 ? EDGE_HI : EDGE_LO);
    const mid = want / r.dm, spread = Math.max(1, Math.round(mid * 0.35));
    e.attack = { ...e.attack, damage: [Math.max(1, Math.round(mid - spread)), Math.max(2, Math.round(mid + spread))] }; nd++;
  }
}
for (const [f, data] of byFile) writeFileSync(path.join(root, f), JSON.stringify(data, null, 2) + '\n');
console.log(`Fixed ${nh} HP and ${nd} damage values in ${byFile.size} files.`);
