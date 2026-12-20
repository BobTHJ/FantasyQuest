// Checks all content files for mistakes. Run with:  npm run validate
// (Also runs automatically before `npm run build`.)

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDatabase } from '../src/engine/content.js';
import { validate } from '../src/engine/validate.js';

const contentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');

async function listJson(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listJson(full)));
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}

const files = [];
const parseErrors = [];
for (const file of await listJson(contentDir)) {
  const rel = path.relative(contentDir, file).split(path.sep).join('/');
  try {
    files.push({ path: rel, data: JSON.parse(await readFile(file, 'utf8')) });
  } catch (err) {
    parseErrors.push(`${rel}: invalid JSON — ${err.message}`);
  }
}

const { db, errors: loadErrors } = buildDatabase(files);
const { errors, warnings, notes = [] } = validate(db);
const allErrors = [...parseErrors, ...loadErrors, ...errors];

// Images live in public/ (e.g. "image": "images/monsters/wolf.png" -> public/images/monsters/wolf.png)
const publicDir = path.resolve(contentDir, '..', 'public');
for (const [kind, entries] of Object.entries(db)) {
  if (kind === 'config') continue;
  for (const entry of Object.values(entries)) {
    if (entry.image && !existsSync(path.join(publicDir, entry.image))) {
      warnings.push(`${entry._file} (${entry.id}): image "${entry.image}" not found in public/ (the emoji/default icon will show instead)`);
    }
  }
}

const counts = Object.entries(db)
  .filter(([kind]) => kind !== 'config')
  .map(([kind, entries]) => `${Object.keys(entries).length} ${kind}`)
  .join(', ');
console.log(`Loaded ${files.length} files: ${counts}`);

for (const n of notes) console.log(`  ℹ  ${n}`);
for (const w of warnings) console.log(`  ⚠  ${w}`);
for (const e of allErrors) console.log(`  ✖  ${e}`);

if (allErrors.length) {
  console.log(`\n${allErrors.length} error(s), ${warnings.length} warning(s)`);
  process.exitCode = 1;
} else {
  console.log(`\nNo errors. ${warnings.length} warning(s).`);
}
