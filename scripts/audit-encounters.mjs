// Which battle encounters follow the threat guideline (README: "Writing content: combat encounters")?
//   node scripts/audit-encounters.mjs            summary by file
//   node scripts/audit-encounters.mjs --list     every encounter that doesn't, with its line-up
// A battle follows it when it rolls on mob tables / a table with 5+ different monsters. Fixed line-ups are fine for
// bosses, challenge battles, NPC duels and encounters marked "fixed": true (a scripted fight that needs its line-up).
// Also lists each mob table's level spread, elites and how many of its monsters have a drop of their own.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { encounterTable } from '../src/engine/mobTables.js';
import { monsterList } from '../src/engine/encounters.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (n.endsWith('.json')) files.push({ path: path.relative(root, f).split(path.sep).join('/'), data: JSON.parse(readFileSync(f, 'utf8')) }); } };
walk(root);
const { db } = buildDatabase(files);
const list = process.argv.includes('--list');

const isBoss = (id) => db.monsters[id]?.rank === 'boss';
const byFile = {};
let ok = 0, exempt = 0, todo = 0;
for (const enc of Object.values(db.encounters)) {
  if (enc.type !== 'battle') continue;
  const rows = encounterTable(db, enc);
  const kinds = new Set(rows.map((r) => r.id)).size;
  const fixedIds = monsterList(enc);
  const f = (byFile[enc._file] ??= { ok: 0, exempt: 0, small: [], fixed: [] });
  if (rows.length && kinds >= 5) { ok++; f.ok++; continue; }
  if (enc.challenge || enc.fixed || [enc.first, ...fixedIds].some(isBoss) || (!rows.length && !fixedIds.length)) { exempt++; f.exempt++; continue; }
  todo++;
  if (rows.length) f.small.push(`${enc.id} (${kinds})`);
  else f.fixed.push(`${enc.id}: ${fixedIds.join(', ')}`);
}
console.log(`Battles on threat tables of 5+: ${ok}; exempt (boss, challenge, duel, "fixed"): ${exempt}; still to convert: ${todo}\n`);
for (const [file, f] of Object.entries(byFile).sort()) {
  const n = f.small.length + f.fixed.length;
  if (!n) continue;
  console.log(`${file}: ${n} to convert (${f.fixed.length} fixed, ${f.small.length} small tables)`);
  if (list) for (const x of [...f.fixed, ...f.small]) console.log(`   ${x}`);
}
// A drop of its own: an extra-loot table no other monster rolls.
const tableUsers = {};
for (const m of Object.values(db.monsters)) for (const c of m.extraLoot ?? []) if (c.table) (tableUsers[c.table] ??= new Set()).add(m.id);
const ownDrop = (m) => (m.extraLoot ?? []).some((c) => c.table && tableUsers[c.table].size === 1);
console.log('\nMob tables:');
for (const t of Object.values(db.mobTables ?? {})) {
  const ms = [...new Set(t.entries.map((r) => r.id))].map((id) => db.monsters[id]).filter(Boolean);
  const lv = ms.map((m) => Math.floor(m.level ?? 0));
  const elites = ms.filter((m) => m.rank === 'elite').length;
  const loot = ms.filter(ownDrop).length;
  console.log(`  ${t.id.padEnd(24)} ${String(ms.length).padStart(2)} monsters, Lv ${Math.min(...lv)}–${Math.max(...lv)}, ${elites} elite, ${loot} with a drop of their own`);
}
