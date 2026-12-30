import { THEMES } from '../engine/talents.js';
// What the editor form shows for each content kind.
// Field types: text, textarea, number, bool, select, ref (pick one id), refList (pick several),
// json (raw JSON for effects/conditions), list (repeatable group of sub-fields).
// Anything not listed here is kept as-is and can be edited in the editor's JSON view.
// When you add a new field to the game, add it here so it shows up in the form.

import { encounterTypes } from '../engine/encounters.js';
import { effectTypes } from '../engine/effects.js';
import { conditionTypes } from '../engine/conditions.js';
import { RARITIES } from '../engine/rarity.js';
import { ATTRIBUTES, creatureSheet, derive, primaryAttributes } from '../engine/combat/rules.js';
import { el } from '../ui/dom.js';
import { DEFAULT_GLOBAL_LOOT_CHANCE, DEFAULT_RACE_LOOT_CHANCE, DEFAULT_TYPE_LOOT_CHANCE, DEFAULT_ZONE_LOOT_CHANCE, entryChances } from '../engine/loot.js';
import { PROC_EFFECTS, PROC_TRIGGERS, describeProc } from '../engine/combat/procs.js';
import { BUFF_KINDS, DEBUFF_TYPES, DURATION_TYPES } from '../engine/buffs.js';
import { ACTION_TARGETS, ACTION_TYPES } from '../engine/combat/deck.js';
import { BEHAVIORS, BEHAVIOR_GROUPS, TARGET_RULES, describeBehavior } from '../engine/combat/behaviors.js';
import { ACTION_TAGS, actionTags } from '../engine/combat/actionTags.js';
import { USE_TARGETS, USE_WHEN } from '../engine/itemUse.js';
import { ITEM_TYPES, SLOT_TYPES } from '../engine/gear.js';
import { GOAL_TYPES, TIME_UNITS } from '../engine/quests.js';
import { ACH_CATEGORIES, ACH_DIFFICULTIES, ACH_GOAL_TYPES } from '../engine/achievements.js';
import { SKILL_TYPES } from '../engine/skills.js';
import { DAMAGE_TYPES } from '../engine/combat/damageTypes.js';
import { BREAK_CHANCE, GEM_COLORS, REPAIR_SKILL_BY_SLOT, SOCKETS_BY_RARITY } from '../engine/gearInstances.js';
import { MATERIALS } from '../engine/gearLevel.js';

const effects = (key, label, help = '', showIf) => ({
  key, label, type: 'json', array: true, showIf,
  help: `${help}Effect types: ${Object.keys(effectTypes).join(', ')}`,
  placeholder: '[{ "type": "giveItem", "item": "herb" }]',
});
const conditions = (key = 'conditions', label = 'Conditions', help = '') => ({
  key, label, type: 'json', array: true,
  help: `${help}All must be true. Types: ${Object.keys(conditionTypes).join(', ')}`,
  placeholder: '[{ "type": "flag", "flag": "met_elder" }]',
});

// Story Challenges (encounter type "storyChallenge"): see src/engine/storyChallenge.js.
const isSC = (e) => e.type === 'storyChallenge';
const SC_OUTCOME_HELP = 'Optional: { "text", "effects": [...] (on the PC who rolled), "count": 2 (successes/failures it adds; default 1), "track": -1, "nextDifficulty": -10 (next step only), "difficulty": 5 (every later step), "nextStep": … (overrides the step\'s), "skip": 1, "end": "success" | "failure", "next": "encounter_id" (ends the challenge and goes there) }';
const SC_NEXT_HELP = 'Default: the next step in the list. A step id, "end", ["a", "b"] (one at random), or [{ "step": "within_reach", "if": [{ "type": "track", "atMost": 2 }] }, { "step": ["a", "b"] }] (the first row whose "if" passes). "if" can use any condition, plus track / successes / failures / stepsTaken ({ "atLeast", "atMost" }) and { "type": "stepResult", "step": "id", "success": true }.';
const isCheck = (s) => s.type !== 'decision';
const STORY_CHALLENGE_FIELDS = [
  { key: 'name', label: 'Challenge name', type: 'text', showIf: isSC, placeholder: 'Target Practice' },
  {
    key: 'goal', label: 'Goal', type: 'group', columns: 2, showIf: isSC,
    help: 'Usually: reach a number of successes before a number of failures. Each step rolls 5d20 + an attribute against its target number.',
    fields: [
      { key: 'successes', label: 'Successes needed', type: 'number', placeholder: 'none' },
      { key: 'failures', label: 'Failures allowed', type: 'number', placeholder: 'no limit', help: 'Reaching this many failures fails the challenge.' },
      { key: 'successLabel', label: 'Successes are called', type: 'text', placeholder: 'Successes' },
      { key: 'failureLabel', label: 'Failures are called', type: 'text', placeholder: 'Failures' },
      { key: 'whenStepsRunOut', label: 'If the steps run out', type: 'select', options: ['success', 'failure'], placeholder: 'failure if successes are needed, else success' },
      { key: 'maxSteps', label: 'Step limit', type: 'number', placeholder: '60', help: 'For challenges that loop: after this many steps it ends as if the steps ran out.' },
      { key: 'track', label: 'Track (chases, races…)', type: 'json', rows: 2, placeholder: '{ "name": "Distance", "icon": "🏃", "start": 5, "success": { "atMost": 0 }, "failure": { "atLeast": 10 } }',
        help: 'A counter that steps move with "track" in their outcomes.' },
    ],
  },
  { key: 'shuffle', label: 'Shuffle the steps', type: 'bool', showIf: isSC },
  { key: 'draw', label: 'Use only this many steps', type: 'number', showIf: isSC, placeholder: 'all', help: 'With Shuffle: a random handful each time.' },
  { key: 'difficultyByStat', label: 'Difficulty by a faction stat', type: 'json', rows: 2, showIf: isSC,
    placeholder: '{ "faction": "necromancer", "stat": "clues", "above": 16, "per": -2, "most": -40, "text": "The evidence helps" }',
    help: 'Every step gets easier (per below 0) or harder for each point of the stat above "above", up to "most" in all.' },
  {
    key: 'steps', label: 'Steps', type: 'list', itemLabel: 'Step', showIf: isSC,
    help: 'Simple challenges have 3–10 steps. Target numbers: Easy 20–50, Average 51–70, Difficult 71–90, Extremely Difficult 91–110, Heroically Difficult 111–130, Insanely Difficult 131–150. An average character (attribute 20) rolls about 72.',
    newItem: () => ({ id: '', name: '', attribute: 'dexterity', difficulty: 'average' }),
    fields: [
      { key: 'id', label: 'Step id', type: 'text', required: true },
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'type', label: 'Step type', type: 'select', options: ['check', 'decision'], placeholder: 'check (default)', rerender: true,
        help: 'check = an attribute roll; decision = the player picks one of several options (no roll).' },
      { key: 'label', label: 'Button', type: 'text', placeholder: 'Attempt', showIf: isCheck },
      { key: 'attribute', label: 'Attribute', type: 'select', options: Object.keys(ATTRIBUTES), required: true, showIf: isCheck },
      { key: 'difficulty', label: 'Difficulty', type: 'text', placeholder: 'average or 60', showIf: isCheck, help: 'A number, or easy (35), average (60), difficult (80), extreme (100), heroic (120), insane (140).' },
      { key: 'who', label: 'Who does it', type: 'select', options: ['leader', 'choose', 'highest', 'lowest', 'same'], placeholder: 'leader (default)', showIf: isCheck,
        help: 'leader = the main character; choose = the player picks a PC; highest / lowest = the PC with the highest / lowest attribute; same = whoever did the previous step (e.g. one climber for the whole climb).' },
      { key: 'different', label: 'Different PC', type: 'json', rows: 1, placeholder: 'true or ["step_id"]', showIf: isCheck, help: 'Must be a PC who didn\'t do the earlier steps (or these ones). With nobody left, the step fails.' },
      { key: 'uncounted', label: 'Doesn\'t count', type: 'bool', showIf: isCheck, help: 'A set-up step: its result doesn\'t count as a success or failure (it can still change later steps).' },
      { key: 'text', label: 'Text', type: 'textarea', rows: 2 },
      { key: 'options', label: 'Options', type: 'json', rows: 4, showIf: (s) => s.type === 'decision',
        placeholder: '[{ "label": "Tackle him!", "text": "…", "nextStep": "tackle" }, { "label": "Keep running", "nextStep": "chase" }]',
        help: 'Each option: "label" (the button), and any outcome fields ("text", "effects", "track", "nextStep", "end"…). "if": [conditions] shows it only when they pass.' },
      { key: 'onSuccess', label: 'On success', type: 'json', rows: 3, help: SC_OUTCOME_HELP, showIf: isCheck },
      { key: 'onFailure', label: 'On failure', type: 'json', rows: 3, help: SC_OUTCOME_HELP, showIf: isCheck },
      { key: 'nextStep', label: 'Next step', type: 'json', rows: 2, placeholder: '"step_id" or ["a", "b"]', help: SC_NEXT_HELP },
      conditions('conditions', 'Conditions', 'The step is skipped unless these pass. '),
    ],
  },
  { key: 'onSuccess', label: 'If the challenge succeeds', type: 'json', rows: 3, showIf: isSC, placeholder: '{ "text": "…", "effects": [{ "type": "giveXp", "scale": 1 }], "next": "encounter_id" }' },
  { key: 'onFailure', label: 'If the challenge fails', type: 'json', rows: 3, showIf: isSC, placeholder: '{ "text": "…", "effects": [] }' },
];

const ID = { key: 'id', label: 'ID', type: 'text', required: true, help: 'Lowercase letters, numbers and underscores. Fixed once created (use Duplicate to make a renamed copy).' };
const NAME = { key: 'name', label: 'Name', type: 'text', required: true };
const ICON = { key: 'icon', label: 'Emoji icon', type: 'text', help: 'Shown when there is no image.' };
const IMAGE = { key: 'image', label: 'Image', type: 'text', placeholder: 'images/monsters/wolf.png', help: 'A file in the public/ folder. Square images look best (shown at 50×50).' };
const DESC = { key: 'description', label: 'Description', type: 'textarea' };
// A gathering point (locations and story encounters): which skill, and the loot table it rolls.
const GATHERING = {
  key: 'gathering', label: 'Gathering points', type: 'list', itemLabel: 'Gathering point',
  help: 'Characters with the skill can spend TU here to roll on the loot table. Higher skill levels get more rolls and better odds. (Encounters: once per visit.)',
  newItem: () => ({ skill: '', table: '' }),
  fields: [
    { key: 'skill', label: 'Skill', type: 'ref', kind: 'skills', required: true, help: 'A gathering skill (Foraging, Mining, Fishing…).' },
    { key: 'table', label: 'Loot table', type: 'ref', kind: 'lootTables', required: true },
    { key: 'rolls', label: 'Rolls', type: 'number', placeholder: '1' },
    { key: 'extraRollChance', label: 'Extra roll chance', type: 'number', placeholder: '0', help: '+10% per skill level above 1; +1 roll every 3 levels.' },
    { key: 'level', label: 'Spot level', type: 'number', placeholder: '1', help: 'No minimum skill: each loot roll succeeds 70% of the time at this level, −20% per skill level below it, +5% per level above.' },
    { key: 'tu', label: 'TU cost', type: 'number', placeholder: "skill's (1)" },
    { key: 'label', label: 'Button label', type: 'text', placeholder: 'skill name' },
    { key: 'text', label: 'Text when used', type: 'text', placeholder: 'You spend some time foraging' },
  ],
};
const SKILL_LOOT = {
  key: 'skillLoot', label: 'Combat-gathering loot', type: 'json', rows: 3,
  placeholder: '{ "skinning": { "table": "wolf_hides" }, "butchering": { "table": "beast_meat" } }',
  help: 'What each combat-gathering skill finds per creature killed (after winning). Keys are skill ids; values are loot calls ("table", "rolls", "extraRollChance").',
};

const FACTION = { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', help: 'If the party is Hated (−3000) or worse with this faction, its NPCs attack on sight.' };
const KILL_REP = {
  key: 'reputation', label: 'Reputation when killed', type: 'list', itemLabel: 'Change',
  help: 'Reputation changes each time the party kills one (e.g. −100 with its own faction, +50 with its enemies).',
  newItem: () => ({ faction: '', amount: -100 }),
  fields: [
    { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', required: true },
    { key: 'amount', label: 'Amount (+/−)', type: 'number', required: true },
    { key: 'zones', label: 'Only in zones', type: 'json', rows: 1, placeholder: '["greenwood"]', help: 'Only counts when killed in one of these zones (blank: anywhere).' },
  ],
};

// Shared stat block for creatures (monsters, NPCs). Formulas live in src/engine/combat/rules.js.
const RACE = { key: 'race', label: 'Race', type: 'ref', kind: 'races', help: "Its base attributes (blank ones below use the race's), cards, bonuses and mob type." };
const CREATURE = [
  RACE,
  { key: 'level', label: 'Level', type: 'number', placeholder: '0', help: 'Level 0 = the attributes below. Each level adds +1 to a primary attribute and +1 to a random one.' },
  { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0', help: 'Max MP is Intelligence plus this (like Max HP is Constitution). Usually leave it empty.' },
  {
    key: 'attributes', label: 'Base attributes (level 0)', type: 'group', columns: 4, help: "0–5 Dismal · 6–15 Poor · 16–25 Average (human 20) · 26–35 Good · 36–45 Great · 46–55 Superb · 56–65 Exceptional · 66–75 Heroic · 76–85 Legendary · 86–94 Mythic · 95+ God-like. Blank = the race's value, else 20. Max HP = CON.",
    fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '20', title: `${key}: ${info.about}` })),
  },
  {
    key: 'primaryAttributes', label: 'Primary attributes', type: 'checks',
    help: 'Get the guaranteed +1 each level. Leave all unticked to use the 3 highest base attributes.',
    options: Object.entries(ATTRIBUTES).map(([key, info]) => ({ value: key, label: info.short, title: key })),
  },
  { key: '_levelPreview', label: 'At this level', type: 'computed', render: levelPreview },
  {
    key: 'attack', label: 'Basic attack', type: 'group', columns: 2,
    fields: [
      { key: 'name', label: 'Name', type: 'text', placeholder: 'Bite' },
      { key: 'damage', label: 'Damage [min, max]', type: 'json', array: true, rows: 1, placeholder: '[1, 3]' },
      { key: 'ranged', label: 'Ranged', type: 'bool', help: 'Can hit any enemy. Unticked = melee: only your melee target, or an enemy targeting you.' },
      { key: 'damageType', label: 'Damage type', type: 'select', options: Object.keys(DAMAGE_TYPES), placeholder: 'bludgeoning (default)' },
      { key: 'hits', label: 'Hits per Attack', type: 'number', min: 1, placeholder: '1', help: 'Separate attack rolls per Attack action (2 = a two-headed rat). Each can hit, miss or crit on its own.' },
    ],
  },
];

// Live preview in the editor: attributes at the creature's level (a sample roll; real
// battles roll each monster's random gains fresh, so they can differ a little).
function levelPreview(entry) {
  const sheet = creatureSheet({ ...entry, id: entry.id || 'preview' });
  const d = derive(sheet);
  const primary = primaryAttributes(entry);
  return [
    el('div', { class: 'field-help' },
      `Level ${d.level} · ${d.maxHp} HP${d.maxMp ? ` · ${d.maxMp} MP` : ''} · primary: ${primary.map((k) => ATTRIBUTES[k].short).join(', ')}`),
    el('div', { class: 'attr-chips' }, Object.entries(ATTRIBUTES).map(([key, info]) => el('span', {
      class: primary.includes(key) ? 'attr-chip primary' : 'attr-chip', title: key,
    }, el('span', { class: 'attr-name' }, info.short), ` ${sheet.attributes[key]}`,
    sheet.levelGains[key] > 0 && el('span', { class: 'attr-gain' }, ` +${sheet.levelGains[key]}`)))),
  ];
}

// ---- Loot ----

// One row of a loot table: an item, a sub-table, or nothing.
const LOOT_ENTRY_FIELDS = [
  { key: 'item', label: 'Item', type: 'ref', kind: 'items', rerender: true, showIf: (e) => !e.table && !e.nothing },
  { key: 'table', label: 'Or roll on sub-table', type: 'ref', kind: 'lootTables', rerender: true, showIf: (e) => !e.item && !e.nothing },
  { key: 'nothing', label: 'Nothing (no drop)', type: 'bool', rerender: true, showIf: (e) => !e.item && !e.table },
  { key: 'weight', label: 'Weight', type: 'number', placeholder: '1' },
  { key: 'count', label: 'How many', type: 'json', rows: 1, placeholder: '1  or  [1, 3]', help: 'A number, or [min, max] for a random amount.', showIf: (e) => !e.table && !e.nothing },
  conditions('conditions', 'Conditions', 'Only in the running when these pass (e.g. a reputation). Checked for shop rolls, which know the party; other rolls skip conditional entries. '),
];

const lootEntries = (help) => ({
  key: 'entries', label: 'Entries', type: 'list', itemLabel: 'Entry', help,
  newItem: () => ({ weight: 1 }),
  fields: LOOT_ENTRY_FIELDS,
});

// Live "chance per roll" for each entry, shown under the entries list.
const lootOdds = {
  key: '_odds', label: 'Chance per roll', type: 'computed',
  render: (table, db) => {
    const rows = entryChances(table.entries ?? []);
    if (!rows.length) return el('span', { class: 'field-help' }, 'Add entries to see the odds.');
    return el('div', { class: 'odds' }, rows.map(({ entry, chance }) => el('span', { class: 'odd' },
      entry.nothing ? 'Nothing' : entry.table ? `🎲 ${db.lootTables?.[entry.table]?.name ?? entry.table ?? '?'}` : (db.items?.[entry.item]?.name ?? entry.item ?? '?'),
      el('b', {}, ` ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}%`))));
  },
};

const ROLLS = { key: 'rolls', label: 'Rolls', type: 'number', placeholder: '1' };
const EXTRA_ROLL = { key: 'extraRollChance', label: 'Extra roll chance', type: 'number', placeholder: '0', help: '0.25 = 25% chance of one additional roll.' };

// A call to a named loot table (mob types, zones).
const lootCall = (label, defaultChance, help) => ({
  key: 'loot', label, type: 'group', columns: 2, help,
  fields: [
    { key: 'table', label: 'Loot table', type: 'ref', kind: 'lootTables' },
    { key: 'chance', label: 'Chance to roll', type: 'number', placeholder: String(defaultChance), help: `0.5 = 50%. Blank = ${defaultChance}.` },
    ROLLS, EXTRA_ROLL,
  ],
});

// Per-damage-type stats: in bonuses (gear, buffs, class abilities) and on monsters, NPCs and mob types.
const DAMAGE_TYPES_FIELD = {
  key: 'damageTypes', label: 'Damage types', type: 'json', rows: 3,
  placeholder: '{ "fire": { "resistance": 0.25 }, "physical": { "reduction": 1 }, "slashing": { "bonus": 1, "multiplier": 0.1 } }',
  help: `Keys: ${Object.keys(DAMAGE_TYPES).join(', ')}, or physical / magical / all. Stats: bonus (+flat damage dealt), multiplier (0.1 = +10% dealt), resistance (0.25 = −25% taken; negative = weak), reduction (flat, subtracted from each hit taken).`,
};

// Monsters and NPCs: their own damage-type strengths and weaknesses (added to their mob type's).
CREATURE.push({ ...DAMAGE_TYPES_FIELD, label: 'Damage types (own, added to its mob type\'s)' });

// Extra combat stats any "bonuses" group can carry.
const COMBAT_MODS = [
  { key: 'accuracy', label: 'Hit chance', type: 'number', placeholder: '0', help: '0.02 = +2% to hit.' },
  { key: 'dodge', label: 'Dodge', type: 'number', placeholder: '0', help: '0.02 = attackers −2% to hit.' },
  { key: 'damage', label: 'Damage', type: 'number', placeholder: '0', help: 'Flat extra damage per hit.' },
  { key: 'critChance', label: 'Crit chance', type: 'number', placeholder: '0', help: '0.05 = +5% (everyone starts at 5%).' },
  { key: 'critDamage', label: 'Crit damage', type: 'number', placeholder: '0', help: '0.25 = crits do 225% instead of 200%.' },
  { key: 'critResist', label: 'Crit resist', type: 'number', placeholder: '0', help: 'Subtracted from attackers\' crit damage (0.5 = their 200% crits do 150%).' },
  { key: 'critAvoidance', label: 'Crit avoidance', type: 'number', placeholder: '0', help: 'Subtracted from attackers\' crit chance (0.03 = −3%).' },
  { key: 'healingAbsorption', label: 'Healing absorption', type: 'number', placeholder: '0', help: 'Healing received: more HP from every heal on this character and from natural recovery (0.1 = +10%; negative for diseases). It adds to the healer’s bonus healing.' },
  { key: 'healing', label: 'Bonus healing', type: 'number', placeholder: '0', help: 'More HP from every heal this character casts or uses (0.1 = +10%).' },
  { key: 'luck', label: 'Luck', type: 'number', placeholder: '0', help: 'Characters: chance of an extra roll on loot (0.05 = 5%).' },
  { key: 'threat', label: 'Threat', type: 'number', placeholder: '0', help: 'Characters: added to every fight\'s threat roll (+1 = more or tougher enemies; a drawback for strong gear). Negative = stealthier.' },
  { key: 'fleeChance', label: 'Flee chance', type: 'number', placeholder: '0', help: 'Added to the chance of fleeing a battle (0.1 = +10%; the base is 70%, −10% per enemy fighting you).' },
  { key: 'handSize', label: 'Opening hand', type: 'number', placeholder: '0', help: 'Extra cards drawn at the start of every battle.' },
  { key: 'exploreBonus', label: 'Explore bonus', type: 'number', placeholder: '0', help: 'Chance an Explore counts twice toward travel distances (the party\'s best).' },
  { key: 'initiative', label: 'Starting AP', type: 'number', placeholder: '0', help: 'Added to initiative: the most AP a battle can start with (10 at average DEX and PER).' },
  { key: 'apPerRound', label: 'AP per round', type: 'number', placeholder: '0', help: 'Added to the AP gained each round (10 at average AGI and PER; 0.5 = half an AP).' },
  { key: 'physicalPower', label: 'Weapon damage', type: 'number', placeholder: '0', help: 'Added to the weapon/Basic Attack damage multiplier (0.05 = +5%; ×1 at average STR).' },
  { key: 'spellPower', label: 'Spell power', type: 'number', placeholder: '0', help: 'Added to the spell and magical damage multiplier (0.05 = +5%; ×1 at average INT).' },
  { key: 'physicalResist', label: 'Resist physical debuffs', type: 'number', placeholder: '0', help: 'Added to the chance to resist a physical debuff (0.05 = +5%; CON 20 gives 10%).' },
  { key: 'magicResist', label: 'Resist magical debuffs', type: 'number', placeholder: '0', help: 'Added to the chance to resist a magical debuff (0.05 = +5%; CHA 20 gives 10%).' },
  { key: 'hpRegen', label: 'HP regeneration', type: 'number', placeholder: '0', help: 'Extra HP recovered per Explore or journey.' },
  { key: 'mpRegen', label: 'MP regeneration', type: 'number', placeholder: '0', help: 'Extra MP recovered per Explore or journey (half of it each battle round).' },
  DAMAGE_TYPES_FIELD,
];

// Monsters and NPCs: their own combat bonuses (hit chance, dodge, damage, crits…).
CREATURE.push({ key: 'bonuses', label: 'Combat bonuses', type: 'group', columns: 2, fields: COMBAT_MODS.filter((f) => f.key !== 'damageTypes' && f.key !== 'luck') });

// ---- Special actions (cards) ----

// Stances a thing teaches, and an alternate starting stance (gear, class abilities, monsters/NPCs).
const STANCE_FIELDS = (showIf) => [
  { key: 'stances', label: 'Teaches stances', type: 'refList', kind: 'stances', showIf, help: 'Extra stances it can Shift into in battle (everyone knows Balanced, Offensive and Defensive).' },
  { key: 'startingStance', label: 'Starting stance', type: 'ref', kind: 'stances', showIf, help: 'Starts battles in this stance instead of Balanced (one is picked at random if several things give one).' },
];

// A list of special actions with copies: decks (monsters/NPCs), gear and class abilities.
const actionList = (key, label, help, showIf) => ({
  key, label, type: 'list', itemLabel: 'Card', help, showIf,
  newItem: () => ({ action: '', count: 1 }),
  normalizeItem: (x) => (typeof x === 'string' ? { action: x, count: 1 } : x),
  fields: [
    { key: 'action', label: 'Special action', type: 'ref', kind: 'actions', required: true },
    { key: 'count', label: 'Copies', type: 'number', placeholder: '1' },
  ],
});

// ---- Behaviors (how it picks actions in battle; see combat/behaviors.js) ----

const hasParam = (key) => (b) => (BEHAVIORS[b?.type]?.params ?? []).some((p) => p.key === key);
const behaviorsField = (help) => ({
  key: 'behaviors', label: 'Behaviors (battle AI)', type: 'list', itemLabel: 'Behavior',
  help: help ?? 'A ranked list: each turn the first behavior that comes up (its chance) and finds something to do picks the action. If none does: advance on a random enemy, then an attack card, then a basic attack. With no list at all, it also flees at 20% HP.',
  newItem: () => ({ type: 'engage', target: 'random' }),
  fields: [
    { key: 'type', label: 'Behavior', type: 'select', options: Object.keys(BEHAVIORS), required: true, rerender: true,
      help: Object.entries(BEHAVIOR_GROUPS).map(([g, label]) => `${label}: ${Object.entries(BEHAVIORS).filter(([, d]) => d.group === g).map(([k, d]) => `${k} (${d.label})`).join(', ')}`).join(' · ') },
    { key: 'chance', label: 'Chance %', type: 'number', placeholder: '100', help: 'How often it applies when it could. Otherwise the next behavior is tried.' },
    { key: 'hp', label: 'HP %', type: 'number', placeholder: '20', showIf: hasParam('hp') },
    { key: 'target', label: 'Target', type: 'select', options: Object.keys(TARGET_RULES), showIf: hasParam('target'), help: Object.entries(TARGET_RULES).map(([k, v]) => `${k}: ${v}`).join(' · ') },
    { key: 'tag', label: 'Card tag', type: 'select', options: Object.keys(ACTION_TAGS), showIf: hasParam('tag'), help: Object.entries(ACTION_TAGS).map(([k, v]) => `${k}: ${v}`).join(' · ') },
    { key: 'stance', label: 'Stance', type: 'ref', kind: 'stances', showIf: hasParam('stance') },
    { key: 'card', label: 'Card', type: 'ref', kind: 'actions', showIf: hasParam('card'), help: 'The card to play whenever it\'s in hand and has a target.' },
    { key: 'switch', label: 'Switch targets', type: 'bool', showIf: hasParam('switch'), help: 'Also leave a fight for a better target.' },
    { key: 'rank', label: 'Elite or boss', type: 'select', options: ['elite', 'boss'], showIf: hasParam('rank') },
    { key: '_summary', label: 'Reads as', type: 'computed', render: (b, db) => el('span', { class: 'field-help' }, describeBehavior(b, db)) },
  ],
});

// ---- Procs ----

const procsField = (help, showIf) => ({
  key: 'procs', label: 'Procs', type: 'list', itemLabel: 'Proc', showIf, help,
  newItem: () => ({ name: '', on: 'hit', chance: 0.1, effects: [] }),
  fields: [
    { key: 'name', label: 'Name', type: 'text', placeholder: 'Ember Burst' },
    { key: 'on', label: 'Triggers', type: 'select', options: Object.keys(PROC_TRIGGERS), required: true,
      help: Object.entries(PROC_TRIGGERS).map(([k, v]) => `${k}: ${v}`).join(' · ') },
    { key: 'chance', label: 'Chance', type: 'number', placeholder: '1', help: '0.15 = 15%. Blank = always.' },
    { key: 'conditions', label: 'Only if', type: 'json', array: true, rows: 2,
      placeholder: '[{ "type": "locationTag", "tag": "outdoor" }]',
      help: 'Optional conditions, e.g. locationTag (where the fight is), creatureTag with "target": "self" or "other", equippedTag, flag, chance…' },
    { key: 'effects', label: 'Effects', type: 'json', array: true, rows: 3,
      placeholder: '[{ "type": "damage", "amount": [2, 4] }]',
      help: `Types: ${Object.entries(PROC_EFFECTS).map(([k, v]) => `${k} (${v.about})`).join(' · ')}. "amount" is a number or [min, max]; "target" is "other" or "self".` },
    { key: '_summary', label: 'Reads as', type: 'computed', render: (proc, db) => el('span', { class: 'field-help' }, describeProc(proc, db)) },
  ],
});

// ---- Gear ----

const ITEM_FIELDS = [
  { key: 'type', label: 'Item type', type: 'select', options: Object.keys(ITEM_TYPES), placeholder: 'misc (default)', rerender: true, help: 'Sets the Inventory section.' },
  { key: 'slot', label: 'Gear slot', type: 'select', options: Object.keys(SLOT_TYPES), required: true, showIf: (i) => i.type === 'gear' },
  { key: 'set', label: 'Gear set', type: 'ref', kind: 'itemSets', showIf: (i) => i.type === 'gear', help: 'The matching set this piece belongs to (Content → Gear sets). Wearing several different pieces of a set gives its tier bonuses.' },
  { key: 'riderBonuses', label: 'Rider bonuses', type: 'json', rows: 2, placeholder: '{ "accuracy": 0.03, "attributes": { "strength": 1 } }', showIf: (i) => i.slot === 'saddle', help: 'A saddle: bonuses for whoever rides the mount, while Mounted. Its normal Bonuses go to the mount itself.' },
  { key: 'mountCapacity', label: 'Extra seats', type: 'number', placeholder: '0', showIf: (i) => i.slot === 'saddle', help: 'Seats this saddle adds to its mount for fast travel (negative takes seats away).' },
  { key: 'material', label: 'Material', type: 'select', placeholder: 'None (jewelry, trinkets)', showIf: (i) => i.type === 'gear',
    options: Object.entries(MATERIALS).filter(([k]) => k !== 'none').map(([value, m]) => ({ value, label: `${m.label}: ${m.about}` })),
    help: "Sets encumbrance (level × weight: metal heavy, leather/wood/bone medium, cloth light) and how stats count toward the gear's level: on metal, defensive stats count less and others more; on cloth the reverse. Level, encumbrance and arcana are worked out from the stats and shown in game." },
  {
    key: 'bonuses', label: 'Bonuses while equipped', type: 'group', columns: 2, showIf: (i) => i.type === 'gear',
    fields: [
      { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
      { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
      ...COMBAT_MODS,
      {
        key: 'attributes', label: 'Attributes', type: 'group', columns: 4,
        fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })),
      },
    ],
  },
  {
    key: 'attack', label: 'Weapon attack', type: 'group', columns: 2, showIf: (i) => i.type === 'gear',
    help: 'Replaces the Basic Attack while equipped (main hand wins over off hand). Leave blank for non-weapons.',
    fields: [
      { key: 'name', label: 'Name', type: 'text', placeholder: 'Slash' },
      { key: 'damage', label: 'Damage [min, max]', type: 'json', array: true, rows: 1, placeholder: '[2, 4]' },
      { key: 'ranged', label: 'Ranged', type: 'bool', help: 'Can hit any enemy. Unticked = melee: only your melee target, or an enemy targeting you.' },
      { key: 'damageType', label: 'Damage type', type: 'select', options: Object.keys(DAMAGE_TYPES), placeholder: 'bludgeoning (default)' },
      { key: 'hits', label: 'Hits per Attack', type: 'number', min: 1, placeholder: '1', help: 'Separate attack rolls per Attack action (2 = a two-headed rat). Each can hit, miss or crit on its own.' },
    ],
  },
  procsField('Special effects with a chance to trigger in battle while this is equipped.', (i) => i.type === 'gear'),
  { key: 'buffs', label: 'Grants buffs', type: 'refList', kind: 'buffs', showIf: (i) => i.type === 'gear', help: 'Ongoing buffs the wearer has while this is equipped.' },
  { key: 'partyBuffs', label: 'Party aura buffs', type: 'refList', kind: 'buffs', showIf: (i) => i.type === 'gear', help: 'Ongoing buffs every pet and hired companion in the party has while this is equipped (e.g. a Shepherd\'s Bell).' },
  actionList('actions', 'Special actions', 'Cards the wearer can put in their deck while this is equipped.', (i) => i.type === 'gear'),
  ...STANCE_FIELDS((i) => i.type === 'gear'),
];

// ---- Buffs ----

const BUFF_FIELDS = [
  ID, NAME, ICON, IMAGE, DESC,
  { key: 'kind', label: 'Kind', type: 'select', options: Object.keys(BUFF_KINDS), required: true, rerender: true, help: 'Sets the icon border: buff = green, neutral = yellow, debuff = red.' },
  { key: 'debuffType', label: 'Debuff type', type: 'select', options: Object.keys(DEBUFF_TYPES), placeholder: 'physical (default)', showIf: (b) => b.kind === 'debuff', help: 'Physical debuffs are resisted with CON ÷ 200 (20 CON = 10%); magic ones with CHA ÷ 200.' },
  { key: 'stackLimit', label: 'Stack limit', type: 'number', placeholder: '1', help: 'How many stacks it can build up. Blank = 1. 0 = unlimited.' },
  {
    key: 'duration', label: 'Duration', type: 'group', columns: 2,
    help: 'Rounds also tick down outside battle each time the character regenerates (Explore, travel). Ongoing = until its source is removed (e.g. gear).',
    fields: [
      { key: 'type', label: 'Type', type: 'select', options: Object.keys(DURATION_TYPES), required: true, rerender: true },
      { key: 'amount', label: 'Amount', type: 'number', placeholder: '1', help: 'Rounds, combats, or minutes (real time).', showIf: (d) => d.type && d.type !== 'ongoing' },
    ],
  },
  { key: 'onExpire', label: 'When the timer runs out', type: 'select', options: ['stack', 'all'], placeholder: 'stack (default)', help: 'stack = lose one stack (timer restarts) · all = lose every stack.' },
  {
    key: 'bonuses', label: 'Stat changes (per stack)', type: 'group', columns: 2, help: 'Use negative numbers for debuffs.',
    fields: [
      { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
      { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
      ...COMBAT_MODS,
      { key: 'attributes', label: 'Attributes', type: 'group', columns: 4,
        fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })) },
    ],
  },
  procsField('Procs while the buff is active (fire once per trigger, whatever the stacks). The "round" trigger is good for poison or regeneration.'),
];

export const KIND_FIELDS = {
  locations: [
    ID, NAME, ICON, IMAGE,
    { ...DESC, help: 'Shown when the player arrives.' },
    { key: 'explorable', label: 'Not explorable', type: 'bool', invert: true,
      help: 'A place to visit and leave (a guild hall, a shop): no Explore button, its encounters never happen, and travel from it is immediate.' },
    { key: 'hooks', label: 'Event hooks', type: 'json', rows: 5,
      placeholder: '[{ "id": "welcome", "on": "enter", "once": true, "npc": "npc_id", "text": "…" }, { "on": "leave", "to": "village", "block": true, "conditions": [{ "type": "notVisited", "location": "training_ground" }], "text": "…" }]',
      help: 'Things that happen on entering or leaving. Each: "on" (enter | leave), optional "from" / "to" (location ids), "conditions" (e.g. visited / notVisited), "once", "text" (with "npc" it\'s shown as their line), "effects", and for leave hooks "block" (the party stays here).' },
    { key: 'npcs', label: 'NPCs here', type: 'refList', kind: 'npcs', help: 'NPCs who are always here: each gets a 💬 Talk button (their quests, training and shop), no Explore needed.' },
    { key: 'objects', label: 'Room objects here', type: 'refList', kind: 'objects', help: 'Things in this place the party can interact with (a notice board, a well…): shown in the sidebar with a 🖐️ Interact button.' },
    {
      key: 'connections', label: 'Connections', type: 'list', itemLabel: 'Connection',
      help: 'Places the player can travel to from here. Unless "Always available" is ticked, a connection only opens after the player completes a discovery (path) encounter in this location\'s Explore table that leads there. Distance = how many times they must Explore here before they can go. Connections are one-way, so give the other location a connection back.',
      newItem: () => ({ id: '', distance: 1 }),
      normalizeItem: (c) => (typeof c === 'string' ? { id: c } : c), // older files list plain ids
      fields: [
        { key: 'id', label: 'Location', type: 'ref', kind: 'locations', required: true },
        { key: 'distance', label: 'Distance (Explores)', type: 'number', placeholder: '0' },
        { key: 'alwaysAvailable', label: 'Always available', type: 'bool', help: 'Shown in the Travel menu from the start, with no discovery encounter needed (e.g. the way back to where you came from).' },
        { key: 'oneWay', label: 'One way', type: 'bool', help: 'Normally, unlocking the way back (its discovery or an openPath) opens this way too. Tick to need this way\'s own discovery.' },
        { key: 'conditions', label: 'Only while', type: 'json', array: true, rows: 1, placeholder: '[{ "type": "overhead", "isle": "st_rookery_isle", "over": "st_thunder_downs" }]',
          help: 'The connection is open only while these pass, whatever else would open it (a floating isle overhead, a camp there this season).' },
      ],
    },
    {
      key: 'encounters', label: 'Explore table', type: 'list', itemLabel: 'Encounter',
      help: 'Explore picks one of these at random. Higher weight = more likely.',
      newItem: () => ({ id: '', weight: 1 }),
      fields: [
        { key: 'id', label: 'Encounter', type: 'ref', kind: 'encounters', required: true },
        { key: 'weight', label: 'Weight', type: 'number', placeholder: '1' },
        conditions(),
      ],
    },
    { key: 'sanctuary', label: 'Sanctuary', type: 'bool', help: 'Resting here is free (no time units). The party can be changed here, and the errand stash collected.' },
    { key: 'drift', label: 'Drift (floating isle course)', type: 'json', rows: 2, placeholder: '{ "cycle": 6, "over": { "st_thunder_downs": [1, 2] }, "doubleInStates": ["gathering_storm"] }',
      help: 'A floating isle: over which places it passes on which days of its cycle (game days; each save has its own sky). Ways up and down use the "overhead" condition.' },
    { key: 'level', label: 'Level (errands)', type: 'number', placeholder: 'the zone\'s', help: 'Overrides the zone\'s level for errands sent here.' },
    { key: 'lawless', label: 'Lawless', type: 'bool', help: 'The zone\'s kill-reputation rules (e.g. the City Guard\'s) don\'t apply here: a fighting pit, a thieves\' den.' },
    { key: 'dungeon', label: 'Endless Dungeon floor', type: 'bool', help: 'One of the Endless Dungeon\'s random floors: runs descend into these (see dungeon.js). Fights here get harder the deeper the run.' },
    {
      key: 'tavern', label: 'Tavern (hire companions)', type: 'group', columns: 2,
      help: 'Makes this a Tavern: the party can hire these companions here (they return here when their contract ends or they fall).',
      fields: [
        { key: 'name', label: 'Tavern name', type: 'text', placeholder: 'The Rusty Flagon' },
        { key: 'companions', label: 'Companions for hire', type: 'refList', kind: 'companions' },
      ],
    },
    { key: 'zone', label: 'Zone', type: 'ref', kind: 'zones', help: "Monsters killed here can roll on the zone's loot table." },
    { key: 'emptyText', label: 'Nothing-found text', type: 'textarea', rows: 2 },
    GATHERING,
    effects('onEnter', 'On arrival', 'Applied every time the player arrives. '),
  ],

  encounters: [
    ID,
    { key: 'type', label: 'Type', type: 'select', required: true, rerender: true, options: Object.keys(encounterTypes) },
    { key: 'text', label: 'Text', type: 'textarea', rows: 4 },
    { key: 'npc', label: 'NPC speaking', type: 'ref', kind: 'npcs', showIf: (e) => e.type === 'story' || e.type === 'storyChallenge',
      help: 'Shown in the sidebar while the scene lasts.' },
    ...STORY_CHALLENGE_FIELDS,
    { key: 'to', label: 'Leads to', type: 'ref', kind: 'locations', required: true, showIf: (e) => e.type === 'path' },
    { key: 'waves', label: 'Waves (more enemies after the first fall)', type: 'json', array: true, showIf: (e) => e.type === 'battle',
      placeholder: '[{ "monsters": ["legion_thrall", "legion_thrall"] }, { "mobTable": "infernal_legion" }]',
      help: 'A siege: when the last enemy falls, the next wave joins at once (the party keeps its HP and gets a full turn\'s AP). Each wave is fixed "monsters" or a "mobTable" (rolled with threat, like the first wave).' },
    { key: 'mobTable', label: 'Mob tables (scale with the party)', type: 'refList', kind: 'mobTables', rerender: true, showIf: (e) => e.type === 'battle',
      help: 'The preferred way to build a fight: shared, themed monster tables (5+ monsters across many levels, an elite about one in seven). Pick one, or two for a mix (fey + living plants). Rows below are added to them.' },
    {
      key: 'table', label: 'Extra monster rows (scale with the party)', type: 'list', itemLabel: 'Monster',
      showIf: (e) => e.type === 'battle',
      help: 'The fight is built from the party\'s threat level: party levels + a random −3…+5. Monsters are rolled from this table (each costs its level, ×2 elite, ×5 boss); spare threat adds more monsters or levels them up. Use variations on one theme. Leave empty to use the fixed list below.',
      newItem: () => ({ id: '', weight: 1 }),
      fields: [
        { key: 'id', label: 'Monster', type: 'ref', kind: 'monsters', required: true },
        { key: 'weight', label: 'Weight', type: 'number', placeholder: '1' },
      ],
    },
    { key: 'first', label: 'Always includes', type: 'ref', kind: 'monsters', showIf: (e) => e.type === 'battle' && (e.table?.length || e.mobTable?.length),
      help: 'This monster always starts the fight (e.g. the boss of a lair); it still uses up threat, and the rest is rolled from the table.' },
    { key: 'stranger', label: 'Random stranger', type: 'json', rows: 1, placeholder: 'true, or { "races": ["human", "elf"] }', showIf: (e) => e.type === 'story',
      help: 'Rolls a random playable race, gender (male or female, none for a genderless race) and name when the encounter starts. Text and choices can use {name}, {race}, {Race}, {they}, {them}, {their}, {They}, {Their}, {man}. A choice with the effect { "type": "recruitStranger", "level": 0 } makes them a new party member.' },
    { key: 'pacing', label: 'Pacing', type: 'select', options: ['', 'immediate'], placeholder: 'normal',
      help: 'Immediate: a zone-wide story beat meant to fire as soon as its conditions are met (like a zone-state change), left out of the rule that story encounters average about twice the weight of a location\'s always-available ones.' },
    { key: 'provoked', label: 'Provoked (fights even friends)', type: 'bool', showIf: (e) => e.type === 'battle',
      help: 'This battle happens because the party did something (caught stealing, an insult), so it comes up even if the monsters\' faction is set to not attack them at the party\'s standing.' },
    { key: 'threatBonus', label: 'Threat bonus', type: 'number', placeholder: '0', showIf: (e) => e.type === 'battle' && (e.table?.length || e.mobTable?.length),
      help: 'Added to the threat: positive = harder (e.g. a boss lair), negative = easier.' },
    { key: 'fixed', label: 'Special fixed line-up', type: 'bool', showIf: (e) => e.type === 'battle' && !e.table?.length && !e.mobTable?.length,
      help: 'Tick for the occasional scripted fight that really needs exactly these monsters (scripts/audit-encounters.mjs then skips it). Every other fight should use mob tables.' },
    {
      key: 'monsters', label: 'Fixed monsters', type: 'list', itemLabel: 'Monster',
      showIf: (e) => e.type === 'battle' && !e.table?.length && !e.mobTable?.length,
      help: 'A scripted fight: always exactly these monsters, at their own level.',
      newItem: () => ({ id: '', count: 1 }),
      fields: [
        { key: 'id', label: 'Monster', type: 'ref', kind: 'monsters', required: true },
        { key: 'count', label: 'How many', type: 'number', placeholder: '1' },
      ],
    },
    { key: 'monster', label: 'Monster (older format)', type: 'ref', kind: 'monsters', showIf: (e) => e.type === 'battle' && e.monster },
    { key: 'npcs', label: 'NPC opponents', type: 'refList', kind: 'npcs', showIf: (e) => e.type === 'battle',
      help: 'NPCs who fight the party (alone, or alongside the monsters above): sparring partners, arena teams, rivals.' },
    { key: 'duel', label: 'One on one', type: 'bool', showIf: (e) => e.type === 'battle',
      help: 'The player picks one PC to fight alone: no pets, companions, escorts or summoned creatures. Losing knocks the fighter out (1 HP) instead of felling the party.' },
    { key: 'noOutsideHealing', label: 'No outside healing', type: 'bool', showIf: (e) => e.type === 'battle',
      help: 'Healing items (potions, food that heals…) can\'t be used in this fight. The fighters\' own abilities and gear still work.' },
    { key: 'startBuffs', label: 'Start with buffs', type: 'json', rows: 1, placeholder: '[{ "buff": "pit_chained", "side": "player" }]', showIf: (e) => e.type === 'battle',
      help: 'Buffs or debuffs everyone on a side ("player" or "enemy") starts the fight with: a rule of the fight (chained, blindfolded, the crowd behind the enemy).' },
    { key: 'bannedTags', label: 'Banned card tags', type: 'json', rows: 1, placeholder: '["Ranged", "Spell"]', showIf: (e) => e.type === 'battle',
      help: 'The party can\'t use cards or items with these tags (Ranged, Spell, Heal, Area…). "Ranged" also stops a ranged weapon\'s basic attack.' },
    { key: 'dailyRules', label: 'Daily rules', type: 'json', rows: 3, placeholder: '{ "key": "pit_challenge", "conditions": [], "options": [{ "name": "Chained", "about": "−10 AGI", "startBuffs": [{ "buff": "pit_chained", "side": "player" }], "bannedTags": [], "onVictory": [] }] }', showIf: (e) => e.type === 'battle',
      help: 'While the conditions hold, one option is the rule of the day (the same all day for every encounter with the same key): its start buffs, banned tags and extra on-victory effects apply.' },
    { key: 'challenge', label: 'Challenge battle', type: 'bool', showIf: (e) => e.type === 'battle',
      help: 'Training bouts, arena matches, PvP: when it ends everyone is restored to how they were before (HP, MP, buffs, nobody Dead). XP and On victory / On defeat still apply; no loot, kills, reputation or gear wear, and losing doesn\'t send the party Home.' },
    effects('onVictory', 'On victory', 'Applied when the player wins (monster rewards are given separately). ', (e) => e.type === 'battle'),
    effects('onDefeat', 'On defeat', 'Applied when the party loses (before waking up at Home, unless it\'s a challenge battle). ', (e) => e.type === 'battle'),
    { key: 'once', label: 'Only happens once', type: 'bool' },
    { key: 'blocking', label: 'Blocking', type: 'select', options: [{ value: true, label: 'Yes: must be answered first' }, { value: false, label: 'No: Explore and Travel stay available' }],
      placeholder: 'Auto: blocking unless a choice is a plain way out ("Move on")',
      help: 'A blocking encounter must be answered before the party can Explore or travel on. A non-blocking one shows Explore and the Travel menu beside its choices, so the player can walk away in one click.' },
    { ...GATHERING, showIf: (e) => e.type === 'story' },
    { key: 'objects', label: 'Room objects', type: 'refList', kind: 'objects', showIf: (e) => e.type === 'story',
      help: 'Things in this scene the party can interact with from the sidebar while it\'s open (e.g. a forge in a smithy). Leaving the object goes back to this encounter.' },
    ICON, IMAGE,
    conditions('conditions', 'Conditions', 'When this encounter can happen. '),
    effects('effects', 'Effects on start'),
    {
      key: 'choices', label: 'Choices', type: 'list', itemLabel: 'Choice',
      showIf: (e) => e.type === 'story',
      help: 'Buttons the player can pick. With no choices, a Continue button is shown.',
      newItem: () => ({ label: '' }),
      fields: [
        { key: 'label', label: 'Button label', type: 'text', required: true },
        { key: 'text', label: 'Result text', type: 'textarea', rows: 2 },
        { key: 'next', label: 'Then continue to', type: 'ref', kind: 'encounters' },
        { key: 'tu', label: 'TU cost', type: 'number', placeholder: '0', help: 'Time Units the party leader spends to pick this (put the cost in the label too, e.g. "(1 TU)").' },
        conditions('conditions', 'Show only if'),
        effects('effects', 'Effects'),
      ],
    },
  ],

  monsters: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'rank', label: 'Rank', type: 'select', options: ['elite', 'boss'], placeholder: 'normal (default)',
      help: 'Elite: ×2 HP, MP, XP and level gains, +1 starting card, costs 2× its level in threat. Boss: ×5, +2 starting cards and +1 per round, costs 5×, at most one per fight. Give them a name and their own cards/procs (bosses: try a "bloodied" proc).' },
    { key: 'unique', label: 'Unique (at most one per fight)', type: 'bool', help: 'Bosses always are. Use for named elites.' },
    ...CREATURE,
    FACTION, KILL_REP,
    { key: 'type', label: 'Mob type', type: 'ref', kind: 'mobTypes', help: "Its type's loot table is rolled when it dies. Blank = its race's mob type." },
    {
      key: 'loot', label: 'Built-in loot', type: 'group', columns: 2,
      help: 'Its own loot table, rolled when it dies.',
      fields: [ROLLS, EXTRA_ROLL, lootEntries(), lootOdds],
    },
    { key: 'extraLoot', label: 'Extra loot', type: 'json', array: true, rows: 2, placeholder: '[{ "table": "pristine_wolf_pelt", "chance": 0.25 }]',
      help: 'More loot calls, each rolled separately when it dies ("table" or "entries", "chance", "rolls", "extraRollChance"). E.g. a rare drop on top of a guaranteed trophy.' },
    { key: 'rides', label: 'Rides (mount)', type: 'ref', kind: 'monsters', help: 'It comes into battle on this creature and starts Mounted; when its mount falls it is thrown and fights on foot.' },
    { key: 'typeLootChance', label: 'Type loot chance (override)', type: 'number', placeholder: 'from type', help: "Blank = the mob type's chance. 0 = never." },
    { key: 'raceLootChance', label: 'Race loot chance (override)', type: 'number', placeholder: 'from race', help: "Blank = the race's chance. 0 = never." },
    { key: 'zoneLootChance', label: 'Zone loot chance (override)', type: 'number', placeholder: 'from zone', help: "Blank = the zone's chance. 0 = never." },
    { key: 'globalLootChance', label: 'Global loot chance (override)', type: 'number', placeholder: 'from tables', help: "Blank = each global table's own chance. 0 = never." },
    procsField('Special abilities with a chance to trigger in battle (e.g. a venomous bite).'),
    behaviorsField(),
    { ...SKILL_LOOT, label: 'Combat-gathering loot (overrides its race and type)' },
    { key: 'buffs', label: 'Innate buffs', type: 'refList', kind: 'buffs', help: 'Ongoing buffs it always has.' },
    actionList('deck', 'Deck', 'Its special actions in battle: it draws 3 at the start and 1 each round.'),
    ...STANCE_FIELDS(),
    effects('rewards', 'Rewards', 'Applied when defeated. '),
  ],

  items: [
    ID, NAME, ICON, IMAGE,
    { key: 'rarity', label: 'Rarity', type: 'select', options: Object.keys(RARITIES), placeholder: 'common (default)' },
    ...ITEM_FIELDS,
    { key: 'skillBonuses', label: 'Skill bonuses', type: 'json', rows: 1, placeholder: '{ "foraging": 1 }', showIf: (i) => i.type === 'gear',
      help: 'Extra skill levels while equipped (any skill: a bonus level lets them use it).' },
    { key: 'freeSkillUses', label: 'Free skill uses a day', type: 'json', rows: 1, placeholder: '{ "foraging": 1 }', showIf: (i) => i.type === 'gear', help: 'Uses of each skill per game day that cost no TU while this is worn (gathering, combat gathering, crafting, Call Companion, Resurrection…).' },
    { key: 'trainedSkillBonuses', label: 'Trained-skill bonuses', type: 'json', rows: 1, placeholder: '{ "mining": 1, "fishing": 1 }', showIf: (i) => i.type === 'gear', help: 'Like Skill bonuses, but only for skills the wearer has trained at least one level in (for broad +1-to-every-skill pieces).' },
    { key: 'craft', label: 'Crafting odds while worn', type: 'json', rows: 1, placeholder: '{ "blacksmithing": { "masterwork": 0.02, "loss": -0.03 } }', showIf: (i) => i.type === 'gear',
      help: 'Per crafting skill (or "all"): "success", "masterwork", "loss" (lose the components on a failure) and "extra" (one more from the same materials), added while the wearer crafts. 0.02 = +2%.' },
    { key: 'twoHanded', label: 'Two-handed', type: 'bool', showIf: (i) => i.type === 'gear' && i.slot === 'main_hand',
      help: 'Needs both hands: equipping it takes the off-hand item off (and equipping an off-hand item takes it off).' },
    { key: 'repairSkill', label: 'Repaired with', type: 'ref', kind: 'skills', showIf: (i) => i.type === 'gear',
      help: `The crafting skill that repairs it when it breaks. Blank = by slot: ${Object.entries(REPAIR_SKILL_BY_SLOT).map(([k, v]) => `${k} → ${v}`).join(', ')}.` },
    { key: 'breakChance', label: 'Break chance per battle', type: 'number', placeholder: String(BREAK_CHANCE), showIf: (i) => i.type === 'gear',
      help: '0–1. Each worn piece rolls this after every battle (0.005 = 0.5%). A break adds 1 Taint; broken gear stays equipped but gives nothing until repaired.' },
    { key: 'sockets', label: 'Gem sockets (fixed)', type: 'json', array: true, rows: 1, placeholder: '["red", "white"]', showIf: (i) => i.type === 'gear',
      help: `Colors: ${Object.keys(GEM_COLORS).join(', ')}. Blank = random for each piece by rarity (${Object.entries(SOCKETS_BY_RARITY).map(([k, [a, b]]) => `${k} ${a}–${b}`).join(', ')}; common none).` },
    {
      key: 'gem', label: 'Gemstone', type: 'group', columns: 2, showIf: (i) => i.type === 'gem',
      help: 'Fits sockets of its color; primary colors (red, yellow, blue) also fit the secondary colors they make; white fits any but black; only black fits black.',
      fields: [
        { key: 'color', label: 'Color', type: 'select', options: Object.keys(GEM_COLORS), required: true },
        { key: 'tier', label: 'Uncut: tier', type: 'number', placeholder: '1', help: '1–3: which cut patterns cut it (Apprentice level 1, Journeyman 4, Master 7).' },
        { key: 'cuts', label: 'Uncut: cuts into', type: 'json', rows: 2, placeholder: '{ "brilliant": "ruby", "cabochon": "cabochon_ruby", "step": "step_ruby", "rose": "rose_ruby", "trillion": "trillion_ruby" }',
          help: 'Makes this an uncut stone: the gem each cut (brilliant, cabochon, step, rose, trillion) makes of it.' },
        { key: 'weaponDamage', label: '+ Weapon damage', type: 'number', placeholder: '0', help: 'Added to the attack damage of a weapon it is socketed in.' },
        { key: 'procChance', label: '+ Proc chance', type: 'number', placeholder: '0', help: '0–1, added to every proc of the item it is in (0.05 = +5%).' },
        { key: 'taintReduction', label: 'Taint reduction', type: 'number', placeholder: '0', help: 'Lowers the gear\'s Taint for repairs.' },
        { key: 'bonuses', label: 'Stat bonuses', type: 'json', rows: 2, placeholder: '{ "attributes": { "strength": 2 }, "hp": 3 }', help: 'Same shape as gear bonuses.' },
      ],
    },
    {
      key: 'pattern', label: 'Pattern (recipe)', type: 'group', columns: 2, showIf: (i) => i.type === 'pattern',
      help: 'Crafting costs the skill\'s TU. One roll: at the pattern\'s level 5% fail and lose the components, 25% fail and keep them, 70% success (or "success chance"), of which 1% is a masterwork. Per skill level above: −1% lose, +5% success, +1% masterwork. Per level below (patterns can be learned early): +5% lose, −10% success, −1% masterwork.',
      fields: [
        { key: 'skill', label: 'Crafting skill', type: 'ref', kind: 'skills', required: true },
        { key: 'level', label: 'Skill level needed', type: 'number', placeholder: '1' },
        { key: 'result', label: 'Makes', type: 'ref', kind: 'items', required: false, help: 'Blank for an enchantment or a gem-cut pattern.' },
        { key: 'count', label: 'How many', type: 'number', placeholder: '1' },
        { key: 'successChance', label: 'Success chance', type: 'number', placeholder: '0.7' },
        { key: 'cut', label: 'Gem cut (instead of "Makes")', type: 'select', options: ['', 'brilliant', 'cabochon', 'step', 'rose', 'trillion'],
          help: 'A Jewelcrafting cut pattern: cuts any uncut stone of its tier this way (the stone is the component). Leave "Makes" blank.' },
        { key: 'tier', label: 'Cut: stone tier', type: 'number', placeholder: '1' },
        {
          key: 'components', label: 'Components', type: 'list', itemLabel: 'Component',
          newItem: () => ({ item: '', count: 1 }),
          fields: [
            { key: 'item', label: 'Item', type: 'ref', kind: 'items', required: true },
            { key: 'count', label: 'Count', type: 'number', placeholder: '1' },
          ],
        },
        {
          key: 'optional', label: 'Optional components', type: 'list', itemLabel: 'Optional',
          help: 'The player can add these for a better result: extra bonuses (gear), charges, a gear modifier ("of the Wolf"), or better odds (success, masterwork, less loss).',
          newItem: () => ({ item: '', count: 1, name: '' }),
          fields: [
            { key: 'item', label: 'Item', type: 'ref', kind: 'items', required: true },
            { key: 'count', label: 'Count', type: 'number', placeholder: '1' },
            { key: 'name', label: 'Name prefix', type: 'text', placeholder: 'Fanged', help: 'Added to the result\'s name.' },
            { key: 'charges', label: '+ charges', type: 'number', placeholder: '0' },
            { key: 'bonuses', label: '+ bonuses', type: 'json', rows: 1, placeholder: '{ "attributes": { "strength": 1 } }' },
            { key: 'success', label: '+ success chance', type: 'number', placeholder: '0', help: '0.1 = +10% to succeed (better odds only: with no name, bonuses or charges, the plain item is made).' },
            { key: 'masterwork', label: '+ masterwork chance', type: 'number', placeholder: '0' },
            { key: 'loss', label: '± lose-components chance', type: 'number', placeholder: '0', help: '−0.02 = 2% less likely to lose the components on a failure.' },
            { key: 'modifier', label: 'Gives gear modifier', type: 'ref', kind: 'gearModifiers', help: 'The finished gear gets this modifier (e.g. "of the Wolf" → "Leather Cap of the Wolf"). Leave the name prefix blank then.' },
          ],
        },
        { key: 'masterwork', label: 'Custom masterwork', type: 'json', rows: 1, placeholder: '{ "bonuses": { "hp": 2 }, "charges": 1 }',
          help: 'Blank = gear: every stat ×1.5, rounded up (proc chances too), one rarity higher; usable items: +1 charge instead; anything else: no masterwork. Set this to replace that (for any item): these bonuses/charges are added, and it is one rarity higher.' },
      ],
    },
    { key: 'value', label: 'Value', type: 'number', placeholder: '0', showIf: (i) => i.type !== 'currency',
      help: 'Price in the main currency (Gold). Shops sell it for this by default and buy it for a share of it. 0/blank = can\'t be sold.' },
    { key: 'sellOnly', label: 'Only good for selling', type: 'bool', showIf: (i) => ['misc', 'crafting'].includes(i.type),
      help: 'Shops\' "Sell all useless items" sells it. Items whose description says "Of no use but its value" count too (the house wording); validation warns if anything needs the item.' },
    DESC,
    { key: 'charges', label: 'Charges', type: 'number', placeholder: '1', help: 'Uses before it runs out (each use spends one).' },
    { key: 'consumable', label: 'Consumable (destroyed at 0 charges)', type: 'bool', help: 'Items of type "consumable" are consumable by default; tick for others (e.g. a crumbling wand). Untick = kept when empty.' },
    {
      key: 'use', label: 'Use ability', type: 'group', columns: 2,
      help: 'Leave Effects empty for an item that can\'t be used. Gear can only be used while equipped.',
      fields: [
        { key: 'when', label: 'Usable', type: 'select', options: Object.keys(USE_WHEN), placeholder: 'anywhere (default)' },
        { key: 'target', label: 'Target', type: 'select', options: Object.keys(USE_TARGETS), placeholder: 'self (default)', help: 'Enemy targets only work in battle.' },
        { key: 'cost', label: 'AP cost in battle', type: 'number', placeholder: '5' },
        { key: 'effects', label: 'Effects', type: 'json', array: true, rows: 3, placeholder: '[{ "type": "heal", "amount": [6, 10] }]',
          help: 'Battle effects (heal, damage, restoreMp, gainAp, addBuff, removeBuff, text; "target": "self" or "other") or story effects (giveItem, setFlag, giveXp, rollLoot, gainPet, hurt, startEncounter…).' },
        conditions('conditions', 'Only usable if', 'E.g. only at one place: { "type": "atLocation", "location": "watch_tower" }. Outside these, the Use button is greyed out.'),
        { key: 'blockedText', label: 'Message when not usable', type: 'text', placeholder: 'It needs a high vantage point.', help: 'Shown when the conditions above don\'t pass.' },
      ],
    },
    {
      key: 'ripens', label: 'Ripens (usable after a wait)', type: 'group', columns: 2,
      help: 'Each copy can only be used this many days (real time) after the party got it: an egg that hatches, a wine that ages. The inventory shows how long is left.',
      fields: [
        { key: 'days', label: 'Days', type: 'number', placeholder: '7' },
        { key: 'waitText', label: 'Message while waiting', type: 'text', placeholder: "The egg isn't ready to hatch yet." },
      ],
    },
  ],

  // Shared threat tables for battle encounters (see src/engine/mobTables.js).
  mobTables: [
    ID, NAME,
    { key: 'description', label: 'Notes', type: 'textarea', rows: 2, help: 'For you only: the theme and the level range it covers.' },
    {
      key: 'entries', label: 'Monsters', type: 'list', itemLabel: 'Monster',
      help: 'At least 5 different monsters, spread from low to high level so fights stay fair at any party level, with an elite about one in seven. When a new zone raises the intended level, add tougher variants here.',
      newItem: () => ({ id: '', weight: 1 }),
      fields: [
        { key: 'id', label: 'Monster', type: 'ref', kind: 'monsters', required: true },
        { key: 'weight', label: 'Weight', type: 'number', placeholder: '1' },
      ],
    },
  ],

  // Hidden from players: only used by admins.
  lootTables: [
    ID, NAME,
    { key: 'description', label: 'Notes', type: 'textarea', rows: 2, help: 'For you only; players never see loot tables.' },
    lootEntries('Each roll picks one entry, weighted. Use "Nothing" entries to set the odds of no drop.'),
    lootOdds,
    {
      key: 'global', label: 'Global drop', type: 'group', columns: 3,
      help: `Set a chance to make this a global table: it's rolled for every monster killed anywhere (like zone loot, but game-wide). Typical: ${DEFAULT_GLOBAL_LOOT_CHANCE} (1%). Leave blank for a normal table.`,
      fields: [
        { key: 'chance', label: 'Chance per kill', type: 'number', placeholder: 'not global' },
        ROLLS, EXTRA_ROLL,
        { key: 'minLevel', label: 'Monster level from', type: 'number', placeholder: 'any', help: "Only monsters of at least this level roll it (the monster's level, not the party's)." },
        { key: 'maxLevel', label: 'Monster level up to', type: 'number', placeholder: 'any' },
      ],
    },
  ],

  mobTypes: [
    ID, NAME, DESC,
    lootCall('Type loot', DEFAULT_TYPE_LOOT_CHANCE, 'Every monster of this type rolls on this table when killed (with this chance).'),
    { key: 'extraLoot', label: 'Extra loot', type: 'json', array: true, rows: 2, placeholder: '[{ "table": "crafting_patterns", "chance": 0.05 }]',
      help: 'More loot calls for every monster of this type, each rolled separately ("table" or "entries", "chance", "rolls").' },
    SKILL_LOOT,
    { ...DAMAGE_TYPES_FIELD, label: 'Damage types (all monsters of this type)', help: `Inherent strengths and weaknesses, e.g. beasts: { "fire": { "resistance": -0.25 } }. ${DAMAGE_TYPES_FIELD.help}` },
  ],

  zones: [
    ID, NAME, DESC,
    { key: 'level', label: 'Level', type: 'number', placeholder: '0', help: 'The zone\'s intended level. Errands use it: travel there costs 1 TU + 1 per 4 levels, and a PC below this level may turn back on the road (5% + 10% per level short).' },
    lootCall('Zone loot', DEFAULT_ZONE_LOOT_CHANCE, 'Every monster killed in this zone rolls on this table (usually a small chance).'),
    { key: 'killReputation', label: 'Kill reputation (law)', type: 'json', array: true, rows: 3,
      placeholder: '[{ "faction": "city_guard", "amount": -60, "mobTypes": ["humanoid"], "exceptFactions": ["nestors_bandits"] }]',
      help: 'Killing creatures here changes standing with a faction (e.g. a city watch). Filters: "mobTypes", "factions" (only these), "exceptFactions".' },
    { key: 'stateRules', label: 'State rules', type: 'json', array: true, rows: 3, placeholder: '[{ "state": "clan_war", "conditions": [{ "type": "factionStat", "faction": "steppe_khural", "stat": "feud", "min": 70 }] }]',
      help: 'States that follow the party\'s standings: the first rule whose conditions pass picks the zone\'s state (none = the default state).' },
  ],

  npcs: [ID, NAME, ICON, IMAGE, DESC, ...CREATURE, procsField('Special abilities with a chance to trigger in battle.'), behaviorsField(),
    { key: 'trains', label: 'Trains classes', type: 'refList', kind: 'classes', help: 'Talking to this NPC in a story encounter shows a 🎓 Train button.' },
    conditions('trainsConditions', 'Trains only once', 'Optional: the Train button only shows once these pass, e.g. { "type": "quest", "quest": "…", "status": "done" }.'),
    { key: 'greeting', label: 'Greeting', type: 'textarea', rows: 2, help: 'Shown when the party talks to this NPC at a location (see the location\'s "NPCs here").' },
    {
      key: 'greetings', label: 'Greetings by situation', type: 'list', itemLabel: 'Greeting',
      help: 'Optional: other greetings for other situations. The first whose conditions pass is used instead of the Greeting above.',
      newItem: () => ({ conditions: [], text: '' }),
      fields: [conditions('conditions', 'When'), { key: 'text', label: 'Greeting', type: 'textarea', rows: 2, required: true }],
    },
    { key: 'hostileEncounter', label: 'When hostile, start', type: 'ref', kind: 'encounters',
      help: 'A battle encounter to start when this NPC\'s faction hates the party (e.g. the NPC plus allies rolled from a table). Blank = they fight alone.' },
    {
      key: 'teachesSkills', label: 'Teaches skills', type: 'group', columns: 2,
      help: 'A skill trainer: talking to them shows 📚 Learn Skills. Each level costs gold (goldPerLevel × the level, paid when started) and TU (10 × the level), paid over as many visits as it takes. No level cap: levels from classes, gear and potions are bonuses on top and do not change the cost.',
      fields: [
        { key: 'skills', label: 'Skills', type: 'refList', kind: 'skills' },
        { key: 'goldPerLevel', label: 'Gold per level', type: 'number', placeholder: '15' },
      ],
    },
    FACTION, KILL_REP,
    {
      key: 'shop', label: 'Shop', type: 'group', columns: 2,
      help: 'Makes this NPC a shopkeeper: talking to them shows a 🛒 Shop button. Leave Items empty for no shop.',
      fields: [
        { key: 'currency', label: 'Currency', type: 'ref', kind: 'items', help: 'An item of type "currency". Blank = Gold.' },
        { key: 'sellRate', label: 'Buys at (share of value)', type: 'number', placeholder: '0.5', help: '0.5 = pays half an item\'s value.' },
        { key: 'buys', label: 'Only sells (never buys)', type: 'bool', invert: true, help: 'Tick for a shop that won\'t buy the party\'s items.' },
        { key: 'greeting', label: 'Greeting', type: 'textarea', rows: 2 },
        {
          key: 'rotating', label: "Today's wares (rotating stock)", type: 'group', columns: 2,
          help: 'Besides the items below (always in stock), each day the shop rolls this loot table and sells what comes up that day, at item value. Use "nothing" entries to make good finds occasional, and entry "conditions" for reputation-only wares.',
          fields: [
            { key: 'table', label: 'Loot table', type: 'ref', kind: 'lootTables' },
            { key: 'rolls', label: 'Rolls per day', type: 'number', placeholder: '3' },
          ],
        },
        {
          key: 'items', label: 'Items for sale', type: 'list', itemLabel: 'Item',
          newItem: () => ({ item: '' }),
          fields: [
            { key: 'item', label: 'Item', type: 'ref', kind: 'items', required: true },
            { key: 'price', label: 'Price', type: 'number', placeholder: "item's value" },
            { key: 'stock', label: 'Stock', type: 'number', placeholder: 'unlimited', help: 'Total the shop will ever sell.' },
            conditions('conditions', 'Only offered if', 'e.g. a reputation requirement. '),
          ],
        },
      ],
    },
    { key: 'offersQuests', label: 'Offers quests', type: 'refList', kind: 'quests', help: 'Talking to this NPC in a story encounter shows a 📜 Quests button where the party can accept these.' },
    { key: 'dailyQuests', label: 'Daily quests', type: 'group', fields: [
      { key: 'quests', label: 'Pool', type: 'refList', kind: 'quests', help: 'Each day this NPC offers a few of these, picked at random (the same all day). Make them "Repeatable: daily" so they come round again.' },
      { key: 'count', label: 'How many per day', type: 'json', placeholder: '1', help: 'A number (2), or a range [1, 2] for a different number each day.' },
    ] },
    { key: 'completesQuests', label: 'Completes quests', type: 'refList', kind: 'quests', help: 'The party turns these in to this NPC. A quest no NPC lists here is turned in to whoever offered it.' },
    { key: 'buffs', label: 'Innate buffs', type: 'refList', kind: 'buffs', help: 'Ongoing buffs it always has.' },
    actionList('deck', 'Deck', 'Its special actions if it fights.'), ...STANCE_FIELDS()],

  buffs: BUFF_FIELDS,

  tags: [ID, NAME, { key: 'description', label: 'Notes', type: 'textarea', rows: 2, help: 'What this tag means, for you and the AI generator.' }],

  actions: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'type', label: 'Type', type: 'select', options: Object.keys(ACTION_TYPES), required: true, help: 'Icon border: attack = red, defense = green, utility = grey.' },
    { key: 'cost', label: 'AP cost', type: 'number', placeholder: '5', help: 'Basic Attack costs 10, Advance 5, Flee 7.' },
    { key: 'mp', label: 'MP cost', type: 'number', placeholder: '0', help: 'Spells: also costs this much MP. Without enough MP the card can\'t be played.' },
    { key: 'physical', label: 'Physical (DEX makes it cheaper)', type: 'bool' },
    { key: 'target', label: 'Target', type: 'select', options: Object.keys(ACTION_TARGETS), placeholder: 'attack: engaged · others: self',
      help: 'engaged = melee: your melee target, or an enemy targeting you · enemy = any enemy (ranged) · self · ally = you or anyone on your side (heals, blessings: effects without their own "target" land on the chosen ally).' },
    { key: 'tags', label: 'Extra tags', type: 'json', array: true, rows: 1, placeholder: '["Fire"]', help: 'Tags are worked out from the effects automatically (see below); add any extra ones here. Behaviors can look for cards by tag.' },
    { key: '_tags', label: 'Tags', type: 'computed', render: (def, db) => el('span', { class: 'field-help' }, actionTags(db, def).join(' · ') || 'none') },
    { key: 'requiresStance', label: 'Needs stance', type: 'refList', kind: 'stances', help: 'Only playable in one of these stances (e.g. spells that need Focused).' },
    { key: 'requiresEquipped', label: 'Needs equipped', type: 'refList', kind: 'tags', help: 'Only playable with gear that has one of these tags equipped (e.g. shield). Monsters and NPCs count their own tags.' },
    { key: 'effects', label: 'Effects', type: 'json', array: true, rows: 4, placeholder: '[{ "type": "strike", "multiplier": 1.5 }]',
      help: `In order. "strike" = a weapon attack with the Basic Attack's hit chance and damage ("multiplier", "accuracy", "bonus"); it triggers hit procs; "flanked": { "multiplier": 2.5 } = more damage against a target fighting two or more melee opponents (Backstab). "advance" = the target becomes your melee target (e.g. a lunge). "taunt" = you become the target's melee target (it turns to fight you). Also: ${Object.keys(PROC_EFFECTS).join(', ')} ("amount", "target": "other" or "self", "buff").` },
  ],

  classes: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'maxLevel', label: 'Max level', type: 'number', placeholder: '0', help: '0 or blank = unlimited levels.' },
    conditions('conditions', 'Training requires', 'Trainers only train this class when these are met, e.g. { "type": "reputation", "faction": "greenwood_village", "min": "friendly" }. '),
    {
      key: 'attributePoints', label: 'Attribute points (every level)', type: 'list', itemLabel: 'Grant',
      help: 'Gained each time the class is trained (usually 2 points in total). Blank = 2 random points.',
      newItem: () => ({ random: true, points: 1 }),
      fields: [
        { key: 'attribute', label: 'Specific attribute', type: 'select', options: Object.keys(ATTRIBUTES), rerender: true, showIf: (g) => !g.from?.length && !g.random },
        { key: 'from', label: 'Or a random one of', type: 'checks', options: Object.entries(ATTRIBUTES).map(([k, v]) => ({ value: k, label: v.short })), showIf: (g) => !g.attribute && !g.random },
        { key: 'random', label: 'Or any random attribute', type: 'bool', rerender: true, showIf: (g) => !g.attribute && !g.from?.length },
        { key: 'points', label: 'Points', type: 'number', placeholder: '1' },
      ],
    },
    {
      key: 'abilities', label: 'Abilities', type: 'list', itemLabel: 'Ability',
      help: 'Received at a class level, optionally again every N levels. Stat boosts add up each time; procs and buffs apply once.',
      newItem: () => ({ name: '', level: 1 }),
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Toughness' },
        { key: 'level', label: 'First at class level', type: 'number', placeholder: '1' },
        { key: 'every', label: 'Repeat every N levels', type: 'number', placeholder: 'never', help: 'e.g. 3 = levels 1, 4, 7… Blank = once.' },
        { key: 'description', label: 'Description', type: 'textarea', rows: 2 },
        {
          key: 'skills', label: 'Skills', type: 'list', itemLabel: 'Skill',
          help: 'Skill levels this ability gives (× times received, so a repeating ability keeps raising them).',
          newItem: () => ({ skill: '', levels: 1 }),
          fields: [
            { key: 'skill', label: 'Skill', type: 'ref', kind: 'skills', required: true },
            { key: 'levels', label: 'Levels', type: 'number', placeholder: '1' },
          ],
        },
        {
          key: 'bonuses', label: 'Stat boosts', type: 'group', columns: 2,
          fields: [
            { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
            { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
            ...COMBAT_MODS,
            { key: 'attributes', label: 'Attributes', type: 'group', columns: 4,
              fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })) },
          ],
        },
        { key: 'conditions', label: 'Stat boosts only if', type: 'json', array: true, rows: 2, placeholder: '[{ "type": "equippedTag", "tag": "thrown" }]',
          help: 'Optional, e.g. equippedTag or creatureTag (self). Location conditions don\'t apply to stat boosts; use a proc for that.' },
        procsField('Procs this ability gives.'),
        { key: 'buffs', label: 'Grants buffs', type: 'refList', kind: 'buffs', help: 'Ongoing buffs while you have this ability.' },
        actionList('actions', 'Special actions', 'Cards for the player\'s deck. Repeating abilities give these copies again each time.'),
        ...STANCE_FIELDS(),
      ],
    },
  ],
  quests: [
    ID, NAME,
    { key: 'category', label: 'Category', type: 'text', placeholder: 'The White Hunt',
      suggest: (db) => [...new Set(Object.values(db.quests ?? {}).map((q) => q.category).filter(Boolean))].sort(),
      help: 'The storyline it belongs to (shown on the quest card). The quest log groups by zone, not by this.' },
    { key: 'zone', label: 'Zone', type: 'ref', kind: 'zones', required: true,
      help: 'Its section in the quest log: the zone the work happens in. The current zone\'s quests show first.' },
    { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions',
      showIf: (q) => q.repeatable === 'daily' || q.repeatable === 'weekly',
      help: 'Daily and weekly quests: the faction they work for. They get their own section at the bottom of the quest log.' },
    ICON, IMAGE, DESC,
    { key: 'offerText', label: 'Offer text', type: 'textarea', rows: 2, help: 'What the NPC says when the party accepts.' },
    { key: 'completeText', label: 'Completion text', type: 'textarea', rows: 2, help: 'What the NPC says when the party turns it in.' },
    {
      key: 'goals', label: 'Goals', type: 'list', itemLabel: 'Goal', required: true,
      help: 'All goals must be completed (in any order) before the quest can be turned in.',
      newItem: () => ({ type: 'kill', count: 1 }),
      fields: [
        { key: 'type', label: 'Goal type', type: 'select', required: true, rerender: true, options: Object.keys(GOAL_TYPES),
          help: 'kill: defeat monsters · gather: have items (handed over on turn-in) · escort: an NPC joins until you reach a place · deliver: carry an item to a place and hand it over with a button there · use: use an item · win: win a battle or succeed at a Story Challenge (one, or any of a list) · classLevel: the main character reaches a class level · encounter: have an encounter (optionally with an NPC in the party) · progress: advanced only by a questProgress effect (e.g. an encounter choice); give it a Goal text' },
        { key: 'monster', label: 'Monster', type: 'ref', kind: 'monsters', showIf: (g) => g.type === 'kill', help: 'Pick a monster, or a mob type and/or race below.', rerender: true },
        { key: 'mobType', label: '…or any monster of mob type', type: 'ref', kind: 'mobTypes', showIf: (g) => g.type === 'kill' && !g.monster },
        { key: 'race', label: '…of race', type: 'ref', kind: 'races', showIf: (g) => g.type === 'kill' && !g.monster, help: 'Only monsters of this race count (e.g. Wolf). Works alone or together with a mob type.' },
        { key: 'faction', label: '…of faction', type: 'ref', kind: 'factions', showIf: (g) => g.type === 'kill' && !g.monster, help: 'Only monsters of this faction count (e.g. any of Nestor\'s Bandits). Works alone or with a mob type/race.' },
        { key: 'item', label: 'Item', type: 'ref', kind: 'items', showIf: (g) => g.type === 'gather' || g.type === 'use' || g.type === 'deliver' },
        { key: 'npc', label: 'NPC to escort', type: 'ref', kind: 'npcs', showIf: (g) => g.type === 'escort', help: 'Joins the party when the quest is accepted and fights beside it. The quest fails if they are killed or the party is defeated.' },
        { key: 'to', label: 'Destination', type: 'ref', kind: 'locations', showIf: (g) => g.type === 'escort' },
        { key: 'location', label: 'Deliver at', type: 'ref', kind: 'locations', showIf: (g) => g.type === 'deliver', help: 'Arriving here with the item shows a button that hands it over. Give the item to the party in the quest\'s On accept.' },
        { key: 'button', label: 'Button text', type: 'text', placeholder: 'Deliver the …', showIf: (g) => g.type === 'deliver', help: 'e.g. Drop off the satchel' },
        { key: 'deliverText', label: 'Hand-over text', type: 'textarea', rows: 2, showIf: (g) => g.type === 'deliver', help: 'Shown in the log when the item is handed over.' },
        { key: 'effects', label: 'Hand-over effects (JSON)', type: 'json', showIf: (g) => g.type === 'deliver', help: 'Optional effects when it is handed over, e.g. a reputation change.' },
        { key: 'location', label: 'At location (optional)', type: 'ref', kind: 'locations', showIf: (g) => g.type === 'use', help: 'Blank = uses anywhere count.' },
        { key: 'encounter', label: 'Encounter', type: 'ref', kind: 'encounters', showIf: (g) => g.type === 'encounter' || (g.type === 'win' && !g.encounters?.length),
          help: 'win: a battle (won) or a Story Challenge (succeeded) after the quest is accepted; challenge battles count too. encounter: counts each time it happens after the quest is accepted.' },
        { key: 'encounters', label: '…or any of these encounters', type: 'refList', kind: 'encounters', showIf: (g) => g.type === 'win' && !g.encounter,
          help: 'A win of any of them counts (leave Encounter blank).' },
        { key: 'distinct', label: 'Each counts once', type: 'bool', showIf: (g) => g.type === 'win' && g.encounters?.length, help: 'e.g. "succeed at 4 different exercises": winning the same one again doesn\'t count.' },
        { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', showIf: (g) => g.type === 'factionStat' },
        { key: 'stat', label: 'Stat', type: 'text', showIf: (g) => g.type === 'factionStat', help: 'The faction stat\'s id (e.g. clues). How many = the value needed; what the party already has counts.' },
        { key: 'class', label: 'Class (optional)', type: 'ref', kind: 'classes', showIf: (g) => g.type === 'classLevel', help: 'Blank = any class. How many = the class level needed. The main character\'s classes count, even ones trained before the quest.' },
        { key: 'withNpc', label: 'Only with this NPC in the party', type: 'ref', kind: 'npcs', showIf: (g) => g.type === 'encounter', help: 'Optional, e.g. the NPC you are escorting.' },
        { key: 'count', label: 'How many', type: 'number', placeholder: '1', showIf: (g) => g.type !== 'escort' },
        { key: 'keep', label: 'Party keeps the items', type: 'bool', showIf: (g) => g.type === 'gather', help: 'Unticked = the items are handed over on turn-in.' },
        { key: 'text', label: 'Goal text (optional)', type: 'text', placeholder: 'e.g. Wolves thinned out', help: 'Replaces the automatic description in the Quests screen.' },
      ],
    },
    {
      key: 'rewards', label: 'Rewards', type: 'list', itemLabel: 'Reward',
      help: 'Given when the quest is turned in. Other effect types can be added in the JSON view.',
      newItem: () => ({ type: 'giveItem', item: '', count: 1 }),
      fields: [
        { key: 'type', label: 'Reward type', type: 'select', required: true, rerender: true, options: Object.keys(effectTypes) },
        { key: 'item', label: 'Item', type: 'ref', kind: 'items', showIf: (r) => r.type === 'giveItem' },
        { key: 'count', label: 'Count', type: 'number', placeholder: '1', showIf: (r) => r.type === 'giveItem' },
        { key: 'scale', label: 'XP (× baseline)', type: 'number', placeholder: '1', showIf: (r) => r.type === 'giveXp', help: 'A multiple of the quest XP baseline (average party level × 4): 0.5 easy, 1 normal, up to 5 for the hardest quests.' },
        { key: 'buff', label: 'Buff', type: 'ref', kind: 'buffs', showIf: (r) => r.type === 'addBuff' },
        { key: 'stacks', label: 'Stacks', type: 'number', placeholder: '1', showIf: (r) => r.type === 'addBuff' },
        { key: 'table', label: 'Loot table', type: 'ref', kind: 'lootTables', showIf: (r) => r.type === 'rollLoot' },
        { key: 'rolls', label: 'Rolls', type: 'number', placeholder: '1', showIf: (r) => r.type === 'rollLoot' },
        { key: 'flag', label: 'Flag', type: 'text', showIf: (r) => r.type === 'setFlag' || r.type === 'clearFlag' },
        { key: 'days', label: 'Clears itself after (game days)', type: 'number', placeholder: 'never', showIf: (r) => r.type === 'setFlag', help: 'Blank: the flag stays set. A number: it unsets itself after that many game days (e.g. a shop that comes back).' },
        { key: 'text', label: 'Text', type: 'textarea', rows: 2, showIf: (r) => r.type === 'text' },
        { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', showIf: (r) => r.type === 'reputation' },
        { key: 'amount', label: 'Reputation (+/−)', type: 'number', showIf: (r) => r.type === 'reputation' },
        { key: 'talent', label: 'Talent', type: 'ref', kind: 'talents', showIf: (r) => r.type === 'unlockTalent' },
        { key: 'amount', label: 'Extra talent grid rows (older)', type: 'number', placeholder: '1', showIf: (r) => r.type === 'talentSlot', help: 'Older reward: each adds a row to the talent grid (a column once the rows are all added). Use talentGrid instead.' },
        { key: 'rows', label: 'Extra talent grid rows', type: 'number', placeholder: '0', showIf: (r) => r.type === 'talentGrid', help: 'Very rare: the grid grows by this many rows (3 extra at most).' },
        { key: 'columns', label: 'Extra talent grid columns', type: 'number', placeholder: '0', showIf: (r) => r.type === 'talentGrid', help: 'Very rare: the grid grows by this many columns (3 extra at most).' },
      ],
    },
    {
      key: 'timeLimit', label: 'Time limit (optional)', type: 'group', columns: 2,
      help: 'The quest fails if it is not turned in within this time. Blank = no limit. A failed quest can be accepted again.',
      fields: [
        { key: 'amount', label: 'Amount', type: 'number', placeholder: 'no limit' },
        { key: 'unit', label: 'Unit', type: 'select', options: Object.keys(TIME_UNITS), placeholder: 'minutes' },
      ],
    },
    { key: 'repeatable', label: 'Repeatable', type: 'select', placeholder: 'Never', rerender: true,
      options: [{ value: 'immediately', label: 'Immediately' }, { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'flag', label: 'When flag reset' }],
      help: 'When it can be taken again after it is turned in. Immediately: straight away. Daily: the next day. Weekly: from next Monday. When flag reset: turning it in sets the flag below, and it comes back once something clears that flag (a "clearFlag" effect).' },
    { key: 'repeatFlag', label: 'Repeat flag', type: 'text', placeholder: 'e.g. wolf_cull_done', showIf: (q) => q.repeatable === 'flag', required: true,
      help: 'Set when the quest is turned in. Clear it (effect { "type": "clearFlag", "flag": "…" }) to offer the quest again.' },
    { key: 'inOrder', label: 'Goals in order', type: 'bool', help: 'Each goal only counts once every goal above it is done (e.g. gather herbs, then bring the escort home).' },
    { key: 'stayInZone', label: 'Fail if the party leaves zone', type: 'ref', kind: 'zones', help: 'Optional. The quest fails if the party travels to a location outside this zone.' },
    conditions('conditions', 'Available only if', 'When NPCs offer it, e.g. { "type": "quest", "quest": "wolf_cull" } for a follow-up. '),
    effects('onAccept', 'On accept', 'Applied when the party accepts (e.g. hand them a quest item). '),
  ],
  factions: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'zone', label: 'Primary zone', type: 'ref', kind: 'zones', help: 'Where the faction mostly is. The Reputation page groups factions by it.' },
    { key: 'startingReputation', label: 'Starting reputation', type: 'number', placeholder: '0',
      help: '−10000 to 10000. Ranks: −10000 Arch-nemesis · −5000 Enemy · −3000 Hated (hostile) · −1000 Disliked · 0 Neutral · 1000 Friendly · 3000 Honored · 5000 Close Ally · 10000 Champion.' },
    { key: 'peacefulAt', label: 'Won\'t attack the party from', type: 'select', options: ['neutral', 'friendly', 'honored', 'close_ally', 'champion'], placeholder: 'never (always fights)',
      help: 'From this standing, battle encounters made only of this faction\'s monsters don\'t come up, except battles marked "Provoked" (caught stealing, insults…).' },
    { key: 'hideReputation', label: 'Hide reputation', type: 'bool', help: 'Show only this faction\'s stats (e.g. a Clues counter) on the Reputation screen, not a reputation bar. For mysteries and other non-factions.' },
    { key: 'stats', label: 'Tracked stats', type: 'json', array: true, rows: 6,
      placeholder: '[{ "id": "suspicion", "name": "Suspicion", "icon": "👁️", "max": 100, "warnAt": 75, "decay": { "amount": 5, "per": "day" }, "limit": { "text": "…", "effects": [], "resetTo": 0 } }]',
      help: 'Extra values this faction keeps on the party, shown under its reputation on the Factions screen. Change one with the effect { "type": "factionStat", "faction", "stat", "amount" }; test it with the condition of the same name ("min"/"max"). At "max" its "limit" happens (text + effects) and it resets. "rise": { "amount", "per", "whileFlag", "plusPerFlag": [flags] } creeps it up over real time, 1 faster for each listed flag that is set; "onGain": [effects] runs once for each point it goes up.' },
  ],
  skills: [
    ID, NAME, ICON, IMAGE,
    { key: 'type', label: 'Skill type', type: 'select', options: Object.keys(SKILL_TYPES), placeholder: 'other (default)', rerender: true,
      help: Object.entries(SKILL_TYPES).map(([k, v]) => `${k}: ${v.about}`).join(' · ') },
    DESC,
    { key: 'tu', label: 'TU per use', type: 'number', placeholder: '1' },
    { key: 'verb', label: 'Doing-word', type: 'text', placeholder: 'foraging', help: 'For log lines like "You spend some time foraging".', showIf: (s) => s.type === 'gathering' || s.type === 'combatGathering' },
    {
      key: 'use', label: 'When used', type: 'group', columns: 2, showIf: (s) => (s.type ?? 'other') === 'other',
      help: 'Other skills are used from the character\'s Skills tab.',
      fields: [
        { key: 'mp', label: 'MP cost', type: 'number', placeholder: '0' },
        { key: 'chance', label: 'Success chance', type: 'number', placeholder: '1', help: '0.5 = 50% at level 1.' },
        { key: 'chancePerLevel', label: '+ chance per level', type: 'number', placeholder: '0' },
        { key: 'text', label: 'Success text', type: 'text' },
        { key: 'failText', label: 'Failure text', type: 'text' },
        { key: 'effects', label: 'Effects', type: 'json', array: true, rows: 3, placeholder: '[{ "type": "summonCompanion", "battles": 3 }]',
          help: 'On the user: heal, addBuff, restoreMp… or story effects (giveItem…), summonCompanion, or revive (a Dead party member). On a target: damage, or attack, a real attack roll: { "type": "attack", "name": "thrown knife", "damage": [1, 3], "damageType": "piercing", "ranged": true, "accuracy": 0.05 }.' },
      ],
    },
  ],
  companions: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'greeting', label: 'Greeting', type: 'textarea', rows: 2, help: 'Shown when the party talks to them at a tavern, before hiring.' },
    RACE,
    { key: 'gender', label: 'Gender', type: 'select', options: ['male', 'female'] },
    { key: 'level', label: 'Level', type: 'number', placeholder: '0' },
    { key: 'attributes', label: 'Attributes', type: 'json', rows: 1, placeholder: '{ "strength": 26, "constitution": 24 }', help: 'Anything left out is 20 (average).' },
    { key: 'primaryAttributes', label: 'Primary attributes', type: 'checks', options: Object.entries(ATTRIBUTES).map(([key, info]) => ({ value: key, label: info.short, title: key })),
      help: 'Tick three: the companion trains classes that raise them and prefers gear that adds to them. None ticked = its three highest attributes.' },
    { key: 'home', label: 'Home', type: 'ref', kind: 'locations', help: 'Where it goes to recover when it falls, and waits to rejoin. Blank = its tavern, else where it joined.' },
    { key: 'classes', label: 'Class levels', type: 'json', rows: 1, placeholder: '{ "warrior": 1 }', help: 'Trained when they join (random attribute gains, like the player\'s).' },
    { key: 'skills', label: 'Skill levels', type: 'json', rows: 1, placeholder: '{ "foraging": 1 }', help: 'Companions start with only these (the Leadership 1 from game.json is for the starting character only), and the player can\'t train them.' },
    { key: 'equipment', label: 'Starting gear', type: 'refList', kind: 'items', help: 'Gear they wear when they join. Companions manage their own gear: they replace it with better pieces they find as they level up.' },
    { key: 'levelPoints', label: 'Unspent level points', type: 'number', placeholder: '0' },
    behaviorsField('How they fight (the game runs companions; the player can\'t change this). Auto-battle stop behaviors are ignored. Blank = heal when hurt, engage, special attacks, basic attacks.'),
    {
      key: 'hire', label: 'Hiring', type: 'group', columns: 3, help: 'At a tavern that lists them. Days are real-time days.',
      fields: [
        { key: 'price', label: 'Price', type: 'number', placeholder: '0' },
        { key: 'currency', label: 'Currency', type: 'ref', kind: 'items', help: 'Blank = Gold.' },
        { key: 'days', label: 'Contract (days)', type: 'number', placeholder: '3' },
      ],
    },
    { key: 'outlaw', label: 'Outlaw', type: 'bool', help: 'Killing it never breaks a zone\'s law (e.g. the City Guard\'s kill-reputation rule): smugglers, cultists, pirates.' },
    { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', help: 'With enough reputation they join for free, and stay while it lasts.' },
    { key: 'freeAt', label: 'Joins free at', type: 'select', options: ['friendly', 'honored', 'close_ally', 'champion'], placeholder: 'honored (default)' },
    { key: 'freeHint', label: 'How to get them for good', type: 'textarea', help: 'Shown on the hire screen until they join for free: a hint at the (hard) way to win them over for good, e.g. their quest line. Give the companion an NPC of the same id with "offersQuests" so they can hand out those quests while you talk to them at the tavern.' },
  ],
  pets: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'monster', label: 'Creature', type: 'ref', kind: 'monsters', required: true, help: 'Its stats, attack, cards and innate buffs (at the pet\'s level).' },
    { key: 'bodyType', label: 'Body type', type: 'ref', kind: 'bodyTypes', help: 'Decides which gear slots it has. Blank = no gear.' },
    { key: 'level', label: 'Starting level', type: 'number', placeholder: 'the creature\'s level' },
    {
      key: 'mount', label: 'Mount', type: 'group', columns: 2,
      help: 'Makes it a mount: its PC starts battles Mounted (moves with it; Dismount to fight on foot), and the party can fast travel when mounts carry everyone.',
      fields: [
        { key: 'capacity', label: 'Carries (riders)', type: 'number', placeholder: '1' },
        { key: 'bonuses', label: 'Rider bonuses while mounted', type: 'json', rows: 1, placeholder: '{ "accuracy": 0.05 }' },
        { key: 'flying', label: 'Flying (encounters can offer flying options)', type: 'bool' },
        { key: 'minLevel', label: 'Grows into a mount at pet level', type: 'number', placeholder: '0', help: 'Until then it carries no one (a foal, a griffon chick).' },
        { key: 'travelDiscount', label: 'Travel discount', type: 'json', rows: 1, placeholder: '{ "zones": ["sundered_steppe"], "amount": 1 }', help: 'Shortens every route in those zones while a party member rides it.' },
      ],
    },
  ],
  races: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'playable', label: 'Playable (choose it for a new character)', type: 'bool' },
    { key: 'unlock', label: 'Unlocked by reputation', type: 'json', placeholder: '{ "faction": "silver_court", "rank": "champion" }',
      help: 'For a race that is not playable from the start: once any of the player\'s characters reaches this rank with this faction (default Champion), every new character of that player can choose this race.' },
    { key: 'genderless', label: 'Genderless (no gender to choose)', type: 'bool', help: 'Characters of this race have no gender: character creation skips the choice, and random strangers of this race are "they".' },
    { key: 'mobType', label: 'Mob type', type: 'ref', kind: 'mobTypes', help: 'Creatures of this race have this mob type (loot, damage weaknesses) unless they set their own.' },
    {
      key: 'attributes', label: 'Base attributes', type: 'group', columns: 4, help: 'Starting attributes for player characters; base attributes for creatures of this race (their own override). Blank = 20.',
      fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '20', title: `${key}: ${info.about}` })),
    },
    { key: 'deck', label: 'Cards', type: 'json', array: true, rows: 2, placeholder: '[{ "action": "lunge", "count": 2 }]', help: 'Special-action cards every creature of this race has (players: in their deck).' },
    { key: 'bonuses', label: 'Bonuses', type: 'json', rows: 2, placeholder: '{ "xpGain": 0.05 }', help: 'Like gear bonuses: attributes, hp, accuracy, dodge, damage, critChance, critDamage, luck, xpGain (0.05 = +5% XP), threat (+1 = tougher fights), damageTypes.' },
    lootCall('Race loot', DEFAULT_RACE_LOOT_CHANCE, "Every creature of this race rolls on this table when killed (with this chance), as well as its mob type's table. E.g. wolves drop fangs and pelts."),
    { ...SKILL_LOOT, label: 'Combat-gathering loot (overrides its mob type)', placeholder: '{ "skinning": { "table": "wolf_hides" } }',
      help: "What each combat-gathering skill finds per creature of this race killed. Replaces the mob type's entry for the same skill; a monster's own entry beats both." },
  ],
  objects: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'text', label: 'Text when interacting', type: 'textarea', rows: 3, help: 'Shown when the party interacts with it. Blank = the description.' },
    conditions('conditions', 'Only there if'),
    { key: 'leaderboard', label: 'Leaderboard', type: 'json', rows: 4,
      placeholder: '{ "title": "Deepest delvers", "record": "dungeon_depth", "unit": "floor", "entries": [{ "name": "Old Mother Hubb", "value": 12, "perWeek": 1, "max": 30 }] }',
      help: 'Shows a personal record (see the "record" effect) ranked against rivals. Rivals with "perWeek" creep up as real weeks pass.' },
    {
      key: 'choices', label: 'Choices', type: 'list', itemLabel: 'Choice',
      help: 'Things to do with it while interacting (a Leave button is always added).',
      newItem: () => ({ label: '' }),
      fields: [
        { key: 'label', label: 'Button label', type: 'text', required: true },
        { key: 'text', label: 'Result text', type: 'textarea', rows: 2 },
        { key: 'next', label: 'Then continue to', type: 'ref', kind: 'encounters' },
        { key: 'tu', label: 'TU cost', type: 'number', placeholder: '0', help: 'Time Units the party leader spends to pick this (put the cost in the label too, e.g. "(1 TU)").' },
        { key: 'stay', label: 'Stay open', type: 'bool', help: 'Keep the object open afterwards, so this can be picked again straight away (e.g. another roll of the dice).' },
        conditions('conditions', 'Show only if'),
        effects('effects', 'Effects'),
      ],
    },
    { key: 'offersQuests', label: 'Offers quests', type: 'refList', kind: 'quests', help: 'Always offered (like an NPC\'s). Turned in to an NPC that lists them under "Completes quests".' },
    { key: 'dailyQuests', label: 'Daily quests', type: 'group', fields: [
      { key: 'quests', label: 'Pool', type: 'refList', kind: 'quests', help: 'Each day a few of these are offered, picked at random (the same all day). Make them "Repeatable: daily" so they can come up again.' },
      { key: 'count', label: 'How many per day', type: 'json', placeholder: '1', help: 'A number (2), or a range [1, 2] for a different number each day.' },
    ] },
  ],
  gearModifiers: [
    ID,
    { ...NAME, placeholder: 'Flaming / of the Wolf', help: 'Shown before the gear\'s name (prefix: "Flaming Rusty Sword") or after it (suffix: "Leather Cap of the Wolf").' },
    ICON,
    { key: 'position', label: 'Position', type: 'select', required: true,
      options: [{ value: 'prefix', label: 'Prefix (before the name)' }, { value: 'suffix', label: 'Suffix (after the name)' }] },
    DESC,
    { key: 'weight', label: 'Weight', type: 'number', placeholder: '1', help: 'How often it rolls compared with other modifiers that fit (2 = twice as often, 0 = never).' },
    { key: 'slots', label: 'Only on slot types', type: 'json', array: true, rows: 1, placeholder: '["main_hand", "off_hand"]',
      help: `Blank = any gear. Slot types: ${Object.keys(SLOT_TYPES).join(', ')}.` },
    { key: 'materials', label: 'Weight by material', type: 'json', rows: 1, placeholder: '{ "metal": 2, "cloth": 0.25 }',
      help: `Optional: multiplies the weight on gear of that material (blank = 1). E.g. damage reduction common on metal, rare on cloth. Materials: ${Object.keys(MATERIALS).join(', ')}.` },
    {
      key: 'bonuses', label: 'Bonuses', type: 'group', columns: 2, help: 'Added to the gear\'s own bonuses.',
      fields: [
        { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
        { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
        ...COMBAT_MODS,
        {
          key: 'attributes', label: 'Attributes', type: 'group', columns: 4,
          fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })),
        },
      ],
    },
    procsField('Added to the gear\'s procs, e.g. a chance of fire damage on hit.'),
    { key: 'buffs', label: 'Grants buffs', type: 'refList', kind: 'buffs', help: 'Ongoing buffs while the gear is equipped.' },
    { key: 'skillBonuses', label: 'Skill bonuses', type: 'json', rows: 1, placeholder: '{ "alchemy": 1 }', help: 'Added to the gear\'s skill bonuses (any skill: a bonus level lets them use it).' },
    { key: 'trainedSkillBonuses', label: 'Trained-skill bonuses', type: 'json', rows: 1, placeholder: '{ "alchemy": 1 }', help: 'Only for skills the wearer has trained at least one level in.' },
    { key: 'value', label: 'Extra value (gold)', type: 'number', placeholder: '0', help: 'Added to what the piece sells for.' },
  ],
  bodyTypes: [
    ID, NAME, DESC,
    { key: 'slots', label: 'Gear slots', type: 'json', array: true, rows: 1, placeholder: '["head", "neck", "chest", "back"]',
      help: `Slot types: ${Object.keys(SLOT_TYPES).join(', ')}. Use { "type": "ring", "count": 2 } for several.` },
  ],
  stances: [
    ID, NAME, ICON, IMAGE, DESC,
    { key: 'basic', label: 'Basic (everyone knows it)', type: 'bool', help: 'Balanced, Offensive and Defensive are basic.' },
    { key: 'bonuses', label: 'Stat changes', type: 'group', columns: 2, help: 'Like gear bonuses; use negative numbers for penalties.',
      fields: [
        { key: 'attributes', label: 'Attributes', type: 'json', rows: 1, placeholder: '{ "agility": -10 }' },
        ...COMBAT_MODS,
      ] },
    {
      key: 'rules', label: 'Special rules', type: 'group', columns: 2,
      fields: [
        { key: 'noMove', label: "Can't move (Advance / Flee)", type: 'bool' },
        { key: 'flying', label: 'Flying', type: 'bool', help: 'Out of melee with anyone not flying, except its own melee target; non-flyers can\'t Advance on it.' },
        { key: 'failChance', label: 'Action fail chance', type: 'number', placeholder: '0', help: '0.2 = 20% of its actions fail.' },
        { key: 'rangedDodge', label: 'Dodge vs ranged', type: 'number', placeholder: '0', help: '0.4 = +40% dodge against ranged attacks.' },
        { key: 'magicAccuracy', label: 'Hit chance with magic', type: 'number', placeholder: '0', help: '0.2 = +20% with magical-damage attacks.' },
        { key: 'bad', label: 'Bad (monsters shift out of it)', type: 'bool' },
        { key: 'mounted', label: 'Mounted (riding a mount)', type: 'bool', help: 'Only the "mounted" stance: given at the start of a battle to a PC whose pet is a mount.' },
      ],
    },
    procsField('Procs while in this stance (optional).'),
  ],
};

// Achievements (achievements.js): always-active goals; rewards are effects (often unlockTalent).
KIND_FIELDS.achievements = [
  ID, NAME, ICON, DESC,
  { key: 'category', label: 'Category', type: 'select', required: true, options: Object.entries(ACH_CATEGORIES).map(([value, c]) => ({ value, label: `${c.icon} ${c.label} — ${c.blurb}` })) },
  { key: 'difficulty', label: 'Difficulty', type: 'select', placeholder: 'uncommon', options: Object.entries(ACH_DIFFICULTIES).map(([value, d]) => ({ value, label: `${d.label} (${d.points} points)` })),
    help: 'Easy ones come naturally; legendary ones should be nearly impossible.' },
  { key: 'hidden', label: 'Secret', type: 'bool', help: 'Its name, goals and rewards show as ??? until earned.' },
  {
    key: 'goals', label: 'Goals', type: 'list', itemLabel: 'Goal', required: true,
    help: 'All goals must be complete. Progress is worked out from the save, so things already done count.',
    newItem: () => ({ type: 'kill', count: 10 }),
    fields: [
      { key: 'type', label: 'Goal type', type: 'select', required: true, rerender: true, options: Object.entries(ACH_GOAL_TYPES).map(([value, t]) => ({ value, label: `${value} — ${t.label}` })) },
      { key: 'min', label: 'At least', type: 'json', rows: 1, showIf: (g) => ['level', 'classLevel', 'skill', 'skills', 'reputation', 'factionStat', 'record'].includes(g.type), help: 'A number (reputation: a number or a rank like "friendly"; skills: the level each skill needs).' },
      { key: 'max', label: 'At most (reputation)', type: 'json', rows: 1, showIf: (g) => g.type === 'reputation', help: 'Instead of "At least": a rank or worse, e.g. "hated".' },
      { key: 'count', label: 'How many', type: 'number', placeholder: '1', showIf: (g) => !['level', 'classLevel', 'skill', 'factionStat', 'record', 'condition'].includes(g.type) },
      { key: 'class', label: 'Class', type: 'ref', kind: 'classes', showIf: (g) => g.type === 'classLevel', help: 'Blank = any class.' },
      { key: 'skill', label: 'Skill', type: 'ref', kind: 'skills', showIf: (g) => g.type === 'skill', help: 'Blank = any skill.' },
      { key: 'rarity', label: 'Rarity or better', type: 'select', options: Object.keys(RARITIES), showIf: (g) => g.type === 'equip' },
      { key: 'quest', label: 'Quest', type: 'ref', kind: 'quests', showIf: (g) => g.type === 'quest' },
      { key: 'quests', label: '…or any of these quests', type: 'refList', kind: 'quests', showIf: (g) => g.type === 'quest' && !g.quest, help: 'Blank (and no quest) = any quests.' },
      { key: 'flag', label: 'Flag', type: 'text', showIf: (g) => g.type === 'flag' },
      { key: 'flags', label: '…or flags', type: 'json', array: true, rows: 1, showIf: (g) => g.type === 'flag' && !g.flag, placeholder: '["omen_crate", "omen_idol"]' },
      { key: 'encounter', label: 'Encounter', type: 'ref', kind: 'encounters', showIf: (g) => g.type === 'encounter' || g.type === 'win' },
      { key: 'encounters', label: '…or any of these encounters', type: 'refList', kind: 'encounters', showIf: (g) => g.type === 'encounter' && !g.encounter },
      { key: 'location', label: 'Location', type: 'ref', kind: 'locations', showIf: (g) => g.type === 'visit', help: 'Blank = count different places visited.' },
      { key: 'zone', label: 'In zone', type: 'ref', kind: 'zones', showIf: (g) => g.type === 'visit' && !g.location },
      { key: 'kind', label: 'Content kind', type: 'text', placeholder: 'monsters', showIf: (g) => g.type === 'discover', help: 'monsters, items, npcs, locations, actions…' },
      { key: 'food', label: 'Food', type: 'ref', kind: 'items', showIf: (g) => g.type === 'eat', help: 'Blank = count different foods eaten.' },
      { key: 'monster', label: 'Monster', type: 'ref', kind: 'monsters', showIf: (g) => g.type === 'kill', rerender: true, help: 'Blank (and no filters) = any creature.' },
      { key: 'mobType', label: '…mob type', type: 'ref', kind: 'mobTypes', showIf: (g) => g.type === 'kill' && !g.monster },
      { key: 'race', label: '…race', type: 'ref', kind: 'races', showIf: (g) => g.type === 'kill' && !g.monster },
      { key: 'rank', label: '…rank', type: 'select', options: ['elite', 'boss'], showIf: (g) => g.type === 'kill' && !g.monster },
      { key: 'faction', label: 'Faction', type: 'ref', kind: 'factions', showIf: (g) => ['kill', 'reputation', 'factionStat'].includes(g.type) && !g.monster, help: 'reputation: blank = count factions instead.' },
      { key: 'stat', label: 'Stat', type: 'text', showIf: (g) => g.type === 'factionStat' },
      { key: 'record', label: 'Record', type: 'text', showIf: (g) => g.type === 'record', placeholder: 'dungeon_depth' },
      { key: 'item', label: 'Item', type: 'ref', kind: 'items', showIf: (g) => g.type === 'have' },
      { key: 'category', label: 'Category', type: 'select', options: Object.keys(ACH_CATEGORIES), showIf: (g) => g.type === 'achievements', help: 'Blank = any.' },
      { key: 'conditions', label: 'Conditions (JSON)', type: 'json', showIf: (g) => g.type === 'condition' },
      { key: 'text', label: 'Goal text (optional)', type: 'text', help: 'Replaces the automatic description.' },
    ],
  },
  { ...KIND_FIELDS.quests.find((f) => f.key === 'rewards'), help: 'Given when it is earned. Usually { "type": "unlockTalent", "talent": … }.' },
];

// Talents (talents.js): party-wide bonuses, switched on within a budget of talent points (rarer costs more).
KIND_FIELDS.talents = [
  ID, NAME, ICON, DESC,
  { key: 'rarity', label: 'Rarity', type: 'select', options: Object.keys(RARITIES), placeholder: 'common', help: 'Its cost in talent points: common 1, uncommon 2, rare 3, epic 5, legendary 8. Rarer talents should be stronger.' },
  { key: 'themes', label: 'Themes', type: 'json', rows: 1, placeholder: '["might"]', help: `One theme (a few talents have two): ${Object.keys(THEMES).join(', ')}. Active talents of a theme add up to resonance tiers.` },
  {
    key: 'bonuses', label: 'Bonuses (every party member)', type: 'group', columns: 2,
    fields: [
      { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
      { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
      ...COMBAT_MODS,
      { key: 'attributes', label: 'Attributes', type: 'group', columns: 4, fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })) },
    ],
  },
  { key: 'skillBonuses', label: 'Skill bonuses', type: 'json', rows: 1, placeholder: '{ "fishing": 1 }', help: 'Added for every member (any level lets them use the skill).' },
  { key: 'trainedSkillBonuses', label: 'Trained-skill bonuses', type: 'json', rows: 1, placeholder: '{ "cooking": 1 }', help: 'Added for every member who has trained at least one level in the skill.' },
  { key: 'freeSkillUses', label: 'Free skill uses a day', type: 'json', rows: 1, placeholder: '{ "fishing": 1 }', help: 'Uses of each skill per game day that cost no TU, for every member.' },
  procsField('Procs every party member gets, like gear procs.'),
];

// Gear sets (itemSets.js): pieces name the set with their "set"; tiers give bonuses by how many different pieces are worn.
KIND_FIELDS.itemSets = [
  ID, NAME, ICON, DESC,
  {
    key: 'tiers', label: 'Tiers', type: 'list', itemLabel: 'Tier',
    help: 'Each tier applies once the wearer has that many different pieces of the set on (the lower tiers too).',
    newItem: () => ({ pieces: 2, bonuses: {} }),
    fields: [
      { key: 'pieces', label: 'Pieces worn', type: 'number', required: true, placeholder: '2' },
      {
        key: 'bonuses', label: 'Bonuses', type: 'group', columns: 2,
        fields: [
          { key: 'hp', label: 'Max HP', type: 'number', placeholder: '0' },
          { key: 'mp', label: 'Bonus MP', type: 'number', placeholder: '0' },
          ...COMBAT_MODS,
          { key: 'attributes', label: 'Attributes', type: 'group', columns: 4, fields: Object.entries(ATTRIBUTES).map(([key, info]) => ({ key, label: info.short, type: 'number', placeholder: '0', title: key })) },
        ],
      },
      { key: 'skillBonuses', label: 'Skill bonuses', type: 'json', rows: 1, placeholder: '{ "fishing": 1 }' },
      { key: 'trainedSkillBonuses', label: 'Trained-skill bonuses', type: 'json', rows: 1, placeholder: '{ "cooking": 1 }' },
      { key: 'freeSkillUses', label: 'Free skill uses a day', type: 'json', rows: 1, placeholder: '{ "skinning": 1 }' },
      { key: 'actions', label: 'Cards added to the deck', type: 'json', rows: 1, placeholder: '["shield_bash"]' },
      procsField('Procs, like gear procs.'),
    ],
  },
];

const DEFAULT_FIELDS = [ID, NAME, ICON, IMAGE, DESC];

// Every kind gets a Tags picker at the end (tags themselves are content: Content → Tags).
const TAGS = { key: 'tags', label: 'Tags', type: 'refList', kind: 'tags', help: 'Labels like Magic, Noisy or Outdoor. Conditions can test them (locationTag, creatureTag, equippedTag). Create tags under Content → Tags.' };

export function fieldsFor(kind) {
  const fields = KIND_FIELDS[kind] ?? DEFAULT_FIELDS;
  return kind === 'tags' ? fields : [...fields, TAGS];
}

const TEMPLATES = {
  gearModifiers: () => ({ id: '', name: '', position: 'prefix', description: '', weight: 1, bonuses: {} }),
  objects: () => ({ id: '', name: '', icon: '🪧', description: '', choices: [] }),
  achievements: () => ({ id: '', name: '', icon: '🏆', category: 'exploration', difficulty: 'uncommon', description: '', goals: [{ type: 'kill', count: 10 }], rewards: [] }),
  talents: () => ({ id: '', name: '', icon: '✨', rarity: 'uncommon', description: '', bonuses: {} }),
  itemSets: () => ({ id: '', name: '', icon: '🛡️', description: '', tiers: [{ pieces: 2, bonuses: {} }] }),
  locations: () => ({ id: '', name: '', icon: '', description: '', connections: [], encounters: [] }),
  encounters: () => ({ id: '', type: 'story', text: '' }),
  items: () => ({ id: '', name: '', icon: '', rarity: 'common', type: 'misc', description: '' }),
  lootTables: () => ({ id: '', name: '', entries: [{ item: '', weight: 1 }] }),
  mobTables: () => ({ id: '', name: '', description: '', entries: [{ id: '', weight: 1 }] }),
  mobTypes: () => ({ id: '', name: '', description: '', loot: { table: '', chance: DEFAULT_TYPE_LOOT_CHANCE } }),
  zones: () => ({ id: '', name: '', description: '', loot: { table: '', chance: DEFAULT_ZONE_LOOT_CHANCE } }),
  buffs: () => ({ id: '', name: '', icon: '', kind: 'buff', description: '', stackLimit: 1, duration: { type: 'rounds', amount: 3 } }),
  tags: () => ({ id: '', name: '', description: '' }),
  actions: () => ({ id: '', name: '', icon: '', description: '', type: 'attack', cost: 10, physical: true, effects: [{ type: 'strike', multiplier: 1.2 }] }),
  classes: () => ({ id: '', name: '', icon: '', description: '', maxLevel: 10, attributePoints: [{ random: true, points: 2 }], abilities: [] }),
  stances: () => ({ id: '', name: '', icon: '', description: '', bonuses: {}, rules: {} }),
  skills: () => ({ id: '', name: '', icon: '', type: 'gathering', description: '', tu: 1 }),
  quests: () => ({ id: '', name: '', icon: '📜', description: '', offerText: '', completeText: '', goals: [{ type: 'kill', monster: '', count: 3 }], rewards: [{ type: 'giveXp', scale: 1 }] }),
  factions: () => ({ id: '', name: '', icon: '🏛️', description: '', startingReputation: 0 }),
  companions: () => ({ id: '', name: '', icon: '🧑', description: '', level: 1, attributes: {}, classes: {}, equipment: [], hire: { price: 40, days: 3 } }),
  pets: () => ({ id: '', name: '', icon: '🐾', description: '', monster: '', bodyType: 'quadruped' }),
  bodyTypes: () => ({ id: '', name: '', description: '', slots: ['neck'] }),
  races: () => ({ id: '', name: '', icon: '🧬', description: '', mobType: 'humanoid', attributes: {}, deck: [], playable: false }),
  monsters: () => ({ id: '', name: '', icon: '', description: '', level: 1, attributes: { constitution: 10 }, attack: { name: 'Attack', damage: [1, 3] } }),
};

export function templateFor(kind) {
  return TEMPLATES[kind]?.() ?? { id: '', name: '', icon: '', description: '' };
}

const SINGULAR = { locations: 'Location', encounters: 'Encounter', monsters: 'Monster', items: 'Item', npcs: 'NPC', lootTables: 'Loot table', mobTables: 'Mob table', mobTypes: 'Mob type', zones: 'Zone', buffs: 'Buff', tags: 'Tag', classes: 'Class', actions: 'Special action', quests: 'Quest', factions: 'Faction', skills: 'Skill', stances: 'Stance', companions: 'Companion', pets: 'Pet', bodyTypes: 'Body type', races: 'Race', gearModifiers: 'Gear modifier', objects: 'Room object', achievements: 'Achievement', talents: 'Talent', itemSets: 'Gear set' };

export function kindLabel(kind) {
  return SINGULAR[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1).replace(/s$/, '');
}

/** "Classes", "Loot tables", "NPCs" — plural label for a kind. */
export function kindPlural(kind) {
  const one = kindLabel(kind);
  return /(s|x|ch|sh)$/.test(one) ? `${one}es` : `${one}s`;
}
