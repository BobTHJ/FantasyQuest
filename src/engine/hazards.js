// ============================================================================
//  ZONE HAZARDS — the land itself, when the weather turns (the Saltreach's heat).
// ============================================================================
//
// A zone can list hazards that strike on each Explore outdoors in certain weather:
//   "hazards": [{ "weather": ["scorching"], "buff": "parched", "protectedBy": "waterskin", "consume": true,
//                 "text": "The heat…", "protectedText": "{Party} drinks…" }]
// If the party carries the "protectedBy" item, it's protected (and one is used up with "consume"); if not, every
// party member gets the buff. Indoor places ("indoors": true) are safe.

import { weatherAt } from './calendar.js';
import { zoneOfLocation } from './zoneStates.js';
import { applyEffects } from './effects.js';

export function applyHazards(ctx) {
  const { db, state } = ctx;
  const loc = db.locations?.[state.location];
  const zone = db.zones?.[zoneOfLocation(db, state.location)];
  if (!zone?.hazards?.length || loc?.indoors || zone.indoors) return [];
  const weather = weatherAt(zone).id;
  const struck = [];
  for (const hz of zone.hazards) {
    if (!(hz.weather ?? []).includes(weather)) continue;
    if (hz.protectedBy && (state.inventory?.[hz.protectedBy] ?? 0) > 0) {
      if (hz.consume) applyEffects(ctx, [{ type: 'takeItem', item: hz.protectedBy, count: 1, quiet: true }]);
      if (hz.protectedText) ctx.log(hz.protectedText, 'system');
      continue;
    }
    if (hz.text) ctx.log(hz.text, 'hurt');
    if (hz.buff) applyEffects(ctx, [{ type: 'addBuff', buff: hz.buff, party: true }]);
    struck.push(hz);
  }
  return struck;
}
