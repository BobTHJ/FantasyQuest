// Mob tables (content/mobTables/): shared, themed monster tables for threat-built fights, the way loot tables are shared
// item tables. A battle encounter names one or more with "mobTable" ("rat_pack", or ["fey_folk", "living_plants"] for a
// mix of two) and can add rows of its own in "table". Keep each theme's levels spread out (low to high, with an elite
// about one row in seven) so the same table gives fair fights at any party level: when a new zone raises the intended
// level, add tougher variants here and every fight that uses the table gets them.
//
// { "id": "rat_pack", "name": "Rats", "description": "…", "entries": [{ "id": "giant_rat", "weight": 3 }, …] }

/** The rows a battle rolls on: its mob tables' entries, then its own "table" rows. */
export function encounterTable(db, enc) {
  if (!enc) return [];
  const ids = enc.mobTable == null ? [] : Array.isArray(enc.mobTable) ? enc.mobTable : [enc.mobTable];
  const rows = ids.flatMap((id) => db.mobTables?.[id]?.entries ?? []);
  return Array.isArray(enc.table) ? [...rows, ...enc.table] : rows;
}

/** Does this battle build its fight from the threat system? */
export const usesThreat = (db, enc) => encounterTable(db, enc).length > 0;

/** The mob table ids a battle names. */
export const mobTableIds = (enc) => (enc?.mobTable == null ? [] : Array.isArray(enc.mobTable) ? enc.mobTable : [enc.mobTable]);
