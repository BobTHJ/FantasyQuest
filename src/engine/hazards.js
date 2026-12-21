// ============================================================================
//  ZONE HAZARDS — the land itself, when the weather turns (the Saltreach's heat).
// ============================================================================
//
// A zone can list hazards that strike on each Explore outdoors in certain weather:
//   "hazards": [{ "weather": ["scorching"], "buff": "parched", "protectedBy": "waterskin", "consume": true,
//                 "text": "The heat…", "protectedText": "{Party} drinks…" }]
// If the party carries the "protectedBy" item, it's protected (and one is used up with "consume"); if not, every
// party member gets the buff. Indoor places ("indoors": true) are safe.
//   "wornTag": "warm"   party members wearing gear with that tag are safe (furs against the cold); the rest get the buff
//   "encounter": "…"    when it strikes, this encounter comes up instead of an ordinary one (a "Seek shelter!" choice)
//   "locations": [ids]  only in these locations (e.g. the Infernal Depths' heat); no "weather" = in any weather
//   "conditions": [...] only while these pass (a zone state, a flag)

import { weatherAt } from './calendar.js';
import { zoneOfLocation } from './zoneStates.js';
import { applyEffects } from './effects.js';
import { partyPeople } from './party.js';
import { checkAll } from './conditions.js';

/** Is this PC wearing any gear with the tag (e.g. "warm")? */
export function wearsTag(db, pc, tag) {
  return Object.values(pc.equipment ?? {}).some((id) => (db.items?.[id]?.tags ?? []).includes(tag));
}

export function applyHazards(ctx) {
  const { db, state } = ctx;
  const loc = db.locations?.[state.location];
  const zone = db.zones?.[zoneOfLocation(db, state.location)];
  if (!zone?.hazards?.length || loc?.indoors || zone.indoors) return [];
  const weather = weatherAt(zone).id;
  const struck = [];
  for (const hz of zone.hazards) {
    if (hz.weather && !hz.weather.includes(weather)) continue;
    if (hz.locations && !hz.locations.includes(state.location)) continue;
    if (hz.conditions?.length && !checkAll(state, hz.conditions, { db })) continue;
    if (hz.protectedBy && (state.inventory?.[hz.protectedBy] ?? 0) > 0) {
      if (hz.consume) applyEffects(ctx, [{ type: 'takeItem', item: hz.protectedBy, count: 1, quiet: true }]);
      if (hz.protectedText) ctx.log(hz.protectedText, 'system');
      continue;
    }
    const exposed = hz.wornTag ? partyPeople(state).filter((pc) => !pc.dead && !wearsTag(db, pc, hz.wornTag)) : null;
    if (exposed && !exposed.length) { if (hz.protectedText) ctx.log(hz.protectedText, 'system'); continue; }
    if (hz.text) ctx.log(hz.text, 'hurt');
    if (hz.buff) {
      if (exposed) for (const pc of exposed) applyEffects({ ...ctx, pc, forOnePc: true }, [{ type: 'addBuff', buff: hz.buff, stacks: hz.stacks }]);
      else applyEffects(ctx, [{ type: 'addBuff', buff: hz.buff, party: true, stacks: hz.stacks }]);
    }
    struck.push(hz);
  }
  return struck;
}
