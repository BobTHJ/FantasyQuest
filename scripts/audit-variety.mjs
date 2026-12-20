// How varied is each explorable area? (README "Writing content: places")
//   node scripts/audit-variety.mjs          areas below the guideline, thinnest first
//   node scripts/audit-variety.mjs --all    every area
//   node scripts/audit-variety.mjs --types  every area's always-on encounters by kind (fight, challenge, gathering…)
// Always-on: encounters with no conditions (on the encounter or its row) that can happen again and again; aim for 15+.
// With conditional ones (zone states, events, quests, flags…) aim for 30+. Discoveries (paths) and dungeon floors don't count.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { encounterKind, encounterVariety, VARIETY_MIN, VARIETY_TARGET } from '../src/engine/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (n.endsWith('.json')) files.push({ path: path.relative(root, f).split(path.sep).join('/'), data: JSON.parse(readFileSync(f, 'utf8')) }); } };
walk(root);
const { db } = buildDatabase(files);
const all = process.argv.includes('--all');
if (process.argv.includes('--types')) {
  const KINDS = [['challenge', 'Chal'], ['fight', 'Fight'], ['gathering', 'Gath'], ['interaction', 'Quick'], ['npc', 'NPC'], ['recruit', 'Recr']];
  const civil = (l) => /isaborne|village|derricks|halwards|greyhelm|alithar/.test(l.id) || ['isaborne'].includes(l.zone);
  console.log(`${'Area (zone)'.padEnd(42)}${KINDS.map(([, h]) => h.padStart(6)).join('')}  Total  Disc  (always-on, first step only; Disc = discoveries, fixed rate)`);
  const zones = {};
  for (const l of Object.values(db.locations).filter((x) => x.explorable !== false && !x.dungeon)) (zones[l.zone] ??= []).push(l);
  const sum = Object.fromEntries(KINDS.map(([k]) => [k, 0]));
  for (const [zone, locs] of Object.entries(zones).sort()) {
    console.log(`\n${db.zones?.[zone]?.name ?? zone}`);
    for (const l of locs) {
      const n = Object.fromEntries(KINDS.map(([k]) => [k, 0])); let disc = 0;
      for (const r of l.encounters ?? []) {
        const e = db.encounters[r.id]; if (!e) continue;
        const kind = encounterKind(db, e);
        if (kind === 'discovery') { disc++; continue; }
        if (r.conditions?.length || e.conditions?.length || e.once) continue;
        n[kind]++; sum[kind]++;
      }
      const total = Object.values(n).reduce((a, b) => a + b, 0);
      console.log(`  ${`${l.name} (${l.id})`.padEnd(40)}${KINDS.map(([k]) => String(n[k] || '·').padStart(6)).join('')}  ${String(total).padStart(5)}  ${String(disc).padStart(4)}`);
    }
  }
  console.log(`\nAll areas: ${KINDS.map(([k, h]) => `${h} ${sum[k]}`).join(', ')}`);
  process.exit(0);
}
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
