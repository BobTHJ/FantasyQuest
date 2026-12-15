// AI content generation for admin mode.
//
// The prompt is built here from the game's own definitions (the JSON schemas, encounter
// types, existing content and your world notes), so it stays up to date as the game grows.
// Results always come back as unsaved drafts that you review before saving.

import { connectionsOf } from '../engine/travel.js';
import locationSchema from '../../schemas/location.schema.json';
import encounterSchema from '../../schemas/encounter.schema.json';
import entitySchema from '../../schemas/entity.schema.json';
import commonSchema from '../../schemas/common.schema.json';
import lootTableSchema from '../../schemas/lootTable.schema.json';
import buffSchema from '../../schemas/buff.schema.json';
import classSchema from '../../schemas/class.schema.json';
import actionSchema from '../../schemas/action.schema.json';
import questSchema from '../../schemas/quest.schema.json';
import skillSchema from '../../schemas/skill.schema.json';
import stanceSchema from '../../schemas/stance.schema.json';
import partySchema from '../../schemas/party.schema.json';
import { CORE_KINDS } from '../engine/content.js';
import { encounterTypes } from '../engine/encounters.js';
import { validate } from '../engine/validate.js';
import { aiStatus, callAi } from './backend.js';

const MAX_ATTEMPTS = 3; // first try + up to 2 automatic fixes
const ID_PATTERN = /^[a-z0-9_]+$/;

// Plain-language notes for each encounter type. Add one when you add a new type.
const ENCOUNTER_NOTES = {
  story: 'Narration, events and NPC conversations. Needs "text". Optional "npc" (an NPC id, shows their portrait) and "choices" (buttons; each can have result "text", "effects", "conditions" and "next" to chain into another encounter).',
  path: 'Lets the player discover a nearby location. Needs "to" (a location id). It stops appearing once that location is known. The location whose table holds it must list the destination in "connections", and the destination should usually connect back.',
  battle: 'A fight. Usually a "table": [{ "id": "<monster id>", "weight": 3 }, ...] of variations on one theme (e.g. wolf pup, grey wolf, scarfaced wolf, an elite pack alpha); the game rolls monsters and their levels from the party\'s threat level (party levels + −3…+5, optional "threatBonus"). Each monster costs its level in threat (elites ×2, bosses ×5). For a scripted fight use "monsters": [{ "id", "count" }] instead. Each defeated monster gives its "rewards"; optional "onVictory" effects apply when the player wins.',
};

function kindsOf(db) {
  return [...new Set([...CORE_KINDS, ...Object.keys(db).filter((k) => k !== 'config')])];
}

export function buildSystemPrompt(db) {
  const kinds = kindsOf(db);
  const notes = db.config.worldNotes;
  return [
    `You are a content designer for "${db.config.title ?? 'a text RPG'}", a mostly-text RPG played in the browser. You write game content as JSON that the game loads directly.`,

    `HOW THE GAME WORKS
- The player is always at a location. Pressing Explore picks a random encounter from that location's "encounters" table (weighted by "weight"; only entries whose conditions pass).
- Encounters show text and buttons (choices). Choices apply effects (give items, set flags, travel...) and can chain to another encounter with "next".
- Things are hidden until discovered. Flags (set with setFlag, checked with flag/notFlag conditions) track story progress.
- Icons are emoji in "icon". Do not set "image" (image files must be made by hand).
- Names and descriptions of reusable things (actions/cards, buffs, items, loot tables, stances, skills, mob types, races, classes, tags) must make sense anywhere they might be reused later: give them descriptive names and describe what they are or do, never which monster, NPC, location or encounter uses them ("An ear-splitting squeal that drives the user into a frenzy", not "The Rat Matriarch's card"). The monster, location or encounter can mention what it uses in its own description.
- Items can have a "rarity": common, uncommon, rare, epic, legendary, mythical. Use the higher ones sparingly.
- Creatures (monsters, NPCs) have "level", base "mp", "attributes" (strength, agility, dexterity, constitution, wisdom, intelligence, charisma, perception) and an "attack" { "name", "damage": [min, max] }. Attribute scale (10-wide bands): 0-5 Dismal, 6-15 Poor, 16-25 Average (an average human is 20), 26-35 Good, 36-45 Great, 46-55 Superb, 56-65 Exceptional, 66-75 Heroic, 76-85 Legendary, 86-94 Mythic, 95+ God-like. Max HP equals constitution (there is no separate hp field). A wolf might have agility 28, constitution 10 and intelligence 6; a giant strength 60 and constitution 80. "attributes" are the level-0 base values: each level automatically adds +1 to one of the creature's top 3 attributes and +1 to a random one, so don't pre-add level bonuses. Optional "primaryAttributes": ["strength", ...] picks which attributes get the guaranteed +1.
- The new player is level 0 with all attributes 20 (so 20 HP) and a 1–3 damage punch. A level 1 wolf (constitution 10 = 10 HP, 1–2 bite) is a fair early fight; two at once is dangerous. Scale monsters to where they appear, and give cowardly ones "ai": { "fleeBelow": 0.25 }.
- Loot: "lootTables" are hidden weighted lists of entries ({ "item" } with optional "count" [min, max], { "table" } for a sub-table, or { "nothing": true }); use nothing-entries to set drop odds. Monsters have built-in "loot" (a loot call with inline "entries", "rolls", "extraRollChance"), optional "extraLoot" (a list of further loot calls, each rolled separately, e.g. [{ "table": "rare_pelts", "chance": 0.25 }]), a "type" (a mobTypes id whose "loot" table is rolled with its "chance", typically 0.3–0.6), a "race" (a races id; races can also have a "loot" table, rolled as well as the type's, for race-specific drops like wolf fangs and pelts, and "skillLoot" that overrides the type's for the same skill) and are affected by their location's "zone" (a zones id whose "loot" is rolled with a small "chance", typically 0.02–0.1). Encounters and choices drop loot with the effect { "type": "rollLoot", "table": "...", "rolls": 1, "extraRollChance": 0.2 }. Other effects: { "type": "addRandomBuff", "options": [{ "buff", "weight" }] } (one random buff), { "type": "takeItemOfType", "itemType"?, "tag"? (e.g. "food"), "count", "prefer": cheapest | dearest }, { "type": "startQuest", "quest" } (start a quest without an NPC offer). Factions can have tracked "stats" (e.g. the court factions' "suspicion"): change with { "type": "factionStat", "faction", "stat", "amount" }, test with the condition { "type": "factionStat", "faction", "stat", "min"/"max" }. { "type": "setReputation", "faction", "value", "onlyIfHigher" } sets reputation outright. { "type": "dismissNpc", "npc"? } makes the current scene's NPC leave the room (e.g. in quest rewards when a stray becomes your pet). { "type": "random", "outcomes": [{ "weight", "text", "effects": [...] }] } picks one outcome by weight (e.g. 20/30/49/1). Quest goal { "type": "progress", "text", "count" } moves only with the effect { "type": "questProgress", "quest" } (e.g. a choice in an encounter that appears while the quest is active and not ready: conditions [{ "type": "quest", "quest", "status": "active" }, { "type": "not", "conditions": [{ "type": "quest", "quest", "status": "ready" }] }]). Conditions: { "type": "hasItemOfType", "itemType"?, "tag"?, "count" }, quest status "available" (can be started now), { "type": "notSeenToday", "encounter" }. An encounter with "oncePerDay": true appears at most once per day.
- Global loot: a loot table with "global": { "chance": 0.01 } is rolled for every kill in the game; keep those chances tiny and the contents special.
- Procs: gear and monsters can have "procs": [{ "name", "on" (battleStart, attack, hit, miss, damaged, dodge, kill), "chance" (0–1), "effects": [{ "type": damage | heal | restoreMp | gainAp | text, "amount": number or [min, max], "target": "other" | "self" }] }]. Keep chances around 0.1–0.3 and amounts small.
- Buffs/debuffs (content kind "buffs"): "kind" buff | neutral | debuff, "stackLimit" (default 1, 0 = unlimited), "duration" { "type": rounds | combats | time (minutes) | ongoing, "amount" }, "onExpire" stack | all, per-stack "bonuses", and "procs" (the "round" trigger suits poison or regeneration). Apply them with the effect { "type": "addBuff", "buff": "id", "stacks": 1 } (also usable inside procs with "target": "other" or "self"); gear and monsters can grant ongoing ones with "buffs": ["id"].
- Tags (content kind "tags": id, name, description) label anything: every object can have "tags": ["outdoor", "magic"]. Reuse existing tags where they fit; create new ones only when needed. A location also counts its zone's tags. Conditions can test tags: { "type": "locationTag", "tag": "outdoor" }, { "type": "creatureTag", "tag": "beast", "target": "self" | "other" }, { "type": "equippedTag", "tag": "magic" }. Procs can have "conditions" too.
- Debuffs have "debuffType": physical (resisted with CON/200) or magic (resisted with CHA/200).
- Classes (content kind "classes"): players spend a level point (1 per character level) at an NPC trainer ("trains": ["class_id"] on the NPC) for a class level. "maxLevel" (0 = unlimited), "attributePoints" gained every level (usually 2 points total: { "attribute" }, { "from": [...] } or { "random": true }, each with "points"), and "abilities" with "level", optional "every" (repeat), "bonuses" (hp, mp, attributes, accuracy, dodge, damage), optional "conditions", "procs" and "buffs". Keep early abilities small (+2 Max HP, +2% hit chance, a 10% proc).
- Bonuses anywhere (gear, buffs, class abilities) can include "accuracy" (0.02 = +2% hit chance), "dodge" (0.02) and "damage" (flat).
- Special actions (content kind "actions") are battle cards: "type" attack | defense | utility, "cost" in AP (Basic Attack is 10), "physical", "target" engaged (melee: the attacker's melee target, or an enemy targeting the attacker) | enemy (ranged: any enemy) | self, and "effects" ("strike" = weapon attack with "multiplier"/"accuracy"/"bonus", "advance" = the target becomes the user's melee target (for lunges and charges), "taunt" = the user becomes the target's melee target (it turns to fight the user), plus damage, heal, restoreMp, gainAp, addBuff, removeBuff). Creatures draw 3 at the start of battle and 1 per round. Monsters/NPCs have "deck": [{ "action": "id", "count": 2 }]; gear and class abilities give the player cards with "actions": [...]. A typical monster deck has 2–4 cards; stronger cards cost more AP.
- Usable items: "use": { "when": anywhere | battle | outside, "target": self | enemy | engaged, "cost" (AP in battle, default 5), "effects": [...] } with battle effects (heal, damage, restoreMp, gainAp, addBuff, removeBuff) or story effects. "charges" (default 1) are spent per use; "consumable" items (type consumable by default) are destroyed at 0 charges, others stay spent. Gear can only be used while equipped. A starter healing potion heals around [6, 10]; a bomb deals around [4, 6].
- Items have a "type": gear, consumable, crafting, quest or misc. Gear has a "slot" (head, neck, shoulders, chest, arms, main_hand, off_hand, legs, ring, feet, back), optional "bonuses" { "hp" (adds to Max HP), "mp", "attributes": { "strength": 2 } } and weapons an "attack" { "name", "damage": [min, max], "ranged"? (true = can hit any enemy; default melee) }. Keep early gear modest (+1 to +3 attributes, a few HP; a starter weapon around [2, 4]).
- Locations can be marked "sanctuary": true (safe havens like temples, inns or a home village), where resting is free. Use sparingly.
- Narration is third person, never "you": write about the party leader with tokens the game fills in: {leader} (name), {he} {him} {his} {himself} (capitalize the token for a capital: {He}), {party} / {Party} ("the party" with several PCs, else the leader's name; singular verbs), {they} (as a subject), {its} {it} {itself} (the party's pronouns), and {s} {is} {has} for agreement after a pronoun ("{he} look{s}"). Group actions use {party}, one person's actions {leader}. Item, card and buff descriptions talk about "the wearer" / "the user". NPC dialogue inside quotes may still say "you".
- Achievements (kind "achievements": { "id", "name", "icon", "category": character | story | exploration | reputation, "difficulty": easy | medium | hard | legendary, "description", "hidden"?, "goals": [...], "rewards": [effects] }) are always active and checked against the save (level, classLevel, classes, equip { rarity, count }, skill, skills, quest, flag, encounter, win, visit, discover, eat, pets, companions, kill { monster | mobType/race/faction/rank, count }, reputation { faction?, min | max, count? }, factionStat, record, have, achievements, condition). Rewards often { "type": "unlockTalent", "talent" }. Talents (kind "talents": { "id", "name", "icon", "rarity", "description", "bonuses", "skillBonuses", "procs" }) are party-wide bonuses; 3 can be active; { "type": "talentSlot", "amount": 1 } adds a slot and should be extremely rare.
- Quests (content kind "quests") are taken on by the whole party from an NPC ("offersQuests": ["quest_id"] on the NPC) and turned in to an NPC listing it in "completesQuests" (or else the giver). "goals" (all required, any order): { "type": "kill", "monster" or "mobType" and/or "race", "count" } (e.g. "race": "wolf" counts only wolves; "mobType": "beast" counts any beast), { "type": "gather", "item", "count", "keep"? } (items handed over on turn-in), { "type": "escort", "npc", "to": location } (the NPC joins the party on accept, fights beside it, and leaves on arrival; the quest fails if they die or the party is defeated), { "type": "use", "item", "location"?, "count" } (the item needs a "use"; give it with "onAccept" if needed). { "type": "encounter", "encounter", "withNpc"?, "count" } (counts when the encounter happens, optionally only with that NPC in the party). Quest options: "repeatable": "immediately" | "daily" | "weekly" | "flag" (with "repeatFlag": set on turn-in, offered again once cleared) — omit for one-time quests; "inOrder": true (each goal counts only after the ones before it), "stayInZone": "zone id" (fails if the party leaves that zone). Condition { "type": "hasFollower", "npc" } is true while that NPC travels with the party. NPCs that train classes ("trains") can have "trainsConditions" (the Train button only shows once they pass). Factions can have "peacefulAt": a rank (e.g. "friendly") from which battles made only of their monsters don't come up; mark battles that happen because the party provoked them (caught stealing) "provoked": true. Cards can cost MP ("mp": 5, for spells) and target "ally" (heals/buffs on you or an ally); a "strike" can have "flanked": { "multiplier" } for extra damage against a target fighting 2+ melee opponents. Max MP is INT (plus any "mp" bonus), like Max HP is CON, so spellcasters just need decent INT. Effect { "type": "openPath", "from", "to" } opens a connection for good. Items can have "ripens": { "days", "waitText" } (usable only that long after getting each copy) and "use": { "conditions": [...], "blockedText" } (e.g. { "type": "atLocation", "location" }). Effects: { "type": "hurt", "amount": [min, max], "damageType" } (out-of-battle damage, never below 1 HP), { "type": "startEncounter", "encounter" }. Story Challenge steps can use "who": "same" (whoever did the previous step). Gear has a "material": metal | leather | wood | bone | cloth | none (jewelry). Its level is worked out from its stats (starting gear about 1–10, late game 100–300; each rarity step doubles the stats allowed per level) and its encumbrance from level × material weight. Heavy (metal) gear should carry defensive stats (HP, resistances, damage reduction); light (cloth) gear more offensive, magical and utility stats — damage reduction on cloth should be rare. Gear modifiers (kind "gearModifiers"): { "id", "name" ("Flaming", or "of the Wolf" for a suffix), "position": "prefix" | "suffix", "weight", "slots" (optional slot types), "description", "bonuses", "procs", "buffs", "value" }: dropped gear can roll one or two (a prefix and a suffix), shown in its name; shops sometimes offer a modified copy; a pattern's optional component can give one with "modifier": "id". Foods: items tagged "food" are recorded in the Archive when eaten; a meal that is not an item uses the effect { "type": "eatFood", "food": "id", "name", "icon", "description", "party": true }. { "type": "addBuff", "buff", "party": true } buffs the whole party. "rewards" are effects (giveItem, giveXp, addBuff, rollLoot…). Add "offerText"/"completeText" in the NPC's voice. Optional "timeLimit": { "amount", "unit": minutes | hours | explores } (fails if not turned in in time; use generous limits). Follow-ups use "conditions": [{ "type": "quest", "quest": "first_quest" }]. An NPC needs a story encounter with "npc" set so the party can talk to them. Room objects (content kind "objects": { "id", "name", "icon", "description", "text", "conditions", "choices": [{ label, text, effects, conditions, next }], "offersQuests", "dailyQuests": { "quests": [...], "count" } }) are inanimate things a location lists in "objects": the party interacts with them from the sidebar (no stats). dailyQuests offers "count" random quests from the pool each day ("count" can be a range, [1, 2], for a different number each day) (make them "repeatable": "daily"); quests from objects are turned in to an NPC that lists them in "completesQuests".
- Factions (content kind "factions"; fields name, icon, description, "startingReputation" −10000…10000, default 0). The party's reputation ranks: −10000 Arch-nemesis, −5000 Enemy, −3000 Hated, −1000 Disliked, 0 Neutral, 1000 Friendly, 3000 Honored, 5000 Close Ally, 10000 Champion. NPCs/monsters can have "faction"; NPCs of a faction the party is Hated or worse with attack on sight. Change it with the effect { "type": "reputation", "faction", "amount" } (quest rewards, story choices; typical amounts 50–500) or on kill: "reputation": [{ "faction", "amount" }] on monsters/NPCs (small, e.g. ±10–100). Gate content with the condition { "type": "reputation", "faction", "min"/"max": number or rank id like "friendly" } on encounters, choices, quests or classes ("conditions" = training requirements).
- Currency: items of type "currency" (the main one is "gold"). Give it as loot (loot entries with "count": [min, max]) or with giveItem. Most sentient/humanoid creatures should carry some gold (e.g. mob type "humanoid", whose loot table drops gold). Items have a "value" in gold (starter potion ~10, starter weapon ~15, crafting drops 2–5, uncommon gear 40–80). Shopkeepers are NPCs with "shop": { "items": [{ "item", "price"? (default value), "stock"? , "conditions"? }], "buys"? (default true), "sellRate"? (default 0.5), "currency"? , "greeting"? }; give them a story encounter so players can visit.
- Story Challenges (encounter "type": "storyChallenge"): a run of attribute-check steps (5d20 + attribute, meet or beat the target) that succeeds or fails as a whole. Targets: Easy 20-50, Average 51-70, Difficult 71-90, Extremely Difficult 91-110, Heroically Difficult 111-130, Insanely Difficult 131-150 (an average character rolls ~72); "difficulty" is a number or easy/average/difficult/extreme/heroic/insane. Fields: "name", "text", optional "npc", "goal": { "successes", "failures", "successLabel", "failureLabel", "track"?: { "name", "start", "success": { "atMost" }, "failure": { "atLeast" } }, "whenStepsRunOut"? }, "shuffle"?, "draw"?, "steps": [{ "id", "name", "label" (button), "text", "attribute", "difficulty", "who": leader | choose | highest | lowest, "different"?: true | [step ids], "uncounted"?: true, "conditions"?, "onSuccess"/"onFailure": { "text", "effects" (on the PC who rolled), "count", "track", "nextDifficulty", "difficulty", "skip", "skipTo", "end": success | failure, "next": encounter id } }], "onSuccess"/"onFailure": { "text", "effects", "next" }. Simple challenges have 3-10 steps; vary the attributes and give some steps consequences for later ones. Steps run in list order unless "nextStep" says otherwise (on a step, outcome or option): a step id, "end", ["a","b"] (random), or [{ "step": id or [ids], "if": [conditions] }, …] (first match; "if" can also use { "type": "track" | "successes" | "failures" | "stepsTaken", "atLeast"/"atMost" } and { "type": "stepResult", "step", "success" }). Decision steps ("type": "decision", "options": [{ "label", "text", "nextStep", "if"?, outcome fields }]) let the player choose instead of rolling. Looping challenges should set "goal.maxSteps".
- Connections: { "id", "distance", "alwaysAvailable"? }. Only "alwaysAvailable": true connections are usable from the start (use it for ways back and obvious neighbours); any other connection opens once the player completes a "path" encounter ({ "type": "path", "to": destination, "text" }) in the departure location's encounter table, so add one for each. Unlocking either direction opens both (if both connections exist), unless a connection has "oneWay": true.
- Skill trainers: an NPC with "teachesSkills": { "skills": [skill ids], "goldPerLevel": 15, "maxLevel": 5 } teaches those skills (gold per level × level; TU: 50 for level 1, then 5 × level, paid over several visits). Give each trainer a story encounter with "npc" set so players can find them.
- Gear bonuses can include "threat": n (added to every fight's threat roll: a drawback for strong gear; negative = stealthier).
- Shops: "shop": { "items": [everyday stock], "rotating": { "table": loot table id, "rolls": n } } rolls that table each day for extra wares; use "nothing" entries so uncommon+ wares are occasional, and entry "conditions" for reputation-gated ones.
- Location event hooks: "hooks": [{ "id", "on": "enter" | "leave", "from"? / "to"? (location ids), "conditions"? (incl. { "type": "visited" | "notVisited", "location" }), "once"?, "text"?, "npc"? (the speaker), "effects"?, "block"? (leave only: the party stays) }]. Use them for welcomes, warnings and gating travel.
- Locations with "explorable": false are places to visit and leave (a guild hall, a shop): no Explore, no encounters, immediate travel out. Any location can list "npcs": [ids] who are always there (each gets a Talk button for their quests, training and shop; NPCs can have a "greeting"). Quest goals also include { "type": "win", "encounter": id, "count" } (win a battle or succeed at a Story Challenge).
- Challenge battles: a battle encounter with "challenge": true (training bouts, arena matches) restores everyone to how they were before when it ends; XP and "onVictory"/"onDefeat" effects still apply, but no loot, kills or reputation, and losing doesn't send the party Home. Battle encounters can fight NPCs with "npcs": ["npc_id"]. Start one from a story choice with "next": "<battle encounter id>".
- Monster families: monsters on one encounter table share basic attacks and cards, and each variation has its own tweak (a faster one that hamstrings, a tough scarred one, a skittish pup). "rank": "elite" (×2 HP/MP/XP/level gains, extra card, often named) or "boss" (×5, named, unique cards and mechanics such as a "bloodied" proc that enrages at half HP; at most one per fight). Keep elite/boss base levels low; their threat cost is multiplied.
- Skills (content kind "skills"): used outside battle for TU (each character has their own TU, 1 per real hour). "type": gathering (locations/story encounters list "gathering": [{ "skill", "table" (loot table), "minLevel"? }]), combatGathering (mob types/monsters list "skillLoot": { "<skill>": { "table" } }, rolled per creature killed after a win), crafting (pattern items: "type": "pattern", "pattern": { "skill", "level", "result", "count"?, "components": [{ "item", "count" }], "optional": [{ "item", "count", "name", "charges"?, "bonuses"? }] }) or other ("use": { "mp"?, "chance", "chancePerLevel", "effects" }). Learn skills with the effect { "type": "learnSkill", "skill" } (skill potions), class abilities ("skills": [{ "skill", "levels" }]); gear can have "skillBonuses": { "<skill>": 1 }. Existing skills: archaeology, fishing, foraging, herbalism, ley_draining, lumberjacking, mining (gathering); butchering, skinning, essence_collecting (combat gathering); alchemy, blacksmithing, carpentry, cooking, jewelcrafting, leatherworking, tailoring (crafting).
- Races (kind "races"): every monster, NPC and companion has a "race" giving its base attributes (its own "attributes" override), cards (race "deck", added to its own), "bonuses" (including "xpGain") and mob type (race "mobType"; a creature's own "type" overrides). Don't repeat the race's cards or mob type on the creature. "playable": true races are offered at character creation. Existing: human, elf, dwarf, halfling, orc (playable, humanoid); wolf, owl, horse (beast).
- Companions, pets and mounts: companions (content kind "companions") are extra player characters: { "level", "attributes", "classes": { "warrior": 1 }, "skills", "equipment": [gear ids], "hire": { "price", "currency", "days" }, "faction", "freeAt": "honored" }. A location with "tavern": { "name", "companions": [ids] } shows them in the sidebar there; talking to one (their "greeting") offers to hire them (real-time contract; free while the party has "freeAt" reputation with their "faction"). Permanent ones join with the effect { "type": "gainCompanion", "companion": id } (quest chains). Pets (kind "pets"): { "monster" (stats/attack/cards), "bodyType" (kind "bodyTypes": { "slots": [slot types] }), "level", "mount"?: { "capacity", "bonuses" } }, gained with { "type": "gainPet", "pet": id, "name"? } (quest rewards, consumable items with "when": "outside"). A mount's PC starts battles in the "mounted" stance; mounts' capacity enables fast travel. The effect { "type": "revive", "hp": 0.25 } (outside battle: items, the Resurrection skill) brings back a Dead party member. Leadership is a "passive" skill: Disorganized stacks = PCs in the party − 1 − best Leadership (pets don't count); only the starting character begins with Leadership 1. Existing: companions bram, wren (tavern in the village); pets pony (mount, capacity 2), wolf_pup; body types quadruped, small_creature, avian.
- Gear wear and gems: each worn gear piece has a 0.5% chance (or its "breakChance") to break after a battle; a break adds 1 Taint and the piece gives nothing until repaired with its crafting skill ("repairSkill", default by slot: hands blacksmithing, armor leatherworking, back tailoring, neck/ring jewelcrafting). Gear can list fixed "sockets": ["red","black"] (colors red, orange, yellow, green, blue, purple, white, black); otherwise Uncommon+ pieces get random sockets by rarity. Gemstones are items with "type": "gem" and "gem": { "color", "bonuses"?, "weaponDamage"?, "procChance"? (0-1), "taintReduction"?, "cutsInto"? (uncut gems: the cut gem id), "cutLevel"? }. Uncut gems are cut with Jewelcrafting (no pattern needed). Existing gems: ruby, topaz, sapphire, carnelian, emerald, amethyst, clear_quartz, onyx, each with an uncut_ version; loot table gem_finds.
- Damage types: every attack and damage effect has a "damageType": physical (slashing, bludgeoning, piercing, poison) or magical (fire, frost, shock, wind, earth, light, dark, force). Weapons/creature attacks: "attack": { …, "damageType": "slashing" } (default bludgeoning); "damage" effects and "strike" card effects: "damageType" (damage effects default force). Creatures, mob types and bonuses (gear, buffs, class abilities) can have "damageTypes": { "<type | physical | magical | all>": { "bonus", "multiplier" (0.1 = +10%), "resistance" (0.25 = −25% taken, negative = weak), "reduction" (flat) } }. Give monster families fitting strengths/weaknesses (e.g. beasts weak to fire, skeletons resist piercing, fire elementals immune to fire with resistance 1).
- Critical hits: everyone has 5% crit chance and 200% crit damage. Bonuses (gear, buffs, class abilities, and a monster's/NPC's own "bonuses") can add "critChance" (0.05 = +5%), "critDamage" (0.25 = +25%), "critResist" (subtracted from attackers' crit damage) and "critAvoidance" (subtracted from attackers' crit chance). Proc trigger "crit" fires when landing a critical hit. "luck" (0.05 = 5%) in a character's bonuses gives a chance of one extra roll on each loot table roll (Charisma adds ±0.1% per point from 20; minimum 0%) (skill loot uses the gathering character's Luck; all other loot the party's highest).
- Stances (content kind "stances"): every creature starts battles Balanced and knows Balanced/Offensive/Defensive; the Shift action (5 AP) changes stance. Existing: balanced, offensive, defensive, prone, overextended, focused, flying, planted. Monsters/NPCs/gear/class abilities can have "startingStance" (e.g. a bird "flying", a brute "offensive") and "stances": [...] (extra stances they know). Cards/procs can force one with { "type": "setStance", "stance": "prone", "target": "other" }. Spell cards can need one: "requiresStance": ["focused"]. Flying creatures can only be reached in melee when they target you (or by other flyers); ranged attacks always reach them.
- Experience: each creature killed gives 1 XP + 1 per level (half if it flees); the player reaches level 1 at 10 XP, then 30, 60, 100, 150 total. Quest or story rewards can use { "type": "giveXp", "amount": 5 } (keep amounts modest next to those numbers).`,

    `CONTENT KINDS: ${kinds.join(', ')}`,

    `ENCOUNTER TYPES\n${Object.keys(encounterTypes).map((t) => `- ${t}: ${ENCOUNTER_NOTES[t] ?? '(no notes)'}`).join('\n')}`,

    `JSON SCHEMAS (one entry per object; "common.schema.json" is the shared effects/conditions definitions)
locations: ${JSON.stringify(locationSchema.definitions.location)}
encounters: ${JSON.stringify(encounterSchema.definitions)}
monsters, items, npcs (and other kinds): ${JSON.stringify(entitySchema.definitions.entity)}
lootTables: ${JSON.stringify(lootTableSchema.definitions.lootTable)}
buffs: ${JSON.stringify(buffSchema.definitions.buff)}
classes: ${JSON.stringify(classSchema.definitions)}
actions: ${JSON.stringify(actionSchema.definitions.action)}
quests: ${JSON.stringify(questSchema.definitions)}
skills: ${JSON.stringify(skillSchema.definitions.skill)}
stances: ${JSON.stringify(stanceSchema.definitions.stance)}
companions: ${JSON.stringify(partySchema.definitions.companion)}
pets: ${JSON.stringify(partySchema.definitions.pet)}
bodyTypes: ${JSON.stringify(partySchema.definitions.bodyType)}
races: ${JSON.stringify(partySchema.definitions.race)}
common.schema.json: ${JSON.stringify(commonSchema.definitions)}`,

    `RULES
- IDs: lowercase letters, numbers and underscores, unique within their kind. Prefer descriptive ids (e.g. "mill_ghost_whisper").
- Never reuse an existing id for something new. To change an existing entry (for example, adding new encounters to a location's table, or a connection), include the COMPLETE updated entry with the same id. Keep all its existing fields unless asked to change them.
- Every reference must point to an entry that exists already or that you are submitting now.
- Every new encounter must be reachable: in some location's "encounters" table, or the "next" of a choice.
- "connections": [{ "id": "forest", "distance": 2 }] lists where the player can travel from a location. distance = how many times they must Explore there before they can go (0 = right away; 1–3 is typical for neighbouring places, more for long journeys). Connections are one-way, so add one back with the same distance.
- Paths need matching "connections" on the location they appear in. New locations should usually be reachable by a path encounter from an existing location.
- Write in second person, present tense, vivid but brief (1–3 sentences per text). Keep names and tone consistent with existing content.
- Submit everything with the submit_content tool.`,

    notes ? `WORLD NOTES (follow these for lore, tone and style)\n${notes}` : '',
  ].filter(Boolean).join('\n\n');
}

/** A compact list of what exists, so the AI can link to it without seeing every file. */
export function contentIndex(db) {
  const sections = [];
  for (const kind of kindsOf(db)) {
    const entries = Object.values(db[kind] ?? {});
    const lines = entries.map((e) => {
      if (kind === 'locations') {
        return `- ${e.id}: ${e.name ?? ''} | connections: ${connectionsOf(e).map((c) => `${c.id} (distance ${c.distance})`).join(', ') || 'none'} | encounters: ${(e.encounters ?? []).map((r) => r.id).join(', ') || 'none'}`;
      }
      if (kind === 'encounters') {
        const link = e.to ? ` to ${e.to}` : e.monster ? ` ${e.monster}` : e.npc ? ` npc ${e.npc}` : '';
        return `- ${e.id} (${e.type}${link})${e.text ? `: "${e.text.slice(0, 80)}${e.text.length > 80 ? '…' : ''}"` : ''}`;
      }
      return `- ${e.id}: ${e.name ?? ''}${e.rarity ? ` (${e.rarity})` : ''}`;
    });
    sections.push(`${kind}:\n${lines.join('\n') || '(none yet)'}`);
  }
  return sections.join('\n\n');
}

/**
 * opts: { kindHint, location (id to connect to), entry: { kind, data } (an entry being edited) }
 */
export function buildUserPrompt(db, request, opts = {}) {
  const parts = [`EXISTING CONTENT (link to these by id)\n${contentIndex(db)}`];
  if (opts.location && db.locations[opts.location]) {
    parts.push(`CURRENT LOCATION (connect new content to this location where it makes sense)\n${JSON.stringify(strip(db.locations[opts.location]))}`);
  }
  if (opts.entry) {
    parts.push(`ENTRY BEING EDITED (${opts.entry.kind})\n${JSON.stringify(strip(opts.entry.data))}\nReturn exactly one entry: the complete revised version of this ${opts.entry.kind} entry${opts.entry.data.id ? `, keeping the id "${opts.entry.data.id}"` : ''}.`);
  }
  if (opts.kindHint) parts.push(`WHAT TO MAKE: ${opts.kindHint}`);
  parts.push(`REQUEST\n${request.trim()}`);
  return parts.join('\n\n');
}

function submitTool(db) {
  return {
    name: 'submit_content',
    description: 'Submit the new or updated game content entries.',
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One or two sentences describing what you made.' },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: kindsOf(db) },
              entry: { type: 'object', description: 'The complete entry, following the schema for its kind.' },
            },
            required: ['kind', 'entry'],
          },
        },
      },
      required: ['summary', 'entries'],
    },
  };
}

/** Turn raw AI output into drafts: { kind, entry, file, isUpdate, problems, warnings }. */
export function toDrafts(db, entries = []) {
  const drafts = [];
  for (const item of entries) {
    if (!item || typeof item.entry !== 'object' || !item.entry) continue;
    const kind = String(item.kind ?? '');
    const entry = strip(item.entry);
    const existing = db[kind]?.[entry.id];
    drafts.push({ kind, entry, isUpdate: Boolean(existing), file: existing?._file ?? `${kind}/${entry.id}.json` });
  }
  checkDrafts(db, drafts);
  return drafts;
}

/** Run the content checker as if all drafts were saved. Fills in each draft's problems/warnings. */
export function checkDrafts(db, drafts) {
  const testDb = Object.fromEntries(Object.entries(db).map(([k, v]) => [k, k === 'config' ? v : { ...v }]));
  const seen = new Set();
  for (const d of drafts) {
    d.problems = [];
    d.warnings = [];
    if (!kindsOf(db).includes(d.kind)) d.problems.push(`unknown kind "${d.kind}"`);
    if (!ID_PATTERN.test(d.entry.id ?? '')) d.problems.push(`invalid id "${d.entry.id}"`);
    const key = `${d.kind}/${d.entry.id}`;
    if (seen.has(key)) d.problems.push(`submitted twice: ${key}`);
    seen.add(key);
    (testDb[d.kind] ??= {})[d.entry.id] = { ...d.entry, _file: d.file };
  }
  const { errors, warnings } = validate(testDb);
  for (const d of drafts) {
    const prefix = `${d.file} (${d.entry.id})`;
    const mine = (list) => list.filter((m) => m.startsWith(prefix)).map((m) => m.slice(prefix.length).replace(/^[:\s›]+/, ''));
    d.problems.push(...mine(errors));
    d.warnings.push(...mine(warnings));
  }
  return drafts.flatMap((d) => d.problems.map((p) => `${d.kind}/${d.entry.id}: ${p}`));
}

/**
 * Ask Claude for content. Automatically sends checker problems back for fixing.
 * Returns { summary, drafts, usage }.
 */
export async function generate(db, request, opts = {}, onStatus = () => {}) {
  const system = buildSystemPrompt(db);
  const messages = [{ role: 'user', content: buildUserPrompt(db, request, opts) }];
  const tool = submitTool(db);
  const usage = { input_tokens: 0, output_tokens: 0 };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onStatus(attempt === 1 ? 'Generating… this can take up to a minute.' : `Fixing problems the checker found (attempt ${attempt} of ${MAX_ATTEMPTS})…`);
    const res = await callAi({ system, messages, tools: [tool], tool_choice: { type: 'tool', name: tool.name } });
    usage.input_tokens += res.usage?.input_tokens ?? 0;
    usage.output_tokens += res.usage?.output_tokens ?? 0;

    const block = res.content?.find((b) => b.type === 'tool_use');
    if (!block) throw new Error('The AI didn\'t return any content. Try rephrasing the request.');
    if (res.stop_reason === 'max_tokens') throw new Error('The response was too long and got cut off. Ask for fewer things at once.');

    const drafts = toDrafts(db, block.input?.entries);
    const problems = drafts.flatMap((d) => d.problems.map((p) => `${d.kind}/${d.entry.id}: ${p}`));
    if (!drafts.length) throw new Error('The AI returned no entries. Try rephrasing the request.');
    if (!problems.length || attempt === MAX_ATTEMPTS) return { summary: block.input?.summary ?? '', drafts, usage, model: res.model };

    messages.push(
      { role: 'assistant', content: res.content },
      {
        role: 'user',
        content: [{
          type: 'tool_result',
          tool_use_id: block.id,
          is_error: true,
          content: `The game's content checker found problems:\n- ${problems.join('\n- ')}\n\nFix them and submit the complete set of entries again.`,
        }],
      },
    );
  }
  throw new Error('Generation failed.');
}

/** Revise one entry from the editor. Returns the revised entry data. */
export async function revise(db, kind, data, request, onStatus) {
  const { drafts } = await generate(db, request, { entry: { kind, data } }, onStatus);
  const match = drafts.find((d) => d.kind === kind && (!data.id || d.entry.id === data.id)) ?? drafts.find((d) => d.kind === kind);
  if (!match) throw new Error(`The AI didn't return a ${kind} entry.`);
  return { entry: match.entry, others: drafts.length - 1 };
}

// ---- No-API fallback: copy a prompt into any Claude chat, paste the JSON reply back ----

export function buildCopyPrompt(db, request, opts = {}) {
  return `${buildSystemPrompt(db).replace('Submit everything with the submit_content tool.', 'Reply with ONLY a JSON object, no other text, in this shape: {"summary": "...", "entries": [{"kind": "encounters", "entry": { ... }}]}')}\n\n---\n\n${buildUserPrompt(db, request, opts)}`;
}

export function parsePasted(db, text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Couldn\'t find a JSON object in the pasted text.');
  const data = JSON.parse(text.slice(start, end + 1));
  const drafts = toDrafts(db, data.entries);
  if (!drafts.length) throw new Error('The pasted JSON has no "entries".');
  return { summary: data.summary ?? '', drafts };
}

export { aiStatus };

function strip(entry) {
  return Object.fromEntries(Object.entries(entry ?? {}).filter(([k]) => !k.startsWith('_')));
}
