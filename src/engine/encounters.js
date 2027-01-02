// Encounter types. Each encounter in content has a "type" that picks a handler here.
//
// A handler's start(ctx, encounter) returns a scene:
//   { text, icon?, effects?, choices? }
// - text is shown in the story feed, next to icon ({ kind, id }; defaults to the encounter itself)
// - effects are applied immediately
// - choices become buttons; each choice is plain data:
//     { label, text?, effects?, conditions?, next? }
//   (text is shown when picked, effects applied, next = another encounter id to chain into)
// If there are no choices, a "Continue" button is shown.
//
// Optional:
//   implicitConditions(enc) -> extra conditions for when it can appear
//   refs(enc) -> [[kind, id], ...] content this encounter points at (for the validator)
//
// To add a new kind of encounter (shop, puzzle, trap...), add a handler here.

import { mobTableIds, usesThreat } from './mobTables.js';
import { stateDistance } from './zoneStates.js';
import { connectionsOf } from './travel.js';
import { discover, label } from './effects.js';
import { newChallenge, statDifficulty } from './storyChallenge.js';
import { describeThreat, generateMonsters } from './threat.js';
import { rankOf } from './combat/rules.js';
import { checkAll, dailyPickOf } from './conditions.js';
import { startShipBattle, shipBattleScene } from './ships.js';
import { captivesHere } from './mishaps.js';

const hasArt = (entry) => Boolean(entry?.image || entry?.icon);

export const encounterTypes = {
  // Narration, events, and NPC conversations. Fully data-driven.
  // Add  "npc": "<npc id>"  to show that NPC's portrait (yellow frame) and mark them as met.
  story: {
    refs: (enc) => (enc.npc ? [['npcs', enc.npc]] : []),
    start(ctx, enc) {
      if (enc.npc) discover(ctx, 'npcs', enc.npc, { quiet: true });
      return {
        text: enc.text,
        icon: enc.npc ? { kind: 'npcs', id: enc.npc } : { kind: 'encounters', id: enc.id },
        npc: enc.npc,
        choices: enc.choices,
      };
    },
  },

  // Finding the way to a nearby location: it opens the connection from here (see travel.js), and stops appearing
  // once it has happened.
  path: {
    implicitConditions: (enc) => [{ type: 'notSeen', encounter: enc.id }, { type: 'wayUnknown', to: enc.to }],
    refs: (enc) => [['locations', enc.to]],
    start(ctx, enc) {
      const dest = ctx.db.locations[enc.to];
      // On discovery the party can go straight there, however far it is. Later trips need the usual Explores.
      const fc = connectionsOf(ctx.db.locations?.[ctx.state.location]).find((c) => c.id === enc.to);
      const far = fc ? stateDistance(ctx.db, ctx.state, ctx.state.location, fc) : 0;
      const laterText = far > 0
        ? `\nYou can follow it now. On later visits it's a longer way: Explore here ${far} time${far === 1 ? '' : 's'} before travelling there.`
        : '';
      return {
        text: (enc.text ?? `{Party} finds a path leading to ${label(dest, enc.to)}.`) + laterText,
        // Uses the encounter's own image if it has one, otherwise the destination's.
        icon: hasArt(enc) ? { kind: 'encounters', id: enc.id } : { kind: 'locations', id: enc.to },
        effects: [{ type: 'discover', kind: 'locations', id: enc.to }],
        choices: [
          { label: `Travel to ${label(dest, enc.to)}`, effects: [{ type: 'travel', location: enc.to }] },
          { label: 'Stay here' },
        ],
      };
    },
  },

  // A Story Challenge: a run of attribute-check steps that succeeds or fails as a whole (see storyChallenge.js).
  storyChallenge: {
    refs: (enc) => [
      ...(enc.npc ? [['npcs', enc.npc]] : []),
      ...[enc.onSuccess?.next, enc.onFailure?.next, ...(enc.steps ?? []).flatMap((s) => [s?.onSuccess?.next, s?.onFailure?.next])].filter(Boolean).map((id) => ['encounters', id]),
    ],
    start(ctx, enc) {
      const eased = statDifficulty(ctx.db, ctx.state, enc);
      const note = eased ? ` (${enc.difficultyByStat?.text ?? (ctx.state.dungeon && !enc.difficultyByStat ? `Floor ${ctx.state.dungeon.floor} of the dungeon` : eased < 0 ? 'Every step is easier' : 'Every step is harder')}: ${eased > 0 ? '+' : '−'}${Math.abs(eased)} on every check.)` : '';
      return {
        text: (enc.text ?? `${enc.name ?? 'A challenge'} begins.`) + note,
        icon: enc.icon ? null : { kind: 'encounters', id: enc.id },
        npc: enc.npc ?? null,
        challenge: newChallenge(enc, undefined, ctx),
      };
    },
  },

  // A fight. Two ways to say who's in it:
  //   "mobTable": "rat_pack" (or a list) and/or "table": [{ "id": "wolf_pup", "weight": 3 }, …]  — built from the party's threat level (see threat.js):
  //            how many monsters, which ones and their levels scale with the party. Optional "threatBonus".
  //   "monsters": [{ "id": "wolf", "count": 2 }]       — a fixed fight (or the older single "monster": "wolf").
  //   "npcs": ["drill_instructor"]                    — NPC opponents (alone or alongside monsters).
  // Each defeated monster gives its "rewards"; winning also applies the encounter's "onVictory", losing its "onDefeat".
  // "challenge": true makes it a challenge battle: afterwards everyone is restored to how they were before (see battle.js).
  // "duel": true: one on one: the player picks one PC to fight alone (no pets, companions or helpers); losing knocks them
  // out (1 HP) rather than felling the party. "noOutsideHealing": true: no healing items in the fight.
  // "startBuffs": [{ "buff": "pit_chained", "side": "player" }]: buffs a side starts with. "bannedTags": ["Spell"]: the
  // party can't use cards or items with these tags (actionTags.js; "Ranged" also stops a ranged weapon's attack).
  battle: {
    refs: (enc) => [
      ...[...new Set([...monsterList(enc), ...(Array.isArray(enc.table) ? enc.table : []).map((r) => r.id), ...(enc.first ? [enc.first] : [])])].map((id) => ['monsters', id]),
      ...mobTableIds(enc).map((id) => ['mobTables', id]),
      ...(enc.npcs ?? []).map((id) => ['npcs', id]),
      ...allyList(enc).map((id) => ['monsters', id]),
      ...(enc.waves ?? []).flatMap((w) => [...monsterList(w).map((id) => ['monsters', id]), ...mobTableIds(w).map((id) => ['mobTables', id])]),
    ],
    start(ctx, enc) {
      const { db } = ctx;
      // Tracking (skills.js): the tracked monster leads this fight.
      const tq = ctx.state.trackedQuarry;
      if (tq) { delete ctx.state.trackedQuarry; if (tq.encounter === enc.id && db.monsters?.[tq.monster]) enc = { ...enc, first: tq.monster }; }
      const gen = usesThreat(db, enc) ? generateMonsters(db, ctx.state, enc) : null;
      const spawns = gen ? gen.monsters : monsterList(enc).map((id) => ({ id, level: null }));
      // "waves": [{ "monsters": [...] } or { "mobTable": "a_table" }, …]: more enemies after the first ones fall.
      const waves = (enc.waves ?? []).map((w) => {
        const e = { ...enc, monster: undefined, monsters: undefined, table: undefined, mobTable: undefined, first: undefined, waves: undefined, ...w };
        return (usesThreat(db, e) ? generateMonsters(db, ctx.state, e).monsters : monsterList(e).map((id) => ({ id, level: null })))
          .map((m) => (m.level == null ? m.id : m));
      }).filter((w) => w.length);
      const ids = spawns.map((m) => m.id);
      const npcs = (enc.npcs ?? []).filter((id) => db.npcs?.[id]);
      // "2 × Grey Wolf, ★ Elite Pack Alpha (Lv 4)"
      const groups = new Map();
      for (const m of spawns) groups.set(m.id, [...(groups.get(m.id) ?? []), m]);
      const names = [...groups].map(([id, list]) => {
        const badge = rankOf(db.monsters[id]).badge;
        const name = `${badge ? `${badge} ` : ''}${label(db.monsters[id], id)}`;
        return list.length > 1 ? `${list.length} × ${name}` : name;
      });
      names.unshift(...npcs.map((id) => label(db.npcs[id], id)));
      const many = spawns.length + npcs.length > 1;
      const intro = (enc.challenge ? `${names.join(', ')} ${many ? 'square' : 'squares'} off against {party}.` : `${names.join(', ')} ${many ? 'attack' : 'attacks'}!`)
        + (waves.length ? ` More are coming behind them: ${waves.length + 1} waves in all.` : '');
      // "dailyRules": { "key", "conditions"?, "options": [{ "name", "about", "startBuffs"?, "bannedTags"?, "onVictory"? }] }:
      // while the conditions hold, one option is the rule of the day (the same all day for every encounter sharing the key).
      const rule = enc.dailyRules?.options?.length && checkAll(ctx.state, enc.dailyRules.conditions ?? [], { db })
        ? enc.dailyRules.options[dailyPickOf(ctx.state, enc.dailyRules.key ?? enc.id, enc.dailyRules.options.length)] : null;
      const helpers = [...new Set(allyList(enc, ctx.state, db))].filter((id) => db.monsters?.[id]).map((id) => label(db.monsters[id], id));
      const side = helpers.length ? ` ${helpers.join(', ')} ${helpers.length > 1 ? 'fight' : 'fights'} beside {party}.` : '';
      return {
        text: (enc.text ? `${enc.text}\n${intro}` : intro) + side + (rule ? `\n📋 Today's rule: ${rule.name}${rule.about ? ` (${rule.about})` : ''}.` : ''),
        icon: npcs.length ? { kind: 'npcs', id: npcs[0] } : { kind: 'monsters', id: ids[0] },
        effects: [...new Set(ids)].map((id) => ({ type: 'discover', kind: 'monsters', id })),
        battle: {
          monsters: spawns.map((m) => (m.level == null ? m.id : m)),
          foes: npcs.map((id) => ({ kind: 'npcs', id })),
          threat: gen ? { level: gen.threat, party: gen.partyLevel, text: describeThreat(gen.breakdown) } : null,
          challenge: Boolean(enc.challenge),
          ...(enc.duel ? { duel: true } : {}), // one on one: the player picks the fighter (game.js)
          ...(enc.noOutsideHealing ? { noOutsideHealing: true } : {}),
          ...(enc.startBuffs?.length || rule?.startBuffs?.length ? { startBuffs: [...(enc.startBuffs ?? []), ...(rule?.startBuffs ?? [])] } : {}), // [{ buff, side: player | enemy }]
          ...(enc.bannedTags?.length || rule?.bannedTags?.length ? { bannedTags: [...(enc.bannedTags ?? []), ...(rule?.bannedTags ?? [])] } : {}), // e.g. ["Ranged", "Spell"]
          ...(rule?.onVictory?.length ? { ruleOnVictory: rule.onVictory } : {}),
          allies: allyList(enc, ctx.state, db),
          waves,
        },
      };
    },
  },
  // Ship combat (ships.js): the party's own ship against another, during a voyage. Only at sea on the party's ship.
  // "enemy": { name, icon, hull, guns, speed, boards, board: <battle encounter>, sinkEffects: [effects] }
  shipBattle: {
    implicitConditions: () => [{ type: 'onVoyage' }],
    refs: (enc) => (enc.enemy?.board ? [['encounters', enc.enemy.board]] : []),
    start(ctx, enc) {
      const { db, state } = ctx;
      const fresh = !state.shipBattle || state.shipBattle.enc !== enc.id;
      if (fresh) startShipBattle(ctx, enc);
      const sc = shipBattleScene(db, state);
      if (!sc) return { text: enc.text ?? 'Sails on the horizon, but they come to nothing.', choices: [{ label: 'Sail on' }] };
      return { text: fresh ? `${enc.text ?? ''}\n${sc.text}`.trim() : sc.text, icon: { kind: 'encounters', id: enc.id }, choices: sc.choices, blocking: true };
    },
  },
  // Rescuing a captive PC (mishaps.js): a fight with the captors' mob table (from where the PC was taken).
  // Its "onVictory" should include { "type": "freeCaptives" }.
  rescue: {
    implicitConditions: () => [{ type: 'captivesHere' }],
    refs: () => [],
    start(ctx, enc) {
      const held = captivesHere(ctx.db, ctx.state);
      const table = held[0]?.captive?.table;
      if (!table || !ctx.db.mobTables?.[table]) return { text: 'The hideout is empty: whoever was held here is gone.', choices: [{ label: 'Leave' }] };
      const names = held.map((pc) => pc.name).join(' and ');
      const sc = encounterTypes.battle.start(ctx, { ...enc, mobTable: table });
      return { ...sc, text: `${(enc.text ?? '{Party} finds where {captive} is held.').replaceAll('{captive}', names)}\n${sc.text}` };
    },
  },
};

/**
 * Monsters fighting beside the party: "allies": [{ "id": "thornfang_bandit", "count": 2 }] (or plain ids). An entry
 * with "conditions" only joins when they pass (e.g. a faction's champion, for its friends). Without a state (content
 * references) every entry counts.
 */
export function allyList(enc, state = null, db = null) {
  return (enc.allies ?? []).filter((a) => !state || typeof a === 'string' || !a?.conditions?.length || checkAll(state, a.conditions, { db }))
    .flatMap((a) => (typeof a === 'string' ? [a] : Array.from({ length: Math.max(1, a?.count ?? 1) }, () => a?.id))).filter(Boolean);
}

/** All monster ids in a battle encounter, repeated by count: ["wolf", "wolf", "bear"] */
export function monsterList(enc) {
  const ids = enc.monster ? [enc.monster] : [];
  for (const m of enc.monsters ?? []) {
    for (let i = 0; i < Math.max(1, m.count ?? 1); i++) ids.push(m.id);
  }
  return ids;
}
