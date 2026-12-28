// Runs every tests/*.test.mjs (two at a time) and prints a summary. `npm test`; `npm test -- greenwood` runs the
// files whose names contain "greenwood"; `npm test -- --update` re-records the baselines (tests/baseline/).
import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2); const flags = args.filter((a) => a.startsWith('--')); const names = args.filter((a) => !a.startsWith('--'));
const files = (await readdir(dir)).filter((f) => f.endsWith('.test.mjs') && (!names.length || names.some((n) => f.includes(n)))).sort();
const t0 = Date.now(); const results = [];
const runOne = (f) => new Promise((res) => {
  const t = Date.now(); let out = '';
  const p = spawn(process.execPath, [path.join(dir, f), ...flags], { cwd: path.join(dir, '..') });
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => { results.push({ f, code, out, s: ((Date.now() - t) / 1000).toFixed(1) }); console.log(`${code ? '✗' : '✓'} ${f} (${((Date.now() - t) / 1000).toFixed(1)}s) ${out.trim().split('\n').pop()}`); res(); });
});
const queue = [...files]; await Promise.all([0, 1].map(async () => { while (queue.length) await runOne(queue.shift()); }));
const failed = results.filter((r) => r.code);
for (const r of failed) console.log(`\n── ${r.f} ──\n${r.out.trim()}`);
console.log(`\n${files.length - failed.length} of ${files.length} test files passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(failed.length ? 1 : 0);
