// How varied is each explorable area? (README "Writing content: places")
//   node scripts/audit-variety.mjs          areas below the guideline, thinnest first
//   node scripts/audit-variety.mjs --all    every area
// Always-on: encounters with no conditions (on the encounter or its row) that can happen again and again; aim for 15+.
// With conditional ones (zone states, events, quests, flags…) aim for 30+. Discoveries (paths) and dungeon floors don't count.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { encounterVariety, VARIETY_MIN, VARIETY_TARGET } from '../src/engine/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (n.endsWith('.json')) files.push({ path: path.relative(root, f).split(path.sep).join('/'), data: JSON.parse(readFileSync(f, 'utf8')) }); } };
walk(root);
const { db } = buildDatabase(files);
const all = process.argv.includes('--all');
const rows = Object.values(db.locations).filter((l) => l.explorable !== false && !l.dungeon)
  .map((l) => ({ l, ...encounterVariety(db, l) })).sort((a, b) => a.always - b.always || a.total - b.total);
const byZone = {};
let short = 0;
console.log(`Area (zone)${' '.repeat(30)}always-on  all  (guide: ${VARIETY_MIN}+ always-on, ${VARIETY_TARGET}+ in all)`);
for (const r of rows) {
  const need = Math.max(0, VARIETY_MIN - r.always);
  short += need; byZone[r.l.zone] = (byZone[r.l.zone] ?? 0) + need;
  if (!all && need === 0 && r.total >= VARIETY_TARGET) continue;
  const flag = need ? '⚠' : r.total < VARIETY_TARGET ? '·' : '✓';
  console.log(`${flag} ${`${r.l.id} (${r.l.zone})`.padEnd(40)} ${String(r.always).padStart(6)}  ${String(r.total).padStart(5)}`);
}
console.log(`\n${rows.filter((r) => r.always < VARIETY_MIN).length} of ${rows.length} areas below ${VARIETY_MIN} always-on; ${short} encounters short in all.`);
console.log('Short by zone:', Object.entries(byZone).filter(([, n]) => n).map(([z, n]) => `${z} ${n}`).join(', '));
