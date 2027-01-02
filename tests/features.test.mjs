// Game-wide features: Story Challenge ease, attribute draughts, once-a-night challenges, the combat log.
import { db, ok, done, at2, mk, settle, placesOf, inv } from './lib.mjs';

// ---- Story Challenge ease (gear, buffs) ----
{
  const target = (g) => { g.state.scene = null; g.startEncounter('ohr_hq_gentling'); const t = g.challenge()?.who?.[0]?.target; g.state.scene = null; return t; };
  const g = at2('old_hunt_road', 20); const base = target(g);
  g.state.inventory.riddlers_knot = 1; g.equipItem('riddlers_knot');
  ok(target(g) === base - 5, `the Riddler's Knot takes 5 off a Story Challenge target (${base} → ${target(g)})`);
  const h = at2('old_hunt_road', 20); h.state.inventory.clear_head_tea = 1; h.useItem('clear_head_tea');
  ok(target(h) === base - 5, 'Clear-Head Tea takes 5 off');
}

// ---- Attribute draughts: +5 for an hour, with an alchemy pattern each ----
for (const a of ['strength', 'agility', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma', 'perception']) {
  const b = db.buffs[`draught_${a}`];
  ok(b?.bonuses?.attributes?.[a] === 5 && b.duration?.type === 'time' && b.duration.amount === 60, `draught_${a}: +5 for 60 minutes`);
  ok(db.items[`pattern_${a}_draught`]?.pattern?.result === `${a}_draught` && db.items[`pattern_${a}_draught`].pattern.skill === 'alchemy', `${db.items[`${a}_draught`].name} has an alchemy pattern`);
  const g = mk(); g.state.inventory[`${a}_draught`] = 1; g.useItem(`${a}_draught`);
  ok(JSON.stringify(g.state.player).includes(`draught_${a}`) && !g.state.inventory[`${a}_draught`], `drinking ${db.items[`${a}_draught`].name} gives the buff`);
}

// ---- Midnight at the King's bed: once a game day, for each faction (a weak party fails, and must wait for the next night) ----
for (const f of ['radiant_order', 'azure_conclave', 'gilded_chamber']) {
  const g = at2(placesOf('objects', 'royal_infirmary')[0], 1); g.state.quests[`throne_${f}`] = { status: 'active', progress: db.quests[`throne_${f}`].goals.map(() => 0), times: 0 };
  const labels = () => { g.state.scene = null; g.interact('royal_infirmary'); const l = (g.state.scene?.choices ?? []).map((c) => c.label); return l; };
  ok(labels().some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: Midnight at the King's bed is offered`);
  g.state.scene = null; g.startEncounter(`throne_${f}_night`); settle(g);
  const after = labels();
  ok(after.some((l) => /not again tonight/.test(l)) && !after.some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: not again the same game day`);
  g.state.seenOn[`throne_${f}_night`] = '0-01-01'; // the next day
  ok(labels().some((l) => /^Midnight at the King's bed \(/.test(l)), `${f}: offered again the next game day`);
}

// ---- The combat log: no "the" before named creatures ----
{
  const g = at2('kedric_valley_road' in db.locations ? 'kedric_valley_road' : placesOf('encounters', 'rb_bloodmane')[0] ?? 'forest');
  g.startEncounter('rb_bloodmane_battle'); settle(g);
  const log = JSON.stringify(g.state.log ?? []);
  ok(log.includes('Bloodmane') && !/\b[Tt]he Bloodmane\b/.test(log), 'named creatures have no "the" in the combat log');
}
// ---- Masterworker: crafting a masterwork (not a plain craft, nor a "+1 charge") earns it ----
{
  const S = await import(new URL('../src/engine/skills.js', import.meta.url));
  const pid = 'pattern_rift_iron_blade'; const pat = db.items[pid].pattern;
  const setup = () => { const g = mk(); const pc = g.state.player; pc.recipes = [pid]; pc.skills = { ...(pc.skills ?? {}), blacksmithing: 10 }; for (const c of pat.components) g.state.inventory[c.item] = c.count; return [g, pc]; };
  const has = (g, id) => Object.keys(g.state.inventory).some((k) => k === id || k.startsWith(`${id}#`)); // gear pieces are "id#n"
  const [p, ppc] = setup(); const odds = S.craftInfo(db, p.state, ppc, pid).odds;
  p.withSave((ctx) => S.craft(ctx, ppc, pid, [], () => (odds.masterwork + odds.success) / 2));
  ok(has(p, 'rift_iron_blade') && !p.state.achievements?.masterworker, 'a plain craft does not earn Masterworker');
  const [m, mpc] = setup(); m.withSave((ctx) => S.craft(ctx, mpc, pid, [], () => 0));
  ok(has(m, 'rift_iron_blade~mw') && m.state.achievements?.masterworker, 'crafting a masterwork earns Masterworker');
}

// ---- Trainers teach only what they'd offer the party in person ----
{
  const P = await import('../src/engine/party.js');
  const withCompanion = (loc) => {
    const g = at2(loc);
    const tpl = Object.values(db.companions)[0];
    const c = P.createCompanion(db, g.state, tpl, { bound: true });
    c.levelPoints = 5; c.trainChecks = {};
    g.state.companions = { [c.id]: c }; g.state.party.members.push(c.id);
    return [g, c];
  };
  // Aurelie Vance trains Potionmaker only once it's unlocked: a companion arriving at her shop doesn't roll for it.
  const [g, c] = withCompanion('trade_crooked_alembic');
  g.goTo('isaborne_trade'); g.goTo('trade_crooked_alembic');
  ok(!('potionmaker' in c.trainChecks) && !c.classes?.potionmaker, 'a companion doesn\'t train in a class its trainer hasn\'t unlocked yet');
  // Captain Brenna teaches Warrior (open) but not Scout (locked): only Warrior is on offer.
  const [h, d] = withCompanion('guild_hall');
  h.goTo('training_ground'); h.goTo('guild_hall');
  ok('warrior' in d.trainChecks && !('scout' in d.trainChecks), 'a companion rolls only for the unlocked classes of a trainer here');
  // A locked skill teacher: nothing on offer, and training is refused.
  const t = at2(placesOf('npcs', 'runesmith_thora')[0]); t.state.inventory.gold = 9999; t.talkTo('runesmith_thora');
  ok(!t.skillTrainingOptions().length && t.trainSkill('enchanting', null, 1), 'a skill teacher who hasn\'t unlocked a skill offers no lessons and refuses training');
  // Once unlocked, the lesson is on offer.
  t.state.quests.enchant_runes_old_way = { status: 'done', times: 1 };
  ok(t.skillTrainingOptions().some((o) => o.skill === 'enchanting' && !o.reason), 'once the teacher unlocks it, the lesson is on offer');
}

// ---- Errand: a PC at Home trains a class ----
{
  const E = await import('../src/engine/errands.js');
  const g = at2('guild_hall');
  const bo = { ...structuredClone(g.state.player), id: 'pc_bo', name: 'Bo', classes: {}, levelPoints: 3, tu: 30, tuUpdatedAt: Date.now() };
  delete bo.errand; delete bo.npc;
  g.state.companions = { ...(g.state.companions ?? {}), pc_bo: bo };
  (g.state.discovered ??= {}).npcs = { ...(g.state.discovered.npcs ?? {}), captain_brenna: true };
  const ctx = { db, state: g.state, log() {} };
  const ch = E.errandChoices(db, g.state, bo);
  ok(ch.trainClass.some((o) => o.npc === 'captain_brenna' && o.class === 'warrior') && !ch.trainClass.some((o) => o.class === 'scout'),
    'Train a class lists the classes a met trainer teaches now (Warrior), not locked ones (Scout)');
  const spec = { type: 'trainClass', npc: 'captain_brenna', class: 'warrior', count: 2 };
  const plan = E.planErrand(db, g.state, bo, spec);
  ok(!plan.reason && plan.work === 2 * E.CLASS_TRAIN_TU, `2 levels: ${2 * E.CLASS_TRAIN_TU} TU of work (${plan.reason ?? plan.work})`);
  ok(E.planErrand(db, g.state, bo, { ...spec, count: 4 }).reason, 'no more levels than level points');
  ok(!E.startErrand(ctx, bo, spec), 'sent off');
  bo.errand.endsAt = Date.now() - 1; bo.errand.fail = 0;
  E.checkErrands(ctx, () => 0.5);
  ok(bo.classes.warrior?.level === 2 && bo.levelPoints === 1, `back with Warrior 2 and 1 level point left (${bo.classes.warrior?.level}, ${bo.levelPoints})`);
  ok(/Warrior 2/.test(bo.errandLog?.[0]?.text ?? ''), 'the report lists the levels');
}

// ---- Leaderboards with every account's characters ----
{
  const R = await import('../src/engine/records.js');
  const board = { title: 'B', record: 'dungeon_depth', unit: 'floor', entries: [{ name: 'Hubb', icon: '🧓', value: 14 }] };
  const st = { records: { dungeon_depth: 12 } };
  const online = { top: [{ name: 'Ash', title: 'Trophy Hunter', value: 30 }, { name: 'Wren', value: 9, mine: true, slot: 'c1' }, { name: 'Bo', value: 11 }], values: [30, 11, 9], mine: [{ slot: 'c1', value: 9 }] };
  const rows = R.leaderboardRows(board, st, 'Wren', Date.UTC(2026, 11, 1), { online, slot: 'c1' });
  ok(rows.map((r) => `${r.rank}:${r.name}:${r.value}`).join('|') === '1:Ash, Trophy Hunter:30|2:Hubb:14|3:Wren:12|4:Bo:11',
    `players join the townsfolk; this character's stored entry gives way to its live value (${rows.map((r) => `${r.rank}:${r.name}`).join(' ')})`);
  const many = { top: Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, value: 100 - i })), values: [...Array.from({ length: 30 }, (_, i) => 100 - i), 9], mine: [{ slot: 'c1', value: 9 }] };
  const r2 = R.leaderboardRows(board, st, 'Wren', Date.UTC(2026, 11, 1), { online: many, slot: 'c1' });
  ok(r2.length === 11 && r2.at(-1).you && r2.at(-1).rank === 32, `the top 10, then the party with its true rank (${r2.at(-1).rank})`);
  ok(R.leaderboardRows(board, st, 'Wren').map((r) => r.rank).join() === '1,2', 'offline: the party and the townsfolk, as before');
}

// ---- Errand: open lockboxes ----
{
  const E = await import('../src/engine/errands.js');
  const g = at2('guild_hall');
  const mkPc = (id, skills) => ({ ...structuredClone(g.state.player), id, name: id, skills, tu: 30, tuUpdatedAt: Date.now(), errand: undefined });
  const kit = mkPc('pc_kit', { lockpicking: 5 }), dud = mkPc('pc_dud', {});
  g.state.companions = { ...(g.state.companions ?? {}), pc_kit: kit, pc_dud: dud };
  g.state.inventory.locked_chest_common = 2; (g.state.errandStash ??= { items: {}, dropped: {} }).items.locked_chest_common = 1;
  const ctx = { db, state: g.state, log() {} };
  ok(!E.errandChoices(db, g.state, dud).lockboxes.length && E.planErrand(db, g.state, dud, { type: 'lockboxes', item: 'locked_chest_common', count: 1 }).reason,
    'no Lockpicking: no lockbox errand');
  const ch = E.errandChoices(db, g.state, kit).lockboxes.find((o) => o.item === 'locked_chest_common');
  ok(ch?.count === 3, `lists the chests in the stash and inventory (${ch?.count})`);
  const spec = { type: 'lockboxes', item: 'locked_chest_common', count: 3 };
  const plan = E.planErrand(db, g.state, kit, spec);
  ok(!plan.reason && plan.work === 3 && !plan.location, `3 locks: 3 TU of work at Home (${plan.reason ?? plan.work})`);
  ok(!E.startErrand(ctx, kit, spec) && !g.state.inventory.locked_chest_common && !g.state.errandStash.items.locked_chest_common, 'the chests go with them');
  kit.errand.endsAt = Date.now() - 1;
  E.checkErrands(ctx, () => 0.01); // every lock opens
  const st = g.state.errandStash.items;
  ok(!st.locked_chest_common && Object.keys(st).length > 0, `all 3 opened, the loot in the stash (${JSON.stringify(st)})`);
  ok(/opened 3 of 3: [^.]+\. It waits/.test(kit.errandLog?.[0]?.text ?? ''), `the report says so (${kit.errandLog?.[0]?.text})`);
  // Locks that hold come back.
  g.state.inventory.locked_chest_common = 2; kit.tu = 30; kit.tuUpdatedAt = Date.now(); delete kit.errand;
  const again = E.startErrand(ctx, kit, { type: 'lockboxes', item: 'locked_chest_common', count: 2 }); if (again) console.log('start:', again); kit.errand.endsAt = Date.now() - 1;
  E.checkErrands(ctx, () => 0.999);
  ok(g.state.errandStash.items.locked_chest_common === 2 && /opened 0 of 2; 2 still locked/.test(kit.errandLog?.[0]?.text ?? ''), `locks that hold: the chests come back (${kit.errandLog?.[0]?.text})`);
}

// ---- Gear loadouts and saved decks ----
{
  const L = await import('../src/engine/loadouts.js');
  const G = await import('../src/engine/gear.js');
  const g = at2('guild_hall');
  const pc = g.state.player;
  ok(g.saveLoadout('gear', 'Tank'), 'locked until a character fills every slot');
  // Fill every slot with something that fits.
  const layout = G.slotLayout(db, pc);
  const fitting = (sl) => Object.values(db.items).find((it) => G.fits(it, sl) && !it.twoHanded && !(it.requires) && (it.level ?? 1) <= 1);
  pc.equipment = {};
  for (const sl of layout) { const it = fitting(sl); if (it) pc.equipment[sl.id] = it.id; }
  const filled = L.enoughGear(db, pc);
  g.state.inventory.gold = (g.state.inventory.gold ?? 0) + 1; g.giveXp?.(0); // any action commits
  g.saveLoadout('gear', 'x'); // (commits only on success)
  g.as('p').equipItem?.('nothing'); 
  L.checkLoadoutUnlocks({ db, state: g.state, log() {} });
  ok(filled && g.state.unlocks?.gearLoadouts, `every slot filled: gear loadouts unlock (${filled})`);
  ok(!g.saveLoadout('gear', 'Full kit'), 'save the full set');
  const head = layout.find((s) => s.type === 'head').id; const hat = pc.equipment[head];
  g.unequipSlot(head);
  ok(!pc.equipment[head] && g.state.inventory[hat] > 0, 'take the hat off');
  ok(!g.equipLoadout('Full kit') && pc.equipment[head] === hat, 'the loadout puts it back on');
  // A piece another PC is wearing comes back to this one.
  const bo = { ...structuredClone(pc), id: 'pc_bo2', name: 'Bo', equipment: {}, gearLoadouts: [], deckLoadouts: [] };
  g.state.companions = { ...(g.state.companions ?? {}), pc_bo2: bo };
  g.unequipSlot(head); bo.equipment[head] = hat; g.state.inventory[hat] -= 1; if (!g.state.inventory[hat]) delete g.state.inventory[hat];
  ok(!g.equipLoadout('Full kit') && pc.equipment[head] === hat && !bo.equipment[head], 'a piece worn by another PC is taken back for the loadout');
  // Decks
  const deckLocked = g.saveLoadout('deck', 'Burst');
  pc.classes = Object.fromEntries(['warrior', 'scout', 'mage', 'cleric', 'rogue'].map((c) => [c, { level: 10, attributes: {} }]));
  L.checkLoadoutUnlocks({ db, state: g.state, log() {} });
  const cards = L.cardCount(db, pc);
  ok(deckLocked && cards >= 10 && g.state.unlocks.deckLoadouts, `saved decks unlock at 10 cards (${cards})`);
  {
    ok(!g.saveLoadout('deck', 'All'), 'save a deck');
    const info = g.deckInfo(); const first = Object.keys(info.deck)[0];
    g.setDeckCount(first, 0);
    ok(!g.loadDeck('All') && (g.deckInfo().deck[first] ?? 0) === info.deck[first], 'loading it puts the card back');
  }
  ok(L.loadoutsWith(g.state, hat).some((x) => x.name === 'Full kit' && x.who === pc.name), 'a piece knows which loadouts it is in');
  { // 15 of 21 slots unlocks it; 14 doesn't.
    const t = at2('guild_hall'); const q = t.state.player; q.equipment = {};
    const sl = G.slotLayout(db, q); for (const x of sl.slice(0, 14)) { const it = fitting(x); if (it) q.equipment[x.id] = it.id; }
    const n14 = L.filledSlots(db, q); const ctx2 = { db, state: t.state, log() {} }; L.checkLoadoutUnlocks(ctx2); const at14 = Boolean(t.state.unlocks?.gearLoadouts);
    const x15 = sl.find((x) => !q.equipment[x.id] && fitting(x)); q.equipment[x15.id] = fitting(x15).id; L.checkLoadoutUnlocks(ctx2);
    ok(n14 === 14 && !at14 && t.state.unlocks.gearLoadouts, `14 slots: still locked; 15: unlocked (${n14}, ${at14})`);
  }
  { // "No change" slots, and saving again after changes
    const neck = layout.find((x) => x.type === 'neck').id;
    const amulet = pc.equipment[neck];
    ok(!g.resaveLoadout('gear', 'Full kit', [head]), 're-save with the head slot unticked');
    g.unequipSlot(head); g.unequipSlot(neck);
    g.equipLoadout('Full kit');
    ok(!pc.equipment[head] && pc.equipment[neck] === amulet, `unticked: the head stays bare; the neck piece comes back (${pc.equipment[head]})`);
    g.equipItem(hat, head);
    const before = pc.gearLoadouts.find((x) => x.name === 'Full kit').slots[neck];
    g.unequipSlot(neck);
    ok(!g.resaveLoadout('gear', 'Full kit'), 're-save from the gear worn now (boxes as they were)');
    ok(!g.saveLoadout('gear', 'Hatless', [head]) && !pc.gearLoadouts.find((x) => x.name === 'Hatless').slots[head], 'a new loadout leaves unticked slots out');
    const lo = pc.gearLoadouts.find((x) => x.name === 'Full kit');
    ok(before && !lo.slots[neck] && !lo.slots[head] && lo.keep.includes(head), `re-saved: the bare neck is out of it, the head still left out (${JSON.stringify(lo.keep)})`);
    g.equipItem(amulet, neck);
    // A ticked slot saved empty: putting the loadout on takes off whatever is there.
    g.unequipSlot(neck);
    ok(!g.saveLoadout('gear', 'Bare neck') && pc.gearLoadouts.find((x) => x.name === 'Bare neck').slots[neck] === null, 'a ticked empty slot is saved as empty');
    g.equipItem(amulet, neck);
    ok(!g.equipLoadout('Bare neck') && !pc.equipment[neck] && g.state.inventory[amulet] > 0, 'putting it on takes the amulet off');
    g.equipItem(amulet, neck);
  }
  const del = g.removeLoadout('gear', 'Full kit');
  ok(!del && !pc.gearLoadouts.some((x) => x.name === 'Full kit'), `delete a loadout (${del} ${JSON.stringify(pc.gearLoadouts.map((x) => x.name))})`);
}


// ---- Gear levels and carry limits ----
{
  const { gearStats, carryInfo, RARITY_FACTORS } = await import('../src/engine/gearLevel.js');
  ok(RARITY_FACTORS.slice(0, 5).join() === '1,2,3,6,10', `rarity factors are triangular (${RARITY_FACTORS})`);
  const g = mk();
  const pc = g.state.player;
  Object.assign(pc.stats.attributes, { strength: 45, constitution: 29 });
  pc.stats.level = 7;
  const lim = carryInfo(db, pc);
  ok(lim.encumbrance.limit === 37 + 7, `encumbrance = ½ × (45 + 29) + level 7 = 44 (${lim.encumbrance.limit})`);
  // Zone gear sits near a quarter of the zone's level.
  for (const [id, want] of [['ud_crystalweave_hood', 5], ['legion_scale', 4], ['rawhide_bracers', 1], ['zephyr_shawl', 2]]) {
    ok(gearStats(db, db.items[id]).level === want, `${id} is level ${want} (${gearStats(db, db.items[id]).level})`);
  }
}

// ---- Food: each character's palate (foods.js) ----
{
  const F = await import('../src/engine/foods.js');
  const { derive } = await import('../src/engine/combat/rules.js').catch(() => ({}));
  const foods = Object.values(db.items).filter((i) => (i.tags ?? []).includes('food') && i.use).map((i) => i.id);
  ok(Object.values(db.items).filter((i) => (i.tags ?? []).includes('food')).every((i) => Array.isArray(i.flavors)), 'every food item names its flavors');
  const g = mk(); const pc = g.state.player; const food = foods[0];
  g.state.inventory[food] = 2; g.useItem(food);
  const op = pc.palate?.foods?.[food]?.opinion;
  ok(['hated', 'indifferent', 'liked', 'favorite'].includes(op), `eating ${food} the first time forms an opinion (${op})`);
  g.useItem(food);
  ok(pc.palate.foods[food].times === 2 && g.state.foods[food].times === 2, 'the character and the party both count the meal');
  ok(F.foodOpinions(g.state, food)[0]?.[1] === pc.palate.foods[food].opinion, 'the tooltip reads the character\'s opinion');
  // Favorite → Comfort Food; hated → Queasy.
  const h = mk(); const p2 = h.state.player; const a = foods[1], b = foods[2];
  F.palateOf(h.state, p2).foods[a] = { times: 1, opinion: 'favorite' }; p2.palate.foods[b] = { times: 1, opinion: 'hated' };
  h.state.inventory[a] = 1; h.useItem(a);
  ok(p2.buffs.some((x) => x.id === 'comfort_food'), 'a favorite gives Comfort Food');
  h.state.inventory[b] = 1; h.useItem(b);
  ok(p2.buffs.some((x) => x.id === 'queasy') && !p2.buffs.some((x) => x.id === 'comfort_food'), 'a hated food gives Queasy (and ends Comfort Food)');
  // Variety: ten different foods → Varied Diet; the same food over and over → Monotonous Diet.
  const v = mk(); const p3 = v.state.player;
  for (const f of foods.slice(3, 13)) { v.state.inventory[f] = 1; v.useItem(f); }
  ok(F.varietyOf(p3).status === 'varied' && p3.buffs.some((x) => x.id === 'varied_diet'), 'ten different meals: Varied Diet');
  for (let k = 0; k < 8; k++) { v.state.inventory[foods[3]] = 1; v.useItem(foods[3]); }
  ok(F.varietyOf(p3).status === 'monotonous' && p3.buffs.some((x) => x.id === 'monotonous_diet') && !p3.buffs.some((x) => x.id === 'varied_diet'), 'the same food again and again: Monotonous Diet');
  // Monotony and acquired taste.
  const pal = { foods: { x: { times: 9, opinion: 'liked' } }, recent: ['x', 'x', 'y', 'z'], acquired: 0 };
  const eater = { name: 'T', palate: pal };
  F.eatMeal({ db, state: { foods: {} } }, 'x', eater, { name: 'X' }, () => {}, () => 0.1);
  ok(pal.foods.x.opinion === 'indifferent', 'three of the last five meals: the food may sour (a step down)');
  const pal2 = { foods: { x: { times: 9, opinion: 'liked' } }, recent: ['a', 'b', 'c', 'd'], acquired: 0 };
  F.eatMeal({ db, state: { foods: {} } }, 'x', { name: 'U', palate: pal2 }, { name: 'X' }, () => {}, () => 0.1);
  ok(pal2.foods.x.opinion === 'favorite' && pal2.acquired === 1, 'the 10th serving may win them over (a step up)');
  // Racial leanings tilt the odds.
  const wd = F.opinionWeights(db, { race: 'dwarf' }, ['ale']), wh = F.opinionWeights(db, { race: 'human' }, ['ale']);
  ok(wd.favorite > wh.favorite && wd.hated < wh.hated, 'a dwarf is likelier to love ale than a human');
  ok(F.opinionWeights(db, { race: 'dwarf' }, ['greens']).hated > wh.hated, 'and likelier to hate greens');
  // Milestones: permanent bonuses for different foods tasted.
  const m = mk(); const p4 = m.state.player; const before = derive ? derive(m.playerSheet()).maxHp : null;
  F.palateOf(m.state, p4); for (const f of foods.slice(0, 10)) p4.palate.foods[f] = { times: 1, opinion: 'indifferent' };
  ok(F.palateMilestones(p4).reached.length === 2 && F.palateBonuses(p4).length === 2, 'ten foods: two milestones reached');
  if (derive) ok(derive(m.playerSheet()).maxHp > before, `milestones raise Max HP (${before} → ${derive(m.playerSheet()).maxHp})`);
  // Meals that aren't items, for the whole party; a forced opinion.
  const e = mk(); const ctx = { db, state: e.state, log() {} };
  const { applyEffects } = await import('../src/engine/effects.js');
  applyEffects(ctx, [{ type: 'eatFood', food: 'barrow_dust', name: 'Barrow Dust', opinion: 'hated', party: true }]);
  ok(e.state.player.palate.foods.barrow_dust?.opinion === 'hated' && e.state.player.buffs.some((x) => x.id === 'queasy'), 'Barrow Dust: always hated, and Queasy');
  // Older saves: opinions by name in the party record move onto the character.
  const o = mk(); o.state.foods = { honey_cake: { times: 2, by: { [o.state.player.name]: 2 }, opinion: { [o.state.player.name]: 'liked' } } }; delete o.state.player.palate;
  ok(F.palateOf(o.state, o.state.player).foods.honey_cake?.opinion === 'liked', 'an older save\'s opinions move to the character');
  // The best next meal: a favorite first, a hated food never.
  const s2 = mk(); const p5 = s2.state.player; F.palateOf(s2.state, p5).foods[a] = { times: 3, opinion: 'favorite' }; p5.palate.foods[b] = { times: 1, opinion: 'hated' };
  s2.state.inventory = { [a]: 1, [b]: 1, [foods[5]]: 1 };
  const sug = F.mealSuggestions(db, s2.state, p5);
  ok(sug[0].id === a && sug[sug.length - 1].id === b, `best next meal: the favorite first, the hated food last (${sug.map((x) => x.id)})`);
}

// ---- Deeper Into the Dark counts the clues the party already has ----
{
  const g = mk(); const Qm = await import('../src/engine/quests.js');
  ((g.state.factionStats ??= {}).necromancer ??= {}).clues = { value: 12, at: Date.now() };
  g.state.quests.necro_deeper = { status: 'active', progress: [0, 0], times: 0 };
  ok(Qm.goalProgress(db, g.state, 'necro_deeper')[0] === 12, 'Deeper Into the Dark starts from the current clue count (12 of 16)');
  g.state.factionStats.necromancer.clues.value = 20;
  ok(Qm.goalProgress(db, g.state, 'necro_deeper')[0] === 16, 'and is met once the count reaches 16');
}

// ---- Optional components: extra gem sockets on gear, a lower AP cost on battle items ----
{
  const S = await import(new URL('../src/engine/skills.js', import.meta.url));
  const GI = await import(new URL('../src/engine/gearInstances.js', import.meta.url));
  const blade = db.items.rift_iron_blade;
  const v = S.craftedVariant(db, mk().state, 'rift_iron_blade', [{ item: 'wolf_fang', name: 'Geode-Set', sockets: 2 }], false, {});
  ok(db.items[v].extraSockets === 2 && db.items[v].name.startsWith('Geode-Set'), 'an optional with "sockets" makes a variant with extra sockets');
  const st = mk().state; const rng = () => 0.5;
  const a = GI.createPiece(db, st, 'rift_iron_blade', rng); const b = GI.createPiece(db, st, v, rng);
  const plain = st.gear[a].sockets.length; const more = st.gear[b].sockets.length;
  ok(more === plain + 2, `each piece made has 2 more sockets (${plain} → ${more})`);
  const potion = Object.values(db.items).find((i) => i.use && i.type === 'consumable' && (i.use.cost ?? 5) >= 3);
  const q = S.craftedVariant(db, mk().state, potion.id, [{ item: 'herb', name: 'Quick', useCost: -2 }], false, {});
  ok(db.items[q].use.cost === (potion.use.cost ?? 5) - 2 && db.items[q].name.startsWith('Quick'), `an optional with "useCost" lowers the AP to use it (${potion.use.cost ?? 5} → ${db.items[q].use.cost})`);
  ok(blade.extraSockets === undefined, 'the base item is unchanged');
  const heal = Object.values(db.items).find((i) => i.use?.effects?.some((e) => e.type === 'heal' && Array.isArray(e.amount)));
  const h0 = heal.use.effects.find((e) => e.type === 'heal').amount;
  const sv = S.craftedVariant(db, mk().state, heal.id, [{ item: 'herb', name: 'Strong', potency: 0.5 }], false, {});
  const h1 = db.items[sv].use.effects.find((e) => e.type === 'heal').amount;
  ok(h1[0] === Math.ceil(h0[0] * 1.5) && h1[1] === Math.ceil(h0[1] * 1.5), `an optional with "potency" heals more (${h0} → ${h1})`);
  const S2 = S.mergeBonuses({ damageTypes: { fire: { resistance: 0.1 } } }, { damageTypes: { fire: { resistance: 0.05 } }, skills: { fishing: 1 } });
  ok(Math.abs(S2.damageTypes.fire.resistance - 0.15) < 1e-9 && S2.skills.fishing === 1, 'optional bonuses merge resistances and skills (not lost)');
  // Longer buffs, sturdier gear, taint resistance
  const meal = Object.values(db.items).find((i) => i.use?.effects?.some((e) => e.type === 'addBuff' && db.buffs[e.buff]?.duration?.type === 'time'));
  const slow = S.craftedVariant(db, mk().state, meal.id, [{ item: 'bone_fragments', name: 'Slow-Cooked', buffDuration: 0.5 }], false, {});
  ok(db.items[slow].use.effects.find((e) => e.type === 'addBuff').durationScale === 1.5, 'an optional with "buffDuration" stretches the buff (×1.5)');
  const B = await import(new URL('../src/engine/buffs.js', import.meta.url));
  const bid = meal.use.effects.find((e) => e.type === 'addBuff').buff; const mins = db.buffs[bid].duration.amount;
  const l1 = []; B.addBuff(db, l1, bid, 1, { now: 0 }); const l2 = []; B.addBuff(db, l2, bid, 1, { now: 0, durationScale: 1.5 });
  ok(l2[0].expiresAt === l1[0].expiresAt * 1.5, `the buff lasts 50% longer (${mins} → ${mins * 1.5} min)`);
  const tough = S.craftedVariant(db, mk().state, 'rift_iron_blade', [{ item: 'raw_meat', name: 'Tempered', breakResist: 0.5, taintResist: 1 }], false, {});
  ok(Math.abs(db.items[tough].breakChance - GI.BREAK_CHANCE * 0.5) < 1e-12 && db.items[tough].taintReduction === 1, 'an optional with "breakResist" / "taintResist" makes sturdier gear');
  ok(GI.effectiveTaint(db, { base: tough, taint: 3, sockets: [] }) === 2, 'its own taint resistance lowers effective Taint');
}
// ---- Optional components at the bench: one more made, a random enchantment ----
{
  const S = await import(new URL('../src/engine/skills.js', import.meta.url));
  const pid = 'pattern_rift_iron_blade'; const pat = db.items[pid].pattern;
  const saved = pat.optional;
  pat.optional = [{ item: 'herb', count: 1, extraCount: 1 }, { item: 'wolf_fang', count: 1, randomModifier: true }];
  const g = mk(); const pc = g.state.player; pc.recipes = [pid]; pc.skills = { ...(pc.skills ?? {}), blacksmithing: 30 };
  for (const c of [...pat.components, ...pat.optional]) g.state.inventory[c.item] = (g.state.inventory[c.item] ?? 0) + c.count;
  const seq = [0.5, 0.3]; let n = 0;
  g.withSave((ctx) => S.craft(ctx, pc, pid, [0, 1], () => seq[n++] ?? 0.5));
  const made = Object.keys(g.state.gear ?? {}).filter((k) => k.startsWith('rift_iron_blade'));
  ok(made.length === 2, `"extraCount" makes one more (${made.length} made)`);
  ok(made.every((k) => g.state.gear[k].mods?.length === 1), `"randomModifier" enchants each piece (${made.map((k) => g.state.gear[k].mods).join(', ')})`);
  pat.optional = saved;
}

// ---- Bonuses don't weigh: modifiers, gems, optional components and masterworks keep the base item's level, encumbrance and arcana ----
{
  const S = await import(new URL('../src/engine/skills.js', import.meta.url));
  const GL = await import(new URL('../src/engine/gearLevel.js', import.meta.url));
  const GI = await import(new URL('../src/engine/gearInstances.js', import.meta.url));
  const st = mk().state; const base = 'rift_iron_blade';
  const v = S.craftedVariant(db, st, base, [{ item: 'raw_meat', name: 'Heavy', bonuses: { hp: 20, mp: 20, spellPower: 5 } }], true, db.items.pattern_rift_iron_blade.pattern);
  const p = GI.createPiece(db, st, v, () => 0.1, { mods: ['flaming', 'of_the_magi'] });
  const gem = Object.values(db.items).find((i) => i.gem?.bonuses?.mp || i.gem?.bonuses?.attributes);
  if (gem) { st.gear[p].sockets[0] = { color: 'white', gem: gem.id }; GI.registerPiece(db, st, p); }
  const [a, b, c] = [base, v, p].map((id) => GL.gearStats(db, db.items[id]));
  ok(['level', 'encumbrance', 'arcana'].every((k) => a[k] === b[k] && a[k] === c[k]), `a masterwork variant with extras, modifiers and a gem keeps level ${a.level}, encumbrance ${a.encumbrance}, arcana ${a.arcana}`);
}

done();
