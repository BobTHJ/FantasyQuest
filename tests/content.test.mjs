// Content-wide rules that the validator doesn't cover.
import { db, ok, done, Q, sources, pathConditions } from './lib.mjs';
// Every quest can be started: an NPC or object offers it, an effect starts it, or an item starts it.
const offered = new Set(Object.values(db.npcs).flatMap((n) => [...(n.offersQuests ?? []), ...(n.dailyQuests?.quests ?? [])]));
const objs = JSON.stringify(db.objects); for (const id of Object.keys(db.quests)) if (objs.includes(`"${id}"`)) offered.add(id); // room objects (notice boards, daily quests)
for (const i of Object.values(db.items)) if (i.startsQuest) offered.add(i.startsQuest);
const started = new Set();
const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.type === 'startQuest' && x.quest) started.add(x.quest); Object.values(x).forEach(walk); } };
for (const k of Object.keys(db)) if (k !== 'quests') walk(db[k]); for (const q of Object.values(db.quests)) walk(q.rewards), walk(q.onAccept);
const orphans = Object.keys(db.quests).filter((id) => !offered.has(id) && !started.has(id) && !JSON.stringify(db.zones).includes(`"${id}"`));
ok(orphans.length === 0, `every quest can be started${orphans.length ? `: not ${orphans.join(', ')}` : ''}`);
// Every quest can be turned in (an NPC completes or offers it, or it completes by itself).
const noTurnIn = Object.keys(db.quests).filter((id) => !db.quests[id].autoComplete && !Q.turnInNpcs(db, id).length && !started.has(id));
ok(noTurnIn.length === 0, `every quest has someone to turn it in to${noTurnIn.length ? `: not ${noTurnIn.join(', ')}` : ''}`);
// Every quest item that starts a quest can be found (a loot table, a shop, a monster, or an effect gives it).
const gives = JSON.stringify([db.lootTables, db.monsters, db.npcs, db.encounters, db.objects, db.quests, db.events]);
const lost = Object.values(db.items).filter((i) => i.startsQuest && !gives.includes(`"${i.id}"`)).map((i) => i.id);
ok(lost.length === 0, `every quest-starting item can be found${lost.length ? `: not ${lost.join(', ')}` : ''}`);
// Every location can be reached from the start: by a connection, an opened path, or fast travel / an effect that moves the party.
const start = db.game?.startLocation ?? db.game?.start?.location ?? Object.keys(db.locations)[0];
const edges = {}; for (const [id, l] of Object.entries(db.locations)) for (const c of l.connections ?? []) (edges[id] ??= []).push(c.id);
// opened paths, and events' and zone states' extra connections ({ from, to })
const walk2 = (x) => { if (Array.isArray(x)) x.forEach(walk2); else if (x && typeof x === 'object') { if ((x.type === 'openPath' || (!x.type && db.locations[x.from])) && db.locations[x.to]) (edges[x.from] ??= []).push(x.to); Object.values(x).forEach(walk2); } }; walk2(Object.values(db));
const moved = new Set(); const walk3 = (x) => { if (Array.isArray(x)) x.forEach(walk3); else if (x && typeof x === 'object') { if (['travel', 'moveParty', 'teleport', 'goTo'].includes(x.type) && x.location) moved.add(x.location); Object.values(x).forEach(walk3); } }; walk3(Object.values(db));
const seen = new Set([start, ...moved, ...Object.keys(db.locations).filter((l) => db.locations[l].dungeon || db.locations[l].fastTravel || db.locations[l].home || db.locations[l].voyage || db.locations[l].hideout || db.locations[l].port?.ownShipOnly)]); const stack = [...seen]; // voyage and hideout: reached by ships.js and mishaps.js
while (stack.length) for (const n of edges[stack.pop()] ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); }
const cut = Object.keys(db.locations).filter((l) => !seen.has(l));
ok(cut.length === 0, `every location can be reached${cut.length ? `: not ${cut.join(', ')}` : ''}`);

// Every item that a quest step needs in hand (the quest test hands it over) can be found in the game: a loot table, a
// shop, a monster, a gathering table, a pattern, or an effect that gives it.
const givable = new Set();
const give = (x, under) => {
  if (Array.isArray(x)) return x.forEach((y) => give(y, under));
  if (!x || typeof x !== 'object') return;
  if (!under && typeof x.item === 'string' && !['hasItem', 'lacksItem', 'takeItem', 'gather', 'deliver', 'use'].includes(x.type)) givable.add(x.item);
  if (typeof x.result === 'string') givable.add(x.result);
  for (const [k, v] of Object.entries(x)) give(v, under || k === 'conditions' || k === 'if' || k === 'goals');
};
for (const k of Object.keys(db)) give(db[k], false);
const needed = new Map();
for (const id of Object.keys(db.quests)) for (const src of sources((o) => o.type === 'questProgress' && o.quest === id))
  for (const conds of pathConditions(db[src.kind][src.id], (o) => o.type === 'questProgress' && o.quest === id))
    for (const c of conds.flatMap((c) => (c.type === 'any' || c.type === 'all' ? c.conditions ?? [] : [c]))) if (c.type === 'hasItem' && c.item !== 'gold') needed.set(c.item, id);
const unfindable = [...needed].filter(([item]) => !givable.has(item)).map(([item, q]) => `${item} (${q})`);
ok(unfindable.length === 0, `every item a quest step needs can be found (${needed.size} items)${unfindable.length ? `: not ${unfindable.join(', ')}` : ''}`);
done();
