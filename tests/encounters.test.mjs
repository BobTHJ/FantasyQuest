// Every encounter: start it at a place it's found, play it through (fights, challenges, scenes), and nothing is left
// stuck open. Encounters that pass are kept in baseline/encounters.json and must keep passing.
import { db, at2, settle, busy, placeFor, baseline, done } from './lib.mjs';
const results = {};
for (const id of Object.keys(db.encounters)) {
  try { const g = at2(placeFor('encounters', id)); g.startEncounter(id); settle(g); results[id] = busy(g) ? 'left open' : null; }
  catch (e) { results[id] = `throws: ${e.message}`; }
}
await baseline('encounters', results);
done();
