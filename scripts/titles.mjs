// Writes server/titles.json: every title in the game (titles.js), so the auction house server only shows real ones.
// Runs with `npm run validate` (and so with every build). tests/content.test.mjs checks it is up to date.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { allTitles } = await import(path.join(ROOT, 'src/engine/titles.js'));
async function listJson(dir) { const out = []; for (const e of await readdir(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) out.push(...await listJson(f)); else if (f.endsWith('.json')) out.push(f); } return out; }
const content = path.join(ROOT, 'content');
const files = []; for (const f of await listJson(content)) files.push({ path: path.relative(content, f).split(path.sep).join('/'), data: JSON.parse(await readFile(f, 'utf8')) });
const { db } = buildDatabase(files);
const list = [...new Set(allTitles(db).map((t) => t.title))].sort();
const file = path.join(ROOT, 'server/titles.json');
const text = JSON.stringify(list, null, 1) + '\n';
let old = ''; try { old = await readFile(file, 'utf8'); } catch {}
if (old !== text) await writeFile(file, text);
console.log(`Titles: ${list.length} (server/titles.json${old === text ? '' : ' updated'})`);
