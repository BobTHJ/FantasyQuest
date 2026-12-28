# The Feats starfield (feats.js): stars, Star-Charts, class regions. Run from the repo root.
import json, math, glob

def save(p, d): open(p, 'w').write(json.dumps(d, indent=2, ensure_ascii=False) + '\n')
REG = ['might', 'guard', 'arcana', 'road', 'craft', 'fortune']
RN = {'might': 'Might', 'guard': 'Guard', 'arcana': 'Arcana', 'road': 'Road', 'craft': 'Craft', 'fortune': 'Fortune'}
RI = {'might': '⚔️', 'guard': '🛡️', 'arcana': '🔮', 'road': '🥾', 'craft': '⚒️', 'fortune': '🍀'}
RINGS = 7
PER = {1: 2, 2: 3, 3: 3, 4: 4, 5: 4, 6: 5, 7: 5}           # stars per region per ring
SPREAD = {1: 18, 2: 22, 3: 22, 4: 24, 5: 24, 6: 25, 7: 25}  # half-width of a region's arc, degrees
R0 = 62                                                     # ring spacing (map units; the Origin at 0,0)
GATHER = ['mining', 'herbalism', 'foraging', 'lumberjacking', 'fishing', 'skinning']
CRAFTS = ['alchemy', 'blacksmithing', 'leatherworking', 'tailoring', 'jewelcrafting', 'carpentry', 'cooking', 'enchanting']

MINOR = {
 'might':   [({'attributes': {'strength': 1}}, '+1 STR'), ({'attributes': {'dexterity': 1}}, '+1 DEX'), ({'accuracy': 0.01}, '+1% hit chance'), ({'critChance': 0.02}, '+2% crit chance'), ({'physicalPower': 0.02}, '+2% physical power')],
 'guard':   [({'hp': 2}, '+2 max HP'), ({'attributes': {'constitution': 1}}, '+1 CON'), ({'dodge': 0.01}, '+1% dodge'), ({'physicalResist': 0.03}, '+3% physical debuff resistance'), ({'magicResist': 0.03}, '+3% magic debuff resistance')],
 'arcana':  [({'mp': 2}, '+2 max MP'), ({'attributes': {'intelligence': 1}}, '+1 INT'), ({'attributes': {'wisdom': 1}}, '+1 WIS'), ({'spellPower': 0.02}, '+2% spell power'), ({'healing': 0.03}, '+3% healing')],
 'road':    [({'attributes': {'agility': 1}}, '+1 AGI'), ({'attributes': {'perception': 1}}, '+1 PER'), ({'exploreBonus': 0.02}, '+2% chance an Explore counts twice'), ({'initiative': 0.5}, '+0.5 AP at battle start'), ({'lightSave': 0.03}, '+3% chance an Explore burns no Light')],
 'craft':   [None, ({'luck': 0.01}, '+1% luck'), None, ({'luck': 0.01}, '+1% luck'), None],
 'fortune': [({'attributes': {'charisma': 1}}, '+1 CHA'), ({'xpGain': 0.01}, '+1% XP'), ({'luck': 0.01}, '+1% luck'), ({'challengeEase': 1}, '−1 Story Challenge difficulty'), ({'xpGain': 0.01}, '+1% XP')],
}
NOTABLE = {
 'might':   [('Weapon Master', {'physicalPower': 0.05, 'accuracy': 0.01}, '+5% physical power, +1% hit chance'), ('Keen Eye', {'critChance': 0.05}, '+5% crit chance'), ('Heavy Hand', {'damage': 1, 'attributes': {'strength': 1}}, '+1 weapon damage, +1 STR'), ('Killing Blow', {'critDamage': 0.2}, '+20% crit damage'), ('Battle Rhythm', {'apPerRound': 0.25}, '+0.25 AP each round'), ('Steel Nerve', {'accuracy': 0.03, 'critAvoidance': 0.02}, '+3% hit chance, −2% to crits against')],
 'guard':   [('Iron Hide', {'damageTypes': {'physical': {'reduction': 1}}}, '1 less physical damage per hit'), ('Stalwart', {'hp': 6}, '+6 max HP'), ('Light on Their Feet', {'dodge': 0.03}, '+3% dodge'), ('Warded', {'damageTypes': {'magical': {'resistance': 0.08}}}, '+8% magic resistance'), ('Thick Skin', {'critResist': 0.2}, 'Crits against do 20% less'), ('Second Breath', {'hpRegen': 2, 'healingAbsorption': 0.1}, '+2 HP regen, +10% healing received')],
 'arcana':  [('Deep Well', {'mp': 6}, '+6 max MP'), ('Spellcraft', {'spellPower': 0.05}, '+5% spell power'), ('Flowing Mana', {'mpRegen': 2}, '+2 MP regen'), ('Mender', {'healing': 0.1}, '+10% healing'), ('Elemental Focus', {'damageTypes': {'magical': {'multiplier': 0.06}}}, '+6% magic damage'), ('Clear Mind', {'attributes': {'intelligence': 1, 'wisdom': 1}, 'magicResist': 0.03}, '+1 INT, +1 WIS, +3% magic debuff resistance')],
 'road':    [('Pathfinder', {'exploreBonus': 0.05}, '+5% chance an Explore counts twice'), ('Quick Start', {'initiative': 1.5}, '+1.5 AP at battle start'), ('Lantern-Wise', {'lightSave': 0.08, 'lightFloor': 1}, '+8% Light saved, Light never burns below 1'), ('Slippery', {'fleeChance': 0.1, 'dodge': 0.01}, '+10% flee chance, +1% dodge'), ('Night Eyes', {'darkThreat': 0.2}, '20% less extra threat in the dark'), ('Fleet', {'attributes': {'agility': 1, 'perception': 1}}, '+1 AGI, +1 PER')],
 'craft':   [('Prospector', None, '+1 Mining, +1 Herbalism'), ('Fine Hands', None, '+1 Blacksmithing, Leatherworking and Tailoring (if trained)'), ('Lucky Strike', {'luck': 0.03}, '+3% luck'), ('Kitchen Witch', None, '+1 Alchemy and Cooking (if trained)'), ('Woodwise', None, '+1 Lumberjacking, Foraging and Carpentry'), ('Gem-Cutter', None, '+1 Jewelcrafting and Enchanting (if trained)')],
 'fortune': [('Charmed Life', {'luck': 0.03}, '+3% luck'), ('Quick Study', {'xpGain': 0.03}, '+3% XP'), ('Silver Voice', {'attributes': {'charisma': 2}, 'challengeEase': 1}, '+2 CHA, −1 Story Challenge difficulty'), ('Haggler', {'guildDiscount': 0.03}, '3% off at the Adventurers\' Guild'), ('Bounty Hunter', {'bossGold': 0.05}, '+5% gold from bosses'), ('Lucky Break', {'critChance': 0.02, 'luck': 0.02}, '+2% crit chance, +2% luck')],
}
NOTABLE_SKILLS = {'Prospector': ({'mining': 1, 'herbalism': 1}, None), 'Fine Hands': (None, {'blacksmithing': 1, 'leatherworking': 1, 'tailoring': 1}),
  'Kitchen Witch': (None, {'alchemy': 1, 'cooking': 1}), 'Woodwise': ({'lumberjacking': 1, 'foraging': 1}, {'carpentry': 1}), 'Gem-Cutter': (None, {'jewelcrafting': 1, 'enchanting': 1})}

def P(name, on, effects, chance=None):
    p = {'name': name, 'on': on, 'effects': effects}
    if chance is not None: p['chance'] = chance
    return p
# Keystones: three per region (one on ring 4, two on ring 7) and six between regions (ring 6). Unique, powerful, with a drawback.
KEY = {
 'might': [
  ('ks_duelist', 'Duelist\'s Edge', 4, {'critDamage': 0.6, 'critChance': 0.04, 'dodge': -0.04}, None, 'Crits hit far harder: +60% crit damage and +4% crit chance. Drawback: −4% dodge.'),
  ('ks_berserker', 'Berserker', 7, {'physicalPower': 0.2, 'apPerRound': 0.5, 'dodge': -0.08, 'physicalResist': -0.1}, [P('Blood Frenzy', 'bloodied', [{'type': 'gainAp', 'amount': 5, 'target': 'self'}])], '+20% physical power and +0.5 AP a round; at half HP, a frenzy: +5 AP at once. Drawback: −8% dodge and −10% physical debuff resistance.'),
  ('ks_executioner', 'Executioner', 7, {'critChance': 0.05, 'hp': -6}, [P('Reaper\'s Due', 'kill', [{'type': 'gainAp', 'amount': 4, 'target': 'self'}, {'type': 'heal', 'amount': [3, 5], 'target': 'self'}])], 'Every kill gives +4 AP and heals 3–5 HP, so one fall leads to the next. Drawback: −6 max HP.')],
 'guard': [
  ('ks_thornwall', 'Thornwall', 4, {'hp': 4}, [P('Thornwall', 'damaged', [{'type': 'damage', 'amount': [2, 4], 'damageType': 'piercing', 'target': 'other'}])], 'Every hit taken hurts the attacker back for 2–4 damage, and +4 max HP. Drawback: −5% physical power.'),
  ('ks_bulwark', 'Bulwark', 7, {'hp': 20, 'damageTypes': {'physical': {'reduction': 2}}, 'apPerRound': -1}, None, '+20 max HP and 2 less physical damage from every hit: a wall. Drawback: −1 AP every round.'),
  ('ks_undying', 'Undying', 7, {'healingAbsorption': 0.2}, [P('Undying', 'bloodied', [{'type': 'heal', 'amount': [12, 18], 'target': 'self'}, {'type': 'addBuff', 'buff': 'ironskin', 'target': 'self'}])], 'The first time each battle it falls to half HP, it heals 12–18 and its skin turns to iron (Ironskin); +20% healing received. Drawback: −10% physical power and −10% spell power.')],
 'arcana': [
  ('ks_mana_tide', 'Mana Tide', 4, {'mp': 4}, [P('Mana Tide', 'round', [{'type': 'restoreMp', 'amount': 2, 'target': 'self'}])], 'Regains 2 MP every round of battle, and +4 max MP. Drawback: −8% physical power.'),
  ('ks_spellweaver', 'Spellweaver', 7, {'spellPower': 0.25, 'mp': 10, 'hp': -10}, None, '+25% spell power and +10 max MP. Drawback: −10 max HP.'),
  ('ks_elemental_lord', 'Elemental Lord', 7, {'damageTypes': {'magical': {'multiplier': 0.3}}}, [P('Overflow', 'kill', [{'type': 'damage', 'amount': [3, 6], 'damageType': 'force', 'target': 'enemies'}])], '+30% magic damage, and each kill bursts for 3–6 force damage against every enemy. Drawback: takes 15% more magic damage.')],
 'road': [
  ('ks_quickstep', 'Quickstep', 4, {'initiative': 4, 'fleeChance': 0.25}, None, '+4 AP at battle start and +25% flee chance: always first, always gone. Drawback: −4 max HP.'),
  ('ks_pathmaster', 'Pathmaster', 7, {'exploreBonus': 0.25, 'lightSave': 0.3, 'darkThreat': 0.3, 'threat': 1}, None, 'Explores count twice 25% more often, 30% of Explores burn no Light, and the dark is far less dangerous. Drawback: +1 threat (more and tougher foes).'),
  ('ks_ghost_step', 'Ghost Step', 7, {'dodge': 0.12, 'initiative': 2}, [P('Ghost Step', 'dodge', [{'type': 'gainAp', 'amount': 2, 'target': 'self'}])], '+12% dodge, +2 AP at battle start, and every dodge gives 2 AP. Drawback: −8 max HP.')],
 'craft': [
  ('ks_prospector', 'Motherlode', 4, {'luck': 0.04}, None, '+2 to every gathering skill and +4% luck. Drawback: −5% physical power.'),
  ('ks_artisan', 'Master Artisan', 7, {}, None, '+3 to every crafting skill it has trained. Drawback: −5% XP.'),
  ('ks_field_alchemist', 'Field Alchemist', 7, {'healing': 0.35, 'healingAbsorption': 0.15}, None, 'Potions, bandages and heals it uses heal 35% more, and it takes 15% more from heals. Drawback: −10% spell power.')],
 'fortune': [
  ('ks_silver_tongue', 'Silver Tongue', 4, {'challengeEase': 6, 'attributes': {'charisma': 3}}, None, '−6 Story Challenge difficulty and +3 CHA. Drawback: −3% hit chance.'),
  ('ks_fortunes_favourite', 'Fortune\'s Favourite', 7, {'luck': 0.15, 'critChance': 0.05}, None, '+15% luck (more loot rolls) and +5% crit chance. Drawback: enemies crit it 5% more often.'),
  ('ks_golden_touch', 'Golden Touch', 7, {'bossGold': 0.3, 'xpGain': 0.1, 'threat': 1}, [P('Golden Touch', 'kill', [{'type': 'stealGold', 'amount': [2, 6]}], 0.5)], '+30% gold from bosses, +10% XP, and half its kills shake loose 2–6 gold. Drawback: +1 threat.')],
}
DRAW = {  # drawbacks not in the bonus blocks above
 'ks_thornwall': {'physicalPower': -0.05}, 'ks_undying': {'physicalPower': -0.1, 'spellPower': -0.1}, 'ks_mana_tide': {'physicalPower': -0.08},
 'ks_elemental_lord': {'damageTypes': {'magical': {'resistance': -0.15}}}, 'ks_quickstep': {'hp': -4}, 'ks_ghost_step': {'hp': -8},
 'ks_prospector': {'physicalPower': -0.05}, 'ks_artisan': {'xpGain': -0.05}, 'ks_field_alchemist': {'spellPower': -0.1},
 'ks_silver_tongue': {'accuracy': -0.03}, 'ks_fortunes_favourite': {'critAvoidance': -0.05},
}
KICON = {'ks_duelist': '🤺', 'ks_berserker': '🪓', 'ks_executioner': '💀', 'ks_thornwall': '🌵', 'ks_bulwark': '🏰', 'ks_undying': '♾️',
 'ks_mana_tide': '🌊', 'ks_spellweaver': '🕸️', 'ks_elemental_lord': '🌋', 'ks_quickstep': '⚡', 'ks_pathmaster': '🧭', 'ks_ghost_step': '👻',
 'ks_prospector': '⛏️', 'ks_artisan': '🛠️', 'ks_field_alchemist': '⚗️', 'ks_silver_tongue': '🗣️', 'ks_fortunes_favourite': '🍀', 'ks_golden_touch': '👑',
 'ks_juggernaut': '🦏', 'ks_lightwarden': '🌅', 'ks_blink': '✨', 'ks_wayfarer': '🎒', 'ks_treasure_seeker': '💰', 'ks_gambler': '🎲'}
HYBRID = [  # between region i and i+1, on ring 6
 ('ks_juggernaut', 'Juggernaut', ('might', 'guard'), {'hp': 12, 'physicalPower': 0.12, 'damageTypes': {'physical': {'reduction': 1}}, 'dodge': -0.12, 'initiative': -2}, None, '+12 max HP, +12% physical power and 1 less physical damage per hit. Drawback: −12% dodge and −2 AP at battle start.'),
 ('ks_lightwarden', 'Lightwarden', ('guard', 'arcana'), {'healing': 0.25, 'magicResist': 0.15, 'physicalPower': -0.1}, [P('Lightwarden', 'battleStart', [{'type': 'heal', 'amount': [4, 6], 'target': 'allies'}])], 'Heals 25% more, +15% magic debuff resistance, and every battle opens with 4–6 healing for the whole party. Drawback: −10% physical power.'),
 ('ks_blink', 'Blink', ('arcana', 'road'), {'dodge': 0.08, 'mp': 6, 'initiative': 2, 'hp': -6}, [P('Blink', 'damaged', [{'type': 'gainAp', 'amount': 1, 'target': 'self'}], 0.3)], '+8% dodge, +6 max MP, +2 AP at battle start; when hit, a 30% chance to blink away and gain 1 AP. Drawback: −6 max HP.'),
 ('ks_wayfarer', 'Wayfarer\'s Kit', ('road', 'craft'), {'exploreBonus': 0.1, 'hpRegen': 3, 'mpRegen': 2, 'physicalPower': -0.05}, None, 'Explores count twice 10% more often, and +3 HP and +2 MP back each Explore: always ready. Drawback: −5% physical power.'),
 ('ks_treasure_seeker', 'Treasure Seeker', ('craft', 'fortune'), {'luck': 0.1, 'threat': 1}, None, '+10% luck and +1 to every gathering skill. Drawback: +1 threat.'),
 ('ks_gambler', 'Gambler', ('fortune', 'might'), {'critChance': 0.12, 'critDamage': 0.4, 'accuracy': -0.08}, None, '+12% crit chance and +40% crit damage. Drawback: −8% hit chance.'),
]
HYB_SKILLS = {'ks_treasure_seeker': ({g: 1 for g in GATHER}, None)}
KEY_SKILLS = {'ks_prospector': ({g: 2 for g in GATHER}, None), 'ks_artisan': (None, {c: 3 for c in CRAFTS})}

def merge(a, b):
    out = json.loads(json.dumps(a))
    for k, v in (b or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict): out[k] = merge(out[k], v)
        elif isinstance(v, (int, float)) and isinstance(out.get(k), (int, float)): out[k] = round(out[k] + v, 4)
        else: out[k] = v
    return out

def xy(angle, ring):
    a = math.radians(angle - 90)
    return round(ring * R0 * math.cos(a), 1), round(ring * R0 * math.sin(a), 1)

stars = [{'id': 'origin', 'name': 'The Origin', 'kind': 'origin', 'ring': 0, 'x': 0, 'y': 0, 'cost': 0, 'links': [], 'description': 'Where every character starts. Lit from the beginning.'}]
by = {}  # (region, ring) -> [star]
mi = {r: 0 for r in REG}; ni = {r: 0 for r in REG}
for ri, reg in enumerate(REG):
    center = ri * 60
    for ring in range(1, RINGS + 1):
        n = PER[ring]; sp = SPREAD[ring]
        row = []
        for k in range(n):
            ang = center + (0 if n == 1 else -sp + 2 * sp * k / (n - 1))
            kind = 'minor'
            if ring in (2, 3, 5) and k == n // 2: kind = 'notable'
            if ring == 6 and k in (1, 3): kind = 'notable'
            if ring == 4 and k in (1, 2): kind = 'keystone' if k == 2 else 'notable'
            if ring == 7 and k in (1, 3): kind = 'keystone'
            x, y = xy(ang, ring)
            s = {'id': f'{reg}_{ring}_{k + 1}', 'region': reg, 'ring': ring, 'x': x, 'y': y, 'kind': kind, 'links': []}
            row.append(s); stars.append(s)
        by[(reg, ring)] = row
# fill in the stars: the feat library (feat_library.py) for minor and notable stars, the keystones as before
import sys; sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from feat_library import LIB, BUFFS, TABLES
for reg in REG:
    keys = iter(KEY[reg])
    minors = iter(LIB[reg]['minor']); notables = iter(LIB[reg]['notable'])
    for ring in range(1, RINGS + 1):
        for s in by[(reg, ring)]:
            if s['kind'] in ('minor', 'notable'):
                f = next(minors if s['kind'] == 'minor' else notables)
                s.update(json.loads(json.dumps(f)))
                s['cost'] = 1 if s['kind'] == 'minor' else 2
                if 'rank' in s: s['rank'].setdefault('cost', s['cost'])
            else:
                kid, nm, kring, b, procs, text = next(keys)
                assert kring == ring, (kid, ring)
                s['id'] = kid; s['name'] = nm; s['cost'] = 4 if ring == 4 else 6; s['description'] = text
                s['bonuses'] = merge(b, DRAW.get(kid))
                if procs: s['procs'] = procs
                if kid in KEY_SKILLS:
                    sb, tb = KEY_SKILLS[kid]
                    if sb: s['skillBonuses'] = sb
                    if tb: s['trainedSkillBonuses'] = tb
                s['icon'] = KICON.get(kid, '🌟')
    assert next(minors, None) is None and next(notables, None) is None, reg
save('content/buffs/feats.json', BUFFS)
save('content/lootTables/feats.json', TABLES)
# links: ring 1 to the Origin; each star to the nearest one or two of the ring inside; neighbours along a ring
def ang(s): return (math.degrees(math.atan2(s['y'], s['x'])) + 90) % 360
def adiff(a, b): d = abs(a - b) % 360; return min(d, 360 - d)
def link(a, b):
    if b['id'] not in a['links']: a['links'].append(b['id'])
    if a['id'] not in b['links']: b['links'].append(a['id'])
ring_all = {r: [s for s in stars if s['ring'] == r] for r in range(0, RINGS + 1)}
for s in ring_all[1]: link(s, stars[0])
for r in range(2, RINGS + 1):
    for s in ring_all[r]:
        inner = sorted([t for t in ring_all[r - 1] if t.get('region') == s['region']], key=lambda t: adiff(ang(s), ang(t)))
        link(s, inner[0])
        if len(inner) > 1 and adiff(ang(s), ang(inner[1])) - adiff(ang(s), ang(inner[0])) < 4: link(s, inner[1])
for r in range(1, RINGS + 1):
    for reg in REG:
        row = by[(reg, r)]
        for a, b in zip(row, row[1:]):
            if r in (1, 3, 5, 6, 7) and not (a['kind'] == 'keystone' and b['kind'] == 'keystone'): link(a, b)
# crossings between neighbouring regions on rings 2 and 5 (the edge stars)
for i, reg in enumerate(REG):
    nxt = REG[(i + 1) % 6]
    for r in (2, 5):
        link(by[(reg, r)][-1], by[(nxt, r)][0])
# hybrid keystones on ring 6, between regions
for i, (kid, nm, (ra, rb), b, procs, text) in enumerate(HYBRID):
    a0 = REG.index(ra) * 60 + 30
    x, y = xy(a0, 6.35)
    s = {'id': kid, 'name': nm, 'kind': 'keystone', 'region': ra, 'regions': [ra, rb], 'ring': 6, 'x': x, 'y': y, 'cost': 6, 'icon': KICON[kid], 'links': [], 'description': text, 'bonuses': b}
    if procs: s['procs'] = procs
    if kid in HYB_SKILLS:
        sb, tb = HYB_SKILLS[kid]
        if sb: s['skillBonuses'] = sb
    link(s, by[(ra, 5)][-1]); link(s, by[(rb, 5)][0])
    stars.append(s)
for s in stars: s['links'].sort()
save('content/feats/starfield.json', stars)
from collections import Counter
print(len(stars), 'stars', Counter(s['kind'] for s in stars), 'full sky costs', sum(s.get('cost', 0) for s in stars))

# Star-Charts: one per region, epic, a feat point in that region; in the global rare-treasure table (weight like its epics)
charts = [{'id': f'star_chart_{r}', 'name': f'Star-Chart of {RN[r]}', 'icon': '🗺️', 'rarity': 'epic', 'type': 'consumable', 'value': 500,
           'description': f'An ancient chart of the stars of {RN[r]}, inked in silver. Reading it gives the reader one feat point for the {RN[r]} region of the starfield. Extremely rare.',
           'charges': 1, 'use': {'when': 'outside', 'effects': [{'type': 'featPoint', 'region': r}]}} for r in REG]
save('content/items/star_charts.json', charts)
p = 'content/lootTables/core.json'; d = json.load(open(p))
t = [x for x in d if x['id'] == 'rare_treasures'][0]
have = {e.get('item') for e in t['entries']}
for c in charts:
    if c['id'] not in have: t['entries'].append({'item': c['id'], 'weight': 0.2})
save(p, d)
