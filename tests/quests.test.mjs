// Every quest: take it, work each goal through the content that advances it, turn it in.
// Quests that could be finished this way are kept in baseline/quests.json and must stay finishable.
import { db, driveQuest, baseline, done } from './lib.mjs';
const results = {};
for (const id of Object.keys(db.quests)) { try { results[id] = driveQuest(id); } catch (e) { results[id] = `throws: ${e.message}`; } }
await baseline('quests', results);
done();
