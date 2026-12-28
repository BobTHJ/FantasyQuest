# The feats on the starfield's minor and notable stars: a name, icon, full description and an unusual or conditional effect.
# Imported by feats.py. Each region: 17 minor feats (rings 1–7, inner first) and 6 notable feats.
def P(name, on, effects, chance=None, perRank=None):
    p = {'name': name, 'on': on, 'effects': effects}
    if chance is not None: p['chance'] = chance
    if perRank: p['perRank'] = perRank
    return p
def buff(b, stacks=1, target='self', perEnemy=False):
    e = {'type': 'addBuff', 'buff': b, 'stacks': stacks, 'target': target}
    if perEnemy: e['perEnemy'] = True
    return e
ap = lambda n, target='self': {'type': 'gainAp', 'amount': n, 'target': target}
heal = lambda a, target='self': {'type': 'heal', 'amount': a, 'target': target}
mp = lambda n: {'type': 'restoreMp', 'amount': n, 'target': 'self'}
dmg = lambda a, dt, target='other': {'type': 'damage', 'amount': a, 'damageType': dt, 'target': target}
gold = lambda a: {'type': 'stealGold', 'amount': a}
def F(name, icon, desc, rank=1, rcost=None, **kw):
    f = {'name': name, 'icon': icon, 'description': desc}
    if rank > 1: f['rank'] = {'max': rank, **({'cost': rcost} if rcost else {})}
    f.update(kw); return f
GATHER = ['mining', 'herbalism', 'foraging', 'lumberjacking', 'fishing', 'skinning']
CRAFTS = ['alchemy', 'blacksmithing', 'leatherworking', 'tailoring', 'jewelcrafting', 'carpentry', 'cooking', 'enchanting']
R = ' Ranks: each rank gives the bonus again.'

LIB = {
 'might': {
  'minor': [
   F('Outnumbered', '🗡️', 'At the start of a battle: +1 STR for each enemy in it, for the battle.' + R, 3, procs=[P('Outnumbered', 'battleStart', [buff('feat_str', perEnemy=True)], perRank='amount')]),
   F('Weapon Drills', '🏋️', '+2% physical power.' + R, 5, bonuses={'physicalPower': 0.02}),
   F("Duelist's Footing", '🤺', 'At the start of a battle: +1 DEX for each enemy in it, for the battle.' + R, 3, procs=[P("Duelist's Footing", 'battleStart', [buff('feat_dex', perEnemy=True)], perRank='amount')]),
   F('Bloodlust', '🩸', 'Each kill: +1 STR for the rest of the battle.' + R, 3, procs=[P('Bloodlust', 'kill', [buff('feat_str')], perRank='amount')]),
   F('Arena Veteran', '🏟️', '+2 STR in Story Challenges.' + R, 3, challengeAttributes={'strength': 2}),
   F('Opening Gambit', '♟️', 'At the start of a battle: +3% crit chance for the battle.' + R, 3, procs=[P('Opening Gambit', 'battleStart', [buff('feat_crit')], perRank='amount')]),
   F('Momentum', '💨', 'A critical hit has a 50% chance to give +1 AP.' + R, 2, procs=[P('Momentum', 'crit', [ap(1)], 0.5)]),
   F('Second Swing', '🔁', 'A miss has a 30% chance to give back 1 AP.' + R, 2, procs=[P('Second Swing', 'miss', [ap(1)], 0.3)]),
   F("Giant's Bane", '🪓', '+3% damage against bosses.' + R, 3, bonuses={'bossDamage': 0.03}),
   F('Riposte', '↩️', 'After dodging a blow, strikes back for 2–3 slashing damage.' + R, 3, procs=[P('Riposte', 'dodge', [dmg([2, 3], 'slashing')], perRank='amount')]),
   F('Coup de Grâce', '💀', 'Each kill heals 2 HP.' + R, 3, procs=[P('Coup de Grâce', 'kill', [heal(2)], perRank='amount')]),
   F('Last Stand', '🛡️', 'At half HP: +8% physical power for the rest of the battle.' + R, 3, procs=[P('Last Stand', 'bloodied', [buff('feat_power', 2)], perRank='amount')]),
   F('Red Mist', '😡', 'When hit: a 15% chance of +1 STR for the rest of the battle.' + R, 3, procs=[P('Red Mist', 'damaged', [buff('feat_str')], 0.15)]),
   F('War Cry', '📣', 'At the start of a battle: the whole party gains +1 STR for the battle.' + R, 2, procs=[P('War Cry', 'battleStart', [buff('feat_str', target='allies')], perRank='amount')]),
   F("Hunter's Mark", '🎯', 'Hits have a 6% chance to deal 2–4 extra piercing damage.' + R, 3, procs=[P("Hunter's Mark", 'hit', [dmg([2, 4], 'piercing')], 0.06)]),
   F('War Drummer', '🥁', 'Each round of battle: a 10% chance of +1 AP.' + R, 3, procs=[P('War Drummer', 'round', [ap(1)], 0.1)]),
   F('Steady Aim', '🏹', '+2 DEX in Story Challenges and +1% hit chance.' + R, 2, challengeAttributes={'dexterity': 2}, bonuses={'accuracy': 0.01}),
  ],
  'notable': [
   F('Whirlwind', '🌀', 'Attacks have a 10% chance to also hit every enemy for 2–4 slashing damage.' + R, 2, 2, procs=[P('Whirlwind', 'attack', [dmg([2, 4], 'slashing', 'enemies')], 0.1)]),
   F('Fearsome', '👹', 'At the start of a battle, every enemy is Cowed: −1 STR and −1 DEX for the battle.', procs=[P('Fearsome', 'battleStart', [buff('feat_cowed', target='enemies')])]),
   F('Blood for Blood', '🩸', 'When hit: a 20% chance to heal 2 HP and gain +1 STR for the rest of the battle.', procs=[P('Blood for Blood', 'damaged', [heal(2), buff('feat_str')], 0.2)]),
   F('Relentless', '🏃', 'Each kill gives +2 AP.', procs=[P('Relentless', 'kill', [ap(2)])]),
   F('Exploit Weakness', '🔍', 'Critical hits heal 2 HP and give +1 AP.', procs=[P('Exploit Weakness', 'crit', [heal(2), ap(1)])]),
   F('Titan Slayer', '⚔️', '+6% damage against bosses and +2% crit chance.' + R, 2, 2, bonuses={'bossDamage': 0.06, 'critChance': 0.02}),
  ]},
 'guard': {
  'minor': [
   F('Shield Wall', '🛡️', 'At the start of a battle: +1 CON for each enemy in it, for the battle.' + R, 3, procs=[P('Shield Wall', 'battleStart', [buff('feat_con', perEnemy=True)], perRank='amount')]),
   F('Toughened', '💪', '+2 max HP.' + R, 5, bonuses={'hp': 2}),
   F('Sidestep', '🦶', 'At the start of a battle: +2% dodge for the battle.' + R, 3, procs=[P('Sidestep', 'battleStart', [buff('feat_dodge')], perRank='amount')]),
   F('Second Wind', '🌬️', 'At half HP: heals 4–6 HP.' + R, 3, procs=[P('Second Wind', 'bloodied', [heal([4, 6])], perRank='amount')]),
   F('Hold the Line', '🚩', '+2 CON in Story Challenges.' + R, 3, challengeAttributes={'constitution': 2}),
   F('Thick-Skulled', '🧠', 'Critical hits against it do 10% less.' + R, 3, bonuses={'critResist': 0.1}),
   F('Brace', '🧱', 'When hit: a 10% chance of +1 CON for the rest of the battle.' + R, 3, procs=[P('Brace', 'damaged', [buff('feat_con')], 0.1)]),
   F('Patient Defender', '⏳', 'Each round of battle: heals 1 HP.' + R, 3, procs=[P('Patient Defender', 'round', [heal(1)], perRank='amount')]),
   F('Unshaken', '🗿', '+5% resistance to physical debuffs (stuns, bleeds, poisons).' + R, 3, bonuses={'physicalResist': 0.05}),
   F('Spellward', '🔰', '+5% resistance to magical debuffs (curses, charms, fear).' + R, 3, bonuses={'magicResist': 0.05}),
   F('Iron Resolve', '🪨', 'At half HP: 1 less physical damage from every hit for the rest of the battle.' + R, 2, procs=[P('Iron Resolve', 'bloodied', [buff('feat_ward')], perRank='amount')]),
   F('Spiked Mail', '📌', 'When hit: a 15% chance to hurt the attacker for 1–3 piercing damage.' + R, 3, procs=[P('Spiked Mail', 'damaged', [dmg([1, 3], 'piercing')], 0.15)]),
   F('Guardian', '🤝', 'At the start of a battle: the whole party gains +2 max HP for the battle.' + R, 2, procs=[P('Guardian', 'battleStart', [buff('feat_guard', target='allies')], perRank='amount')]),
   F('Battle-Scarred', '🩹', '+5% healing received from every heal.' + R, 3, bonuses={'healingAbsorption': 0.05}),
   F('Stubborn', '🐂', '+2 WIS in Story Challenges.' + R, 3, challengeAttributes={'wisdom': 2}),
   F('Outlast', '⛺', '+1 HP recovered with every Explore and journey.' + R, 3, bonuses={'hpRegen': 1}),
   F('Ironbound', '🔗', '+1 max HP and +1% dodge.' + R, 5, bonuses={'hp': 1, 'dodge': 0.01}),
  ],
  'notable': [
   F('Undaunted', '🦁', 'At half HP: heals 8–12 HP and takes 1 less physical damage per hit for the rest of the battle.', procs=[P('Undaunted', 'bloodied', [heal([8, 12]), buff('feat_ward')])]),
   F('Retaliation', '⚡', 'When hit: a 25% chance to strike back for 3–5 bludgeoning damage.' + R, 2, 2, procs=[P('Retaliation', 'damaged', [dmg([3, 5], 'bludgeoning')], 0.25)]),
   F('Phalanx', '🏛️', 'At the start of a battle: the whole party takes 1 less physical damage per hit for the battle.', procs=[P('Phalanx', 'battleStart', [buff('feat_ward', target='allies')])]),
   F('Iron Hide', '🧲', '1 less physical damage from every hit.', bonuses={'damageTypes': {'physical': {'reduction': 1}}}),
   F('Deflect', '✋', 'A dodge heals 2 HP and gives +1 AP.', procs=[P('Deflect', 'dodge', [heal(2), ap(1)])]),
   F('Stalwart Heart', '❤️', '+8 max HP and +5% healing received.' + R, 2, 2, bonuses={'hp': 8, 'healingAbsorption': 0.05}),
  ]},
 'arcana': {
  'minor': [
   F('Arcane Swell', '🔮', 'At the start of a battle: +1 INT for each enemy in it, for the battle.' + R, 3, procs=[P('Arcane Swell', 'battleStart', [buff('feat_int', perEnemy=True)], perRank='amount')]),
   F('Arcane Reserve', '🫙', '+3 max MP.' + R, 5, bonuses={'mp': 3}),
   F('Focus', '🧘', 'At the start of a battle: +1 WIS for each enemy in it, for the battle.' + R, 2, procs=[P('Focus', 'battleStart', [buff('feat_wis', perEnemy=True)], perRank='amount')]),
   F('Scholar', '📚', '+3 INT in Story Challenges.' + R, 3, challengeAttributes={'intelligence': 3}),
   F('Battle Meditation', '🕯️', 'At the start of a battle: regains 3 MP.' + R, 3, procs=[P('Battle Meditation', 'battleStart', [mp(3)], perRank='amount')]),
   F('Mana Spring', '💧', 'Each round of battle: a 25% chance to regain 1 MP.' + R, 3, procs=[P('Mana Spring', 'round', [mp(1)], 0.25)]),
   F('Sage', '🦉', '+3 WIS in Story Challenges.' + R, 3, challengeAttributes={'wisdom': 3}),
   F('Siphon', '🌀', 'Each kill restores 2 MP.' + R, 3, procs=[P('Siphon', 'kill', [mp(2)], perRank='amount')]),
   F('Spellsurge', '⚡', 'Each kill: +4% spell power for the rest of the battle.' + R, 3, procs=[P('Spellsurge', 'kill', [buff('feat_spell')], perRank='amount')]),
   F("Healer's Touch", '🌿', '+5% healing from its heals and potions.' + R, 3, bonuses={'healing': 0.05}),
   F('Hex', '🪄', 'Hits have a 6% chance to deal 2–4 extra force damage.' + R, 3, procs=[P('Hex', 'hit', [dmg([2, 4], 'force')], 0.06)]),
   F('Spell Shield', '🔷', 'At half HP: regains 4 MP.' + R, 2, procs=[P('Spell Shield', 'bloodied', [mp(4)], perRank='amount')]),
   F('Ward of Echoes', '🔊', 'When hit: a 15% chance to regain 1 MP.' + R, 3, procs=[P('Ward of Echoes', 'damaged', [mp(1)], 0.15)]),
   F('Elemental Study', '🔥', '+3% magic damage.' + R, 3, bonuses={'damageTypes': {'magical': {'multiplier': 0.03}}}),
   F('Spell Practice', '📜', '+2% spell power.' + R, 5, bonuses={'spellPower': 0.02}),
   F('Visionary', '✴️', '+2 INT and +1 WIS in Story Challenges.' + R, 2, challengeAttributes={'intelligence': 2, 'wisdom': 1}),
   F('Mana Ward', '💠', '+3% magic resistance.' + R, 3, bonuses={'damageTypes': {'magical': {'resistance': 0.03}}}),
  ],
  'notable': [
   F('Arc Flash', '⛈️', 'Critical hits deal 3–5 shock damage to every enemy.', procs=[P('Arc Flash', 'crit', [dmg([3, 5], 'shock', 'enemies')])]),
   F('Arcane Battery', '🔋', 'Each round of battle: regains 1 MP.', procs=[P('Arcane Battery', 'round', [mp(1)])]),
   F('Circle of Mending', '⭕', 'At the start of a battle: the whole party heals 3–5 HP.', procs=[P('Circle of Mending', 'battleStart', [heal([3, 5], 'allies')])]),
   F('Mind over Matter', '🧠', 'At half HP: regains 3 MP and gains +8% spell power for the rest of the battle.', procs=[P('Mind over Matter', 'bloodied', [mp(3), buff('feat_spell', 2)])]),
   F('Deep Well', '🌊', '+6 max MP and +1 MP recovered with every Explore and journey.' + R, 2, 2, bonuses={'mp': 6, 'mpRegen': 1}),
   F('Loremaster', '📖', '+4 INT and +2 WIS in Story Challenges, and −1 Story Challenge difficulty.', challengeAttributes={'intelligence': 4, 'wisdom': 2}, bonuses={'challengeEase': 1}),
  ]},
 'road': {
  'minor': [
   F('Swift Start', '🏃', 'At the start of a battle: +1 AGI for each enemy in it, for the battle.' + R, 3, procs=[P('Swift Start', 'battleStart', [buff('feat_agi', perEnemy=True)], perRank='amount')]),
   F('Fleet-Footed', '👟', '+2% chance an Explore counts twice toward travel.' + R, 5, bonuses={'exploreBonus': 0.02}),
   F('Keen Senses', '👃', 'At the start of a battle: +1 PER for each enemy in it, for the battle.' + R, 2, procs=[P('Keen Senses', 'battleStart', [buff('feat_per', perEnemy=True)], perRank='amount')]),
   F('Hidden Paths', '🌾', 'When an Explore counts twice: a 10% chance to find something on the way (herbs, coin or salvage).' + R, 3, onDoubleExplore={'chance': 0.1, 'table': 'feat_wander'}),
   F('Forager', '🍄', 'After any Explore: a 4% chance to find something to eat or forage.' + R, 3, onExplore={'chance': 0.04, 'table': 'feat_forage'}),
   F('Ambusher', '🐍', 'At the start of a battle: +1 AP.' + R, 3, procs=[P('Ambusher', 'battleStart', [ap(1)], perRank='amount')]),
   F('Escape Artist', '🗝️', '+10% chance to flee a battle.' + R, 3, bonuses={'fleeChance': 0.1}),
   F("Scout's Eye", '🔭', '+2 PER in Story Challenges.' + R, 3, challengeAttributes={'perception': 2}),
   F('Lamp-Keeper', '🏮', '+5% chance an Explore burns no Light.' + R, 3, bonuses={'lightSave': 0.05}),
   F('Evasion Training', '🍃', 'After a dodge: +1 AGI for the rest of the battle.' + R, 2, procs=[P('Evasion Training', 'dodge', [buff('feat_agi')], perRank='amount')]),
   F('Night Walker', '🌙', '10% less extra threat in the dark.' + R, 3, bonuses={'darkThreat': 0.1}),
   F('Nimble', '🤸', '+2 AGI in Story Challenges.' + R, 3, challengeAttributes={'agility': 2}),
   F('Light Pack', '🎒', '+1 AGI and +1% dodge.' + R, 3, bonuses={'attributes': {'agility': 1}, 'dodge': 0.01}),
   F('Salvager', '🔩', 'After any Explore: a 5% chance to find useful salvage.' + R, 3, onExplore={'chance': 0.05, 'table': 'feat_salvage'}),
   F('Hit and Run', '🏹', 'Hits have a 5% chance to give +1 AP.' + R, 3, procs=[P('Hit and Run', 'hit', [ap(1)], 0.05)]),
   F('Outrider', '🐎', '+0.5 AP at the start of a battle and +5% flee chance.' + R, 3, bonuses={'initiative': 0.5, 'fleeChance': 0.05}),
   F('Weather-Wise', '☔', '+3% chance an Explore counts twice and 5% less extra threat in the dark.' + R, 2, bonuses={'exploreBonus': 0.03, 'darkThreat': 0.05}),
  ],
  'notable': [
   F('Treasure Map', '🗺️', 'When an Explore counts twice: a 15% chance to find a rich cache.', onDoubleExplore={'chance': 0.15, 'table': 'feat_cache_rich'}),
   F('Shadowstep', '👻', 'A dodge gives +1 AP.', procs=[P('Shadowstep', 'dodge', [ap(1)])]),
   F('First In', '🥇', 'At the start of a battle: +2 AP, and +1 AGI for each enemy in it.', procs=[P('First In', 'battleStart', [ap(2), buff('feat_agi', perEnemy=True)])]),
   F('Pathfinder', '🧭', '+5% chance an Explore counts twice and +5% chance an Explore burns no Light.' + R, 2, 2, bonuses={'exploreBonus': 0.05, 'lightSave': 0.05}),
   F('Slip Away', '🌫️', 'At half HP: +4% dodge for the rest of the battle; +15% flee chance always.', bonuses={'fleeChance': 0.15}, procs=[P('Slip Away', 'bloodied', [buff('feat_dodge', 2)])]),
   F("Wanderer's Fortune", '🎒', 'After any Explore: a 6% chance to find herbs, coin or salvage.' + R, 2, 2, onExplore={'chance': 0.06, 'table': 'feat_wander'}),
  ]},
 'craft': {
  'minor': [
   F('Green Thumb', '🌱', '+1 Herbalism.' + R, 3, skillBonuses={'herbalism': 1}),
   F("Miner's Knack", '⛏️', '+1 Mining.' + R, 3, skillBonuses={'mining': 1}),
   F('Bountiful', '🧺', 'Gathering: a 5% chance of one more.' + R, 4, gatherExtra=0.05),
   F('Woodsman', '🪓', '+1 Lumberjacking.' + R, 3, skillBonuses={'lumberjacking': 1}),
   F("Smith's Arm", '🔨', '+1 Blacksmithing (if trained).' + R, 3, trainedSkillBonuses={'blacksmithing': 1}),
   F('Angler', '🎣', '+1 Fishing.' + R, 3, skillBonuses={'fishing': 1}),
   F('Alembic Hands', '⚗️', '+1 Alchemy (if trained).' + R, 3, trainedSkillBonuses={'alchemy': 1}),
   F("Skinner's Edge", '🔪', '+1 Skinning.' + R, 3, skillBonuses={'skinning': 1}),
   F('Steady Stitch', '🧵', '+1 Tailoring and Leatherworking (if trained).' + R, 3, trainedSkillBonuses={'tailoring': 1, 'leatherworking': 1}),
   F("Forager's Eye", '🫐', '+1 Foraging.' + R, 3, skillBonuses={'foraging': 1}),
   F('Herb-Wise', '🌿', 'After any Explore: a 5% chance to find herbs.' + R, 3, onExplore={'chance': 0.05, 'table': 'feat_herbs'}),
   F('Gem Eye', '💎', '+1 Jewelcrafting (if trained).' + R, 3, trainedSkillBonuses={'jewelcrafting': 1}),
   F('Hearth Cook', '🍲', '+1 Cooking (if trained).' + R, 3, trainedSkillBonuses={'cooking': 1}),
   F('Deft Fingers', '🖐️', '+2 DEX in Story Challenges.' + R, 3, challengeAttributes={'dexterity': 2}),
   F("Carpenter's Rule", '📐', '+1 Carpentry (if trained).' + R, 3, trainedSkillBonuses={'carpentry': 1}),
   F('Runic Hand', '✒️', '+1 Enchanting (if trained).' + R, 3, trainedSkillBonuses={'enchanting': 1}),
   F("Prospector's Luck", '🪙', '+2% luck (more loot rolls).' + R, 3, bonuses={'luck': 0.02}),
  ],
  'notable': [
   F('Master Gatherer', '🧺', '+1 to every gathering skill.' + R, 2, 2, skillBonuses={g: 1 for g in GATHER}),
   F('Fine Hands', '🧤', '+1 to every crafting skill it has trained.' + R, 2, 2, trainedSkillBonuses={c: 1 for c in CRAFTS}),
   F('Field Medic', '🩺', 'Its heals, bandages and potions heal 15% more.', bonuses={'healing': 0.15}),
   F('Abundance', '🌾', 'Gathering: a 10% chance of one more; +2% luck.', gatherExtra=0.1, bonuses={'luck': 0.02}),
   F('Salvage Expert', '🛠️', 'After any Explore: a 10% chance to find salvage or gems.', onExplore={'chance': 0.1, 'table': 'feat_salvage_rich'}),
   F('Inventor', '💡', '+3 INT and +3 DEX in Story Challenges.', challengeAttributes={'intelligence': 3, 'dexterity': 3}),
  ]},
 'fortune': {
  'minor': [
   F('Lucky Find', '🪙', 'After any Explore: a 5% chance to find a coin purse.' + R, 3, onExplore={'chance': 0.05, 'table': 'coin_purse'}),
   F('Quick Learner', '📖', '+2% XP.' + R, 5, bonuses={'xpGain': 0.02}),
   F('Smooth Talker', '🗣️', '+3 CHA in Story Challenges.' + R, 3, challengeAttributes={'charisma': 3}),
   F('Pickpocket', '🤏', 'Kills: a 20% chance to lift 1–4 gold.' + R, 3, procs=[P('Pickpocket', 'kill', [gold([1, 4])], 0.2)]),
   F('Charmed', '🍀', '+1% luck (more loot rolls).' + R, 5, bonuses={'luck': 0.01}),
   F('Treasure Nose', '👃', 'When an Explore counts twice: a 10% chance to find a cache.' + R, 3, onDoubleExplore={'chance': 0.1, 'table': 'feat_cache'}),
   F('Bounty Seeker', '💰', '+5% gold from bosses.' + R, 3, bonuses={'bossGold': 0.05}),
   F('Persuasive', '💬', '−1 Story Challenge difficulty.' + R, 3, bonuses={'challengeEase': 1}),
   F('Fortune Favours', '🌟', 'At the start of a battle: a 25% chance of +1 AP.' + R, 3, procs=[P('Fortune Favours', 'battleStart', [ap(1)], 0.25)]),
   F('Lucky Strike', '🎲', 'Critical hits have a 30% chance to lift 2–5 gold.' + R, 2, procs=[P('Lucky Strike', 'crit', [gold([2, 5])], 0.3)]),
   F('Bargainer', '🤝', '3% off at the Adventurers\' Guild.' + R, 3, bonuses={'guildDiscount': 0.03}),
   F('Born Lucky', '🐇', 'When hit: a 10% chance to heal 2 HP.' + R, 3, procs=[P('Born Lucky', 'damaged', [heal(2)], 0.1)]),
   F('Gilded Nerve', '👑', 'At the start of a battle: +1 CHA for each enemy in it, for the battle (CHA resists magic).' + R, 2, procs=[P('Gilded Nerve', 'battleStart', [buff('feat_cha', perEnemy=True)], perRank='amount')]),
   F('Storyteller', '🎻', '+2 CHA and +2 WIS in Story Challenges.' + R, 2, challengeAttributes={'charisma': 2, 'wisdom': 2}),
   F('Prosperity', '🏺', '+1% XP and +1% luck.' + R, 5, bonuses={'xpGain': 0.01, 'luck': 0.01}),
   F('Good Omens', '🐦', 'At the start of a battle: the whole party gains +1 CHA for the battle.' + R, 2, procs=[P('Good Omens', 'battleStart', [buff('feat_cha', target='allies')], perRank='amount')]),
   F("Lady Luck's Kiss", '💋', 'Dodges have a 25% chance to lift 1–3 gold.' + R, 2, procs=[P("Lady Luck's Kiss", 'dodge', [gold([1, 3])], 0.25)]),
  ],
  'notable': [
   F('Plunderer', '💎', 'Kills: a 50% chance to lift 2–6 gold.', procs=[P('Plunderer', 'kill', [gold([2, 6])], 0.5)]),
   F('Silver Voice', '🎤', '+4 CHA in Story Challenges and −1 Story Challenge difficulty.', challengeAttributes={'charisma': 4}, bonuses={'challengeEase': 1}),
   F('Charmed Life', '🍀', '+4% luck (more loot rolls).' + R, 2, 2, bonuses={'luck': 0.04}),
   F('Jackpot', '🎰', 'When an Explore counts twice: a 20% chance to find a rich cache.', onDoubleExplore={'chance': 0.2, 'table': 'feat_cache_rich'}),
   F('Quick Study', '🧠', '+4% XP.' + R, 2, 2, bonuses={'xpGain': 0.04}),
   F('Rallying Charm', '🎺', 'At the start of a battle: the whole party gains +1 AP.', procs=[P('Rallying Charm', 'battleStart', [ap(1, 'allies')])]),
  ]},
}
BUFFS = [
 {'id': f'feat_{a[:3]}', 'name': f'{n} Surge', 'icon': i, 'kind': 'buff', 'stackLimit': 30, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all',
  'bonuses': {'attributes': {a: 1}}, 'description': f'+1 {n} per stack, for this battle (feats).'}
 for a, n, i in [('strength', 'STR', '💪'), ('dexterity', 'DEX', '🤺'), ('constitution', 'CON', '🛡️'), ('agility', 'AGI', '🏃'), ('intelligence', 'INT', '🔮'), ('wisdom', 'WIS', '🦉'), ('perception', 'PER', '👁️'), ('charisma', 'CHA', '👑')]
] + [
 {'id': 'feat_power', 'name': 'Fury', 'icon': '🔥', 'kind': 'buff', 'stackLimit': 10, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'physicalPower': 0.04}, 'description': '+4% physical power per stack, for this battle (feats).'},
 {'id': 'feat_spell', 'name': 'Spellsurge', 'icon': '⚡', 'kind': 'buff', 'stackLimit': 10, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'spellPower': 0.04}, 'description': '+4% spell power per stack, for this battle (feats).'},
 {'id': 'feat_crit', 'name': 'Keen Edge', 'icon': '♟️', 'kind': 'buff', 'stackLimit': 10, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'critChance': 0.03}, 'description': '+3% crit chance per stack, for this battle (feats).'},
 {'id': 'feat_dodge', 'name': 'Light Feet', 'icon': '🦶', 'kind': 'buff', 'stackLimit': 10, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'dodge': 0.02}, 'description': '+2% dodge per stack, for this battle (feats).'},
 {'id': 'feat_ward', 'name': 'Iron Resolve', 'icon': '🪨', 'kind': 'buff', 'stackLimit': 5, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'damageTypes': {'physical': {'reduction': 1}}}, 'description': '1 less physical damage per hit per stack, for this battle (feats).'},
 {'id': 'feat_guard', 'name': 'Guarded', 'icon': '🤝', 'kind': 'buff', 'stackLimit': 10, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'hp': 2}, 'description': '+2 max HP per stack, for this battle (feats).'},
 {'id': 'feat_cowed', 'name': 'Cowed', 'icon': '😨', 'kind': 'debuff', 'stackLimit': 5, 'duration': {'type': 'combats', 'amount': 1}, 'onExpire': 'all', 'bonuses': {'attributes': {'strength': -1, 'dexterity': -1}}, 'description': '−1 STR and −1 DEX per stack, for this battle.'},
]
TABLES = [
 {'id': 'feat_cache', 'name': 'A cache (feats)', 'entries': [{'table': 'coin_purse', 'weight': 3}, {'table': 'gem_finds', 'weight': 2}, {'item': 'minor_mana_tonic', 'weight': 1}, {'item': 'linen_bandage', 'weight': 2}]},
 {'id': 'feat_cache_rich', 'name': 'A rich cache (feats)', 'rolls': 2, 'entries': [{'table': 'coin_purse', 'weight': 2}, {'table': 'gem_finds_t2', 'weight': 2}, {'table': 'curious_trinkets', 'weight': 1}, {'item': 'ironskin_potion', 'weight': 1}, {'item': 'mana_tonic', 'weight': 1}]},
 {'id': 'feat_forage', 'name': 'Forage (feats)', 'entries': [{'table': 'forest_forage', 'weight': 1}, {'table': 'valley_forage', 'weight': 1}]},
 {'id': 'feat_herbs', 'name': 'Herbs (feats)', 'entries': [{'table': 'herb_patch', 'weight': 1}, {'table': 'valley_herbs', 'weight': 1}]},
 {'id': 'feat_salvage', 'name': 'Salvage (feats)', 'entries': [{'table': 'sewer_salvage', 'weight': 1}, {'table': 'sea_cave_salvage', 'weight': 1}]},
 {'id': 'feat_salvage_rich', 'name': 'Salvage and gems (feats)', 'entries': [{'table': 'golem_salvage', 'weight': 1}, {'table': 'gem_finds', 'weight': 1}]},
 {'id': 'feat_wander', 'name': "A wanderer's find (feats)", 'entries': [{'table': 'feat_forage', 'weight': 1}, {'table': 'coin_purse', 'weight': 1}, {'table': 'feat_salvage', 'weight': 1}]},
]
