// Icon helper for the icon-drawing agent (see docs/icon-style.md).
//
//   node scripts/icons.mjs queue [--next 40] [--json]
//       Entries that still have no "image", most-seen first.
//   node scripts/icons.mjs queue --random 40 [--json]
//       40 entries picked at random from all those still without an "image" (the nightly batch).
//   node scripts/icons.mjs apply
//       For every public/images/<kind>/<id>.svg whose entry has no "image" yet, sets
//       "image": "images/<kind>/<id>.svg" on that entry (right after its "icon").
//   node scripts/icons.mjs stats
//       How many entries of each kind have an image.
//
// "Most seen" is an estimate: how often an entry is on screen (cards every battle, the location
// in the header, …) times how many places in the content use it, earlier zones first.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CONTENT = path.join(ROOT, 'content');
const PUBLIC = path.join(ROOT, 'public');

// How much of the time each kind is on screen. Kinds missing here never get their own icon
// (loot tables, tags and the like are never shown with one).
const KIND_WEIGHT = {
  actions: 6, portraits: 6, locations: 5, monsters: 4, npcs: 4, items: 3, buffs: 3, races: 3, classes: 3,
  companions: 3, pets: 2, skills: 2, stances: 2, objects: 2, zones: 2, factions: 1.5, quests: 1,
  achievements: 1, talents: 1, gearModifiers: 1, events: 1, encounters: 0.5,
};
// Earlier zones are seen by every player; later ones only by some.
const ZONE_TIER = { greenwood: 1, isaborne: 2, endless_dungeon: 3, kedric_valley: 3, saltreach: 4 };

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.json')) out.push(p);
  }
  return out;
}

function load() {
  const files = walk(CONTENT).map((file) => {
    const text = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(text);
    const kind = path.relative(CONTENT, file).split(path.sep)[0];
    return { file, text, data, kind, list: Array.isArray(data) ? data : [data] };
  });
  return files;
}

// Zone tier of a content file: from a zone name in its own data or its file name, else 1.
function fileTier(f) {
  const name = path.basename(f.file, '.json');
  for (const [z, t] of Object.entries(ZONE_TIER)) if (name.includes(z)) return t;
  const zones = f.list.map((e) => e?.zone).filter((z) => ZONE_TIER[z]);
  if (zones.length) return Math.min(...zones.map((z) => ZONE_TIER[z]));
  return 1;
}

function entryTier(e, f) {
  if (ZONE_TIER[e.zone]) return ZONE_TIER[e.zone];
  if (e.zones?.length) return Math.min(...e.zones.map((z) => ZONE_TIER[z] ?? 2));
  return null; // decided by where it's used
}

function queue() {
  const files = load();
  // Every quoted string anywhere in the content, with the lowest zone tier of the files using it.
  const uses = new Map();
  for (const f of files) {
    const t = fileTier(f);
    for (const m of f.text.matchAll(/"([a-z0-9_]+)"/g)) {
      const u = uses.get(m[1]) ?? { n: 0, tier: 9 };
      u.n++; u.tier = Math.min(u.tier, t);
      uses.set(m[1], u);
    }
  }
  const out = [];
  for (const f of files) {
    const w = KIND_WEIGHT[f.kind];
    if (!w) continue;
    for (const e of f.list) {
      if (!e?.id || e.image) continue;
      // An encounter that shows a monster, an NPC or a destination borrows that icon.
      if (f.kind === 'encounters' && (e.type === 'battle' || e.npc || e.type === 'path')) continue;
      const u = uses.get(e.id) ?? { n: 1, tier: fileTier(f) };
      const refs = Math.max(0, u.n - 1); // its own "id" doesn't count
      const tier = entryTier(e, f) ?? Math.min(u.tier, fileTier(f));
      const score = (w * (1 + Math.log2(1 + Math.min(refs, 60)))) / tier;
      out.push({
        kind: f.kind, id: e.id, name: e.name ?? e.id, emoji: e.icon ?? null, rarity: e.rarity ?? null,
        rank: e.rank ?? null, type: e.type ?? null, description: e.description ?? '',
        file: path.relative(ROOT, f.file).split(path.sep).join('/'),
        svg: `public/images/${f.kind}/${e.id}.svg`, score: Math.round(score * 100) / 100,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

function apply() {
  const files = load();
  let set = 0;
  const missing = [];
  for (const f of files) {
    let changed = false;
    for (const e of f.list) {
      if (!e?.id || e.image) continue;
      const rel = `images/${f.kind}/${e.id}.svg`;
      if (!fs.existsSync(path.join(PUBLIC, rel))) continue;
      // Rebuild the entry with "image" right after "icon" (or after "name"), keeping key order.
      const after = 'icon' in e ? 'icon' : 'name' in e ? 'name' : 'id';
      const copy = {};
      for (const [k, v] of Object.entries(e)) {
        copy[k] = v;
        if (k === after) copy.image = rel;
      }
      for (const k of Object.keys(e)) delete e[k];
      Object.assign(e, copy);
      changed = true; set++;
    }
    if (changed) {
      const nl = f.text.endsWith('\n') ? '\n' : '';
      fs.writeFileSync(f.file, JSON.stringify(f.data, null, 2) + nl);
    }
  }
  // SVGs whose entry doesn't exist (a typo in the file name).
  const ids = new Map(files.map((f) => [f.kind, new Set()]));
  for (const f of files) for (const e of f.list) if (e?.id) ids.get(f.kind).add(e.id);
  const imgDir = path.join(PUBLIC, 'images');
  if (fs.existsSync(imgDir)) for (const kind of fs.readdirSync(imgDir)) {
    const dir = path.join(imgDir, kind);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const svg of fs.readdirSync(dir)) {
      const id = svg.replace(/\.(svg|png|jpg|webp)$/, '');
      if (!ids.get(kind)?.has(id)) missing.push(`public/images/${kind}/${svg}`);
    }
  }
  console.log(`Linked ${set} image(s).`);
  if (missing.length) { console.log('No entry for:', missing.join(', ')); process.exitCode = 1; }
}

function stats() {
  const files = load();
  const s = {};
  for (const f of files) {
    if (!KIND_WEIGHT[f.kind]) continue;
    for (const e of f.list) {
      if (!e?.id) continue;
      s[f.kind] ??= { done: 0, total: 0 };
      s[f.kind].total++;
      if (e.image) s[f.kind].done++;
    }
  }
  const left = queue().length;
  for (const [k, v] of Object.entries(s).sort()) console.log(`${k.padEnd(14)} ${v.done}/${v.total}`);
  console.log(`Still to draw (excluding encounters that borrow an icon): ${left}`);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'queue') {
  const r = args.indexOf('--random');
  const i = args.indexOf('--next');
  let q = queue();
  if (r >= 0) {
    const n = Number(args[r + 1]) || 40;
    for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; } // shuffle
    q = q.slice(0, n).sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  } else q = q.slice(0, i >= 0 ? Number(args[i + 1]) : 40);
  if (args.includes('--json')) console.log(JSON.stringify(q, null, 2));
  else for (const e of q) console.log(`${String(e.score).padStart(6)}  ${e.kind}/${e.id}  ${e.emoji ?? ''} ${e.name}`);
} else if (cmd === 'apply') apply();
else if (cmd === 'stats') stats();
else console.log('Usage: node scripts/icons.mjs queue [--next N | --random N] [--json] | apply | stats');
