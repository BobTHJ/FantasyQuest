// Finds story choices that another choice in the same encounter beats on every count (a dominated choice): every
// option should have a trade-off. Run: node scripts/audit-choices.mjs (or "json" for the full list).
// It prices gold, items, reputation (per faction), XP, buffs (per buff), cures, healing, damage and TU. Choices that
// go on to other encounters or do story things (flags, quests, random outcomes) can't be priced and are skipped.
// Room objects' plain "Leave" (it only closes the menu) and choices behind a condition other than gold are not
// counted as losers or winners. Different kinds of item (food against wool) look alike to it: check by eye.
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('../content', import.meta.url).pathname;
const load = (dir) => readdirSync(`${root}/${dir}`).flatMap((f) => JSON.parse(readFileSync(`${root}/${dir}/${f}`, 'utf8')).map((x) => ({ ...x, _file: `${dir}/${f}` })));
const items = Object.fromEntries(load('items').map((i) => [i.id, i]));
const buffs = Object.fromEntries(load('buffs').map((b) => [b.id, b]));
const avg = (n) => (Array.isArray(n) ? (Number(n[0]) + Number(n[1])) / 2 : Number(n ?? 1));
const OPAQUE = new Set(['setFlag', 'clearFlag', 'startQuest', 'startEncounter', 'random', 'if', 'questProgress', 'travel', 'discover', 'factionStat', 'setZoneState', 'startEvent', 'endEvent', 'gainPet', 'gainCompanion', 'recruitStranger', 'resetStoryline', 'unlockTalent', 'learnSkill', 'teachClass', 'revive', 'fight', 'battle']);
// value vector of a choice: { dim: number }, or null when it does something the model can't price (story effects)
export function vec(choice) {
  if (choice.next) return null;
  const v = {};
  const add = (k, n) => { v[k] = (v[k] ?? 0) + n; };
  if (Number(choice.tu ?? 0)) add('tu', -Number(choice.tu));
  for (const e of choice.effects ?? []) {
    const t = e?.type;
    if (OPAQUE.has(t)) return null;
    if (t === 'giveItem') { if (e.item === 'gold') add('gold', avg(e.count)); else add('items', (items[e.item]?.value ?? 5) * avg(e.count)); }
    else if (t === 'takeItem') { if (e.item === 'gold') add('gold', -avg(e.count)); else add('items', -(items[e.item]?.value ?? 5) * avg(e.count)); }
    else if (t === 'takeItemOfType') add('items', -5 * avg(e.count));
    else if (t === 'reputation') add(`rep:${e.faction}`, Number(e.amount ?? 0));
    else if (t === 'giveXp') add('xp', Number(e.scale ?? 1));
    else if (t === 'addBuff') add(`buff:${e.buff}`, buffs[e.buff]?.kind === 'debuff' ? -1 : 1);
    else if (t === 'removeBuff') add(`cure:${e.buff}`, 1);
    else if (t === 'heal') add('hp', 1);
    else if (t === 'hurt' || t === 'damage') add('hp', -1);
    else if (t === 'rollLoot') add('items', 15);
    else if (t === 'record' || t === 'markToday' || t === 'text' || t === 'log') continue;
    else return null;
  }
  return v;
}
// conditions other than "can afford it" / once-a-day keys gate a choice: a reward for qualifying, not a free pick
const gated = (c) => (c.conditions ?? []).some((k) => !(k.type === 'hasItem' && k.item === 'gold') && !['notDoneToday', 'doneToday'].includes(k.type));
export function dominated(choices) {
  const out = [];
  const vs = choices.map(vec);
  for (let a = 0; a < choices.length; a++) for (let b = 0; b < choices.length; b++) {
    if (a === b || !vs[a] || !vs[b] || gated(choices[b])) continue;
    const dims = new Set([...Object.keys(vs[a]), ...Object.keys(vs[b])]);
    let better = false, worse = false;
    for (const d of dims) { const x = vs[a][d] ?? 0, y = vs[b][d] ?? 0; if (y > x + 1e-9) better = true; if (y < x - 1e-9) worse = true; }
    if (better && !worse) { out.push({ loser: a, winner: b }); break; }
  }
  return out;
}
if (process.argv[1].endsWith('audit-choices.mjs')) {
  const encs = load('encounters'); const objs = load('objects');
  const rows = [];
  for (const [kind, list] of [['enc', encs], ['obj', objs]]) for (const e of list) {
    const ch = e.choices ?? []; if (ch.length < 2) continue;
    for (const d of dominated(ch)) if (!(kind === 'obj' && !(ch[d.loser].effects ?? []).length && !ch[d.loser].next) && !(ch[d.loser].conditions ?? []).some((k) => !(k.type === 'hasItem' && k.item === 'gold') && !['notDoneToday', 'doneToday'].includes(k.type))) rows.push({ kind, id: e.id, file: e._file, loser: ch[d.loser].label, winner: ch[d.winner].label, lv: JSON.stringify(vec(ch[d.loser])), wv: JSON.stringify(vec(ch[d.winner])) });
  }
  const mode = process.argv[2] ?? 'summary';
  if (mode === 'json') console.log(JSON.stringify(rows, null, 1));
  else {
    console.log('dominated choices:', rows.length, '| encounters', new Set(rows.filter((r) => r.kind === 'enc').map((r) => r.id)).size, '| objects', new Set(rows.filter((r) => r.kind === 'obj').map((r) => r.id)).size);
    const empty = rows.filter((r) => r.lv === '{}');
    console.log('…of which the loser does nothing at all (e.g. "Walk on"):', empty.length);
    for (const r of rows.slice(0, 40)) console.log(`${r.kind} ${r.id}: "${r.loser}" ${r.lv} < "${r.winner}" ${r.wv}`);
  }
}
