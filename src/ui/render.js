// Draws the whole screen from the game state. Simple approach: redraw everything
// after each action. Fast enough for a text game and keeps UI code easy to follow.
//
// Layout: a top bar with a collapsible ☰ Menu, and one main window. The main window
// shows one "view" at a time:
//   story    — the log + action buttons (normal play)
//   panel    — Inventory, Bestiary, ... opened from the menu, until closed
//   browser  — admin: list of all content, with + New
//   editor   — admin: edit or create one entry

import { adminResetDialog, adminStatsDialog, changePasswordDialog, logOut } from './account.js';
import { BEHAVIORS, BEHAVIOR_GROUPS, DEFAULT_PC_BEHAVIORS, TARGET_RULES, defaultsOf, describeBehavior } from '../engine/combat/behaviors.js';
import { ACTION_TAGS, actionTags } from '../engine/combat/actionTags.js';
import { combatantRef, splitMentions } from '../engine/combat/logMentions.js';
import { chargesLabel, USE_WHEN, usableIn } from '../engine/itemUse.js';
import { ACTION_TYPES, actionType, countList, defaultTarget, ACTION_TARGETS, DECK_SIZE } from '../engine/combat/deck.js';
import { availableActions } from '../engine/combat/deck.js';
import { stanceSources } from '../engine/combat/stances.js';
import { abilitiesGainedAt, classLevel, describeGrants, describeSchedule, maxLevelOf, timesReceived } from '../engine/classes.js';
import { describeBonusParts } from '../engine/bonuses.js';
import { toast, toastLines } from './toasts.js';
import { itemSetOf, setPieces, setPieceSlots, setTiers, wornSets } from '../engine/itemSets.js';
import { BUFF_KINDS, buffKind, describeBonuses, describeDuration, stackLimitOf } from '../engine/buffs.js';
import { isSellOnly } from '../engine/shop.js';
import { bonusSummary, fits, heldTwoHanded, ITEM_TYPES, itemType, slotLayout, slotTypeName } from '../engine/gear.js';
import { isFood, foodOpinions, FOOD_OPINIONS, FLAVORS, PALATE_MILESTONES, VARIETY, RECENT, palateOf, palateMilestones, varietyOf, foodInfo, mealSuggestions } from '../engine/foods.js';
import { itemQuests } from '../engine/questItems.js';
import { describeAttuned, describeProc } from '../engine/combat/procs.js';
import { formatWait } from '../engine/time.js';
import { formatDays, freeJoinValue, FAST_TRAVEL_EXPLORES } from '../engine/party.js';
import { GENDERS, GENDER_LABELS } from '../engine/combat/player.js';
import { baseTarget, DIFFICULTIES, difficultyName, progressOf } from '../engine/storyChallenge.js';
import { creatureBreakdown, statBreakdown } from '../engine/statSources.js';
import { isHostile, RANKS, rankOf, rankProgress, reputationOf } from '../engine/reputation.js';
import { factionStats } from '../engine/factionStats.js';
import { formatPrice, isCurrency, isSellable, itemValue, mainCurrency } from '../engine/shop.js';
import { SKILL_TYPES, skillLevel, skillType, stonesFor } from '../engine/skills.js';
import { trainingTu, TU_PER_LEVEL } from '../engine/skillTraining.js';
import { describeGem, effectiveTaint, GEM_COLORS, gemFits, repairSkillOf, SOCKETS_BY_RARITY } from '../engine/gearInstances.js';
import { DAMAGE_KEYS, DAMAGE_STATS, DAMAGE_TYPES, damageLabel, damageRows, modsFor, UNARMED_DAMAGE_TYPE } from '../engine/combat/damageTypes.js';
import { describeGoal, describeRewards, describeTimeLimit, goalProgress, goalTarget, isReady, repeatMode, repeatNote, timeLeft, turnInNpcs } from '../engine/quests.js';
import { label } from '../engine/effects.js';
import { ACH_CATEGORIES, ACH_DIFFICULTIES, achRarity, achievementFraction, achievementPoints, achievementProgress, achievementTotals, describeAchievementRewards, isEarned } from '../engine/achievements.js';
import { THEMES, activeResonance, chosenTalents, costOf, isResonance, isUnlocked, pointsUsed, resonanceTiers, talentBudget, talentState, themeCounts, themesOf, unlockedTalents } from '../engine/talents.js';
import { rarityOf } from '../engine/rarity.js';
import { discoveredIds } from '../engine/state.js';
import { el, setNarrator } from './dom.js';
import { narrate } from '../engine/narration.js';
import { icon, iconForEntry } from './icons.js';
import { needsTarget } from '../engine/combat/actions.js';
import { ATTRIBUTES, creatureSheet, derive, MONSTER_RANKS, describeAttribute, formatAp, formatXp, primaryAttributes } from '../engine/combat/rules.js';
import { xpProgress } from '../engine/combat/experience.js';
import { createEditor } from '../admin/editor.js';
import { contentBrowser } from '../admin/browser.js';
import { withTitle } from '../engine/titles.js';
import { forumView, newForum } from './forum.js';
import { loadoutsWith } from '../engine/loadouts.js';
import { dimCost, dimError, lightError, litStars, rankCost, rankError, rankMax, starRank, starRegions } from '../engine/feats.js';
import { closesAt, HOUSE_CUT, minBid, sellerShare, auctionables, goldOf, MAX_LISTINGS } from '../engine/auction.js';
import { createAuctionClient } from '../engine/auctionClient.js';
import { applyModifiers, MODIFIER_CHANCE, SECOND_MODIFIER_CHANCE, SHOP_MODIFIER_CHANCE } from '../engine/gearModifiers.js';
import { ARCANA_SKILL, carryInfo, ENCUMBRANCE_SKILL, gearStats, MATERIALS, LIMIT_SHARE, LIMIT_PER_LEVEL } from '../engine/gearLevel.js';
import { timeLeftText } from '../engine/ripening.js';
import { updateTutorial, watchTutorial } from './tutorial.js';
import { portraitImage } from '../engine/portraits.js';

// Menu panels. Each only appears in the menu once the player has discovered something
// for it, so systems stay hidden until they're found. Add new panels (spells, recipes...) here.
// `edit` is a function in admin mode (adds ✏️ buttons), otherwise null.
const PANELS = [
  {
    id: 'inventory',
    title: '🎒 Inventory',
    toolbar: true,
    visible: (g) => discoveredIds(g.state, 'items').length > 0,
    render: (g, edit, nav) => inventoryPanel(g, edit, nav),
  },
  {
    id: 'party',
    title: '👥 Party',
    visible: (g) => Object.keys(g.state.companions ?? {}).length > 0,
    render: (g, edit, nav) => withSearch('party', 'Search the party', partyPanel(g, edit, nav)),
  },
  {
    id: 'ships',
    title: '⛵ Ships',
    // In the menu once the party owns a ship (or has someone stranded or held captive). Before that, a shipyard opens it
    // from the story screen's ⚓ Shipyard button, so the first ship can be bought.
    visible: (g) => g.ships().length > 0 || Boolean(g.shipyardHere()) || g.strandedPcs().length > 0 || g.captivePcs().length > 0,
    inMenu: (g) => g.ships().length > 0 || g.strandedPcs().length > 0 || g.captivePcs().length > 0,
    render: (g, edit, nav) => shipsPanel(g, edit, nav),
  },
  {
    id: 'pets',
    title: '🐾 Pets',
    visible: (g) => Object.keys(g.state.pets ?? {}).length > 0,
    render: (g, edit, nav) => withSearch('pets', 'Search pets', petsPanel(g, edit, nav)),
  },
  {
    id: 'quests',
    title: '📜 Quests',
    toolbar: true,
    visible: (g) => Object.keys(g.state.quests ?? {}).length > 0,
    render: (g, edit, nav) => questsPanel(g, edit, nav),
  },
  {
    id: 'reputation',
    title: '🏛️ Reputation',
    toolbar: true,
    visible: (g) => knownFactions(g).length > 0,
    render: (g, edit, nav) => reputationPanel(g, edit, nav),
  },
  {
    id: 'archive',
    title: '📚 Archive',
    toolbar: true,
    visible: (g) => ARCHIVE_TABS.some((t) => t.ids(g).length > 0),
    render: (g, edit, nav) => archivePanel(g, edit, nav),
  },
  {
    id: 'achievements',
    title: '🏆 Achievements',
    toolbar: true,
    // Hidden until the first achievement is earned.
    visible: (g) => Object.keys(g.state.achievements ?? {}).some((id) => g.db.achievements?.[id]),
    render: (g, edit, nav) => withSearch('achievements', 'Search achievements', achievementsPanel(g, edit, nav)),
  },
  {
    id: 'talents',
    title: '✨ Talents',
    toolbar: true,
    // Hidden until the first talent is unlocked.
    visible: (g) => Object.keys(g.state.talents?.unlocked ?? {}).some((id) => g.db.talents?.[id]),
    render: (g, edit, nav) => withSearch('talents', 'Search talents', talentsPanel(g, edit, nav)),
  },
];

// ---- Archive: everything the party has encountered ----
// Bestiary and Places list discovered monsters and locations. Cards: cards the party's characters can use, plus any
// card seen played in battle (state.discovered.actions). Classes: classes the party has trained, plus those offered by
// trainers you've met. Skills: discovered skills (taught, sold, seen) plus those the party knows.
const everyPc = (g) => [g.state.player, ...Object.values(g.state.companions ?? {})];
const ARCHIVE_TABS = [
  {
    id: 'bestiary', label: '📖 Bestiary', empty: 'No creatures met yet.',
    ids: (g) => discoveredIds(g.state, 'monsters').filter((id) => g.db.monsters?.[id]),
    filters: () => [['all', 'All'], ['killed', '⚔️ Killed'], ['alive', 'Not yet killed'], ['tough', '💀 Elites and bosses']],
    filter: (g, id, f) => (f === 'killed' ? (g.state.kills?.[id] ?? 0) > 0 : f === 'alive' ? !(g.state.kills?.[id] > 0) : ['elite', 'boss'].includes(g.db.monsters[id].rank)),
    row: (g, id, edit) => {
      const m = g.db.monsters[id];
      const d = derive(creatureSheet(m));
      const race = g.db.races?.[m.race];
      const kills = g.state.kills?.[id] ?? 0;
      return entryRow(g, 'monsters', id, edit, [rankBadge(m?.rank), el('span', { class: 'muted' }, ` ${race ? `${race.name} · ` : ''}Lv ${d.level} · ${d.maxHp} HP`)],
        el('div', { class: 'archive-stat' }, `⚔️ Killed: ${kills}`));
    },
  },
  {
    id: 'places', label: '🗺️ Places', empty: 'No places found yet.',
    ids: (g) => discoveredIds(g.state, 'locations').filter((id) => g.db.locations?.[id]),
    filters: (g) => [['all', 'All'], ...zonesOf(g, discoveredIds(g.state, 'locations').map((id) => g.db.locations?.[id]?.zone))],
    filter: (g, id, f) => g.db.locations[id].zone === f,
    row: (g, id, edit) => {
      const loc = g.db.locations[id];
      const stats = [`🚶 Times visited: ${g.state.visits?.[id] ?? 0}`, loc.explorable !== false && `🔍 Times explored: ${g.state.explored?.[id] ?? 0}`].filter(Boolean);
      return entryRow(g, 'locations', id, edit, id === g.state.location && el('span', { class: 'muted' }, ' — the party is here'),
        el('div', { class: 'archive-stat' }, stats.join(' · ')));
    },
  },
  {
    id: 'npcs', label: '🧑 NPCs', empty: 'No one met yet.',
    // Everyone the party has met, and where to find them (the places the party knows).
    ids: (g) => discoveredIds(g.state, 'npcs').filter((id) => g.db.npcs?.[id] && !g.db.npcs[id].hideInArchive)
      .sort((a, b) => label(g.db.npcs[a], a).localeCompare(label(g.db.npcs[b], b))),
    filters: (g) => [['all', 'All'], ['services', '🛒 Shops and trainers'], ['quests', '📜 Quest givers'],
      ...zonesOf(g, discoveredIds(g.state, 'npcs').flatMap((id) => npcPlaces(g, id).map((p) => p.zone)))],
    filter: (g, id, f) => {
      const n = g.db.npcs[id];
      if (f === 'services') { const sv = g.npcServices(id); return Boolean(sv.sells || sv.trains.length || sv.teaches || n.auction || n.hire); }
      if (f === 'quests') return Boolean(n.offersQuests?.length || n.dailyQuests);
      return npcPlaces(g, id).some((p) => p.zone === f);
    },
    row: (g, id, edit) => {
      const n = g.db.npcs[id];
      const places = npcPlaces(g, id);
      const known = places.filter((p) => p.known);
      const where = known.length ? known.map((p) => `${p.name}${p.wandering ? ' (met while exploring)' : ''}`).join(', ')
        : places.length ? 'somewhere the party hasn\'t found yet' : 'no fixed place';
      const sv = g.npcServices(id); // only what's unlocked and in stock
      const offers = [sv.sells && '🛒 Shop', sv.trains.length && `🎓 Trains ${sv.trains.map((c) => label(g.db.classes?.[c], c)).join(', ')}`,
        sv.teaches && `📚 Teaches ${n.teachesSkills.skills.map((k) => label(g.db.skills?.[k], k)).join(', ')}`,
        (n.offersQuests?.length || n.dailyQuests) && '📜 Quests', n.auction && '🔨 Auctions'].filter(Boolean);
      return entryRow(g, 'npcs', id, edit, null, [
        el('div', { class: 'archive-stat' }, `📍 ${where}`),
        offers.length > 0 && el('div', { class: 'muted small-text' }, offers.join(' · '))]);
    },
  },
  {
    id: 'cards', label: '🃏 Cards', empty: 'No cards encountered yet. Classes and gear give cards; cards played in battle are noted here.',
    ids: (g) => {
      const seen = new Set(discoveredIds(g.state, 'actions'));
      for (const who of [...everyPc(g), ...Object.values(g.state.pets ?? {})]) for (const id of Object.keys(availableActions(g.db, who))) seen.add(id);
      return [...seen].filter((id) => g.db.actions?.[id]).sort((a, b) => (g.db.actions[a].name ?? a).localeCompare(g.db.actions[b].name ?? b));
    },
    grid: true,
    filters: (g) => [['all', 'All'], ['attack', '⚔️ Attack'], ['defense', '🛡️ Defense'], ['utility', '✨ Utility'], ['mine', '🃏 The party\'s']],
    filter: (g, id, f) => (f === 'mine' ? partyCards(g).has(id) : actionType(g.db.actions[id]) === f),
    row: (g, id, edit) => cardTile(g, id, edit),
  },
  {
    id: 'classes', label: '🎓 Classes', empty: 'No classes encountered yet. Meet a trainer to learn about one.',
    ids: (g) => {
      const seen = new Set();
      for (const pc of everyPc(g)) for (const [id, c] of Object.entries(pc.classes ?? {})) if (c.level > 0) seen.add(id);
      for (const npc of discoveredIds(g.state, 'npcs')) for (const id of g.db.npcs?.[npc]?.trainer?.classes ?? []) seen.add(id);
      return [...seen].filter((id) => g.db.classes?.[id]);
    },
    filters: () => [['all', 'All'], ['trained', '🎓 In the party'], ['untrained', 'Not trained yet']],
    filter: (g, id, f) => everyPc(g).some((pc) => (pc.classes?.[id]?.level ?? 0) > 0) === (f === 'trained'),
    row: (g, id, edit) => {
      const cls = g.db.classes[id];
      const who = everyPc(g).filter((pc) => (pc.classes?.[id]?.level ?? 0) > 0).map((pc) => [pc.name, pc.classes[id].level]);
      return entryRow(g, 'classes', id, edit, null,
        [pcLevels(who, 'No one in the party has this class yet.'), el('div', { class: 'small-text' }, el('b', {}, 'Every level: '), describeGrants(cls, SHORT),
          (cls.abilities ?? []).length > 0 && el('div', { class: 'muted' }, `Abilities: ${cls.abilities.map((a) => a.name ?? 'Ability').join(', ')}`))]);
    },
  },
  {
    id: 'stances', label: '🧘 Stances', empty: 'No stances encountered yet.',
    // Stances your characters and pets know, plus any seen in battle (yours or a foe's).
    ids: (g) => {
      const seen = new Set(discoveredIds(g.state, 'stances'));
      for (const pc of everyPc(g)) for (const id of stanceSources(g.db, 'player', pc).known) seen.add(id);
      return [...seen].filter((id) => g.db.stances?.[id]);
    },
    row: (g, id, edit) => {
      const st = g.db.stances[id];
      const who = everyPc(g).filter((pc) => stanceSources(g.db, 'player', pc).known.includes(id))
        .map((pc) => pc.name);
      const parts = [...describeBonusParts(st.bonuses ?? {}, 1, SHORT), ...stanceRuleNotes(st.rules)];
      return entryRow(g, 'stances', id, edit, who.length > 0 && el('span', { class: 'muted' }, ` · known by ${who.join(', ')}`),
        parts.length > 0 && el('div', { class: 'small-text' }, parts.join(' · ')));
    },
  },
  {
    id: 'skills', label: '📘 Skills', empty: 'No skills encountered yet.',
    ids: (g) => {
      const seen = new Set(discoveredIds(g.state, 'skills'));
      for (const pc of everyPc(g)) for (const id of g.knownSkills(pc)) seen.add(id);
      return [...seen].filter((id) => g.db.skills?.[id]);
    },
    filters: (g) => [['all', 'All'], ['known', '📘 Known'], ...Object.entries(SKILL_TYPES).map(([k, t]) => [k, `${t.icon ?? ''} ${t.label}`])],
    filter: (g, id, f) => (f === 'known' ? everyPc(g).some((pc) => g.skillLevel(id, pc).total > 0) : skillType(g.db.skills[id]) === f),
    row: (g, id, edit) => {
      const t = SKILL_TYPES[skillType(g.db.skills[id])];
      const who = everyPc(g).map((pc) => [pc.name, g.skillLevel(id, pc).total]).filter(([, n]) => n > 0);
      return entryRow(g, 'skills', id, edit, el('span', { class: 'muted' }, ` · ${t?.icon ?? ''} ${t?.label ?? ''}`),
        pcLevels(who, 'No one in the party knows this skill yet.'));
    },
  },
];


/** "Ash: level 5 · Brenna: level 2" for the Archive's Classes and Skills. who: [[name, level]] */
function pcLevels(who, emptyText) {
  return el('div', { class: 'archive-stat' }, who.length ? who.map(([name, n]) => `${name}: level ${n}`).join(' · ') : el('span', { class: 'muted' }, emptyText));
}
let archiveTab = 'bestiary';

/** Zone filter options for zone ids (each once, in the zones' order). */
function zonesOf(g, zoneIds) {
  const set = new Set(zoneIds.filter(Boolean));
  return Object.keys(g.db.zones ?? {}).filter((z) => set.has(z)).map((z) => [z, label(g.db.zones[z], z)]);
}

/** Where an NPC can be found: [{ id, name, zone, known, wandering }] — locations listing them, and places where an encounter brings them. */
function npcPlaces(g, npcId) {
  const out = new Map();
  const known = new Set(discoveredIds(g.state, 'locations'));
  for (const loc of Object.values(g.db.locations ?? {})) {
    if ((loc.npcs ?? []).includes(npcId)) out.set(loc.id, { id: loc.id, name: label(loc, loc.id), zone: loc.zone, known: known.has(loc.id), wandering: false });
    else if ((loc.encounters ?? []).some((r) => g.db.encounters?.[r.id]?.npc === npcId) && !out.has(loc.id))
      out.set(loc.id, { id: loc.id, name: label(loc, loc.id), zone: loc.zone, known: known.has(loc.id), wandering: true });
  }
  return [...out.values()];
}

/** Every card in the party's characters' and pets' decks. */
function partyCards(g) {
  const set = new Set();
  for (const who of [...everyPc(g), ...Object.values(g.state.pets ?? {})]) for (const id of Object.keys(availableActions(g.db, who))) set.add(id);
  return set;
}

/** Archive → Cards: one fixed-size tile per card; what it does in a tooltip. */
function cardTile(g, id, edit) {
  const def = g.db.actions?.[id] ?? {};
  const type = ACTION_TYPES[actionType(def)];
  return tile({
    pic: icon(g.db, { kind: 'actions', id }), name: def.name ?? id,
    lines: [
      el('div', { class: 'small-text tile-meta' }, el('span', { style: `color: ${type.color}` }, type.label), el('span', { class: 'muted' }, ` · ${def.cost ?? 5} AP${def.mp ? ` + ${def.mp} MP` : ''}`)),
      el('div', { class: 'muted small-text tile-meta', title: ACTION_TARGETS[defaultTarget(def)] ?? '' }, `🎯 ${ACTION_TARGETS[defaultTarget(def)] ?? ''}`),
      el('div', { class: 'archive-stat' }, `🃏 Used in battle: ${g.state.cardUses?.[id] ?? 0}`),
    ],
    controls: edit && editButton(() => edit('actions', id)),
    tip: [el('div', { class: 'tip-title' }, def.name ?? id), el('div', { class: 'tip-text muted' }, `🎯 ${ACTION_TARGETS[defaultTarget(def)] ?? ''}`), el('div', { class: 'tip-text' }, describeAction(def, g.db)), def.description && el('div', { class: 'tip-text muted' }, def.description)],
    cls: `card-tile card-${actionType(def)}`, style: `border-left: 4px solid ${type.color}`,
  });
}

/** One Archive tab: a search box, its filters (if it has any), then the rows or tiles. */
function archiveTabBody(g, tab, edit, nav) {
  const key = `archive:${tab.id}`;
  const options = tab.filters?.(g) ?? null;
  const want = filterOf(key);
  const list = options && want !== 'all' ? tab.list.filter((id) => tab.filter(g, id, want)) : tab.list;
  const rows = list.map((id) => tab.row(g, id, edit));
  const body = !tab.list.length ? el('p', { class: 'muted' }, tab.empty)
    : !list.length ? el('p', { class: 'muted' }, 'Nothing here with that filter.')
      : tab.grid ? el('div', { class: 'tile-grid' }, rows) : entryList(rows);
  const noun = tab.label.replace(/^\S+\s/, '');
  return withSearch(key, `Search ${/^[A-Z]{2,}/.test(noun) ? noun : noun.toLowerCase()}`, body, options && options.length > 1 && filterButtons(key, options, nav));
}

/** Toolbar → Archive: tabs for each kind of thing encountered. */
function archivePanel(g, edit, nav) {
  // Only tabs with something in them (a tab appears once something of its kind is encountered).
  const tabs = ARCHIVE_TABS.map((t) => ({ ...t, list: t.ids(g) })).filter((t) => t.list.length > 0);
  if (!tabs.length) return el('p', { class: 'muted' }, 'Nothing encountered yet.');
  const tab = tabs.find((t) => t.id === archiveTab) ?? tabs[0];
  return [
    el('nav', { class: 'pc-tabs archive-tabs', role: 'tablist' }, tabs.map((t) => el('button', {
      class: t.id === tab.id ? 'tab active' : 'tab', role: 'tab', 'aria-selected': String(t.id === tab.id),
      onclick: () => { archiveTab = t.id; nav.refresh(); },
    }, t.label, el('span', { class: 'tab-count' }, ` ${t.list.length}`)))),
    archiveTabBody(g, tab, edit, nav),
  ];
}

export function mountUI(root, game, { problems = { errors: [], warnings: [] }, admin, initialView, flash, account = null } = {}) {
  let view = initialView ?? { type: 'story' };
  let menuOpen = false;
  const forum = newForum(); // the forum page (Menu → 💬 Forum, online only): where it is and what it last loaded
  let inspecting = null; // roster key of the creature whose stats popup is open
  let inspectingBuff = null; // { key, index } of a buff whose detail popup is open
  let inspectingItem = null; // item id whose detail popup is open
  openItemPopup = (id) => { inspectingItem = id; render(); };
  liveState = () => game.state;
  rerender = () => render();
  showStory = () => { inspectingItem = null; show({ type: 'story' }); };
  let confirmingNewGame = false;
  const creation = { name: '', gender: null, race: null }; // character creation choices in progress
  let flashMessage = flash ?? null;
  if (flashMessage) setTimeout(() => { flashMessage = null; render(); }, 4000);

  const isAdmin = () => admin?.available && admin.enabled;
  const auction = createAuctionClient(game); // the Auction House (opened the first time the party visits)

  // Clicking anywhere outside the menu closes it.
  document.addEventListener('click', (e) => {
    if (menuOpen && !e.target.closest('.menu-wrap')) {
      menuOpen = false;
      render();
    }
  });

  // Earn time units while the game is open, and keep the "next TU in…" hint current.
  watchTutorial(() => render());
  setInterval(() => { game.tickTime(); if (!menuOpen && view.type === 'story' && !inspecting) render(); }, 60 * 1000);

  // Esc closes the creature stats popup.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && inspectingItem) { inspectingItem = null; render(); return; }
    if (e.key === 'Escape' && (inspecting || inspectingBuff)) { if (inspectingBuff) inspectingBuff = null; else inspecting = null; render(); }
  });

  /** Open a creature's stats popup, or (with a buff index) that buff's detail popup. */
  function inspect(key, buffIndex = null) {
    if (String(key).startsWith('waiting:')) { show({ type: 'character', pc: `pc:${String(key).slice(8)}`, tab: 'summary' }); return; } // a companion waiting to rejoin
    if (buffIndex != null) inspectingBuff = { key, index: buffIndex };
    else if (game.roster().find((r) => r.key === key && (r.controlled || r.companionNpc))) {
      // Player characters get their full page (Summary / Equipment / Deck); others get a popup.
      show({ type: 'character', pc: key, tab: view.type === 'character' ? view.tab : 'summary' });
      return;
    } else inspecting = key;
    render();
    document.querySelector('.modal .modal-close')?.focus();
  }

  function show(next) {
    swapping = null; // leaving (or re-opening) a page closes the Swap screen
    view = next;
    menuOpen = false;
    render();
  }

  /** Open the editor for an entry (id) or a new one (id = null). Returns to the current view on close. */
  function edit(kind, id, copyFrom = null) {
    const returnTo = view.type === 'editor' ? view.returnTo : snapshot(view);
    show({ type: 'editor', kind, id, copyFrom, returnTo });
  }

  // A view that can be restored after the page reloads (editors can't).
  function snapshot(v) {
    if (v.type === 'browser') return { type: 'browser', kind: v.kind, filter: v.filter };
    if (v.type === 'panel') return { type: 'panel', id: v.id };
    if (v.type === 'character') return { type: 'character', pc: v.pc, tab: v.tab };
    return { type: 'story' };
  }

  // The log line seen last: lines added after it while the log isn't on screen become popups (toasts.js).
  let seenLog = null;
  let seenState = null;
  function newLogLines() {
    const log = game.state?.log ?? [];
    if (seenState !== game.state) { seenState = game.state; seenLog = log[log.length - 1] ?? null; return []; } // a new or switched game
    const i = seenLog ? log.lastIndexOf(seenLog) : -1;
    const fresh = seenLog && i < 0 ? [] : log.slice(i + 1);
    seenLog = log[log.length - 1] ?? null;
    return fresh;
  }
  const viewKey = () => [view.type, view.id, view.tab, view.pc, view.npc, view.kind, view.compare ? 'compare' : '', inspectingItem ?? ''].join('|');

  function render() {
    // What the last action did, when the log isn't on screen: popups at the top (they stay out of the page's layout).
    const fresh = newLogLines();
    const logOnScreen = (view.type ?? 'story') === 'story' && !inspectingItem && !game.creating;
    if (!logOnScreen && fresh.length) toastLines(fresh);
    // Keep scroll positions when the same screen is redrawn, so a button can be clicked again and again in place.
    const key = viewKey();
    const scrolls = [...root.querySelectorAll('.scroll-area, .modal .scroll-area')].map((n) => n.scrollTop);
    const winY = window.scrollY;
    // The feat starfield, zoomed in, scrolls on its own: keep where it was looking (lighting a star redraws the map).
    const featWrap = root.querySelector('.feat-map-wrap');
    const featScroll = featWrap ? { left: featWrap.scrollLeft, top: featWrap.scrollTop, width: featWrap.scrollWidth } : null;
    const sameScreen = render.lastKey === key;
    render.lastKey = key;
    // A search box being typed in keeps its focus and cursor through a re-render.
    const typing = document.activeElement?.classList?.contains('search-box') ? {
      key: document.activeElement.closest('[data-search-scope]')?.dataset.searchScope,
      start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd } : null;
    const writing = document.activeElement?.dataset?.forumField ? { // a forum box being typed in, likewise
      key: document.activeElement.dataset.forumField, start: document.activeElement.selectionStart, end: document.activeElement.selectionEnd } : null;
    renderNow();
    const newWrap = featScroll && root.querySelector('.feat-map-wrap');
    if (newWrap && newWrap.scrollWidth === featScroll.width) { newWrap.scrollLeft = featScroll.left; newWrap.scrollTop = featScroll.top; } // same zoom
    if (writing) {
      const box = root.querySelector(`[data-forum-field="${CSS.escape(writing.key)}"]`);
      if (box) { box.focus(); try { box.setSelectionRange(writing.start, writing.end); } catch { /* not a text box */ } }
    }
    if (sameScreen && (view.type ?? 'story') !== 'story') {
      root.querySelectorAll('.scroll-area, .modal .scroll-area').forEach((n, i) => { if (scrolls[i] != null) n.scrollTop = scrolls[i]; });
      if (window.scrollY !== winY) window.scrollTo(0, winY);
    } else if (sameScreen && inspectingItem) { // the item popup over the story: keep its own scroll
      const all = [...root.querySelectorAll('.scroll-area, .modal .scroll-area')];
      root.querySelectorAll('.modal .scroll-area').forEach((n) => { const j = all.indexOf(n); if (scrolls[j] != null) n.scrollTop = scrolls[j]; });
    }
    if (typing?.key) {
      const box = document.querySelector(`[data-search-scope="${CSS.escape(typing.key)}"] .search-box`);
      if (box) { box.focus(); try { box.setSelectionRange(typing.start, typing.end); } catch { /* not a text box */ } }
    }
  }

  function renderNow() {
    popState = game.state;
    setNarrator((text) => narrate(game.state, text)); // {leader}, {he}, {party}… in content text
    const panels = PANELS.filter((p) => p.visible(game));
    if (view.type === 'panel' && !panels.some((p) => p.id === view.id)) view = { type: 'story' };
    if (['editor', 'browser', 'generator'].includes(view.type) && !isAdmin()) view = { type: 'story' };

    let main;
    let afterRender = null;
    const editFn = isAdmin() ? (kind, id) => edit(kind, id) : null;

    if (game.creating && !['editor', 'browser', 'generator', 'settings', 'forum'].includes(view.type)) main = creationView(game, editFn, creation);
    else if (view.type === 'panel') main = panelView(panels.find((p) => p.id === view.id), editFn);
    else if (view.type === 'browser') main = browserView();
    else if (view.type === 'editor') main = editorView();
    else if (view.type === 'trainer') main = trainerView(game, view, () => show({ type: 'story' }));
    else if (view.type === 'skillTrainer') main = skillTrainerView(game, view, () => show({ type: 'story' }));
    else if (view.type === 'settings') main = isAdmin() ? settingsView(game, admin, () => show({ type: 'story' })) : storyView(game, editFn, inspect, {});
    else if (view.type === 'shop') main = shopView(game, view, editFn, () => show({ type: 'story' }));
    else if (view.type === 'auction') main = auctionView(game, auction, view, () => show({ type: 'story' }));
    else if (view.type === 'questGiver') main = questGiverView(game, view, editFn, () => show({ type: 'story' }));
    else if (view.type === 'character') main = characterView(game, view, editFn, (tab) => { view.tab = tab; render(); }, () => show({ type: 'story' }), (pc) => show({ type: 'character', pc, tab: view.tab }));
    else if (view.type === 'fastTravel') main = fastTravelView(game, () => show({ type: 'story' }));
    else if (view.type === 'forum') main = forumView(forum, () => show({ type: 'story' }), render);
    else {
      const story = storyView(game, editFn, inspect, {
        trainer: () => show({ type: 'trainer', npc: game.state.scene?.npc }),
        skillTrainer: () => show({ type: 'skillTrainer', npc: game.state.scene?.npc }),
        quests: () => show({ type: 'questGiver', npc: game.state.scene?.npc, object: game.state.scene?.object }),
        shop: () => show({ type: 'shop', npc: game.state.scene?.npc, tab: 'buy' }),
        auction: () => { show({ type: 'auction', tab: 'browse' }); auction.refresh(); },
        party: () => show({ type: 'panel', id: 'party' }),
        ships: () => show({ type: 'panel', id: 'ships' }),
        fastTravel: () => show({ type: 'fastTravel' }),
      });
      main = story.node;
      afterRender = story.scrollToEnd;
    }

    root.replaceChildren(...[
      el('header', { class: 'topbar' },
        isAdmin() && el('span', { class: 'admin-badge' }, 'ADMIN'),
        el('span', { class: 'topbar-right' }, !game.creating && toolbar(panels), menu(game.creating ? [] : panels.filter((p) => !p.toolbar))),
      ),
      admin?.available && problemsBanner(problems), // the content check is for whoever edits the game
      flashMessage && el('div', { class: 'flash' }, flashMessage),
      el('main', { class: 'window' }, main),
      inspecting && creaturePopup(),
      inspectingBuff && buffPopup(),
      inspectingItem && itemPopup(),
    ].filter(Boolean));
    afterRender?.();
    // Tutorial tips for a new character (after the layout settles, so they point at the right place).
    const panelsNow = panels;
    requestAnimationFrame(() => updateTutorial(game, { view: view.type ?? 'story', panels: panelsNow, popupOpen: Boolean(inspecting || inspectingBuff || inspectingItem || menuOpen) }));
  }

  /** Stats popup for a creature in the sidebar. Rebuilt each render, so HP/AP stay live in battle. */
  function creaturePopup() {
    const c = view.type === 'story' || view.type === undefined ? game.roster().find((r) => r.key === inspecting) : null;
    if (!c) { inspecting = null; return null; } // it left (battle ended, conversation over...)
    const close = () => { inspecting = null; render(); };
    return el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${c.name} stats` },
        el('div', { class: 'bar' },
          el('h2', {}, c.kind === 'player' ? '🧍 Character' : c.kind === 'npcs' ? 'NPC' : c.object ? 'Object' : 'Creature'),
          el('button', { class: 'small modal-close', onclick: close }, '✕ Close'),
        ),
        el('div', { class: 'scroll-area' }, c.object ? objectInfo(game, c) : creatureStats(game, c)),
      ));
  }

  /** Detail popup for an item: stats, sockets and gems, taint, repair. Rebuilt each render. */
  function itemPopup() {
    const item = game.db.items?.[inspectingItem];
    if (!item) { inspectingItem = null; return null; } // sold, destroyed…
    const close = () => { inspectingItem = null; render(); };
    return el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${item.name ?? inspectingItem} details` },
        el('div', { class: 'bar' },
          el('h2', {}, '🎒 Item'),
          el('button', { class: 'small modal-close', onclick: close }, '✕ Close'),
        ),
        el('div', { class: 'scroll-area' }, itemDetails(game, inspectingItem)),
      ));
  }

  /** Detail popup for one buff on a creature in the sidebar. */
  function buffPopup() {
    const owner = view.type === 'story' ? game.roster().find((r) => r.key === inspectingBuff.key) : null;
    const active = owner?.buffs?.[inspectingBuff.index];
    if (!active) { inspectingBuff = null; return null; }
    const close = () => { inspectingBuff = null; render(); };
    const def = game.db.buffs?.[active.id];
    return el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      el('div', { class: 'modal modal-small', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${def?.name ?? active.id} details` },
        el('div', { class: 'bar' },
          el('h2', {}, `${owner.name}: ${BUFF_KINDS[buffKind(def)].label.toLowerCase()}`),
          el('button', { class: 'small modal-close', onclick: close }, '✕ Close'),
        ),
        el('div', { class: 'scroll-area' }, buffDetail(game.db, active, { full: true })),
      ));
  }

  /** Icon buttons in the top bar for the main panels (Inventory, Quests, Reputation, Archive), once each is found. */
  function toolbar(panels) {
    const shown = panels.filter((p) => p.toolbar);
    if (!shown.length) return null;
    return el('nav', { class: 'toolbar', 'aria-label': 'Panels' }, shown.map((p) => {
      const [glyph, ...words] = p.title.split(' ');
      const name = words.join(' ');
      const active = view.type === 'panel' && view.id === p.id;
      return el('button', {
        class: active ? 'tool-btn active' : 'tool-btn', title: name, 'aria-label': name, 'aria-pressed': String(active),
        onclick: () => (active ? show({ type: 'story' }) : show({ type: 'panel', id: p.id })),
      }, glyph);
    }));
  }

  function menu(panels) {
    return el('div', { class: 'menu-wrap' },
      el('button', {
        class: 'small',
        'aria-expanded': String(menuOpen),
        onclick: () => { menuOpen = !menuOpen; render(); },
      }, menuOpen ? '✕ Menu' : '☰ Menu'),
      menuOpen && el('div', { class: 'menu', role: 'menu' },
        panels.filter((p) => !p.inMenu || p.inMenu(game)).map((p) => el('button', {
          class: view.type === 'panel' && view.id === p.id ? 'menu-item active' : 'menu-item',
          role: 'menuitem',
          onclick: () => show({ type: 'panel', id: p.id }),
        }, p.title)),
        isAdmin() && el('button', {
          class: view.type === 'browser' ? 'menu-item active' : 'menu-item',
          role: 'menuitem',
          onclick: () => show({ type: 'browser', kind: view.kind }),
        }, '🗂 Content'),
        isAdmin() && el('button', {
          class: view.type === 'settings' ? 'menu-item active' : 'menu-item',
          role: 'menuitem',
          onclick: () => show({ type: 'settings' }),
        }, '⚙️ Settings'),
        !game.creating && el('button', {
          class: 'menu-item', role: 'menuitem',
          onclick: () => { menuOpen = false; game.setTutorial(Boolean(game.state.tutorial?.off)); render(); },
        }, game.state.tutorial?.off ? '💡 Show tips (from the start)' : '🔕 Turn off tips'),
        el('hr'),
        characterList(),
        newGameButton(),
        account && [
          el('hr'),
          el('button', { class: view.type === 'forum' ? 'menu-item active' : 'menu-item', role: 'menuitem', onclick: () => { forum.loadedFor = null; show({ type: 'forum' }); } }, '💬 Forum'),
          el('div', { class: 'menu-heading menu-account' }, `👤 ${account.email}`),
          el('button', { class: 'menu-item', role: 'menuitem', onclick: () => { menuOpen = false; render(); changePasswordDialog(); } }, '🔑 Change password'),
          account.admin && el('button', { class: 'menu-item', role: 'menuitem', onclick: () => { menuOpen = false; render(); adminResetDialog(); } }, '🛠️ Reset link for a player'),
          account.admin && el('button', { class: 'menu-item', role: 'menuitem', onclick: () => { menuOpen = false; render(); adminStatsDialog((kind, id) => game.db?.[kind]?.[id]?.name ?? id); } }, '📊 Player statistics'),
          el('button', { class: 'menu-item', role: 'menuitem', onclick: () => logOut(account.flush) }, '🚪 Log out'),
        ],
        el('hr'),
        admin?.available && el('button', {
          class: 'menu-item',
          role: 'menuitemcheckbox',
          'aria-checked': String(admin.enabled),
          onclick: () => { admin.setEnabled(!admin.enabled); render(); },
        }, `🛠 Admin mode: ${admin.enabled ? 'On' : 'Off'}`),
      ),
    );
  }

  // Two-tap confirm (browser confirm() dialogs are blocked in some embeds and app wrappers)
  /** New game: a new character in its own save slot (the current one is kept and listed above). */
  function newGameButton() {
    return el('button', {
      class: 'menu-item',
      role: 'menuitem',
      onclick: () => {
        menuOpen = false;
        view = { type: 'story' };
        game.newGame({ create: true, slot: true }); // character creation first
      },
    }, '＋ New game');
  }

  /** The menu's list of saved characters: switch to one, or delete one (two taps). */
  function characterList() {
    const { active, slots } = game.characters();
    const shown = slots.filter((s) => !s.creating || s.id === active);
    if (!shown.length) return null;
    const { db } = game;
    return [
      el('div', { class: 'menu-heading' }, 'Characters'),
      shown.map((s) => {
        const race = db.races?.[s.race];
        const here = db.locations?.[s.location]?.name;
        const isActive = s.id === active;
        const confirming = confirmingNewGame === s.id;
        return el('div', { class: `menu-character${isActive ? ' active' : ''}` },
          el('button', {
            class: 'menu-item grow', role: 'menuitemradio', 'aria-checked': String(isActive),
            onclick: () => {
              menuOpen = false;
              if (isActive) { render(); return; }
              view = { type: 'story' };
              const err = game.switchCharacter(s.id);
              if (err) alertLine(err);
            },
          }, isActive ? '✓ ' : '', `${race?.icon ?? '🧍'} ${s.creating ? 'New character…' : s.name}`,
            !s.creating && el('span', { class: 'muted small-text' }, ` · Lv ${s.level}${race ? ` ${race.name}` : ''}${here ? ` · ${here}` : ''}`)),
          !isActive && el('button', {
            class: confirming ? 'small danger' : 'small', title: 'Delete this character',
            'aria-label': `Delete ${s.name}`,
            onclick: () => {
              if (confirming) { confirmingNewGame = false; const err = game.removeCharacter(s.id); if (err) alertLine(err); render(); return; }
              confirmingNewGame = s.id;
              render();
              setTimeout(() => { if (confirmingNewGame === s.id) { confirmingNewGame = false; render(); } }, 3000);
            },
          }, confirming ? 'Delete?' : '🗑'));
      }),
    ];
  }

  function panelView(panel, editFn) {
    return el('section', { class: 'panel-view' },
      el('div', { class: 'bar' },
        el('h2', {}, panel.title),
        el('button', { class: 'small', onclick: () => show({ type: 'story' }) }, '✕ Close'),
      ),
      el('div', { class: 'scroll-area' }, panel.render(game, editFn, { openCharacter: (pc) => show({ type: 'character', pc, tab: 'summary' }), refresh: () => render() })),
    );
  }

  function browserView() {
    return contentBrowser(game, view, admin.backend, {
      edit: (kind, id) => edit(kind, id),
      create: (kind) => edit(kind, null),
      goTo: (id) => { game.goTo(id); show({ type: 'story' }); },
      run: (id) => { game.startEncounter(id); show({ type: 'story' }); },
      close: () => show({ type: 'story' }),
      rerender: render,
    });
  }

  function editorView() {
    // The editor keeps its own state, so build it once and reuse it across redraws.
    view.node ??= createEditor({
      db: game.db,
      kind: view.kind,
      id: view.id,
      copyFrom: view.copyFrom,
      draft: view.draft,
      backend: admin.backend,
      hooks: {
        onClose: () => show(view.returnTo ?? { type: 'story' }),
        onDuplicate: (entry) => edit(view.kind, null, entry),
        open: (kind, id) => edit(kind, id), // a link in the References list
        // Saving rewrites content files, which reloads the page. Remember where to come back to first.
        beforeWrite: (message) => admin.setPending({ view: view.returnTo, message }),
        // In dev, Vite reloads the page itself when the content file changes; the timer is only a fallback.
        written: () => setTimeout(() => location.reload(), admin.backend.local ? 0 : 1500),
        writeFailed: () => admin.clearPending(),
        onDone: (entry, file) => view.onDone?.(entry, file),
      },
    });
    return view.node;
  }

  return render;
}

/** The game date, hour, weekday and weather by the location title. On phones it folds into one tappable icon. */
function clockBadge(game) {
  const c = game.clock();
  const when = `${c.dateText} · ${c.hourText}`;
  const tip = `${c.dateText}, ${c.hourText} (${c.timeOfDay}). ${c.monthAbout} Weather: ${c.weather.name}. Moon: ${c.moonPhase.name}.`;
  return el('div', { class: 'clock', title: tip },
    el('span', { class: 'clock-full' },
      c.light && el('span', { class: `clock-state light-${c.light.band.id}`, title: `${c.light.band.name}: ${c.light.band.about}` }, `${c.light.band.icon} Light ${c.light.value}`),
      c.breath && el('span', { class: `clock-state${c.breath.min === 0 ? ' warn-line' : ''}`, title: 'Underwater: each Explore uses a breath. With none left, the party drowns: surface, or drink a Potion of Water-breathing.' }, c.breath.aquatic ? '🫧 Breathing water' : `🫧 Breath ${c.breath.min}`),
      c.zoneState && el('span', { class: 'clock-state', title: c.zoneState.description ?? '' }, `${c.zoneState.icon ?? '🏛️'} ${c.zoneState.name}`),
      ...(c.events ?? []).map((ev) => el('span', { class: 'clock-state', title: ev.description ?? '' }, `${ev.icon ?? '🎉'} ${ev.name}`)),
      el('span', { class: 'clock-weather' }, `${c.weather.icon} ${c.weather.name}`),
      el('span', { class: 'clock-moon', title: c.moonPhase.name }, c.moonPhase.icon),
      el('span', { class: 'clock-when' }, `🗓️ ${when}`)),
    el('details', { class: 'clock-mini' },
      el('summary', { 'aria-label': `${when}. ${c.weather.name}` }, c.light ? `${c.light.band.icon}${c.light.value} ${c.weather.icon} ${c.hourText}` : `${c.weather.icon} ${c.hourText}`),
      el('div', { class: 'clock-pop' },
        el('div', {}, `🗓️ ${c.dateText}`),
        el('div', {}, `🕰️ ${c.hourText} · ${c.timeOfDay}`),
        el('div', {}, `${c.weather.icon} ${c.weather.name}`),
        el('div', {}, `${c.moonPhase.icon} ${c.moonPhase.name}`),
        c.light && el('div', {}, `${c.light.band.icon} Light ${c.light.value} (${c.light.band.name}): ${c.light.band.about}`),
        c.breath && el('div', {}, c.breath.aquatic ? '🫧 Everyone breathes water.' : `🫧 Breath: ${c.breath.min} Explores left (the shortest in the party).`),
        c.zoneState && el('div', {}, `${c.zoneState.icon ?? '🏛️'} ${c.zone?.name ?? ''}: ${c.zoneState.name}`),
        c.zoneState?.description && el('div', { class: 'muted small-text' }, c.zoneState.description),
        ...(c.events ?? []).map((ev) => el('div', {}, `${ev.icon ?? '🎉'} ${ev.name}`)),
        el('div', { class: 'muted small-text' }, c.monthAbout))));
}

function storyView(game, edit, inspect, open) {
  const { state, db } = game;
  const log = el('div', { class: 'scroll-area log', 'aria-live': 'polite' },
    // "⚖️ Threat …" lines show how a fight was sized: for admins (balancing), not players.
    state.log.filter((entry) => edit || entry.style !== 'threat').map((entry) => logEntry(db, entry, edit, state)));

  const story = el('section', { class: 'story' },
    el('div', { class: 'bar' },
      icon(db, { kind: 'locations', id: state.location }),
      el('h2', {}, label(game.currentLocation(), state.location), game.currentLocation()?.dungeon && state.dungeon && el('span', { class: 'dungeon-floor' }, ` · Floor ${state.dungeon.floor}`),
        game.currentLocation()?.sanctuary && el('span', { class: 'sanctuary-badge', title: 'Resting here is free' }, '🛡️ Sanctuary')),
      clockBadge(game),
      edit && el('span', { class: 'admin-tools' },
        state.scene?.encounterId && editButton(() => edit('encounters', state.scene.encounterId), 'Encounter'),
        state.scene?.npc && !state.scene.encounterId && editButton(() => edit('npcs', state.scene.npc), 'NPC'),
        editButton(() => edit('locations', state.location), 'Location'),
      ),
    ),
    log,
    el('div', { class: state.battle ? 'actions battle' : 'actions' }, actionButtons(game, open)),
  );
  const node = el('div', { class: 'story-wrap' }, story, creatureSidebar(game, edit, inspect));
  return { node, scrollToEnd: () => {
    log.scrollTop = log.scrollHeight;
    // Phones show the sidebar as a sideways strip: bring the character whose turn it is into view.
    const aside = node.querySelector('.creatures');
    const active = aside?.querySelector('.creature.turn');
    if (active && aside.scrollWidth > aside.clientWidth) aside.scrollLeft = Math.max(0, active.offsetLeft - aside.offsetLeft - 8);
  } };
}

/** A log line's text, with a small icon before each combatant it names (battle lines; see logMentions.js). */
function logText(db, entry) {
  if (!entry.mentions?.length) return [entry.text];
  return splitMentions(entry.text, entry.mentions).map((p) => (p.mention
    ? el('span', { class: 'mention' }, mentionIcon(db, p.mention.ref), p.text)
    : p.text));
}

/** A line about an item (loot, a reward, a purchase): its name becomes a chip with the item's tooltip (the piece it became, if it still exists). */
function itemLogText(db, entry, state) {
  const parts = logText(db, entry);
  const { id, pieces } = entry.icon;
  const pieceId = (pieces ?? []).find((p) => db.items?.[p] && state?.gear?.[p]);
  const show = pieceId ?? id;
  const name = db.items?.[id]?.name;
  const i = name ? parts.findIndex((p) => typeof p === 'string' && p.includes(name)) : -1;
  if (!db.items?.[show] || i < 0) return parts;
  const chip = itemChip(db, show, { piece: pieceId ? state.gear[pieceId] : null, wrap: true });
  chip.querySelector('.inline-icon')?.remove(); // the line already has the item's icon
  chip.childNodes.forEach((n) => { if (n.nodeType === 3) n.textContent = name; }); // keep the line's wording
  const at = parts[i].indexOf(name);
  return [...parts.slice(0, i), parts[i].slice(0, at), chip, parts[i].slice(at + name.length), ...parts.slice(i + 1)];
}

function mentionIcon(db, ref) {
  const node = ref.kind === 'player' ? iconForEntry('player', { name: ref.name, icon: ref.glyph }, 'player') : icon(db, ref);
  node.classList.add('inline-icon');
  return node;
}

function logEntry(db, entry, edit, state = null) {
  const text = el('p', {}, ...(entry.icon?.kind === 'items' ? itemLogText(db, entry, state) : logText(db, entry)),
    entry.ap != null && el('span', {
      class: 'ap-cost',
      title: entry.apLeft != null ? `${formatAp(entry.ap)} AP spent · ${formatAp(entry.apLeft)} AP left` : null,
    }, `${formatAp(entry.ap)} AP`));
  if (!entry.icon) return el('div', { class: `log-entry log-${entry.style}` }, text);
  return el('div', { class: `log-entry with-icon log-${entry.style}` },
    icon(db, entry.icon),
    text,
    edit && db[entry.icon.kind]?.[entry.icon.id] && editButton(() => edit(entry.icon.kind, entry.icon.id)),
  );
}

function editButton(onclick, text = '') {
  return el('button', { class: 'edit-btn', title: `Edit ${text}`.trim(), 'aria-label': `Edit ${text}`.trim(), onclick }, text ? `✏️ ${text}` : '✏️');
}

function actionButtons(game, open) {
  const { state, db } = game;
  if (state.battle) {
    const you = state.battle.combatants.find((c) => c.uid === state.battle.turn) ?? state.battle.combatants.find((c) => c.side === 'player');
    const whose = `${you.name}'s`;
    return [
      el('div', { class: 'turn-line' }, mentionIcon(db, combatantRef(db, state, you)), el('b', {}, `${whose} turn`), ` · ${formatAp(you.ap)} AP · Round ${state.battle.round}`,
        you.stanceRules?.mounted && el('span', { class: 'muted' }, ' · 🐎 mounted'),
        el('button', { class: 'small auto-btn', title: 'Let the party\'s behaviors (each character\'s Behaviors tab) fight the rest of this battle. Their "stop" behaviors hand control back to the player (e.g. when someone is badly hurt).', onclick: () => game.autoBattle() }, '▶ Auto-battle')),
      ...battleButtons(game),
    ];
  }
  if (state.scene?.challenge) return [storyChallengeView(game)];
  if (state.scene?.hire) return hireOffer(game, open);
  if (state.scene) {
    const trainer = game.currentTrainer();
    const points = game.partyPcs().reduce((n, pc) => n + (pc.levelPoints ?? 0), 0);
    const q = game.questsHere();
    const ready = q.turnIns.filter((id) => isReady(db, state, id)).length;
    const questNote = ready ? `✔ ${ready} ready` : q.offers.length ? `${q.offers.length} new` : 'in progress';
    return [
      ...state.scene.choices.map((choice, i) => {
        const tu = Math.max(0, Number(choice.tu ?? 0)); // a choice's TU cost is always on its button, paid by the leader
        const short = tu > 0 && Math.floor(game.leader()?.tu ?? 0) < tu;
        return el('button', { onclick: () => game.choose(i), class: short ? 'short-tu' : null, title: tu ? `Costs the party leader ${tu} TU${short ? ' (not enough right now)' : ''}` : null },
          choice.label, tu > 0 && el('span', { class: 'cost' }, `${tu} TU`));
      }),
      // Talking to a class trainer: open their training screen.
      trainer && el('button', { class: 'trainer-btn', onclick: open.trainer },
        '🎓 Train', el('span', { class: 'cost' }, `${points} level point${points === 1 ? '' : 's'}`)),
      ...skillButtons(game),
      // A skill trainer: open their lessons.
      game.skillTeacher() && el('button', { class: 'trainer-btn', onclick: open.skillTrainer }, '📚 Learn Skills'),
      // A shopkeeper: open their shop.
      game.currentShop() && el('button', { class: 'shop-btn', onclick: open.shop }, '🛒 Shop'),
      // The auctioneer: open the Auction House.
      game.auctioneer() && el('button', { class: 'shop-btn', onclick: open.auction }, '🔨 Auction House'),
      // Quests this NPC offers or completes (or that they gave and are still in progress).
      (q.offers.length || q.turnIns.length || q.given.length) > 0 && el('button', { class: ready ? 'quest-btn ready' : 'quest-btn', onclick: open.quests },
        '📜 Quests', el('span', { class: 'cost' }, questNote)),
      // A non-blocking encounter: Explore and Travel straight from it (walking away, as "Move on" would).
      ...(game.sceneOpen() ? openSceneButtons(game) : []),
    ];
  }
  return explorationButtons(game, open);
}

let swapping = null; // { pc, slot }: the Equipment tab's Swap screen, while open
let rerender = () => {};
let openItemPopup = () => {}; // set by the UI: opens an item's details popup
let liveState = () => null; // set by the UI: the game state, for tooltips built from db alone (who knows a recipe)
let showStory = () => {}; // set by the UI: closes the character sheet and any item popup, back to the log

// ---- Story Challenges: the progress tracker ----

const pct = (p) => (p >= 1 ? '100%' : p <= 0 ? '0%' : `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`); // never "100%" unless certain
const attrShort = (id) => ATTRIBUTES[id]?.short ?? id;

/** Filled/empty pips for a goal count, e.g. Hits ●●○○. */
function pips(have, need, cls) {
  return el('span', { class: `sc-pips ${cls}` }, Array.from({ length: need }, (_, i) => el('i', { class: i < have ? 'on' : '' })));
}

function storyChallengeView(game) {
  const { db } = game;
  const c = game.challenge();
  const { run, enc } = c;
  const goal = enc?.goal ?? {};
  const done = Boolean(run.outcome);
  const prog = progressOf(enc, run);

  // The goal: successes needed / failures allowed, and a track counter if there is one.
  const goalRow = el('div', { class: 'sc-goal' },
    el('span', { class: 'sc-count good' }, `${goal.successLabel ?? 'Successes'} `,
      goal.successes > 0 ? pips(run.successes, goal.successes, 'good') : null,
      el('b', {}, goal.successes > 0 ? ` ${Math.min(run.successes, goal.successes)}/${goal.successes}` : ` ${run.successes}`)),
    el('span', { class: 'sc-count bad' }, `${goal.failureLabel ?? 'Failures'} `,
      goal.failures > 0 ? pips(run.failures, goal.failures, 'bad') : null,
      el('b', {}, goal.failures > 0 ? ` ${Math.min(run.failures, goal.failures)}/${goal.failures}` : ` ${run.failures}`)),
    goal.track && trackBar(goal.track, run.track),
    goal.track && el('span', { class: 'sc-count track' }, `${goal.track.icon ?? '📏'} ${goal.track.name ?? 'Track'} `, el('b', {}, String(run.track)),
      el('span', { class: 'muted' }, [goal.track.success && ` · win at ${trackRule(goal.track.success)}`, goal.track.failure && ` · lose at ${trackRule(goal.track.failure)}`].filter(Boolean).join(''))),
  );

  // Steps so far.
  const rows = run.results.map((r) => el('li', { class: r.skipped ? 'skipped' : r.decision ? 'decision' : r.success ? 'ok' : 'fail' },
    el('span', { class: 'sc-mark' }, r.skipped ? '⏭' : r.decision ? '🔀' : r.success ? '✅' : '❌'),
    el('span', { class: 'sc-name' }, r.name),
    r.skipped ? el('span', { class: 'muted' }, 'skipped')
      : r.decision ? el('span', { class: 'sc-roll' }, 'Chose: ', el('b', {}, r.choice))
      : r.auto ? el('span', { class: 'muted' }, 'nobody could')
      : el('span', { class: 'sc-roll', title: `${r.whoName}: ${r.rolls.join(' + ')} + ${attrShort(r.attribute)} ${r.bonus} = ${r.total} vs ${r.target} (${r.difficulty})` },
        `${r.whoName} · ${attrShort(r.attribute)} · `, el('b', {}, String(r.total)), ` vs ${r.target}`,
        r.counted > 1 ? el('span', { class: 'sc-x' }, ` ×${r.counted}`) : r.counted === 0 ? el('span', { class: 'muted' }, ' (no count)') : null),
    r.text && el('div', { class: 'sc-text' }, r.text),
    r.consequences?.length ? effectChips(db, r.consequences, r.who && r.who !== 'p' ? r.whoName : null) : null,
  ));
  const left = prog.left;

  let current;
  if (done) {
    const win = run.outcome === 'success';
    current = el('div', { class: `sc-current sc-end ${run.outcome}` },
      el('div', { class: 'sc-end-title' }, run.outcome === 'branch' ? '➡️ The challenge takes a turn…' : win ? '✅ Success!' : '❌ Failed'),
      run.endText && el('p', {}, run.endText),
      run.endConsequences?.length ? effectChips(db, run.endConsequences) : null,
      el('button', { class: 'primary', onclick: () => game.finishChallenge() }, 'Continue'));
  } else if (c.decision) {
    const { step, options } = c;
    current = el('div', { class: 'sc-current sc-decision' },
      el('div', { class: 'sc-step-head' }, el('b', {}, `🔀 ${step.name ?? 'Decision'}`), el('span', { class: 'muted' }, 'The party decides')),
      step.text && el('p', { class: 'sc-step-text' }, step.text),
      el('div', { class: 'sc-who' }, options.map((o) => el('button', { onclick: () => game.chooseChallengeOption(o.index) }, o.label,
        o.preview && el('span', { class: 'cost', title: `Leads to a ${difficultyName(o.preview.target)} check (target ${o.preview.target})` },
          `${attrShort(o.preview.attribute)} check · ${pct(o.preview.chance)}`)))));
  } else {
    const { step, who, target, attribute } = c;
    const mod = target - baseTarget(step);
    const go = (key) => game.attemptChallenge(key);
    const verb = step.label ?? 'Attempt';
    current = el('div', { class: 'sc-current' },
      el('div', { class: 'sc-step-head' },
        el('b', {}, step.name ?? 'Step'),
        el('span', { class: `sc-diff d-${difficultyId(target)}` }, `${difficultyName(target)} · ${target}`),
        mod ? el('span', { class: mod < 0 ? 'sc-mod good' : 'sc-mod bad', title: 'Changed by earlier steps' }, mod < 0 ? `▼${-mod}` : `▲${mod}`) : null,
        el('span', { class: 'muted' }, `${attrShort(attribute)} check`),
      ),
      step.text && el('p', { class: 'sc-step-text' }, step.text),
      el('div', { class: 'sc-who' },
        !who.length
          ? el('button', { onclick: () => go(null) }, `${verb} (nobody else can: it fails)`)
          : who.map((w) => el('button', { class: who.length === 1 ? 'primary' : '', onclick: () => go(w.key) },
            who.length === 1 && w.key === 'p' ? verb : `${verb}: ${w.name}`,
            el('span', { class: 'cost', title: w.ease ? `${w.name}'s target is ${w.target} (−${w.ease} Story Challenge difficulty)` : null }, `${attrShort(attribute)} ${w.value}${w.ease ? ` · −${w.ease}` : ''} · ${pct(w.chance)}`))),
        who.length > 1 && el('span', { class: 'muted small-text' }, step.different ? 'Someone who hasn\'t done an earlier step.' : 'Choose who does this.'),
        who.length === 1 && step.who === 'highest' && el('span', { class: 'muted small-text' }, `Highest ${attrShort(attribute)} in the party.`),
        who.length === 1 && step.who === 'lowest' && el('span', { class: 'muted small-text' }, `Lowest ${attrShort(attribute)} in the party.`),
      ),
    );
  }

  return el('div', { class: 'story-challenge', role: 'region', 'aria-label': enc?.name ?? 'Story Challenge' },
    el('div', { class: 'sc-head' },
      el('span', { class: 'sc-title' }, `${enc?.icon ?? '🎲'} ${enc?.name ?? 'Challenge'}`),
      el('span', { class: 'muted' }, done ? `${run.results.length} step${run.results.length === 1 ? '' : 's'}` : prog.total ? `Step ${prog.number} of ${prog.total}` : `Step ${prog.number}`),
    ),
    goalRow,
    rows.length ? stepList(rows) : null,
    !done && left != null && left > 0 && el('div', { class: 'muted small-text sc-left' }, `${left} more step${left === 1 ? '' : 's'} after this one.`),
    current,
  );
}

/** Effect summaries as small chips under a step (or the outcome). `who` names the PC they went to, if not the main one. */
function effectChips(db, list, who = null) {
  return el('div', { class: 'sc-effects' },
    list.map((x) => el('span', { class: `sc-chip ${x.tone ?? ''}` }, x.icon && db[x.icon.kind]?.[x.icon.id] ? icon(db, x.icon) : null,
      who && x.personal ? `${who} · ${x.text}` : x.text)));
}

/** The finished steps, kept scrolled to the latest one. */
function stepList(rows) {
  const list = el('ol', { class: 'sc-steps' }, rows);
  requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  return list;
}

/** A track as a bar between its win and lose points (e.g. Distance: 0 = caught … 10 = got away), with a marker. */
function trackBar(track, value) {
  const win = track.success?.atMost ?? track.success?.atLeast;
  const lose = track.failure?.atLeast ?? track.failure?.atMost;
  if (win == null || lose == null || win === lose) return null;
  const at = Math.max(0, Math.min(1, (value - win) / (lose - win))); // 0 = at the win point, 1 = at the lose point
  return el('div', { class: 'sc-track', title: `${track.name ?? 'Track'} ${value}`, role: 'img', 'aria-label': `${track.name ?? 'Track'} ${value}, win at ${win}, lose at ${lose}` },
    el('span', { class: 'sc-track-end good' }, `🏁 ${win}`),
    el('div', { class: 'sc-track-line' }, el('i', { style: `left: ${(at * 100).toFixed(1)}%` }, track.icon ?? '●')),
    el('span', { class: 'sc-track-end bad' }, `${lose}`));
}

const trackRule = (r) => (r.atMost != null ? `≤ ${r.atMost}` : `≥ ${r.atLeast}`);
const difficultyId = (n) => (DIFFICULTIES.find((d) => n <= d.max) ?? DIFFICULTIES[DIFFICULTIES.length - 1]).id;

// ---- Battle: actions as cards ----
// Two rows of TCG-shaped cards: the hand (cards drawn from the deck) on top, the basic actions (Attack, Advance,
// Flee, Shift, Use Item…) below. An action that can go several ways (more than one target, stance or item) opens a
// chooser first; with only one way it happens at once. `picking` is that open chooser (UI only, reset after acting).
let picking = null; // { key } of the action group being aimed, or { key: 'items' } for the item list

/** Battle options grouped by action (one card per action, not per target). */
function groupOptions(options) {
  const groups = new Map();
  for (const o of options) {
    const key = o.item ? 'items' : o.action;
    if (!groups.has(key)) groups.set(key, { key, options: [], first: o });
    groups.get(key).options.push(o);
  }
  return [...groups.values()];
}

function battleButtons(game) {
  const { db, state } = game;
  const options = game.battleOptions();
  const groups = groupOptions(options);
  const act = (o) => { picking = null; game.act(o.action, o.target); };
  const cancel = () => { picking = null; game.refresh(); };

  // A chooser is open: pick the target (or stance, or item).
  if (picking && picking.turn !== state.battle.turn) picking = null; // someone else's turn now
  const open = picking && groups.find((g) => g.key === picking.key);
  if (picking && !open) picking = null;
  if (open) return chooser(game, open, act, cancel);

  const hand = groups.filter((g) => g.first.card);
  // Basic actions in a fixed order, usable ones first; ones that can't be used right now go to the end, greyed out,
  // with why (hover or tap).
  const ORDER = ['attack', 'advance', 'withdraw', 'flee', 'dismount', 'shift', 'delay', 'items'];
  const at = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length - 1);
  const basic = [
    ...groups.filter((g) => !g.first.card),
    ...game.blockedActions().map((b) => ({ key: b.action, blocked: b, options: [], first: b })),
  ].sort((x, y) => (x.blocked ? 1 : 0) - (y.blocked ? 1 : 0) || at(x.key) - at(y.key));
  // Cards in hand that can't be played right now (no target in reach) still show, dimmed.
  const actor = state.battle.combatants.find((c) => c.uid === state.battle.turn);
  const playable = new Set(hand.map((g) => g.first.card));
  const stuck = [...new Set(actor?.hand ?? [])].filter((id) => db.actions?.[id] && !playable.has(id));
  const choose = (g) => {
    if (g.options.length === 1 && g.key !== 'items') return act(g.options[0]);
    // A card that hits every enemy (or only touches its user) doesn't need a target picked: play it at once.
    if (g.first.card && db.actions?.[g.first.card] && !needsTarget(db.actions[g.first.card], actor)) return act(g.options[0]);
    picking = { key: g.key, turn: state.battle.turn };
    game.refresh();
  };
  return [
    el('div', { class: 'card-row hand-row', role: 'group', 'aria-label': 'Cards in hand' },
      el('div', { class: 'row-label' }, '🃏 Hand'),
      hand.length || stuck.length ? [
        ...hand.map((g) => handCard(db, g, () => choose(g))),
        ...stuck.map((id) => handCard(db, { first: { card: id, cost: null }, options: [] }, null)),
      ] : el('div', { class: 'muted small-text empty-hand' }, 'No cards in hand.')),
    blockedReasons(basic.filter((g) => g.blocked).map((g) => g.blocked)),
    el('div', { class: 'card-row basic-row', role: 'group', 'aria-label': 'Basic actions' },
      el('div', { class: 'row-label' }, '⚔️ Actions'),
      basic.map((g) => (g.blocked ? blockedCard(g.blocked) : basicCard(db, g, () => choose(g))))),
  ];
}

/** A card from the hand. onclick null = can't be played now. */
function handCard(db, g, onclick) {
  const card = db.actions?.[g.first.card];
  const type = actionType(card);
  const many = g.options.length > 1;
  const btn = el('button', {
    class: `tcg-card card-${type}${onclick ? '' : ' unplayable'}`, disabled: !onclick,
    title: `${ACTION_TYPES[type].label} card: ${describeAction(card, db)}${onclick ? '' : ' (can\'t be played right now)'}`,
    onclick,
  },
    el('span', { class: 'tcg-cost' }, g.first.cost == null ? '—' : `${formatAp(g.first.cost)}`),
    card?.mp > 0 && el('span', { class: 'tcg-mp', title: `Also costs ${card.mp} MP` }, `${card.mp}`),
    el('span', { class: 'tcg-art' }, icon(db, { kind: 'actions', id: g.first.card })),
    el('span', { class: 'tcg-name' }, card?.name ?? g.first.card),
    el('span', { class: 'tcg-type' }, ACTION_TYPES[type].label),
    many && el('span', { class: 'tcg-aim' }, `🎯 ${g.options.length}`));
  return btn;
}

/** A basic action (Attack, Advance, Flee…), Shift stance or Use Item, as a card. */
function basicCard(db, g, onclick) {
  const o = g.first;
  let name = o.name ?? o.label;
  let glyph = o.icon ?? '•';
  let sub = null;
  let cost = `${formatAp(o.cost)}`;
  const many = g.options.length > 1;
  if (g.key === 'items') {
    name = 'Use Item';
    glyph = '🎒';
    sub = `${new Set(g.options.map((x) => x.item)).size} item${new Set(g.options.map((x) => x.item)).size === 1 ? '' : 's'}`;
    cost = '';
  } else if (o.stance) {
    name = 'Shift stance';
    sub = `${g.options.length} stance${g.options.length === 1 ? '' : 's'}`;
  } else {
    const m = /^(.*?) \((.*)\)$/.exec(name); // "Flee (withdraw from melee)"
    if (m) { name = m[1]; sub = m[2]; }
    name = name.replace(/ on$/, ''); // "Advance on" → "Advance"
  }
  return el('button', { class: `tcg-card basic-card${o.action === 'attack' ? ' attack' : ''}`, onclick, title: [name, sub].filter(Boolean).join(': ') },
    cost && el('span', { class: 'tcg-cost' }, cost),
    el('span', { class: 'tcg-art glyph' }, glyph),
    el('span', { class: 'tcg-name' }, name),
    sub && el('span', { class: 'tcg-type' }, sub),
    many && g.key !== 'items' && !o.stance && el('span', { class: 'tcg-aim' }, `🎯 ${g.options.length}`));
}

/** A basic action that can't be used right now: greyed out, with the reason in a popover (hover, or tap to focus). */
function blockedCard(b) {
  return el('button', {
    class: `tcg-card basic-card unplayable blocked-${b.action}`, 'aria-disabled': 'true', 'aria-label': `${b.name}: unavailable. ${b.reason}`,
    title: b.reason,
    onclick: (e) => e.currentTarget.focus(), // taps open the explanation instead of doing anything
  },
    el('span', { class: 'tcg-cost' }, formatAp(b.cost)),
    el('span', { class: 'tcg-art glyph' }, b.icon),
    el('span', { class: 'tcg-name' }, b.name),
    el('span', { class: 'tcg-type' }, 'unavailable'));
}

/** The explanations for greyed-out cards: one shows (over the hand row) while its card is hovered or tapped. */
function blockedReasons(list) {
  if (!list.length) return null;
  return el('div', { class: 'card-whys', 'aria-hidden': 'true' },
    list.map((b) => el('div', { class: `card-why why-${b.action}` }, el('b', {}, `${b.icon} ${b.name}: not right now. `), b.reason)));
}

/** The chooser for one action: its targets / stances / items. */
function chooser(game, g, act, cancel) {
  const { db, state } = game;
  const o = g.first;
  const creature = (uid) => state.battle.combatants.find((c) => c.uid === uid);
  let title;
  let buttons;
  if (g.key === 'items') {
    title = '🎒 Use which item?';
    // One button per item; an item with several targets opens its own target list.
    const byItem = new Map();
    for (const x of g.options) { const k = x.action; if (!byItem.has(k)) byItem.set(k, []); byItem.get(k).push(x); }
    if (picking.item && byItem.has(picking.item)) {
      const list = byItem.get(picking.item);
      title = `${db.items[list[0].item]?.name ?? 'Item'}: use it on whom?`;
      buttons = list.map((x) => targetButton(game, x, creature(x.target), () => act(x)));
    } else {
      buttons = [...byItem.values()].map((list) => {
        const x = list[0];
        const charges = x.slot ? null : chargesLabel(game.itemCharges(x.item));
        const btn = el('button', { class: 'item-btn', title: describeUse(db.items[x.item], db),
          onclick: () => { if (list.length === 1) act(x); else { picking = { key: 'items', item: x.action, turn: state.battle.turn }; game.refresh(); } } },
          icon(db, { kind: 'items', id: x.item }), x.name ?? x.label,
          charges && el('span', { class: 'muted small-text' }, ` ${charges}`),
          list.length > 1 && el('span', { class: 'muted small-text' }, ' 🎯'),
          el('span', { class: 'cost' }, `${formatAp(x.cost)} AP`));
        btn.querySelector('.icon')?.classList.add('half');
        return btn;
      });
    }
  } else if (o.stance) {
    title = '🔀 Shift into which stance?';
    buttons = g.options.map((x) => {
      const st = db.stances[x.stance];
      return el('button', { class: 'stance-btn', onclick: () => act(x), title: st.description ?? '' },
        `${st.icon ?? '🔀'} ${st.name ?? x.stance}`, el('span', { class: 'cost' }, `${formatAp(x.cost)} AP`));
    });
  } else {
    const name = o.card ? db.actions?.[o.card]?.name ?? o.card : o.name;
    title = `${o.card ? '🃏' : o.icon ?? ''} ${name}: choose a target`;
    buttons = g.options.map((x) => targetButton(game, x, creature(x.target), () => act(x)));
  }
  return [
    el('div', { class: 'chooser-title' }, title),
    ...buttons,
    el('button', { class: 'small', onclick: picking?.item ? () => { picking = { key: 'items', turn: state.battle.turn }; game.refresh(); } : cancel }, '← Back'),
  ];
}

/** A target in a chooser: its name and HP. */
function targetButton(game, o, c, onclick) {
  if (!c) return el('button', { onclick }, o.targetName ?? 'Yourself', el('span', { class: 'cost' }, `${formatAp(o.cost)} AP`));
  const pct = c.maxHp ? Math.round((100 * Math.max(0, c.hp)) / c.maxHp) : 0;
  return el('button', { class: `target-btn ${c.side}`, onclick, title: `${c.name}: ${Math.max(0, c.hp)}/${c.maxHp} HP` },
    el('span', { class: 'target-name' }, c.name),
    el('span', { class: 'target-hp' }, el('span', { class: 'target-hp-fill', style: `width:${pct}%` })),
    el('span', { class: 'cost' }, `${formatAp(o.cost)} AP`));
}

// The Travel menu: always shown under the actions (collapsible, scrolls when long). Every open destination from here,
// with its icon and the Explores still needed. Collapsed or not is remembered in this browser.
let travelCollapsed = (() => { try { return localStorage.getItem('fq.travelCollapsed') === '1'; } catch { return false; } })();

function travelPanel(game, travel) {
  const { db } = game;
  const plural = (n) => `${n} Explore${n === 1 ? '' : 's'}`;
  const here = game.canExplore(); // from a place that can't be explored, distances don't apply: no "N Explores away"
  const ready = travel.filter((t) => t.remaining === 0).length;
  const toggle = () => {
    travelCollapsed = !travelCollapsed;
    try { localStorage.setItem('fq.travelCollapsed', travelCollapsed ? '1' : '0'); } catch { /* storage unavailable */ }
    game.refresh();
  };
  return el('div', { class: `travel-panel${travelCollapsed ? ' collapsed' : ''}` },
    el('button', { class: 'travel-head', 'aria-expanded': String(!travelCollapsed), onclick: toggle },
      el('span', {}, `${travelCollapsed ? '▸' : '▾'} 🧭 Travel`),
      el('span', { class: 'muted' }, `${ready}/${travel.length} ready`)),
    !travelCollapsed && el('div', { class: 'travel-list' }, travel.map((t) => {
      const name = label(db.locations[t.id], t.id);
      const ok = t.remaining === 0;
      return el('button', {
        class: ok ? 'travel-dest ready' : 'travel-dest',
        disabled: !ok,
        title: ok ? `Go to ${name}` : `${name} is ${plural(t.distance)} away. Explore here ${t.remaining} more time${t.remaining === 1 ? '' : 's'} first.`,
        onclick: () => game.travel(t.id),
      },
        icon(db, { kind: 'locations', id: t.id }),
        el('span', { class: 'travel-name' }, name),
        el('span', { class: 'travel-need' }, ok
          ? (!here ? '✓ Ready' : t.distance > 0 ? `✓ Ready (${plural(t.distance)} away)` : '✓ Ready (next door)')
          : `🔍 ${plural(t.remaining)} more (${t.distance} away)`));
    })));
}

/** Explore and the travel panel, offered beside a non-blocking encounter's own choices. */
function openSceneButtons(game) {
  const travel = game.travelOptions();
  return [
    game.canExplore() && el('button', { class: 'primary', onclick: () => game.explore() }, '🔍 Explore'),
    travel.length > 0 && travelPanel(game, travel),
  ].filter(Boolean);
}

function explorationButtons(game, open = {}) {
  const { db, state } = game;
  const rest = game.restInfo();
  const mounts = game.mountCapacity();
  const atHome = game.canChangeParty() && Object.keys(state.companions ?? {}).length > 0;
  const travel = game.travelOptions();
  return [
    // Quest deliveries for this place come first, so arriving with the satchel is all it takes.
    ...game.deliveries().map((d) => el('button', {
      class: 'primary deliver-btn', disabled: !d.deliverable,
      title: d.deliverable ? `${label(db.quests?.[d.quest], d.quest)}: hand it over here` : `The party doesn't have the ${label(db.items?.[d.item], d.item)}`,
      onclick: () => { const err = game.deliver(d.quest, d.goal); if (err) alertLine(err); },
    }, `${db.items?.[d.item]?.icon ?? '📦'} ${d.label}`, el('span', { class: 'cost' }, label(db.quests?.[d.quest], d.quest)))),
    game.canExplore() && el('button', { class: 'primary', onclick: () => game.explore() }, '🔍 Explore'),
    el('button', {
      onclick: () => game.rest(),
      disabled: !rest.ok,
      title: rest.reason ?? (rest.sanctuary ? 'Free at a Sanctuary: fully heals the party' : `Costs ${rest.cost} TU: fully heals the party`),
    }, '💤 Rest', el('span', { class: 'cost' }, rest.sanctuary ? 'free' : `${rest.cost} TU`)),
    // At a Sanctuary: raise the Dead (party members and any pet) for an offering.
    reviveBtn(game),
    ...skillButtons(game),

    // Home: change who is in the party. Mounts: ride anywhere you've been. (Companions for hire are in the sidebar.)
    atHome && el('button', { class: 'party-btn', onclick: open.party }, '👥 Party', el('span', { class: 'cost' }, 'Home')),
    // A shipyard, before the party owns a ship: the way in to buying the first one (Ships isn't in the menu yet).
    open.ships && game.shipyardHere() && !game.ships().length && el('button', { onclick: open.ships, title: 'Buy a ship here' }, '⚓ Shipyard'),
    mounts.capacity > 0 && el('button', {
      class: 'fast-btn', onclick: open.fastTravel, disabled: !mounts.ok || (state.lostIn && state.lostIn === state.location),
      title: mounts.ok ? `Ride to any discovered place: 1 TU each per ${FAST_TRAVEL_EXPLORES} Explores of travel` : `The mounts carry ${mounts.capacity}; the party needs room for ${mounts.riders}.`,
    }, '🐎 Fast travel', el('span', { class: 'cost' }, `${mounts.capacity}/${mounts.riders} seats`)),
    travel.length > 0 && travelPanel(game, travel),
    // Lost in a maze (maze.js): no way out until an Explore finds it.
    state.lostIn && state.lostIn === state.location && el('div', { class: 'lost-note' }, '🦴 Lost! Every way looks the same. Keep exploring to find the way out.'),
  ].filter(Boolean);
}

function entryList(rows) {
  return el('ul', { class: 'entries' }, rows);
}

// ---- Search and filters for menu pages and Archive tabs ----
// A page is wrapped in a search scope: a search box, optional filter buttons, then its content. Anything marked
// data-sitem (entry rows, tiles, quest cards…) is shown only if its text (data-stext, else its own text, tooltips
// included) holds every word typed. Typing filters in place (no re-render, so the box keeps focus); the query is kept
// per page across re-renders. A data-sgroup (a section with a heading) hides when nothing in it matches.
const searchQueries = {};
const pageFilters = {};

function matchesQuery(query, text) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const hay = String(text ?? '').toLowerCase();
  return words.every((w) => hay.includes(w));
}

function filterScope(scope) {
  const key = scope.dataset.searchScope;
  const q = searchQueries[key] ?? '';
  let shown = 0;
  for (const item of scope.querySelectorAll('[data-sitem]')) {
    const ok = !q || matchesQuery(q, item.dataset.stext || item.textContent);
    item.hidden = !ok;
    if (ok) shown++;
  }
  for (const group of scope.querySelectorAll('[data-sgroup]')) group.hidden = Boolean(q) && !group.querySelector('[data-sitem]:not([hidden])');
  scope.classList.toggle('searching', Boolean(q)); // collapsed sections open while searching
  const none = scope.querySelector('.search-none');
  if (none) none.hidden = !q || shown > 0;
  const count = scope.querySelector('.search-count');
  if (count) count.textContent = q ? `${shown} found` : '';
}

/** Mark an element as one searchable thing; `text` overrides what it's matched on. */
function sitem(node, text = null) {
  if (node?.dataset) { node.dataset.sitem = ''; if (text) node.dataset.stext = text; }
  return node;
}

/** Filter buttons like the Achievements page's: [[id, label]]; the chosen one is kept per page in pageFilters. */
function filterButtons(key, options, nav, fallback = 'all') {
  const current = pageFilters[key] ?? fallback;
  return el('div', { class: 'ach-filters page-filters', role: 'group', 'aria-label': 'Filter' }, options.map(([id, text]) => el('button', {
    class: current === id ? 'small active' : 'small', 'aria-pressed': String(current === id),
    onclick: () => { pageFilters[key] = id; nav?.refresh(); },
  }, text)));
}
const filterOf = (key, fallback = 'all') => pageFilters[key] ?? fallback;

/** A page with a search box (and optional filter rows) above its content. */
function withSearch(key, placeholder, content, filters = null) {
  const input = el('input', { type: 'search', class: 'search-box', placeholder: `🔍 ${placeholder}`, 'aria-label': placeholder, value: searchQueries[key] ?? '' });
  const scope = el('div', { class: 'search-scope', 'data-search-scope': key },
    el('div', { class: 'search-bar' }, input, el('span', { class: 'search-count muted small-text' })),
    filters,
    content,
    el('p', { class: 'muted search-none', hidden: true }, 'Nothing matches that search.'));
  input.addEventListener('input', () => { searchQueries[key] = input.value; filterScope(scope); });
  filterScope(scope);
  return scope;
}

/**
 * A fixed-size tile: head (icon and name), body lines, and controls at the bottom. Its description and details show
 * in a tooltip on hover, focus or tap.
 */
function tile({ pic, name, extra = null, lines = [], controls = null, tip = [], cls = '', style = null, stext = null }) {
  const tipParts = [].concat(tip).filter(Boolean);
  const node = el('div', { class: `tile ${tipParts.length ? 'has-tip' : ''} ${cls}`.trim(), tabindex: tipParts.length ? '0' : null, style },
    el('div', { class: 'tile-body' },
      el('div', { class: 'tile-head' }, pic, el('div', { class: 'tile-name' }, name, extra)),
      el('div', { class: 'tile-lines' }, lines),
      controls && el('div', { class: 'tile-controls' }, controls)),
    tipParts.length > 0 && el('div', { class: 'stat-pop tile-pop', role: 'tooltip' }, tipParts));
  return sitem(node, stext);
}

function entryRow(game, kind, id, edit, extra, below = null, control = null, { belowFirst = false, alignTop = false } = {}) {
  const entry = game.db[kind]?.[id];
  const pic = icon(game.db, { kind, id });
  let name = label(entry, id);
  if (kind === 'items' && entry) { // items open their details popup
    pic.classList.add('clickable');
    pic.title = 'Details';
    pic.addEventListener('click', () => openItemPopup(id));
    name = el('button', { class: 'link-btn', onclick: () => openItemPopup(id) }, name);
  }
  // belowFirst: the extra content (bars, counters) goes above the description; alignTop: the icon sits at the top.
  const desc = entry?.description && el('div', { class: 'entry-desc' }, entry.description);
  return sitem(el('li', { class: alignTop ? 'entry-top' : null },
    pic,
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, name, extra),
      belowFirst ? [below, desc] : [desc, below]),
    control,
    edit && entry && editButton(() => edit(kind, id)),
  ));
}

function problemsBanner({ errors, warnings }) {
  if (!errors.length && !warnings.length) return null;
  return el('details', { class: errors.length ? 'problems error' : 'problems' },
    el('summary', {}, `Content check: ${errors.length} error(s), ${warnings.length} warning(s)`),
    el('ul', {},
      errors.map((m) => el('li', { class: 'err' }, m)),
      warnings.map((m) => el('li', {}, m))));
}

// ---- Creature sidebar: HP / MP of everyone in the room ----

function creatureSidebar(game, edit, inspect) {
  const rows = game.roster();
  const isParty = (c) => c.side === 'player' || c.side === 'ally';
  const party = rows.filter(isParty);
  const room = rows.filter((c) => !isParty(c));
  return el('aside', { class: 'creatures', 'aria-label': 'Creatures here' },
    sideGroup('party', '👥 Party', party.length, partyStatus(game, party), party.map((c) => creatureCard(game, c, edit, inspect))),
    sideGroup('room', game.state.battle ? '⚔️ Room' : '🏠 Room', game.state.battle ? room.filter((c) => c.side === 'enemy' && !c.status).length : room.length,
      roomStatus(game, room), room.map((c) => creatureCard(game, c, edit, inspect))));
}

// Phones: each sidebar group folds into a one-line status bar (tap to open); the choice is remembered.
const SIDE_KEY = 'fq.sidebarOpen';
const sideOpen = (() => { try { return JSON.parse(localStorage.getItem(SIDE_KEY) ?? '{}') ?? {}; } catch { return {}; } })();

function sideGroup(id, title, count, status, cards) {
  let group = null;
  const head = el('button', { class: 'side-group-head', 'aria-expanded': String(Boolean(sideOpen[id])),
    onclick: () => {
      sideOpen[id] = !sideOpen[id];
      group.classList.toggle('open', sideOpen[id]);
      head.setAttribute('aria-expanded', String(sideOpen[id]));
      try { localStorage.setItem(SIDE_KEY, JSON.stringify(sideOpen)); } catch { /* storage unavailable: just this visit */ }
    } },
    el('span', { class: 'side-caret', 'aria-hidden': 'true' }, '▸'),
    el('b', {}, title), el('span', { class: 'side-count' }, String(count)),
    status && el('span', { class: 'side-status' }, status));
  group = el('section', { class: `side-group side-${id}${sideOpen[id] ? ' open' : ''}`, 'aria-label': title },
    head, el('div', { class: 'side-group-body' }, cards));
  return group;
}

/** Party bar: whose turn it is, who's hurt or down, else that everyone is fine. */
function partyStatus(game, rows) {
  const pct = (c) => (c.maxHp > 0 ? Math.round((100 * Math.max(0, c.hp)) / c.maxHp) : 100);
  const parts = [];
  const turn = rows.find((c) => c.turn);
  if (turn) parts.push(`▶ ${turn.name}`);
  const down = rows.filter((c) => c.dead || c.status === 'defeated');
  const fled = rows.filter((c) => c.status === 'fled');
  const hurt = rows.filter((c) => !c.dead && !c.status && pct(c) <= 35).sort((a, b) => pct(a) - pct(b));
  if (hurt.length) parts.push(`🩸 ${hurt.slice(0, 2).map((c) => `${c.name} ${pct(c)}%`).join(', ')}${hurt.length > 2 ? ` +${hurt.length - 2}` : ''}`);
  if (down.length) parts.push(`💀 ${down.length}`);
  if (fled.length) parts.push(`🏃 ${fled.length}`);
  if (!hurt.length && !down.length) {
    const alive = rows.filter((c) => !c.dead && !c.status);
    const hp = alive.reduce((n, c) => n + Math.max(0, c.hp), 0); const max = alive.reduce((n, c) => n + c.maxHp, 0);
    parts.push(max && hp >= max ? '❤️ all healthy' : `❤️ ${max ? Math.round((100 * hp) / max) : 100}%`);
  }
  return parts.join(' · ');
}

/** Room bar: in battle, the enemies left (bosses and elites called out); otherwise who and what is here, and what they offer. */
function roomStatus(game, rows) {
  if (game.state.battle) {
    const foes = rows.filter((c) => c.side === 'enemy');
    const left = foes.filter((c) => !c.status);
    const boss = left.filter((c) => c.rank === 'boss');
    const elite = left.filter((c) => c.rank === 'elite');
    return [
      `${left.length} enem${left.length === 1 ? 'y' : 'ies'}${left.length < foes.length ? ` (of ${foes.length})` : ''}`,
      boss.length && `👑 ${boss.length === 1 ? boss[0].name : `${boss.length} bosses`}`,
      elite.length && `⭐ ${elite.length === 1 ? elite[0].name : `${elite.length} elites`}`,
    ].filter(Boolean).join(' · ');
  }
  if (!rows.length) return 'nobody here';
  const objects = rows.filter((c) => c.object);
  const people = rows.filter((c) => !c.object);
  const m = { offers: 0, finish: 0, trains: 0, teaches: 0, sells: 0 };
  for (const c of rows) if (c.marks) { m.offers += c.marks.offers ?? 0; m.finish += c.marks.finish ?? 0; m.trains += c.marks.trains?.length ? 1 : 0; m.teaches += c.marks.teaches ? 1 : 0; m.sells += c.marks.sells ? 1 : 0; }
  const icons = [m.finish && '?', m.offers && '!', m.trains && '🎓', m.teaches && '📚', m.sells && '🛒',
    rows.some((c) => c.kind === 'companions') && '📜', rows.some((c) => c.rejoin) && '⏳', rows.some((c) => c.interact) && '🖐️'].filter(Boolean);
  return [
    people.length && `🧑 ${people.length}`,
    objects.length && `🪧 ${objects.length}`,
    icons.length && icons.join(' '),
  ].filter(Boolean).join(' · ');
}

function creatureCard(game, c, edit, inspect) {
  const who = c.controlled || c.companionNpc ? game.member(c.key)?.who : null;
  const portrait = c.kind === 'player'
    ? iconForEntry('player', { name: c.name, icon: who?.icon ?? c.icon ?? game.state.player.icon, image: portraitImage(game.db, who ?? (c.key === 'p' || !c.key ? game.state.player : null)) }, 'player')
    : c.pet && who ? icon(game.db, { kind: 'pets', id: who.template }) : icon(game.db, { kind: c.kind, id: c.id });
  const meta = c.status
    ? [c.status]
    : [c.note, c.ap != null && `AP ${formatAp(c.ap)}`, c.cards && `🃏 ${c.cards.hand} in hand`,
      c.meleeTarget && `⚔→ ${c.meleeTarget}`, c.targetedBy?.length > 0 && `⚔← ${c.targetedBy.join(', ')}`].filter(Boolean);
  const open = (e) => { if (!e.target.closest('.edit-btn, .buff-chip, .talk-btn')) inspect?.(c.key); };
  // A room object: just its name, a note and an Interact button (no level or stats).
  if (c.object) {
    return el('div', { class: 'creature neutral room-object', role: 'button', tabindex: '0', title: `About ${c.name}`, onclick: open,
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } } },
      portrait,
      el('div', { class: 'creature-info' },
        el('div', { class: 'creature-name' }, el('span', {}, c.name), edit && game.db.objects?.[c.id] && editButton(() => edit('objects', c.id))),
        c.note && el('div', { class: 'creature-meta' }, c.note),
        serviceLines(c.marks),
        c.interact && el('button', { class: 'small talk-btn', onclick: (e) => { e.stopPropagation(); game.interact(c.id); } }, '🖐️ Interact')));
  }
  return el('div', {
    class: `creature ${c.side}${c.ally ? ' ally' : ''}${c.rank ? ` rank-${c.rank}` : ''}${c.turn ? ' turn' : ''}${c.status ? ' out' : ''}${c.dead ? ' dead' : ''}`,
    role: 'button', tabindex: '0', title: `View ${c.name}'s stats`,
    onclick: open,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } },
  },
    portrait,
    el('div', { class: 'creature-info' },
      el('div', { class: 'creature-name' },
        c.turn && el('span', { class: 'turn-badge', title: 'Their turn' }, '▶', el('span', { class: 'turn-word' }, ' Turn')),
        el('span', {}, c.name), el('span', { class: 'muted' }, ` Lv ${c.level}`), rankBadge(c.rank ?? game.db[c.kind]?.[c.id]?.rank), stanceBadge(game.db, c.stance),
        edit && c.kind !== 'player' && game.db[c.kind]?.[c.id] && editButton(() => edit(c.kind, c.id))),
      meter('HP', c.hp, c.maxHp, 'hp'),
      // Everyone has MP (= INT); monsters only show it if they have spells to spend it on.
      c.maxMp > 0 && (c.side === 'player' || (c.deckCards ?? []).some((id) => Number(game.db.actions?.[id]?.mp) > 0)) && meter('MP', c.mp, c.maxMp, 'mp'),
      meta.length > 0 && el('div', { class: 'creature-meta' }, meta.join(' · ')),
      c.tu && !game.state.battle && el('div', { class: `creature-tu${c.tu.tu < 1 ? ' empty' : ''}`,
        title: `Time units: they pay for resting, gathering, crafting, training and choices that show a cost.${c.tu.nextIn == null ? ' Full.' : ` Next one in ${formatWait(c.tu.nextIn)}.`}` },
        `⏳ ${c.tu.tu}/${c.tu.max} TU`), // the next one's time is in the tooltip (it wraps on phones)
      serviceLines(c.marks),
      c.buffs?.length > 0 && el('div', { class: 'buff-row' }, c.buffs.map((b, i) => buffChip(game.db, b, () => inspect?.(c.key, i)))),
      c.talk && el('button', { class: 'small talk-btn', onclick: (e) => { e.stopPropagation(); if (c.kind === 'companions') game.talkToHire(c.id); else game.talkTo(c.id); } }, '💬 Talk'),
      c.rejoin && el('button', { class: 'small primary talk-btn', onclick: (e) => { e.stopPropagation(); const err = game.rejoin(c.id); if (err) alertLine(err); } }, '🤝 Rejoin'),
    ),
  );
}

/** "! Quests Offered", "? Finish Quest", "🎓 Trains Cleric", "📚 Teaches Skills", "🛒 Wares for Sale" under an NPC or object in the sidebar. */
function serviceLines(m) {
  if (!m) return null;
  const line = (mark, cls, text) => el('div', { class: `service-line ${cls}` }, el('span', { class: 'service-mark' }, mark), text);
  const rows = [
    m.finish > 0 && line('?', 'finish', m.finish === 1 ? 'Finish Quest' : 'Finish Quests'),
    m.offers > 0 && line('!', 'offer', m.offers === 1 ? 'Quest Offered' : 'Quests Offered'),
    m.trains?.length > 0 && line('🎓', 'train', `Trains ${m.trains.join(', ')}`),
    m.teaches && line('📚', 'train', 'Teaches Skills'),
    m.sells && line('🛒', 'train', 'Wares for Sale'),
  ].filter(Boolean);
  return rows.length ? el('div', { class: 'service-lines' }, rows) : null;
}

/** A room object's popup: icon, name and description. */
function objectInfo(game, c) {
  const o = game.db.objects?.[c.id] ?? {};
  return el('div', { class: 'class-head' }, icon(game.db, { kind: 'objects', id: c.id }),
    el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, o.name ?? c.id), o.description && el('div', { class: 'entry-desc' }, o.description)));
}

/** Half-size buff icon with a stack badge; hover for name × stacks, click/tap for details. */
function buffChip(db, active, onOpen) {
  const def = db.buffs?.[active.id];
  const name = def?.name ?? active.id;
  const label = `${name}${active.stacks > 1 ? ` ×${active.stacks}` : ''}`;
  const chip = el('span', {
    class: 'buff-chip', role: 'button', tabindex: '0', title: label, 'aria-label': `${label}: details`,
    onclick: (e) => { e.stopPropagation(); onOpen(); },
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onOpen(); } },
  }, icon(db, { kind: 'buffs', id: active.id }), active.stacks > 1 && el('span', { class: 'buff-stacks' }, String(active.stacks)));
  chip.querySelector('.icon')?.classList.add('half');
  chip.querySelector('.icon')?.removeAttribute('title'); // the chip's own tooltip shows name × stacks
  return chip;
}

/** A buff's full description: name, kind, stacks, time left, effects, source. */
function buffDetail(db, active, { full = false } = {}) {
  const def = db.buffs?.[active.id];
  const kind = BUFF_KINDS[buffKind(def)];
  const limit = stackLimitOf(def);
  const bonuses = describeBonuses(def, active.stacks ?? 1, SHORT);
  const procs = (def?.procs ?? []).map((p) => describeProc(p, db));
  const expire = def?.duration?.type && def.duration.type !== 'ongoing' && !active.fromGear && !active.fromClass && !active.innate
    ? (def.onExpire === 'all' ? 'Ends completely when the timer runs out.' : (limit === 1 ? 'Ends when the timer runs out.' : 'Loses one stack when the timer runs out (the timer then restarts).'))
    : null;
  return el('div', { class: full ? 'buff-detail full' : 'buff-detail' },
    icon(db, { kind: 'buffs', id: active.id }),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, def?.name ?? active.id,
        el('span', { class: 'buff-kind', style: `color: ${kind.color}` }, ` ${kind.label}`),
        (active.stacks > 1 || limit !== 1) && el('span', { class: 'muted' }, ` · ${active.stacks}${limit ? `/${limit}` : ''} stack${active.stacks === 1 ? '' : 's'}`)),
      el('div', { class: 'muted small-text' }, describeDuration(db, active)),
      def?.description && el('div', { class: 'entry-desc' }, def.description),
      bonuses && el('div', { class: 'buff-effect' }, bonuses, active.stacks > 1 && el('span', { class: 'muted' }, ` (${describeBonuses(def, 1, SHORT)} per stack)`)),
      procs.map((p) => el('div', { class: 'buff-effect proc' }, p)),
      full && expire && el('div', { class: 'field-help' }, expire),
    ));
}

/** "Buffs & debuffs" section for popups and the Character screen. */
function buffSection(db, buffs) {
  if (!buffs?.length) return null;
  return [el('h3', {}, 'Buffs & debuffs'), el('div', { class: 'buff-list' }, buffs.map((b) => buffDetail(db, b, { full: true })))];
}

function meter(name, value, max, kind) {
  const pct = max ? Math.max(0, Math.min(100, Math.round((100 * value) / max))) : 0;
  return el('div', { class: 'meter-row' },
    el('span', { class: 'meter-label' }, name),
    el('div', { class: `meter ${kind}${pct <= 25 ? ' low' : ''}`, role: 'meter', 'aria-label': `${name} ${value} of ${max}`, 'aria-valuenow': value, 'aria-valuemin': 0, 'aria-valuemax': max },
      el('div', { class: 'fill', style: `width: ${pct}%` })),
    el('span', { class: 'meter-num' }, `${value}/${max}`));
}

// ---- Special actions: descriptions and the Deck screen ----

/** "Strike ×1.5 · 3–5 heal · Dazed" — what a special action does. */
function describeAction(def, db) {
  const buffName = (id) => db?.buffs?.[id]?.name ?? id;
  const parts = (def.effects ?? []).map((e) => {
    const amt = Array.isArray(e.amount) ? e.amount.join('–') : e.amount;
    const each = e.target === 'enemies' ? ' to each enemy' : e.target === 'allies' ? ' to each ally' : '';
    if (e.type === 'attuned') return describeAttuned(e, db, (list) => describeAction({ effects: list }, db).split(' · ')[0]);
    if (e.type === 'advance') return 'moves into melee with the target';
    if (e.type === 'taunt') return 'the target turns to fight the user';
    if (e.type === 'petStrike') return `the user's pet attacks the target${e.multiplier && e.multiplier !== 1 ? ` ×${e.multiplier}` : ''}${e.buff ? ` (${db.buffs?.[e.buff]?.name ?? e.buff} on a hit)` : ''}`;
    if (e.type === 'petHeel') return `the user's pet drops out of melee${e.amount ? ` and heals ${Array.isArray(e.amount) ? e.amount.join('–') : e.amount}` : ''}`;
    if (e.type === 'withdraw') return 'the user slips out of melee';
    if (e.type === 'stealGold') return `steal ${Array.isArray(e.amount) ? e.amount.join('–') : e.amount ?? 1} gold`;
    if (e.type === 'strike') return `weapon strike${e.damageType ? ` (${damageLabel(e.damageType).toLowerCase()})` : ''}${e.multiplier && e.multiplier !== 1 ? ` ×${e.multiplier}` : ''}${e.accuracy ? `, ${e.accuracy > 0 ? '+' : ''}${Math.round(e.accuracy * 100)}% to hit` : ''}${e.bonus ? `, +${e.bonus} damage` : ''}${e.flanked ? `; ×${e.flanked.multiplier ?? 2} against someone fighting 2+ melee opponents` : ''}`;
    if (e.type === 'damage') return `${amt} ${damageLabel(e.damageType ?? 'force').toLowerCase()} damage${e.target === 'self' ? ' to self' : each}`;
    if (e.type === 'heal') return `heal ${amt}${each}`;
    if (e.type === 'setStance') return `${e.target === 'self' ? 'enter' : 'knock the target into'} ${db?.stances?.[e.stance]?.name ?? e.stance}${each}`;
    if (e.type === 'restoreMp') return `+${amt} MP`;
    if (e.type === 'gainAp') return `+${amt} AP`;
    if (e.type === 'addBuff') return `${e.target === 'other' ? 'inflict' : 'gain'} ${buffName(e.buff)}${e.stacks > 1 ? ` ×${e.stacks}` : ''}`;
    if (e.type === 'removeBuff') return `remove ${buffName(e.buff)}`;
    return null;
  }).filter(Boolean);
  const needs = [
    def.requiresEquipped?.length && `needs ${def.requiresEquipped.map((t) => (db?.tags?.[t]?.name ?? t).toLowerCase()).join(' or ')} equipped`,
    def.requiresStance?.length && `needs ${def.requiresStance.map((s) => db?.stances?.[s]?.name ?? s).join(' or ')} stance`,
  ].filter(Boolean);
  const tags = actionTags(db, def);
  return [parts.join(', ') || (def.description ?? ''), ...needs, tags.length && `Tags: ${tags.join(', ')}`].filter(Boolean).join(' · ');
}

/** "Use (anywhere, 6 AP): heal 6–10 · 3 charges · used up when empty" */
function describeUse(item, db) {
  if (!item?.use) return '';
  const fx = describeAction({ effects: item.use.effects }, db)
    || (item.use.effects ?? []).map((e) => (e.type === 'giveItem' ? `gives ${db.items?.[e.item]?.name ?? e.item}`
      : e.type === 'giveXp' ? (e.scale != null ? `XP ×${e.scale}` : `+${e.amount} XP`)
      : e.type === 'learnSkill' ? `teaches ${db.skills?.[e.skill]?.name ?? e.skill} (or +1 level)` : null)).filter(Boolean).join(', ');
  const when = { anywhere: 'anywhere', battle: 'battle only', outside: 'outside battle' }[item.use.when ?? 'anywhere'];
  const target = item.use.target && item.use.target !== 'self' ? `, on ${item.use.target === 'enemy' ? 'any enemy' : 'an enemy in melee'}` : '';
  const charges = Number(item.charges ?? 1);
  const life = item.charges === 'unlimited' ? 'never used up' : `${charges} charge${charges === 1 ? '' : 's'}${(item.consumable ?? item.type === 'consumable') ? ', used up when empty' : ''}`;
  const cost = (item.use.when === 'outside' ? '' : `, ${item.use.cost ?? 5} AP in battle`) + (item.use.tu ? `, ${item.use.tu} TU` : '');
  return `Use (${when}${target}${cost}): ${fx || 'special effect'} · ${life}`;
}

/** One special action as a card row: framed icon, name, type, cost, target, effects. */
function actionCard(db, id, extra) {
  const def = db.actions?.[id];
  const type = ACTION_TYPES[actionType(def)];
  return el('div', { class: `action-card card-${actionType(def)}` },
    icon(db, { kind: 'actions', id }),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, def?.name ?? id,
        el('span', { class: 'buff-kind', style: `color: ${type.color}` }, ` ${type.label}`),
        el('span', { class: 'muted' }, ` · ${def?.cost ?? 5} AP${def?.mp ? ` + ${def.mp} MP` : ''} · ${ACTION_TARGETS[defaultTarget(def)] ?? ''}`)),
      el('div', { class: 'small-text' }, describeAction(def ?? {}, db)),
      def?.description && el('div', { class: 'entry-desc' }, def.description)),
    extra);
}

/** A card's name with a small inline icon; hovering, focusing or tapping it shows the whole card. */
function cardChip(db, id, n = 1) {
  const def = db.actions?.[id];
  const pic = icon(db, { kind: 'actions', id });
  pic.classList.add('inline-icon');
  pic.removeAttribute('title');
  return el('span', { class: `card-chip has-tip card-${actionType(def)}`, tabindex: '0', 'aria-label': `${def?.name ?? id} card: show what it does` },
    pic, `${def?.name ?? id}${n > 1 ? ` ×${n}` : ''}`,
    el('span', { class: 'stat-pop card-pop', role: 'tooltip' }, actionCard(db, id)));
}

/** Several cards as chips, comma separated: [{ action, count }] or ids. */
function cardChips(db, list) {
  return Object.entries(countList(list)).flatMap(([id, n], i) => [i ? ', ' : '', cardChip(db, id, n)]);
}

/** Deck screen: choose how many copies of each special action go in your battle deck. */
function deckEditor(game, edit) {
  const { db, state } = game;
  const info = game.deckInfo();
  const inBattle = Boolean(state.battle);
  const change = (id, n) => { const err = game.setDeckCount(id, n); if (err) alertLine(err); };
  const ids = Object.keys(info.available).sort((a, b) =>
    Object.keys(ACTION_TYPES).indexOf(actionType(db.actions[a])) - Object.keys(ACTION_TYPES).indexOf(actionType(db.actions[b]))
    || (db.actions[a].name ?? a).localeCompare(db.actions[b].name ?? b));
  return [
    el('div', { class: info.total >= info.min ? 'deck-summary' : 'deck-summary short' },
      el('b', {}, `${info.total} cards in ${game.pc?.name ?? 'the'}${game.pc ? '\'s' : ''} deck`),
      el('span', { class: 'muted' }, ` · at least ${info.min} required · draws 3 at the start of a battle and 1 each round`
        + (info.total > 0 && info.total < DECK_SIZE ? ` · topped up with ${DECK_SIZE - info.total} blank${DECK_SIZE - info.total === 1 ? '' : 's'} in battle (drawing a blank gives nothing)` : '')),
      !inBattle && el('button', { class: 'small', onclick: () => { game.resetDeck(); } }, 'Use all my cards')),
    inBattle && el('p', { class: 'field-help' }, "Decks can't be changed during a battle."),
    state.unlocks?.deckLoadouts && !game.pc?.isPet && !game.pc?.npc && game.loadDeck && loadoutBar(game, 'deck'),
    el('div', { class: 'deck-grid' }, ids.map((id) => {
      const have = info.available[id];
      const n = info.deck[id] ?? 0;
      return el('div', { class: `deck-tile${n ? '' : ' unused'}` },
        deckCardFace(db, id, info.sources?.[id] ?? []),
        el('div', { class: 'deck-count' },
          el('button', { class: 'small', disabled: inBattle || n <= 0 || info.total - 1 < info.min, 'aria-label': `One fewer ${db.actions[id].name}`, onclick: () => change(id, n - 1) }, '−'),
          el('span', { class: 'deck-n', title: `${n} in the deck, of ${have} available` }, `${n}/${have}`),
          el('button', { class: 'small', disabled: inBattle || n >= have, 'aria-label': `One more ${db.actions[id].name}`, onclick: () => change(id, n + 1) }, '+')),
        edit && editButton(() => edit('actions', id)));
    })),
    el('p', { class: 'field-help' }, 'Cards come from classes, gear, spell scrolls and race. Hover or tap a card for what it does and where it comes from. Unequipping gear or losing cards removes them from the deck.'),
  ];
}

const SOURCE_ICONS = { class: '🎓', gear: '🛡️', spell: '📜', race: '🧬', pet: '🐾' };

/**
 * A card in the Deck tab, drawn like the combat hand (cost, art, name, type), with a tooltip on hover, focus or tap:
 * the whole card and where its copies come from (class abilities, gear, scrolls, race).
 */
function deckCardFace(db, id, sources) {
  const card = db.actions?.[id];
  const type = actionType(card);
  return el('div', { class: `tcg-card deck-card card-${type} has-tip`, tabindex: '0', 'aria-label': `${card?.name ?? id}: show the card` },
    el('span', { class: 'tcg-cost' }, `${formatAp(card?.cost ?? 5)}`),
    card?.mp > 0 && el('span', { class: 'tcg-mp', title: `Also costs ${card.mp} MP` }, `${card.mp}`),
    el('span', { class: 'tcg-art' }, icon(db, { kind: 'actions', id })),
    el('span', { class: 'tcg-name' }, card?.name ?? id),
    el('span', { class: 'tcg-type' }, ACTION_TYPES[type].label),
    el('span', { class: 'stat-pop card-pop deck-pop', role: 'tooltip' },
      actionCard(db, id),
      sources.length > 0 && el('div', { class: 'card-sources' },
        el('div', { class: 'tip-title' }, 'Comes from'),
        sources.map((x) => el('div', { class: 'small-text' }, `${SOURCE_ICONS[x.kind] ?? '•'} ${x.name}${x.count > 1 ? ` ×${x.count}` : ''}`)))));
}

// ---- Classes: trainer screen and Character summary ----

const PREVIEW_LEVELS = 10; // level-by-level table length for unlimited classes
const trainingNeedsPoints = (reason) => reason.includes('needs a level point');

/** What one ability gives, as text: "+2 Max HP" or "10% when hit: Rage (gains rage)". */
function abilityEffects(db, ability, times = 1) {
  const parts = describeBonusParts(ability.bonuses, times, SHORT);
  for (const proc of ability.procs ?? []) parts.push(describeProc(proc, db));
  for (const b of ability.buffs ?? []) parts.push(`grants ${db.buffs?.[typeof b === 'string' ? b : b.id]?.name ?? b}`);
  const list = (ability.actions ?? []).map((x) => (typeof x === 'string' ? { action: x, count: times } : { ...x, count: (x.count ?? 1) * times }));
  const n = Object.keys(countList(list)).length;
  const out = [parts.join(', ')];
  if (n) out.push(parts.length ? ', ' : '', ...cardChips(db, list), n > 1 ? ' cards' : ' card');
  if (!parts.length && !n) out.push('—');
  if (ability.conditions?.length) out.push(' (only under certain conditions)');
  return out.filter((x) => x !== '');
}

/** Trainer screen: every class this NPC trains, with a summary, level-by-level table and Train button. */
/** A skill trainer's lessons: each skill they teach, the gold and TU for the next level, and a Train button. */
function skillTrainerView(gameIn, view, close) {
  const pcs = gameIn.partyPcs().filter((pc) => !pc.dead);
  const game = gameIn.as(view.pc ?? 'p');
  const { db } = game;
  const npc = db.npcs?.[view.npc];
  const t = npc?.teachesSkills;
  const act = (id, amount) => { const err = game.trainSkill(id, amount); if (err) alertLine(err); };
  const picker = pcs.length > 1 && el('label', { class: 'pc-picker' }, 'Training: ',
    el('select', { onchange: (e) => { view.pc = e.target.value; gameIn.refresh(); } },
      pcs.map((pc) => el('option', { value: gameIn.pcKeyOf(pc), selected: pc === game.pc }, `${pc.name}${pc === gameIn.leader() ? ' (leader)' : ''} · ${Math.floor(pc.tu ?? 0)} TU`))));
  const opts = game.skillTeacher() === view.npc ? game.skillTrainingOptions() : [];
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      npc && icon(db, { kind: 'npcs', id: npc.id }),
      el('h2', {}, `${npc?.name ?? 'Trainer'}: lessons`),
      el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('p', { class: 'muted small-text' }, `Each level costs gold (paid when it's started) and time: ${TU_PER_LEVEL} TU × the level (level 1 = ${trainingTu(1)} TU, level 2 = ${trainingTu(2)}…). `
      + `Only trained levels count: levels from classes, gear and potions are bonuses on top. Each visit puts in as much TU as the character has, and training picks up where it left off with any trainer of that skill.`),
    picker,
    pcTimeLine(game, game.pc),
    !opts.length ? el('p', { class: 'muted' }, 'Nothing to learn here right now.') : opts.map((o) => {
      const skill = db.skills[o.skill];
      return el('article', { class: 'skill-card' },
        el('div', { class: 'class-head' },
          icon(db, { kind: 'skills', id: o.skill }),
          el('div', { class: 'grow' },
            el('div', { class: 'entry-name' }, skill.name ?? o.skill,
              el('span', { class: 'muted' }, o.learned ? ` · level ${o.learned} → ${o.level}` : ` · learn level ${o.level}`)),
            skill.description && el('div', { class: 'entry-desc' }, skill.description))),
        trainingBar(o.paid, o.tu, o.level),
        el('div', { class: 'row-tools train-tools' },
          el('span', { class: 'muted small-text' }, o.goldPaid ? 'Paid for ✓' : `${formatPrice(db, o.gold, o.currency)} to start`),
          // Put in 1 TU, 5 TU, or everything this character has (never more than the level still needs).
          ...(() => {
            const have = Math.floor(game.pc.tu ?? 0);
            const left = o.tu - o.paid;
            const all = Math.min(have, left);
            const btn = (n, text, primary = false) => el('button', {
              class: primary ? 'small primary' : 'small',
              disabled: Boolean(o.reason) || n < 1,
              title: o.reason ?? `Put ${n} TU into ${skill.name ?? o.skill}${o.goldPaid ? '' : ` (and pay ${formatPrice(db, o.gold, o.currency)} to start)`}`,
              onclick: () => act(o.skill, n),
            }, text);
            return [
              btn(Math.min(1, all), `${o.paid ? 'Train' : 'Start'} 1 TU`),
              btn(all >= 5 ? 5 : 0, '5 TU'),
              btn(all, `All: ${all} TU`, true),
            ];
          })()),
        o.reason && el('p', { class: 'field-help' }, o.reason));
    }));
}

/** Progress toward learning a skill level: "Level 1: 24/50 TU". */
function trainingBar(paid, need, level) {
  const pctDone = Math.max(0, Math.min(100, (paid / Math.max(1, need)) * 100));
  return el('div', { class: 'train-progress', title: `${paid} of ${need} TU toward level ${level}` },
    el('div', { class: 'train-label small-text' }, `Training level ${level}: ${paid}/${need} TU`),
    el('div', { class: 'train-bar' }, el('i', { style: `width: ${pctDone.toFixed(1)}%` })));
}

function trainerView(gameIn, view, close) {
  // With companions, pick who trains.
  const pcs = gameIn.partyPcs().filter((pc) => !pc.dead);
  const game = gameIn.as(view.pc ?? 'p');
  const { db } = game;
  const npc = db.npcs?.[view.npc];
  const points = game.pc.levelPoints ?? 0;
  const picker = pcs.length > 1 && el('label', { class: 'pc-picker' }, 'Training: ',
    el('select', { onchange: (e) => { view.pc = e.target.value; gameIn.refresh(); } },
      pcs.map((pc) => el('option', { value: gameIn.pcKeyOf(pc), selected: pc === game.pc }, `${pc.name}${pc === gameIn.leader() ? ' (leader)' : ''} · ${pc.levelPoints ?? 0} pt`))));
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      npc && icon(db, { kind: 'npcs', id: npc.id }),
      el('h2', {}, `Training with ${npc?.name ?? 'trainer'}`),
      el('button', { class: 'small', onclick: close }, '✕ Close'),
    ),
    el('div', { class: 'scroll-area' },
      picker,
      el('div', { class: points ? 'level-points' : 'muted small-text' },
        points ? `⭐ ${game.pc.name} has ${points} level point${points === 1 ? '' : 's'} to spend.` : `${game.pc.name} has no level points. Gain levels with experience to earn them.`),
      (npc ? game.npcServices(npc.id).trains : []).map((classId) => classCard(game, classId)), // unlocked classes only
    ));
}

function classCard(game, classId) {
  const { db, state } = game;
  const cls = db.classes?.[classId];
  if (!cls) return el('p', { class: 'log-error' }, `(Unknown class "${classId}")`);
  const level = classLevel(game.pc, classId);
  const max = maxLevelOf(cls);
  const blocked = game.trainingBlocker(classId);
  const shown = max || Math.max(PREVIEW_LEVELS, level + 3);
  return el('article', { class: 'class-card' },
    el('div', { class: 'class-head' },
      icon(db, { kind: 'classes', id: classId }),
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, cls.name ?? classId, el('span', { class: 'muted' }, ` · level ${level} / ${max || '∞'}`)),
        cls.description && el('div', { class: 'entry-desc' }, cls.description)),
      el('button', {
        class: 'primary', disabled: Boolean(blocked), title: blocked ?? 'Spend 1 level point',
        onclick: () => { const err = game.train(classId); if (err) alertLine(err); },
      }, level ? `Train level ${level + 1}` : 'Learn', el('span', { class: 'cost' }, '1 point')),
    ),
    // (Running out of points is shown once at the top; other reasons show here.)
    blocked && !trainingNeedsPoints(blocked) && el('p', { class: 'field-help' }, blocked),
    el('div', { class: 'class-summary' },
      el('div', {}, el('b', {}, 'Every level: '), describeGrants(cls, SHORT)),
      (cls.abilities ?? []).length > 0 && el('ul', { class: 'ability-list' }, cls.abilities.map((a) => el('li', {},
        el('b', {}, a.name ?? 'Ability'), el('span', { class: 'muted' }, ` · ${describeSchedule(a)}`),
        el('div', {}, ...abilityEffects(db, a)),
        a.description && el('div', { class: 'entry-desc' }, a.description)))),
    ),
    el('details', { class: 'level-table' },
      el('summary', {}, `Level by level${max ? '' : ` (first ${shown})`}`),
      el('table', { class: 'stat-table' },
        Array.from({ length: shown }, (_, i) => i + 1).map((lv) => {
          const gained = abilitiesGainedAt(cls, lv);
          return el('tr', { class: lv <= level ? 'have' : null },
            el('th', {}, `Lv ${lv}`),
            el('td', {}, describeGrants(cls, SHORT),
              gained.map(({ ability, nth }) => el('div', { class: 'ability-gain' },
                `${nth > 1 ? `${ability.name} (×${nth})` : `New: ${ability.name}`}: `, ...abilityEffects(db, ability)))));
        }))),
  );
}

/** Character screen: level in each class, attribute points and abilities it provides. */
function classSection(game) {
  const { db } = game;
  const classes = Object.entries(game.pc.classes ?? {}).filter(([, c]) => c.level > 0);
  if (!classes.length) return [el('h3', {}, 'Classes'), el('p', { class: 'muted small-text' }, 'No classes yet. Find a trainer to spend level points.')];
  return [
    el('h3', {}, 'Classes'),
    el('div', { class: 'class-list' }, classes.map(([classId, entry]) => {
      const cls = db.classes?.[classId];
      const max = maxLevelOf(cls);
      const attrs = Object.entries(entry.attributes ?? {}).filter(([, v]) => v).map(([k, v]) => `+${v} ${SHORT[k] ?? k}`).join(', ');
      const have = (cls?.abilities ?? []).map((a) => ({ a, times: timesReceived(a, entry.level) })).filter((x) => x.times);
      return el('div', { class: 'class-row' },
        icon(db, { kind: 'classes', id: classId }),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' }, cls?.name ?? classId, el('span', { class: 'muted' }, ` · level ${entry.level}${max ? ` / ${max}` : ''}`)),
          el('div', { class: 'small-text' }, el('b', {}, 'Attributes: '), attrs || '—'),
          have.map(({ a, times }) => el('div', { class: 'small-text' },
            el('b', {}, `${a.name ?? 'Ability'}${times > 1 ? ` ×${times}` : ''}: `), abilityEffects(db, a, times)))));
    })),
  ];
}

// ---- Player character page: Summary / Equipment / Deck tabs ----

const PC_TABS = [
  { id: 'summary', label: '🧍 Summary', render: (g) => characterSheet(g) },
  { id: 'equipment', label: '🛡️ Equipment', render: (g) => el('div', { class: 'sheet' }, equipmentSection(g).slice(1)) },
  { id: 'skills', label: '📘 Skills', pcOnly: true, render: (g, edit, view) => skillsTab(g, edit, view) },
  { id: 'feats', label: '🌟 Feats', pcOnly: true, render: (g, edit) => featsTab(g, edit) },
  { id: 'behaviors', label: '🧠 Behaviors', render: (g, edit, view) => behaviorsTab(g, view?.pc ?? 'p') },
  { id: 'foods', label: '🍽️ Foods', pcOnly: true, when: (p) => Object.keys(p.palate?.foods ?? {}).length > 0, render: (g) => foodsTab(g) },
  { id: 'deck', label: '🃏 Deck', render: (g, edit) => (Object.keys(g.deckInfo().available).length
    ? deckEditor(g, edit)
    : el('p', { class: 'muted' }, g.pc.isPet ? 'No special actions. A pet gets cards from its nature and its gear.' : 'No special actions yet. Classes and gear add cards to the deck.')) },
];

/**
 * Foods tab (foods.js): this character's palate. Bars for foods tasted (with the next milestone and its reward) and for
 * the variety of their last meals, the best thing in the pack to eat next, and every food they've eaten with their
 * opinion of it; Eat buttons eat from the pack directly.
 */
function foodsTab(game) {
  const { db, state } = game;
  const pc = game.pc;
  const pal = palateOf(state, pc);
  const { tasted, reached, next } = palateMilestones(pc);
  const meals = Object.values(pal.foods).reduce((n, f) => n + (f.times ?? 0), 0);
  const v = varietyOf(pc);
  const inBattle = Boolean(state.battle);
  const eatBtn = (id, label = 'Eat') => {
    const have = state.inventory?.[id] ?? 0;
    if (!have || !db.items?.[id]?.use) return null;
    return el('button', { class: 'small primary', disabled: inBattle, title: inBattle ? 'In a battle, eat from the battle\'s item menu.' : `${have} in the pack`,
      onclick: () => stayOrStory(game, () => game.useItem(id, game.pcKey)) }, `${label}${have > 1 ? ` (${have})` : ''}`);
  };
  const bar = (value, max, cls, label) => el('div', { class: `food-bar ${cls}`, role: 'meter', 'aria-label': label, 'aria-valuenow': value, 'aria-valuemin': 0, 'aria-valuemax': max },
    el('div', { class: 'fill', style: `width: ${max ? Math.max(0, Math.min(100, Math.round((100 * value) / max))) : 0}%` }));
  const prevCount = reached.length ? reached[reached.length - 1].count : 0;
  const opBadge = (op) => (op ? el('span', { class: `food-op food-op-${op}` }, `${FOOD_OPINIONS[op].icon} ${FOOD_OPINIONS[op].label}`) : el('span', { class: 'muted' }, 'No opinion yet'));
  const flavorIcons = (fl) => (fl ?? []).map((f) => FLAVORS[f]?.icon).filter(Boolean).join('');
  const lean = db.races?.[pc.race]?.foodLeanings;
  const leanText = lean && (lean.likes?.length || lean.dislikes?.length)
    ? `${db.races[pc.race].name} tastes: ${[lean.likes?.length && `likely to enjoy ${lean.likes.map((f) => `${FLAVORS[f].icon} ${FLAVORS[f].label.toLowerCase()}`).join(', ')}`, lean.dislikes?.length && `less keen on ${lean.dislikes.map((f) => `${FLAVORS[f].icon} ${FLAVORS[f].label.toLowerCase()}`).join(', ')}`].filter(Boolean).join('; ')}.`
    : null;

  // The palate: foods tasted, the next milestone and its reward.
  const palate = el('section', { class: 'food-card' },
    el('h3', {}, '🍽️ Palate'),
    el('div', { class: 'food-stat' }, el('b', {}, `${tasted}`), ` different food${tasted === 1 ? '' : 's'} tasted · ${meals} meal${meals === 1 ? '' : 's'} eaten`),
    next ? [bar(tasted - prevCount, next.count - prevCount, 'milestone', `Next milestone: ${tasted} of ${next.count} foods`),
      el('div', { class: 'small-text' }, `Next milestone at ${next.count} foods (${next.count - tasted} to go): `, el('b', {}, next.name), ` · ${next.text} for good.`)]
      : el('div', { class: 'small-text' }, '👑 Every food milestone reached.'),
    reached.length > 0 && el('div', { class: 'food-milestones small-text' }, 'Reached: ',
      reached.map((m, i) => [i ? ' · ' : '', el('span', { class: 'food-ms', title: `${m.count} foods` }, `${m.name} (${m.text})`)])),
    leanText && el('div', { class: 'small-text muted' }, leanText));

  // Variety of the last meals.
  const status = v.status === 'varied' ? el('span', { class: 'food-op food-op-liked' }, '🥗 Varied Diet')
    : v.status === 'monotonous' ? el('span', { class: 'food-op food-op-hated' }, '🥣 Monotonous Diet') : el('span', { class: 'muted' }, 'Ordinary diet');
  const variety = el('section', { class: 'food-card' },
    el('h3', {}, '🥗 Variety ', status),
    bar(v.distinct, RECENT, `variety ${v.status ?? ''}`, `${v.distinct} different foods in the last ${v.meals} meals`),
    el('div', { class: 'small-text' }, `${v.distinct} different food${v.distinct === 1 ? '' : 's'} in the last ${v.meals} meal${v.meals === 1 ? '' : 's'} (of ${RECENT} tracked).`),
    el('div', { class: 'small-text muted' }, `${VARIETY.high}+ different in the last ${RECENT} (from ${VARIETY.highMeals} meals): Varied Diet, +1 to every attribute and +4 Max HP. ${VARIETY.low} or fewer (from ${VARIETY.lowMeals} meals): Monotonous Diet, −1 to every attribute and −4 Max HP. Eating one food 3 times in 5 meals may sour ${pc.name} on it; every 10th serving may win ${pc.name} over.`),
    pal.recent?.length > 0 && el('div', { class: 'small-text food-recent' }, 'Last meals: ', pal.recent.map((id) => foodInfo(db, state, id).name).join(' → ')));

  // The best thing in the pack to eat next.
  const sugg = mealSuggestions(db, state, pc);
  const best = sugg[0];
  const suggest = el('section', { class: 'food-card food-suggest' },
    el('h3', {}, '⭐ Best next meal'),
    best && best.score > -100 ? el('div', { class: 'food-row' },
      icon(db, { kind: 'items', id: best.id }),
      el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, db.items[best.id].name ?? best.id), el('div', { class: 'small-text muted' }, best.why)),
      eatBtn(best.id))
      : el('p', { class: 'muted small-text' }, sugg.length ? 'Only foods this character hates are in the pack.' : 'No food in the pack. Buy some, cook some, or find some.'),
    sugg.length > 1 && el('details', { class: 'food-more' }, el('summary', {}, `Other food in the pack (${sugg.length - 1})`),
      el('ul', { class: 'food-list' }, sugg.slice(1).map((x) => {
        const f = pal.foods[x.id];
        return el('li', { class: 'food-row' }, icon(db, { kind: 'items', id: x.id }),
          el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, db.items[x.id].name ?? x.id, ' ', f?.times ? opBadge(f.opinion) : el('span', { class: 'muted small-text' }, '✨ untried')), el('div', { class: 'small-text muted' }, x.why)),
          eatBtn(x.id));
      }))));

  // Everything eaten, favorites first.
  const rank = (op) => (op ? FOOD_OPINIONS[op].rank : -1);
  const ids = Object.keys(pal.foods).filter((id) => pal.foods[id].times > 0)
    .sort((a, b) => rank(pal.foods[b].opinion) - rank(pal.foods[a].opinion) || foodInfo(db, state, a).name.localeCompare(foodInfo(db, state, b).name));
  const list = el('section', { class: 'food-card' },
    el('h3', {}, `📜 Eaten (${ids.length})`),
    el('ul', { class: 'food-list' }, ids.map((id) => {
      const f = pal.foods[id];
      const info = foodInfo(db, state, id);
      return sitem(el('li', { class: 'food-row' },
        info.item ? icon(db, { kind: 'items', id }) : el('span', { class: 'icon' }, el('span', { class: 'glyph', 'aria-hidden': 'true' }, info.icon)),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' }, info.name, ' ', opBadge(f.opinion)),
          el('div', { class: 'small-text muted' }, `Eaten ${f.times} time${f.times === 1 ? '' : 's'}${flavorIcons(info.flavors) ? ` · ${flavorIcons(info.flavors)}` : ''}${info.item ? '' : ' · a meal'}`)),
        eatBtn(id)));
    })));
  return el('div', { class: 'sheet foods-tab' }, palate, variety, suggest, list);
}

/**
 * Behaviors tab: the ranked list this character follows on ▶ Auto-battle (combat/behaviors.js). Each row: the behavior,
 * how often it applies, its settings, and move up / down / remove. Changes save at once.
 */
function behaviorsTab(game, key) {
  const { db } = game;
  const own = game.behaviorsFor(key);
  const list = structuredClone(own ?? DEFAULT_PC_BEHAVIORS).filter((b) => BEHAVIORS[b?.type]);
  const save = (next) => game.setBehaviors(next, key);
  const update = (i, patch) => { const next = structuredClone(list); Object.assign(next[i], patch); for (const k of Object.keys(patch)) if (patch[k] === undefined) delete next[i][k]; save(next); };
  const move = (i, d) => { const next = structuredClone(list); const [x] = next.splice(i, 1); next.splice(i + d, 0, x); save(next); };
  const remove = (i) => { const next = structuredClone(list); next.splice(i, 1); save(next.length ? next : [{ type: 'basicAttack' }]); };
  const typeSelect = (value, onchange) => {
    const sel = el('select', { 'aria-label': 'Behavior' }, Object.entries(BEHAVIOR_GROUPS).map(([g, label]) => el('optgroup', { label },
      Object.entries(BEHAVIORS).filter(([, d]) => d.group === g).map(([k, d]) => el('option', { value: k, selected: k === value }, d.label)))));
    sel.addEventListener('change', () => onchange(sel.value));
    return sel;
  };
  const stances = Object.keys(db.stances ?? {}).filter((id) => !db.stances[id].rules?.bad && !db.stances[id].rules?.mounted);
  // "Use a specific card": the cards this character can put in a deck (or every card, if that's not known).
  const avail = Object.keys(game.deckInfo?.(key)?.available ?? game.deckInfo?.()?.available ?? {});
  const cardChoices = (avail.length ? avail : Object.keys(db.actions ?? {})).filter((id) => db.actions?.[id])
    .map((id) => [id, `${db.actions[id].icon ?? '🃏'} ${db.actions[id].name ?? id}`]).sort((a, b) => a[1].localeCompare(b[1]));
  const paramInput = (b, i, p) => {
    const v = b[p.key] ?? p.default;
    if (p.type === 'number') {
      const inp = el('input', { type: 'number', min: 1, max: 100, value: v ?? '', class: 'beh-num', 'aria-label': p.label });
      inp.addEventListener('change', () => update(i, { [p.key]: inp.value === '' ? undefined : Number(inp.value) }));
      return el('label', { class: 'beh-param' }, `${p.label} `, inp);
    }
    if (p.type === 'bool') {
      const inp = el('input', { type: 'checkbox', checked: Boolean(v) });
      inp.addEventListener('change', () => update(i, { [p.key]: inp.checked }));
      return el('label', { class: 'beh-param' }, inp, ` ${p.label}`);
    }
    const options = p.type === 'select' && p.key === 'target' ? Object.entries(TARGET_RULES)
      : p.type === 'stance' ? stances.map((id) => [id, db.stances[id].name ?? id])
      : p.type === 'tag' ? Object.entries(ACTION_TAGS).map(([k]) => [k, k])
      : p.type === 'card' ? [['', '(pick a card)'], ...cardChoices]
      : (p.options ?? []).map((o) => [o, o]);
    const sel = el('select', { 'aria-label': p.label }, options.map(([k, label]) => el('option', { value: k, selected: k === v }, label)));
    sel.addEventListener('change', () => update(i, { [p.key]: sel.value }));
    return el('label', { class: 'beh-param' }, `${p.label} `, sel);
  };
  const adder = typeSelect('engage', () => {});
  return el('div', { class: 'sheet behaviors' },
    el('p', { class: 'field-help' }, 'Used when ▶ Auto-battle is pressed in a fight. Each turn the list is read from the top: the first behavior that comes up (its chance) and finds something to do picks the action. If none does, this character advances on an enemy, then plays an attack card, then attacks. "Stop" behaviors hand control back to you.'),
    !own && el('p', { class: 'muted small-text' }, 'These are the starting defaults. Change anything to make them this character\'s own.'),
    el('ol', { class: 'beh-list' }, list.map((b, i) => {
      const def = BEHAVIORS[b.type];
      const chance = el('input', { type: 'number', min: 1, max: 100, value: b.chance ?? 100, class: 'beh-num', 'aria-label': 'Chance %' });
      chance.addEventListener('change', () => update(i, { chance: chance.value === '' || Number(chance.value) >= 100 ? undefined : Number(chance.value) }));
      return el('li', { class: `beh-row beh-${def?.group ?? 'unknown'}` },
        el('div', { class: 'beh-main' },
          typeSelect(b.type, (t) => { const next = structuredClone(list); next[i] = { type: t, ...defaultsOf(t), ...(b.chance != null ? { chance: b.chance } : {}) }; save(next); }),
          el('label', { class: 'beh-param' }, 'Chance % ', chance),
          ...(def?.params ?? []).map((p) => paramInput(b, i, p)),
          el('span', { class: 'beh-tools' },
            el('button', { class: 'small', title: 'Move up', disabled: i === 0, onclick: () => move(i, -1) }, '▲'),
            el('button', { class: 'small', title: 'Move down', disabled: i === list.length - 1, onclick: () => move(i, 1) }, '▼'),
            el('button', { class: 'small', title: 'Remove', onclick: () => remove(i) }, '✕'))),
        el('div', { class: 'muted small-text' }, describeBehavior(b, db)));
    })),
    el('div', { class: 'beh-add' }, adder,
      el('button', { class: 'small primary', onclick: () => save([...list, { type: adder.value, ...defaultsOf(adder.value) }]) }, '+ Add behavior'),
      own && el('button', { class: 'small', onclick: () => save(null) }, 'Reset to defaults')),
  );
}

/** A character's portrait: PCs by their icon, pets by their pet entry. */
function memberPortrait(game, m) {
  return m.isPet ? icon(game.db, { kind: 'pets', id: m.template }) : iconForEntry('player', { name: m.name, icon: m.icon, image: portraitImage(game.db, m) }, 'player');
}

/**
 * A PC's or pet's full page (opened by clicking them in the sidebar, or from the Party and Pets panels).
 * view.pc is the roster key ("p", "pc:bram", "pet:pony#1"); a row of chips switches between party members.
 */
function characterView(gameIn, view, edit, setTab, close, switchTo) {
  const game = gameIn.as(view.pc ?? 'p');
  const p = game.pc;
  if (!p) return el('section', { class: 'panel-view' }, el('p', {}, 'They are no longer with the party.'), el('button', { onclick: close }, 'Close'));
  const tabs = PC_TABS.filter((t) => !(t.pcOnly && p.isPet) && (!t.when || t.when(p)));
  const tab = tabs.find((t) => t.id === view.tab) ?? tabs[0];
  const members = [...gameIn.partyPcs(), ...gameIn.partyCompanions(), ...gameIn.pets().filter((pet) => gameIn.partyPcs().some((pc) => gameIn.petIdsOf(pc).includes(pet.id)))];
  const locked = gameIn.companionLock(p);
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      memberPortrait(game, p),
      el('h2', {}, p.name, el('span', { class: 'muted' }, ` · level ${p.stats?.level ?? 0}${p.isPet ? ' · pet' : locked ? ' · companion' : ''}`), p.dead && el('span', { class: 'dead-badge' }, '💀 Dead')),
      el('button', { class: 'small', onclick: close }, '✕ Close'),
    ),
    members.length > 1 && el('nav', { class: 'member-chips', 'aria-label': 'Party members' }, members.map((m) => {
      const key = gameIn.pcKeyOf(m);
      return el('button', { class: `member-chip${m === p ? ' active' : ''}${m.dead ? ' dead' : ''}`, onclick: () => switchTo(key) },
        m.isPet ? '🐾 ' : m.npc ? '🤝 ' : '', m === gameIn.leader() ? `${m.name} (leader)` : m.name);
    })),
    el('nav', { class: 'kind-tabs pc-tabs', role: 'tablist' },
      tabs.map((t) => el('button', {
        class: t.id === tab.id ? 'tab active' : 'tab', role: 'tab', 'aria-selected': String(t.id === tab.id),
        onclick: () => { delete view.crafting; setTab(t.id); },
      }, t.label))),
    locked && companionBanner(gameIn, p),
    el('div', { class: 'scroll-area' }, locked ? readOnly(tab.render(game, edit, view)) : tab.render(game, edit, view)),
  );
}

// ---- Feats (feats.js): the character's starfield ----
const SVG_NS = 'http://www.w3.org/2000/svg';
/** An SVG element: sv('circle', { cx: 1 }, …children); "on…" props are listeners. */
function sv(tag, props = {}, ...children) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) n.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const REGION_COLOR = { might: '#e8604c', guard: '#5aa9ff', arcana: '#b77cff', road: '#6fcf97', craft: '#e0b44c', fortune: '#f5c542' };
let featSel = null;   // the star picked on the map
let featZoom = 1;     // 1 = whole sky, 2 = closer (scrolls)

function featsTab(g, edit) {
  const { db, state } = g;
  const pc = g.pc ?? state.player;
  const stars = db.feats ?? {};
  if (!stars.origin) return el('p', { class: 'muted' }, 'No starfield in this game yet.');
  const info = g.featInfo();
  const lit = new Set(['origin', ...litStars(db, pc)]);
  const sel = featSel && stars[featSel] ? stars[featSel] : null;
  const path = sel && !lit.has(sel.id) ? g.featPath(sel.id) : null;
  const onPath = new Set(path?.stars ?? []);
  const busy = Boolean(state.battle);
  const act = (fn) => { const err = fn(); if (err) alertLine(err); refreshView(); };
  const refreshView = () => g.refresh?.() ?? g.withSave(() => {});
  const color = (s) => REGION_COLOR[starRegions(s)[0]] ?? '#ccc';
  // Points: generic, then each region (left / earned).
  const regionChip = (r) => el('span', { class: 'feat-region-chip', style: `border-color: ${REGION_COLOR[r]}` },
    `${THEMES[r].icon} ${THEMES[r].label} `, el('b', {}, String(info.left.regions[r])), el('span', { class: 'muted' }, ` / ${info.earned.regions[r]}`));
  // The card tooltip on hover (like the game's other tooltips): what the feat does, its rank, and whether it can be lit.
  const tip = el('div', { class: 'item-pop feat-pop', role: 'tooltip' });
  const kindName = (s) => (s.kind === 'keystone' ? 'Keystone' : s.kind === 'notable' ? 'Notable feat' : s.kind === 'origin' ? 'The Origin' : 'Feat');
  const fillTip = (s) => {
    const isLit = lit.has(s.id);
    const [main, drawback] = String(s.description ?? '').split(/\s*Drawback:\s*/);
    const [text, ranksNote] = main.split(/\s*Ranks:\s*/);
    const err = isLit || s.kind === 'origin' ? null : lightError(db, pc, s.id);
    const p = !isLit && s.kind !== 'origin' ? g.featPath(s.id) : null;
    const rank = isLit ? starRank(db, pc, s.id) : 0;
    tip.style.borderColor = color(s);
    tip.replaceChildren(...[
      el('div', { class: 'tip-title', style: `color: ${color(s)}` }, `${s.icon ?? '⭐'} ${s.name}`),
      el('div', { class: 'tip-text muted' }, [kindName(s), s.kind !== 'origin' && starRegions(s).map((r) => THEMES[r]?.label).join(' / '), s.ring && `ring ${s.ring}`, s.kind !== 'origin' && `${s.cost} pt${s.cost === 1 ? '' : 's'}`].filter(Boolean).join(' · ')),
      el('div', { class: 'tip-text' }, text),
      drawback && el('div', { class: 'tip-text feat-drawback' }, `⚠️ Drawback: ${drawback}`),
      rankMax(s) > 1 && el('div', { class: 'tip-text muted' }, `⬆️ Levels up to rank ${rankMax(s)} (${rankCost(s)} pt${rankCost(s) === 1 ? '' : 's'} a rank): each rank gives the bonus again.${isLit ? ` Now rank ${rank}.` : ''}`),
      el('div', { class: `tip-text ${isLit ? 'log-reward' : err ? 'muted' : 'log-reward'}` },
        s.kind === 'origin' ? 'Always lit: every path starts here.'
          : isLit ? `✔ Lit${rank > 1 ? ` (rank ${rank})` : ''}`
          : !err ? '✨ Can be lit now. Tap to choose.'
          : p && p.stars.length > 1 ? `🧭 ${p.stars.length} stars away: ${p.cost} points to reach. Tap for the path.` : `🔒 ${err}`)].filter(Boolean)); // (replaceChildren would print a false)
  };
  const placeTip = (e) => {
    const pad = 14, r = tip.getBoundingClientRect();
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + r.width > window.innerWidth - 8) x = Math.max(8, e.clientX - pad - r.width);
    if (y + r.height > window.innerHeight - 8) y = Math.max(8, e.clientY - pad - r.height);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  };
  const showTip = (s, e) => { if (e.pointerType === 'touch') return; fillTip(s); tip.classList.add('open'); placeTip(e); };
  const moveTip = (e) => { if (tip.classList.contains('open')) placeTip(e); };
  const hideTip = () => tip.classList.remove('open');
  // The map.
  const R = 470;
  const linkEls = []; const done = new Set();
  for (const s of Object.values(stars)) for (const l of s.links ?? []) {
    const key = [s.id, l].sort().join('|'); if (done.has(key) || !stars[l]) continue; done.add(key);
    const t = stars[l]; const both = lit.has(s.id) && lit.has(l); const path2 = (onPath.has(s.id) || lit.has(s.id)) && (onPath.has(l) || lit.has(l)) && (onPath.has(s.id) || onPath.has(l));
    linkEls.push(sv('line', { x1: s.x, y1: s.y, x2: t.x, y2: t.y, class: both ? 'feat-link lit' : path2 ? 'feat-link path' : 'feat-link' }));
  }
  const starEl = (s) => {
    const isLit = lit.has(s.id); const can = !isLit && !lightError(db, pc, s.id); const c = color(s);
    const cls = `feat-star ${s.kind}${isLit ? ' lit' : can ? ' can' : ''}${onPath.has(s.id) ? ' path' : ''}${sel?.id === s.id ? ' sel' : ''}`;
    const pickNow = () => { featSel = s.id; hideTip(); refreshView(); };
    const pick = pickNow;
    const title = null; // the card tooltip (showTip) replaces the browser's own
    const hover = { onpointerenter: (e) => showTip(s, e), onpointermove: (e) => moveTip(e), onpointerleave: hideTip };
    if (s.kind === 'keystone') {
      const r = 13;
      return sv('g', { onclick: pick, class: 'feat-star-g', ...hover }, sv('path', { d: `M${s.x} ${s.y - r}L${s.x + r} ${s.y}L${s.x} ${s.y + r}L${s.x - r} ${s.y}Z`, class: cls, style: `--c: ${c}` }, title),
        sv('text', { x: s.x, y: s.y + 5, 'text-anchor': 'middle', class: 'feat-star-icon' }, s.icon ?? ''));
    }
    if (s.kind === 'notable') return sv('g', { onclick: pick, class: 'feat-star-g', ...hover }, sv('circle', { cx: s.x, cy: s.y, r: 9, class: cls, style: `--c: ${c}` }, title),
      sv('text', { x: s.x, y: s.y + 4, 'text-anchor': 'middle', class: 'feat-star-icon small' }, s.icon ?? ''));
    return sv('circle', { cx: s.x, cy: s.y, r: s.kind === 'origin' ? 12 : s.kind === 'notable' ? 8 : 5, class: cls, style: `--c: ${c}`, onclick: pick, ...hover }, title);
  };
  const regionLabels = Object.keys(THEMES).map((r, i) => {
    const a = (i * 60 - 90) * Math.PI / 180;
    return sv('text', { x: Math.cos(a) * (R - 12), y: Math.sin(a) * (R - 12) + 5, class: 'feat-region-label', 'text-anchor': 'middle', fill: REGION_COLOR[r] }, `${THEMES[r].label}`);
  });
  const map = sv('svg', { viewBox: `${-R} ${-R} ${2 * R} ${2 * R}`, class: 'feat-map', role: 'img', 'aria-label': 'The starfield', style: `width: ${featZoom * 100}%` },
    [1, 2, 3, 4, 5, 6, 7].map((k) => sv('circle', { cx: 0, cy: 0, r: k * 62, class: 'feat-ring' })),
    linkEls, regionLabels, Object.values(stars).map(starEl));
  // The picked star.
  let panel = el('p', { class: 'muted small-text' }, 'Hover a star for its card; tap one to choose it. Stars that can be lit now glow, and a far star shows the cheapest path to it.');
  if (sel) {
    const isLit = lit.has(sel.id);
    const err = isLit ? null : lightError(db, pc, sel.id);
    const dimErr = isLit && sel.id !== 'origin' ? dimError(db, state, pc, sel.id) : null;
    panel = el('div', { class: 'feat-panel', style: `border-color: ${color(sel)}` },
      el('div', { class: 'talent-head' }, el('span', { class: 'talent-icon', 'aria-hidden': 'true' }, sel.icon ?? '⭐'), el('b', {}, sel.name),
        sel.kind !== 'origin' && el('span', { class: 'muted small-text' }, ` ${sel.kind === 'keystone' ? 'Keystone' : sel.kind === 'notable' ? 'Notable feat' : 'Feat'} · ${starRegions(sel).map((r) => THEMES[r]?.label).join(' / ')} · ring ${sel.ring}`),
        sel.kind !== 'origin' && el('span', { class: 'talent-cost' }, `${sel.cost} pt${sel.cost === 1 ? '' : 's'}`)),
      el('div', {}, sel.description ?? ''),
      !isLit && rankMax(sel) > 1 && el('div', { class: 'muted small-text' }, `Levels up: up to rank ${rankMax(sel)}, ${rankCost(sel)} point${rankCost(sel) === 1 ? '' : 's'} a rank once lit.`),
      isLit ? el('div', { class: 'talent-controls' }, el('span', { class: 'log-reward' }, rankMax(sel) > 1 ? `✔ Lit · rank ${starRank(db, pc, sel.id)} of ${rankMax(sel)} ` : '✔ Lit '),
        rankMax(sel) > 1 && starRank(db, pc, sel.id) < rankMax(sel) && el('button', { class: 'small primary', disabled: busy || Boolean(rankError(db, pc, sel.id)) || null, title: rankError(db, pc, sel.id) ?? '', onclick: () => act(() => g.rankUpStar(sel.id)) }, `Raise to rank ${starRank(db, pc, sel.id) + 1} (${rankCost(sel)} pt${rankCost(sel) === 1 ? '' : 's'})`), ' ',
        sel.id !== 'origin' && el('button', { class: 'small', disabled: busy || Boolean(dimErr) || null, title: dimErr ?? '', onclick: () => act(() => g.dimStar(sel.id)) }, `${starRank(db, pc, sel.id) > 1 ? 'Lower a rank' : 'Dim'} (${dimCost(db, sel.id)} gold)`),
        dimErr && sel.id !== 'origin' && el('span', { class: 'muted small-text' }, ` ${dimErr}`))
        : el('div', { class: 'talent-controls' },
          el('button', { class: 'small primary', disabled: busy || Boolean(err) || null, onclick: () => act(() => g.lightStar(sel.id)) }, `Light it (${sel.cost} pt${sel.cost === 1 ? '' : 's'})`),
          err && el('span', { class: 'muted small-text' }, ` ${err}`),
          path && path.stars.length > 1 && el('div', { class: 'small-text' }, `Path: ${path.stars.length} stars, ${path.cost} points in all (${path.stars.map((id) => stars[id].name).join(' → ')}).`)),
      edit && editButton(() => edit('feats', sel.id)));
  }
  const litList = litStars(db, pc).map((id) => stars[id]);
  return el('div', { class: 'sheet feats' },
    el('p', { class: 'muted small-text' }, `Feats are this character's own. Each level gives a feat point for any star; classes give a point for their region every 3 class levels (a class with two regions alternates), and rare Star-Charts give one more. A star can be lit when it touches a lit star, and many feats level up: spend more points on a lit one to gain its bonus again. Keystones, at ring 4, between the regions and at the edge, change how a character fights${busy ? ' (not during a battle)' : ''}.`),
    el('div', { class: 'feat-points' },
      el('span', { class: 'feat-region-chip' }, '✨ Any star ', el('b', {}, String(info.left.generic)), el('span', { class: 'muted' }, ` / ${info.earned.generic}`)),
      Object.keys(THEMES).map(regionChip)),
    el('div', { class: 'feat-tools' },
      el('button', { class: featZoom === 1 ? 'small active' : 'small', onclick: () => { featZoom = 1; refreshView(); } }, 'Whole sky'),
      el('button', { class: featZoom === 2 ? 'small active' : 'small', onclick: () => { featZoom = 2; refreshView(); } }, 'Closer')),
    el('div', { class: 'feat-map-wrap', onscroll: hideTip }, map), tip,
    panel,
    el('h3', {}, `Lit stars (${litList.length})`),
    litList.length ? el('ul', { class: 'small-text feat-lit-list' }, litList.map((s) => el('li', {}, el('button', { class: 'link', onclick: () => { featSel = s.id; refreshView(); } }, `${s.icon ?? ''} ${s.name}${rankMax(s) > 1 ? ` ${starRank(db, pc, s.id)}/${rankMax(s)}` : ''}`), ` — ${s.description}`)))
      : el('p', { class: 'muted small-text' }, 'None yet: start next to the Origin, in the middle.'),
    litList.length > 0 && el('button', { class: 'small', disabled: busy || null, onclick: () => { if (confirm(`Dim every star${info.resetCost ? ` for ${info.resetCost} gold` : ' (free, this once)'}?`)) act(() => g.resetFeats()); } },
      `Reset all${info.resetCost ? ` (${info.resetCost} gold)` : ' (free once)'}`));
}

/** What a companion is and how it grows, above each of its tabs. */
function companionBanner(g, p) {
  const prim = g.primaryAttributes(p).map((a) => ATTRIBUTES[a]?.label ?? a.charAt(0).toUpperCase() + a.slice(1)).join(', ');
  const away = p.waitAt && !g.state.party.members.includes(p.id);
  return el('div', { class: 'field-help companion-banner' },
    el('b', {}, `🤝 ${p.name} is a companion. `),
    `The game runs them: their gear, cards, tactics and training can be looked at but not changed. Primary attributes: ${prim}. `,
    'They train at class trainers the party visits, find gear as they level up (and sometimes after a won battle), and count as half a member for Leadership and threat.',
    away && el('div', {}, `⏳ Waiting at ${g.db.locations?.[p.waitAt]?.name ?? p.waitAt} to rejoin the party.`));
}

/** Disable every control inside a companion's tab (visible but not changeable). */
function readOnly(content) {
  const box = el('div', { class: 'companion-locked' }, content);
  for (const c of box.querySelectorAll('button, select, input, textarea')) { if (c.classList.contains('keep-enabled')) continue; c.disabled = true; c.title = 'Companions choose for themselves'; }
  return box;
}

// ---- Character panel ----

const SHORT = Object.fromEntries(Object.entries(ATTRIBUTES).map(([k, v]) => [k, v.short]));

/**
 * Run an action from a screen other than the story (inventory, crafting, the item popup…). Its results show as popups
 * (toasts.js) and the screen stays put, unless the action moved the game on: a battle started, the party went
 * somewhere, or an encounter began. Then it's back to the story to see what happens.
 */
function stayOrStory(g, fn) {
  const s = g.state;
  const before = { battle: Boolean(s.battle), location: s.location, scene: s.scene?.encounter ?? s.scene?.npc ?? null };
  const err = fn();
  if (err) { alertLine(err); return; }
  const now = g.state;
  if ((now.battle && !before.battle) || now.location !== before.location || (now.scene?.encounter && now.scene.encounter !== before.scene)) showStory();
}

/** Brief notice at the top of the screen (for errors): a popup (toasts.js). */
function alertLine(message) {
  toast(message, 'error'); // a popup at the top of the screen (toasts.js)
}

/** "Special abilities" list for a creature's procs. */
function procList(procs, db) {
  if (!procs?.length) return null;
  return [el('h3', {}, 'Special abilities'), el('ul', { class: 'proc-list' }, procs.map((p) => el('li', {}, describeProc(p, db))))];
}

/** What one set tier gives, in a line: "+4 Max HP, +2 CON; 10% on hit: …; 🃏 Shield Bash". */
function setTierText(db, tier) {
  const parts = describeBonusParts(tier.bonuses ?? {}, 1, SHORT);
  for (const [sk, n] of Object.entries(tier.skillBonuses ?? {})) parts.push(`+${n} ${label(db.skills?.[sk], sk)}`);
  for (const [sk, n] of Object.entries(tier.trainedSkillBonuses ?? {})) parts.push(`+${n} ${label(db.skills?.[sk], sk)} (if trained)`);
  for (const [sk, n] of Object.entries(tier.freeSkillUses ?? {})) parts.push(`🎁 ${n} free ${label(db.skills?.[sk], sk)} use${n === 1 ? '' : 's'} a day`);
  for (const p of tier.procs ?? []) parts.push(describeProc(p, db));
  for (const [id, n] of Object.entries(countList(tier.actions))) parts.push(`🃏 ${n > 1 ? `${n}× ` : ''}${label(db.actions?.[id], id)}`);
  return parts.join(', ') || tier.text || '';
}

/**
 * A gear set's box: its name, how many pieces (worn / wearable), each tier (reached ones lit), and optionally its pieces.
 * count: how many the wearer has on (null: not worn by anyone in view).
 */
function setBox(db, set, { count = null, pieces = false } = {}) {
  const total = setPieceSlots(db, set.id);
  return el('div', { class: 'set-box' },
    el('div', { class: 'set-name' }, `${set.icon ?? '🛡️'} ${set.name ?? set.id}`, el('span', { class: 'muted small-text' }, count != null ? ` · ${count}/${total} worn` : ` · set of ${total}`)),
    set.description && el('div', { class: 'small-text muted' }, set.description),
    el('ul', { class: 'set-tiers' }, setTiers(set).map((t) => el('li', { class: count != null && count >= t.pieces ? 'set-tier on' : 'set-tier' },
      el('b', {}, `(${t.pieces}) `), setTierText(db, t)))),
    pieces && el('div', { class: 'set-pieces small-text' }, 'Pieces: ', setPieces(db, set.id).map((p) => itemChip(db, p.id, { wrap: true }))));
}

/**
 * Details for a gear item: "Main Hand · Slash 2–4, +2 STR, 15% on hit: …", buffs it grants,
 * and the special action cards it adds to the wearer's deck.
 */
function gearDetails(db, item, piece = null) {
  const summary = [slotTypeName(item.slot), item.twoHanded && 'Two-handed', bonusSummary(item, SHORT, db)].filter(Boolean).join(' · ');
  const sockets = item.sockets ?? [];
  const buffs = (item.buffs ?? []).map((b) => db.buffs?.[typeof b === 'string' ? b : b?.id]?.name ?? b).filter(Boolean);
  const cards = Object.entries(countList(item.actions));
  const mods = (item.modifiers ?? []).map((id) => db.gearModifiers?.[id]).filter(Boolean);
  const lv = gearStats(db, item);
  return el('div', { class: 'gear-details' },
    lv && el('div', { class: 'gear-level', title: 'Level comes from its stats (higher rarity = more per level). Encumbrance counts against ½ × (STR + CON) + level, arcana against ½ × (CHA + WIS) + level.' },
      `Lv ${lv.level} · ${MATERIALS[lv.material]?.label ?? 'None'} · ⚖️ ${lv.encumbrance} encumbrance${lv.arcana ? ` · 🔮 ${lv.arcana} arcana` : ''}`),
    mods.length > 0 && el('div', { class: 'gear-mods' }, mods.map((m) => el('div', {},
      el('span', { class: 'gear-mod-name' }, `${m.icon ?? '🔮'} ${m.name ?? m.id}`), m.description ? ` · ${m.description}` : ''))),
    summary && el('div', { class: 'gear-summary' }, summary),
    buffs.length > 0 && el('div', { class: 'gear-summary' }, `Grants: ${buffs.join(', ')} (while equipped)`),
    item.use && el('div', { class: 'use-line' }, `${describeUse(item, db)}${item.type === 'gear' ? ' · only while equipped' : ''}`),
    cards.length > 0 && el('div', { class: 'gear-cards' }, '🃏 Adds to the deck: ', ...cardChips(db, item.actions)),
    itemSetOf(db, item) && el('div', { class: 'gear-set-line small-text' }, `${itemSetOf(db, item).icon ?? '🛡️'} Part of a set: ${itemSetOf(db, item).name ?? item.set} (${setTiers(itemSetOf(db, item)).map((t) => t.pieces).join(' / ')} pieces)`),
    piece?.sockets?.length > 0
      // A piece of gear (the Equipment tab): one line per socket, with its gem and what the gem gives, or (empty).
      ? el('div', { class: 'gear-sockets small-text' }, piece.sockets.map((s) => {
        const g = s.gem && db.items?.[s.gem];
        return el('div', { class: 'gear-socket-line' }, `${GEM_COLORS[s.color]?.icon ?? '◯'} ${GEM_COLORS[s.color]?.label ?? s.color} socket: `,
          g ? [el('b', {}, g.name ?? s.gem), el('span', { class: 'muted' }, ` · ${describeGem(db, g.gem, gemBonusParts)}`)] : el('span', { class: 'muted' }, '(empty)'));
      }))
      : sockets.length > 0 && el('div', { class: 'gear-summary small-text' }, `Sockets: ${sockets.map((c) => GEM_COLORS[c]?.icon ?? c).join(' ')}`));
}

/**
 * Equipment slots: one compact row each (slot, the item with its details in a tooltip, and Use / Swap / Unequip), so it
 * fits a phone. Swap opens the compare screen for that slot (swapScreen).
 */
// Saved gear loadouts and decks (engine/loadouts.js): a row to pick one and put it on, save the current set, or delete.
const loadoutPick = {}; // `${kind}:${pcKey}` -> the chosen name
const loadoutName = {}; // `${kind}:${pcKey}` -> the name being typed
function loadoutBar(game, kind) {
  const p = game.pc;
  const gear = kind === 'gear';
  const list = (gear ? p.gearLoadouts : p.deckLoadouts) ?? [];
  const key = `${kind}:${game.pcKey ?? 'p'}`;
  const inBattle = Boolean(game.state.battle);
  if (!list.some((x) => x.name === loadoutPick[key])) loadoutPick[key] = list[0]?.name;
  const run = (err) => { if (err) alertLine(err); };
  return el('div', { class: 'loadout-bar small-text', 'data-kind': kind },
    el('span', { class: 'loadout-label' }, gear ? '🎒 Loadouts:' : '🃏 Saved decks:'),
    list.length ? [
      el('select', { onchange: (e) => { loadoutPick[key] = e.target.value; game.refresh(); } }, list.map((x) => el('option', { value: x.name, selected: x.name === loadoutPick[key] || null }, x.name))),
      ' ',
      el('button', { class: 'small primary', disabled: inBattle || null, onclick: () => run(gear ? game.equipLoadout(loadoutPick[key]) : game.loadDeck(loadoutPick[key])) }, gear ? 'Equip' : 'Load'),
      ' ',
      el('button', { class: 'small', title: gear ? 'Save the gear worn now into this loadout (only the slots ticked "Include slot in loadout")' : 'Save the deck as it is now into this one',
        disabled: inBattle || null, onclick: () => { const err = game.resaveLoadout(kind, loadoutPick[key], gear ? [...loadoutBoxes(game).off] : null); if (err) alertLine(err); else { delete loadoutOff[key]; alertLine(`Saved "${loadoutPick[key]}".`); game.refresh(); } } }, '💾 Re-save'),
      ' ',
      el('button', { class: 'small', title: 'Delete this one', onclick: () => run(game.removeLoadout(kind, loadoutPick[key])) }, '🗑'),
    ] : el('span', { class: 'muted' }, 'none saved yet. '),
    el('span', { class: 'loadout-save' },
      el('input', { placeholder: gear ? 'Name this gear set' : 'Name this deck', maxlength: '30', value: loadoutName[key] ?? '', oninput: (e) => { loadoutName[key] = e.target.value; } }),
      ' ',
      el('button', { class: 'small', onclick: () => {
        const n = loadoutName[key]; const off = gear ? [...loadoutBoxes(game).off] : [];
        const err = game.saveLoadout(kind, n, off);
        if (err) alertLine(err); else { loadoutPick[key] = String(n).trim(); loadoutName[key] = ''; delete loadoutOff[key]; game.refresh(); } // the boxes follow the new loadout
      } },
        list.some((x) => x.name.toLowerCase() === String(loadoutName[key] ?? '').trim().toLowerCase()) ? 'Replace' : 'Save current')),
  );
}

/**
 * The Equipment tab's "Include slot in loadout" boxes: the slots left out (unticked) for this character, matching the
 * chosen loadout (its "keep" list) whenever the choice changes. All ticked to begin with. Used when saving or re-saving.
 */
const loadoutOff = {}; // `gear:${pcKey}` -> { name (the loadout they match), off: Set(slotIds) }
function loadoutBoxes(game) {
  const key = `gear:${game.pcKey ?? 'p'}`;
  const name = loadoutPick[key] ?? null;
  const lo = (game.pc.gearLoadouts ?? []).find((x) => x.name === name);
  if (!loadoutOff[key] || loadoutOff[key].name !== name) loadoutOff[key] = { name, off: new Set(lo?.keep ?? []) };
  return loadoutOff[key];
}

function equipmentSection(game) {
  const { db, state } = game;
  const p = game.pc;
  const equipment = p.equipment ?? {};
  const inBattle = Boolean(state.battle);
  const owned = Object.keys(state.inventory).filter((id) => itemType(db.items[id]) === 'gear');
  if (!slotLayout(db, p).length) return [el('h3', {}, 'Equipment'), el('p', { class: 'muted' }, `${p.name} can't wear any gear.`)];
  const pcKey = game.pcKey ?? 'p';
  const showBoxes = Boolean(state.unlocks?.gearLoadouts && !p.isPet && !p.npc && game.equipLoadout); // gear loadouts
  if (swapping && swapping.pc === pcKey && slotLayout(db, p).some((s) => s.id === swapping.slot) && !inBattle) return [el('h3', {}, 'Equipment'), swapScreen(game, swapping.slot)];
  return [
    el('h3', {}, 'Equipment'),
    inBattle && el('p', { class: 'field-help' }, "Gear can't be changed during a battle."),
    showBoxes && loadoutBar(game, 'gear'),
    p.isPet && el('p', { class: 'field-help' }, `Slots come from its body type (${db.bodyTypes?.[db.pets?.[p.template]?.bodyType]?.name ?? 'none'}).`),
    el('div', { class: 'equip-list' },
      slotLayout(db, p).map((slot) => {
        const itemId = equipment[slot.id];
        const item = db.items[itemId];
        const options = [...owned.filter((id) => fits(db.items[id], slot)), ...(game.pc.npc ? [] : game.wornElsewhere(slot.id).map((w) => w.id))];
        const broken = Boolean(state.gear?.[itemId]?.broken);
        const notes = item && [
          item.use && item.charges !== 'unlimited' && `${game.equippedCharges(slot.id)}/${item.charges ?? 1} charges`,
          (() => { const k = item.use?.effects?.find((e) => e?.type === 'recall' && e.to === 'bound')?.key; const at = k && db.locations?.[state.boundPlaces?.[k]]; return at && `bound to ${at.name}`; })(),
          state.gear?.[itemId]?.boundTo && `${p.name}'s own`,
        ].filter(Boolean).join(' · ');
        const boxes = showBoxes ? loadoutBoxes(game) : null;
        return el('div', { class: ['equip-row', itemId ? 'equipped' : 'empty'].filter(Boolean).join(' ') },
          el('div', { class: 'equip-slot' }, slot.name,
            boxes && el('label', { class: 'loadout-include', title: 'Include slot in loadout: saving or re-saving a loadout leaves unticked slots out, and putting it on leaves them as they are' },
              el('input', { type: 'checkbox', checked: !boxes.off.has(slot.id) || null, onchange: (e) => { if (e.target.checked) boxes.off.delete(slot.id); else boxes.off.add(slot.id); } }),
              ' in loadout')),
          el('div', { class: 'equip-what' },
            itemId
              ? gearCard(db, state, itemId, notes)
              : heldTwoHanded(db, p, slot)
                ? el('span', { class: 'muted small-text' }, `✋ ${db.items[heldTwoHanded(db, p, slot)]?.name ?? 'Two-handed weapon'}`)
                : el('div', { class: 'gear-card empty nothing' }, el('span', { class: 'muted' }, 'Empty'))),
          el('div', { class: 'equip-actions' },
            item?.use && !inBattle && usableIn(item, false) && game.equippedCharges(slot.id) > 0
              && el('button', { class: 'small primary', onclick: () => stayOrStory(game, () => game.useEquipped(slot.id)) }, 'Use'),
            !inBattle && options.length > 0 && el('button', { class: 'small', title: `Compare ${options.length} option${options.length === 1 ? '' : 's'}`, onclick: () => { swapping = { pc: pcKey, slot: slot.id }; rerender(); } }, itemId ? 'Swap' : 'Equip'),
            itemId && (state.gear?.[itemId]?.sockets ?? []).length > 0 && el('button', { class: 'small', title: 'Insert, swap or remove gems', onclick: () => openItemPopup(itemId) }, '💎 Gems'),
            itemId && state.gear?.[itemId]?.broken && repairButton(game, itemId),
            itemId && !inBattle && el('button', { class: 'small', onclick: () => { const err = game.unequipSlot(slot.id); if (err) alertLine(err); } }, 'Unequip')));
      })),
    wornSets(db, p).length > 0 && el('div', { class: 'worn-sets' }, el('h4', {}, 'Gear sets'), wornSets(db, p).map((w) => setBox(db, w.set, { count: w.count, pieces: true }))),
  ];
}

/**
 * The Swap screen for one slot: what's in it now, then each piece in the pack that fits, with the stats that would
 * change if it were equipped (better in green, worse in red) and an Equip button.
 */
function swapScreen(game, slotId) {
  const { db, state } = game;
  const p = game.pc;
  const slot = slotLayout(db, p).find((s) => s.id === slotId);
  const current = p.equipment?.[slotId];
  const options = Object.keys(state.inventory).filter((id) => itemType(db.items[id]) === 'gear' && fits(db.items[id], slot));
  const worn = game.wornElsewhere(slotId); // on other PCs and pets, in the party or not
  const back = () => { swapping = null; rerender(); };
  const piece = (id) => itemChip(db, id, { piece: state.gear?.[id], wrap: true });
  const slotName = (w, sid) => slotLayout(db, w).find((x) => x.id === sid)?.name ?? sid;
  return el('div', { class: 'swap-screen' },
    el('div', { class: 'swap-head' },
      el('button', { class: 'small', onclick: back }, '← Back'),
      el('b', {}, `${slot?.name ?? slotId}`),
      el('span', { class: 'muted small-text' }, current ? ' · equipped now:' : ' · empty')),
    current && gearCard(db, state, current),
    !options.length && !worn.length && el('p', { class: 'muted' }, 'Nothing in the pack fits this slot, and nobody else wears anything that does.'),
    options.length > 0 && worn.length > 0 && el('h4', { class: 'swap-section' }, '🎒 In the pack'),
    el('div', { class: 'swap-list' }, options.map((id) => {
      const pv = game.equipPreview(id, slotId);
      const changes = pv.before ? statChanges(db, pv.before, pv.after, id, [current, ...(pv.freed ?? []).map((s) => p.equipment?.[s])].filter(Boolean)) : [];
      const freed = (pv.freed ?? []).map((s) => db.items[p.equipment?.[s]]?.name).filter(Boolean);
      return el('div', { class: 'swap-option' },
        el('div', { class: 'swap-option-head' }, piece(id), state.inventory[id] > 1 && el('span', { class: 'muted small-text' }, ` ×${state.inventory[id]}`),
          el('button', { class: 'small primary', disabled: Boolean(pv.error), title: pv.error ?? '',
            onclick: () => { const err = game.equipItem(id, slotId); if (err) alertLine(err); else { swapping = null; rerender(); } } }, 'Equip')),
        pv.error && el('div', { class: 'warn-line small-text' }, pv.error),
        freed.length > 0 && el('div', { class: 'muted small-text' }, `Two hands: the ${freed.join(' and ')} goes back to the pack.`),
        changes.length
          ? el('ul', { class: 'stat-changes' }, changes.map((c) => el('li', { class: c.tone ?? '' }, el('span', { class: 'sc-label' }, c.label), ' ', el('span', { class: 'sc-from' }, c.from), ' → ', el('b', {}, c.to))))
          : !pv.error && el('div', { class: 'muted small-text' }, 'No change to stats.'));
    })),
    worn.length > 0 && el('h4', { class: 'swap-section' }, '🔁 Worn by others'),
    worn.length > 0 && el('div', { class: 'swap-list' }, worn.map((w) => {
      const pv = game.equipPreview(w.id, slotId);
      const changes = pv.before ? statChanges(db, pv.before, pv.after, w.id, [current, ...(pv.freed ?? []).map((s) => p.equipment?.[s])].filter(Boolean)) : [];
      const giveBack = current && slotLayout(db, w.wearer).find((x) => x.id === w.slot && fits(db.items[current], x));
      const away = !game.partyMembers().includes(w.wearer);
      return el('div', { class: 'swap-option' },
        el('div', { class: 'swap-option-head' }, piece(w.id),
          el('span', { class: 'muted small-text' }, ` · ${w.wearer.isPet ? '🐾 ' : ''}${w.wearer.name}'s ${slotName(w.wearer, w.slot)}${away ? ' (not in the party)' : ''}`),
          el('button', { class: 'small primary', disabled: Boolean(pv.error), title: pv.error ?? (giveBack ? `${w.wearer.name} gets the ${db.items[current]?.name ?? 'old piece'} in exchange` : `Take it from ${w.wearer.name}`),
            onclick: () => { const err = game.equipFrom(w.id, slotId, w.key); if (err) alertLine(err); else { swapping = null; rerender(); } } }, giveBack ? 'Swap' : 'Take')),
        pv.error && el('div', { class: 'warn-line small-text' }, pv.error),
        current && el('div', { class: 'muted small-text' }, giveBack ? `${w.wearer.name} gets the ${db.items[current]?.name ?? 'old piece'} in exchange.` : `The ${db.items[current]?.name ?? 'old piece'} goes to the pack.`),
        changes.length
          ? el('ul', { class: 'stat-changes' }, changes.map((c) => el('li', { class: c.tone ?? '' }, el('span', { class: 'sc-label' }, c.label), ' ', el('span', { class: 'sc-from' }, c.from), ' → ', el('b', {}, c.to))))
          : !pv.error && el('div', { class: 'muted small-text' }, 'No change to stats.'));
    })));
}

/**
 * The stats that differ between two stat blocks (playerSheet before and after a gear change): attributes, HP, MP, the
 * basic attack, combat numbers, damage-type stats, deck cards and gear load. Secondary (derived) stats show only when
 * the gear changes them directly, not when they move only because an attribute did. [{ label, from, to, tone }]
 */
function statChanges(db, before, after, addedId = null, removed = []) {
  const a = derive(before), b = derive(after);
  const out = [];
  const pct = (x) => `${Math.round(Number(x ?? 0) * 1000) / 10}%`;
  const num = (x) => String(Math.round(Number(x ?? 0) * 100) / 100);
  // Secondary (derived) stats only show when the gear changes them directly: the raw value from gear, sets and gear buffs
  // (the sheet's hpBonus, mp, mods and damage types) must differ, not just the attributes they're worked out from.
  const same = (x, y) => Math.abs(Number(x ?? 0) - Number(y ?? 0)) < 1e-9;
  const raw = (sh, k) => (k === 'hp' ? sh.hpBonus : k === 'mp' ? sh.mp : sh.mods?.[k]);
  const direct = (k) => !same(raw(before, k), raw(after, k));
  const add = (label, x, y, fmt = num, higherIsBetter = true, key = null) => {
    if (same(x, y)) return;
    if (key && !direct(key)) return;
    out.push({ label, from: fmt(x), to: fmt(y), tone: (Number(y ?? 0) > Number(x ?? 0)) === higherIsBetter ? 'better' : 'worse' });
  };
  for (const [k, v] of Object.entries(ATTRIBUTES)) add(v.short, a.attributes?.[k], b.attributes?.[k]);
  add('Max HP', a.maxHp, b.maxHp, num, true, 'hp'); add('Max MP', a.maxMp, b.maxMp, num, true, 'mp');
  const atk = (sh) => sh.attack ? `${sh.attack.name ?? 'Attack'} ${sh.attack.damage?.[0] ?? 1}–${sh.attack.damage?.[1] ?? 1} ${sh.attack.damageType ?? ''}`.trim() : 'Unarmed';
  const avg = (sh) => sh.attack?.damage ? (Number(sh.attack.damage[0]) + Number(sh.attack.damage[1])) / 2 : 0;
  if (atk(before) !== atk(after)) out.push({ label: 'Attack', from: atk(before), to: atk(after), tone: avg(after) > avg(before) ? 'better' : avg(after) < avg(before) ? 'worse' : '' });
  add('Damage', a.damageBonus, b.damageBonus, num, true, 'damage');
  add('Accuracy', a.accuracy, b.accuracy, pct, true, 'accuracy'); add('Dodge', a.evasion, b.evasion, pct, true, 'dodge');
  add('Crit chance', a.critChance, b.critChance, pct, true, 'critChance'); add('Crit damage', a.critDamage, b.critDamage, (x) => `×${num(x)}`, true, 'critDamage');
  add('Crit resistance', a.critResist, b.critResist, pct, true, 'critResist'); add('Crit avoidance', a.critAvoidance, b.critAvoidance, pct, true, 'critAvoidance');
  add('Healing', a.healing, b.healing, pct, true, 'healing'); add('Healing received', a.healingAbsorption, b.healingAbsorption, pct, true, 'healingAbsorption');
  add('Starting AP', a.initiative, b.initiative, num, true, 'initiative'); add('AP per round', a.apPerRound, b.apPerRound, num, true, 'apPerRound');
  add('Weapon damage', a.damageMultiplier, b.damageMultiplier, (x) => `×${num(x)}`, true, 'physicalPower'); add('Spell power', a.spellMultiplier, b.spellMultiplier, (x) => `×${num(x)}`, true, 'spellPower');
  add('Resist physical debuffs', a.physicalResist, b.physicalResist, pct, true, 'physicalResist'); add('Resist magical debuffs', a.magicResist, b.magicResist, pct, true, 'magicResist');
  add('HP regen', a.hpRegen, b.hpRegen, num, true, 'hpRegen'); add('MP regen', a.mpRegen, b.mpRegen, num, true, 'mpRegen');
  add('Luck', a.luck, b.luck, pct, true, 'luck'); add('Hand size', a.handSize, b.handSize, num, true, 'handSize'); add('XP gain', a.xpGain, b.xpGain, pct, true, 'xpGain');
  add('Threat', a.threat, b.threat, num, false, 'threat'); add('Explore', a.exploreBonus, b.exploreBonus, pct, true, 'exploreBonus');
  add('Flee chance', a.fleeChance, b.fleeChance, pct, true, 'fleeChance');
  // Damage types: compared on the gear's own numbers (before Wisdom's magical resistance is added).
  const ra = before.damageTypes ?? {}, rb = after.damageTypes ?? {};
  const types = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  for (const t of types) {
    const x = ra[t] ?? {}, y = rb[t] ?? {};
    const name = t.charAt(0).toUpperCase() + t.slice(1);
    add(`${name} resistance`, x.resistance, y.resistance, pct);
    add(`${name} damage`, x.bonus, y.bonus);
    // Flat reduction per hit, shown as the change to damage taken ("0 → −2"): lower is better.
    add(`${name} damage taken`, -(x.reduction ?? 0), -(y.reduction ?? 0), (v) => (Number(v) === 0 ? '0' : `${v < 0 ? '−' : '+'}${num(Math.abs(v))}`), false);
    add(`${name} multiplier`, x.multiplier, y.multiplier, pct);
  }
  // Cards the gear adds to the deck: what the new piece brings against what leaves (the old piece, a freed off-hand).
  const ca = {}, cb = {};
  for (const id of removed) for (const [c, n] of Object.entries(countList(db.items[id]?.actions))) ca[c] = (ca[c] ?? 0) + n;
  for (const [c, n] of Object.entries(countList(db.items[addedId]?.actions))) cb[c] = (cb[c] ?? 0) + n;
  for (const id of new Set([...Object.keys(ca), ...Object.keys(cb)])) {
    if ((ca[id] ?? 0) === (cb[id] ?? 0)) continue;
    out.push({ label: `🃏 ${db.actions?.[id]?.name ?? id} card`, from: `×${ca[id] ?? 0}`, to: `×${cb[id] ?? 0}`, tone: (cb[id] ?? 0) > (ca[id] ?? 0) ? 'better' : 'worse' });
  }
  // Gear load (gearLevel.js): heavier is worse.
  const load = (ids, k) => ids.reduce((n, id) => n + Number(gearStats(db, db.items[id])?.[k] ?? 0), 0);
  add('⚖️ Encumbrance (this slot)', load(removed, 'encumbrance'), load([addedId], 'encumbrance'), num, false);
  add('🔮 Arcana (this slot)', load(removed, 'arcana'), load([addedId], 'arcana'), num, false);
  return out;
}

/** Encumbrance and arcana: what the character's gear weighs against their limits (gearLevel.js). */
function loadSection(db, p, sheet) {
  const info = carryInfo(db, p, sheet);
  const A = derive(sheet).attributes;
  const worn = [...new Set(Object.values(p.equipment ?? {}))].map((id) => [db.items[id], gearStats(db, db.items[id])]).filter(([, s]) => s);
  const row = (label, k, lim, skillName, skillId) => {
    const { used, limit } = info[k];
    const over = used > limit;
    const lines = worn.filter(([, s]) => s[k] > 0).map(([it, s]) => [it.name ?? it.id, String(s[k])]);
    const skill = skillLevel(db, p, skillId).total;
    const tip = statTip(`${label}: ${used} / ${limit}`, [
      el('b', {}, 'From gear'), ...(lines.length ? lines : ['Nothing yet']),
      el('b', {}, 'Limit'), ...lim.map(([attr, short]) => [short, String(A[attr] ?? 0)]),
      [`½ × (${lim.map(([, short]) => short).join(' + ')})`, String(Math.floor(LIMIT_SHARE * lim.reduce((t, [attr]) => t + Number(A[attr] ?? 0), 0)))],
      ['Level', `+${LIMIT_PER_LEVEL * Math.max(0, Math.floor(Number(p.stats?.level ?? 0)))}`], skill ? [skillName, `+${skill}`] : null,
      `Gear that would go over the limit can't be equipped.`,
    ], `${used} / ${limit}`);
    return el('tr', tipRowAttrs(tip, over ? 'over-limit' : null, `${label}: what adds to it`),
      el('th', {}, label, tip),
      el('td', { class: 'num' }, `${used} / ${limit}`),
      el('td', {}, el('div', { class: 'load-bar' }, el('i', { style: `width: ${limit ? Math.min(100, Math.round(used / limit * 100)) : 100}%` }))));
  };
  return [
    el('h3', {}, 'Gear load'),
    el('table', { class: 'stat-table load-table' },
      row('⚖️ Encumbrance', 'encumbrance', [['strength', 'STR'], ['constitution', 'CON']], 'Weightlifting', ENCUMBRANCE_SKILL),
      row('🔮 Arcana', 'arcana', [['charisma', 'CHA'], ['wisdom', 'WIS']], 'Arcane Mastery', ARCANA_SKILL)),
  ];
}

function characterSheet(game) {
  const { db, state } = game;
  const p = game.pc;
  const sheet = game.playerSheet(); // stats with gear applied
  const d = derive(sheet);
  const rosterRow = game.roster().find((r) => r.key === game.pcKey);
  return statSheet({
    portrait: memberPortrait(game, p),
    name: p.name, derived: d, hp: p.dead ? 0 : p.hp, mp: p.mp, attack: sheet.attack,
    breakdown: statBreakdown(db, game.live ? game.live() : p), // battle buffs included, like the numbers
    status: p.dead ? '💀 Dead' : null,
    description: p.isPet ? db.pets?.[p.template]?.description : db.companions?.[p.template]?.description,
    extraSections: [!p.isPet && classSection(game), buffSection(db, rosterRow?.buffs ?? [])],
    afterAttributes: loadSection(db, p, sheet),
    extraMeters: xpMeter(p),
    banner: [
      p.dead && el('div', { class: 'dead-line' }, '💀 Dead: they can\'t act or fight until revived (a Revival Draught, the Resurrection skill), or until the whole party falls.'),
      !p.isPet && (p.levelPoints ?? 0) > 0 && el('div', { class: 'level-points' },
        `⭐ ${p.levelPoints} unspent level point${p.levelPoints === 1 ? '' : 's'}`,
        el('span', { class: 'muted' }, ' · spend it with a class trainer')),
      !p.isPet && (p.race || p.gender) && el('div', { class: 'small-text race-line' },
        [p.race && `${db.races?.[p.race]?.icon ?? ''} ${db.races?.[p.race]?.name ?? p.race}`, p.gender && GENDER_LABELS[p.gender]].filter(Boolean).join(' · '),
        p.race && db.races?.[p.race] && el('span', { class: 'muted' }, (() => {
          const r = db.races[p.race];
          const parts = describeBonusParts(r.bonuses ?? {}, 1, SHORT);
          const cards = Object.keys(countList(r.deck)).length ? cardChips(db, r.deck) : [];
          return [parts.length || cards.length ? ' · ' : '', parts.join(', '), parts.length && cards.length ? ', ' : '', ...cards].filter((x) => x !== '');
        })())),
      p !== state.player && !p.isPet && el('div', { class: 'small-text contract-line' }, `📜 ${game.contractLine(p)}`),
      p.isPet ? petLine(game, p) : petPicker(game, p),
      leadershipLine(game, p),
      !p.isPet && pcTimeLine(game, p),
    ],
    recovery: true,
  });
}

/** PC page: choose this character's pet(s) (out of battle): one picker per pet slot. */
function petPicker(game, pc) {
  const pets = game.pets();
  if (!pets.length) return null;
  const owner = (pet) => game.petOwner(pet.id);
  const slots = game.petSlots(game.pcKey);
  const current = [pc.petId ?? null, ...(pc.extraPets ?? [])];
  const pickers = Array.from({ length: slots }, (_, slot) => {
    const sel = current[slot] ?? null;
    const select = el('select', { 'aria-label': `Pet slot ${slot + 1}`, disabled: Boolean(game.state.battle) },
      el('option', { value: '' }, '— No pet —'),
      pets.map((pet) => {
        const o = owner(pet);
        return el('option', { value: pet.id, selected: sel === pet.id },
          `${pet.name} (${game.db.pets?.[pet.template]?.name ?? pet.template}, Lv ${pet.stats.level})${o && o !== pc ? ` · with ${o.name}` : o === pc && sel !== pet.id ? ' · in another slot' : ''}${pet.dead ? ' · Dead' : ''}`);
      }));
    select.addEventListener('change', () => { const err = game.assignPet(game.pcKey, select.value || null, slot); if (err) alertLine(err); });
    const mine = sel && game.state.pets?.[sel];
    const mount = mine && game.db.pets?.[mine.template]?.mount;
    return el('div', { class: 'pet-line' }, el('label', {}, slots > 1 ? `🐾 Pet ${slot + 1}: ` : '🐾 Pet: ', select),
      mount && el('span', { class: 'muted small-text' }, ` · a mount: rides into battle Mounted, carries ${mount.capacity}`));
  });
  return el('div', {}, pickers, slots > 1 && el('div', { class: 'muted small-text' }, `${pc.name} can keep ${slots} pets (a rare gift). Only the first mount is ridden.`));
}

/** Pet page: whose pet it is, and what kind. */
function petLine(game, pet) {
  const tpl = game.db.pets?.[pet.template];
  const owner = game.petOwner(pet.id);
  return el('div', { class: 'pet-line small-text' },
    `🐾 ${tpl?.name ?? pet.template}${owner ? ` · ${owner.name}'s pet` : ' · no owner (give it to someone on their character page)'}`,
    tpl?.mount && el('span', { class: 'muted' }, ` · mount: carries ${tpl.mount.capacity}${tpl.mount.bonuses ? `, rider gets ${describeBonusParts(tpl.mount.bonuses, 1, SHORT).join(', ')}` : ''}`),
    el('div', { class: 'muted' }, 'Pets gain XP and levels, but have no skills, classes or level points.'));
}

/** Leadership: how many PCs the party can have, and the Disorganized penalty. */
function leadershipLine(game, who) {
  const d = game.disorganization();
  if (d.pcs <= 1 && !d.stacks) return null;
  return el('div', { class: d.stacks ? 'small-text warn-line' : 'muted small-text' },
    `🧭 Party of ${d.pcs}, best Leadership ${d.leadership}`,
    d.stacks ? ` · everyone is Disorganized ×${d.stacks} (−${d.stacks} to all attributes)` : ' · organized');
}

/** Inventory: a recipe is learned by one PC (and used up): a Learn button, or a picker when several could. */
function learnControl(g, id) {
  const all = g.recipeLearners(id);
  const ok = all.filter((x) => !x.reason);
  const learn = (key) => stayOrStory(g, () => g.learnRecipe(id, key));
  if (ok.length <= 1) {
    const why = ok.length ? `${ok[0].name} learns it (the recipe is used up)` : all.map((x) => `${x.name}: ${x.reason}`).join(' · ') || 'Nobody can learn it';
    return el('button', { class: 'small primary', disabled: !ok.length, title: why, onclick: () => learn(ok[0]?.key) }, ok.length ? `📖 Learn (${ok[0].name})` : '📖 Learn');
  }
  const select = el('select', { class: 'use-select', 'aria-label': 'Who learns it' },
    el('option', { value: '' }, '📖 Learn: who?'), ok.map((t) => el('option', { value: t.key }, t.name)));
  select.addEventListener('change', () => { if (select.value) learn(select.value); });
  return select;
}

/** Inventory: Use (on yourself), or a picker of who to use it on when there's a choice. */
function useControl(g, id) {
  // Items that don't act on one party member (a map, a quest item, a recall stone, a party-wide scroll) just get Use.
  if (!g.useNeedsTarget(id)) return el('button', { class: 'small primary', onclick: () => stayOrStory(g, () => g.useItem(id, null)) }, 'Use');
  const targets = g.useTargets(id);
  // The results show as popups and the inventory stays open (unless the item moves the game on).
  const use = (key) => stayOrStory(g, () => g.useItem(id, key));
  if (targets.length <= 1) return el('button', { class: 'small primary', disabled: !targets.length, title: targets.length ? '' : 'Nobody to use it on', onclick: () => use(targets[0]?.key ?? null) }, 'Use');
  const select = el('select', { class: 'use-select', 'aria-label': 'Use on' },
    el('option', { value: '' }, 'Use on…'), targets.map((t) => el('option', { value: t.key }, t.name)));
  select.addEventListener('change', () => { if (select.value) use(select.value); });
  return select;
}

/** Stats for anyone in the sidebar: the player, a monster in battle, or an NPC. */
function creatureStats(game, c) {
  if (c.controlled) return characterSheet(game.as(c.key));
  const { db, state } = game;
  const entry = db[c.kind]?.[c.id];
  // In battle: the actual combatant (its own rolled level gains). Otherwise: the content entry at its level.
  const fighter = state.battle?.combatants.find((x) => x.uid === c.key);
  const sheet = fighter ? null : creatureSheet(entry ?? { id: c.id });
  // Where each stat comes from (hover or tap a stat), like the Character screen. Outside battle its innate buffs count too.
  const { breakdown, derived: d } = creatureBreakdown(db, entry ?? { id: c.id }, { fighter, buffs: c.buffs ?? [] });
  const gains = fighter ? fighter.levelGains : sheet.levelGains;
  const primary = entry ? primaryAttributes(entry) : [];
  return statSheet({
    portrait: icon(db, { kind: c.kind, id: c.id }),
    name: c.name, derived: d, hp: c.hp, mp: c.mp,
    attack: fighter?.attack ?? entry?.attack,
    status: c.status,
    description: entry?.description,
    gains, primary,
    banner: [
      rankBadge(entry?.rank, true),
      c.stance && game.db.stances?.[c.stance] && el('div', { class: 'small-text stance-line' }, stanceBadge(game.db, c.stance),
        el('span', { class: 'muted' }, ` ${game.db.stances[c.stance].description ?? ''}`)),
      c.meleeTarget && el('div', { class: 'muted small-text' }, `⚔→ Melee target: ${c.meleeTarget}`),
      c.targetedBy?.length > 0 && el('div', { class: 'muted small-text' }, `⚔← Targeted in melee by: ${c.targetedBy.join(', ')}`),
      entry?.faction && db.factions?.[entry.faction] && factionLine(db, state, entry),
    ],
    breakdown,
    extraSections: [buffSection(db, c.buffs), procList((fighter?.procs ?? entry?.procs)?.filter((p) => !p.fromBuff), db)],
    footnote: fighter && gains && Object.values(gains).some(Boolean)
      ? 'Green numbers are this one\'s level gains (rolled when the battle began).'
      : gains && Object.values(gains).some(Boolean) ? 'Green numbers are level gains (a typical roll).' : null,
  });
}

/** "Rusty Sword (melee): 2–5 physical damage, ×1.05 from STR, +1 per hit → 3–6" — the weapon's dice, then what the sheet adds. */
function basicAttackLine(atk, d) {
  const [lo, hi] = (atk.damage ?? [1, 3]).map(Number);
  const mult = Number(d.damageMultiplier ?? 1);
  const flat = Number(d.damageBonus ?? 0);
  const parts = [`${lo}–${hi} ${damageLabel(atk.damageType ?? UNARMED_DAMAGE_TYPE).toLowerCase()} damage`];
  if (mult !== 1) parts.push(`×${mult.toFixed(2)} from STR`);
  if (flat) parts.push(`${flat > 0 ? '+' : '−'}${Math.abs(flat)} per hit`);
  const range = [lo, hi].map((x) => Math.max(1, Math.round(x * mult) + flat)); // as rules.js rolls it (before armour and damage types)
  const shown = mult !== 1 || flat ? ` → ${range[0]}–${range[1]}` : '';
  return `${atk.name}${atk.ranged ? ' (ranged)' : ' (melee)'} (${parts.join(', ')}${shown})`;
}

function statSheet({ portrait, name, derived: d, hp, mp, attack, extraMeters, banner, status, description, gains, primary = [], recovery = false, footnote, extraSections, afterAttributes, breakdown: B = null }) {
  const pct = (x) => { const r = Math.round(x * 1000) / 10; return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)}%`; };
  const atk = attack ?? { name: 'Attack', damage: [1, 3] };
  // Hover or click a stat (when we know where it comes from) to see every source adding to it.
  const A = d.attributes;
  const S = (k) => ATTRIBUTES[k]?.short ?? k;
  const tips = B && {
    'Basic attack': statTip('Basic attack', [
      `${atk.name}: ${(atk.damage ?? [1, 3]).join('–')} damage${attack?.name && attack.name !== 'Punch' ? ' (weapon)' : ''}`,
      `× ${d.damageMultiplier.toFixed(2)} from ${S('strength')} ${A.strength}`,
      ...B.damage.lines.map((l) => [l.label, signed(l.amount), 'flat damage per hit']),
      (d.damageMultiplier !== 1 || d.damageBonus) && `= ${basicAttackLine(atk, d).replace(/^.*→ /, '').replace(/\)$/, '')} per hit, before armour and damage types`]),
    'Spell power': statTip('Spell power', [`From ${S('intelligence')} ${A.intelligence}: 1 + (INT − 20) ÷ 40`, 'Multiplies the damage of fire, frost, shock, wind, earth, light, dark and force effects from cards, spells and items (weapon hits use STR instead).']),
    Initiative: statTip('Initiative', [`From ${S('dexterity')} ${A.dexterity} and ${S('perception')} ${A.perception} (their average vs 20)`]),
    'AP per round': statTip('AP per round', [`From ${S('agility')} ${A.agility} and ${S('perception')} ${A.perception} (their average vs 20)`]),
    'Dodge bonus': statTip('Dodge bonus', B.dodge.lines.map((l) => [l.label, pctSigned(l.amount)]), pctSigned(B.dodge.total)),
    'Hit chance bonus': statTip('Hit chance bonus', B.accuracy.lines.map((l) => [l.label, pctSigned(l.amount)]), pctSigned(B.accuracy.total)),
    'Critical hits': statTip('Critical hits', [
      el('b', {}, 'Chance'), ...B.critChance.lines.map((l) => [l.label, pctOf(l.amount)]),
      el('b', {}, 'Damage'), ...B.critDamage.lines.map((l) => [l.label, pctOf(l.amount)])]),
    Luck: statTip('Luck', [...B.luck.lines.map((l) => [l.label, pctSigned(l.amount)]), B.luck.note], pctOf(d.luck)),
    'Crit defense': statTip('Crit defense', [
      ...B.critAvoidance.lines.map((l) => [l.label, `${pctOf(l.amount)} to attackers' crit chance`]),
      ...B.critResist.lines.map((l) => [l.label, `${pctOf(l.amount)} to their crit damage`])]),
    'XP gained': statTip('XP gained', B.xpGain.lines.map((l) => [l.label, pctSigned(l.amount)]), pctSigned(B.xpGain.total)),
    'Healing absorption': statTip('Healing absorption', [...B.healingAbsorption.lines.map((l) => [l.label, pctSigned(l.amount)]), 'Every heal on this character (from anyone) and natural recovery restore this much more, or less; it adds to the healer’s bonus healing. Diseases lower it.'], pctSigned(B.healingAbsorption.total)),
    'Bonus healing': statTip('Bonus healing', [...B.healing.lines.map((l) => [l.label, pctSigned(l.amount)]), 'Every heal this character casts or uses (cards, potions, procs) restores this much more HP.'], pctSigned(B.healing.total)),
    Threat: statTip('Threat', [...B.threat.lines.map((l) => [l.label, signed(l.amount)]), 'Added to every fight\'s threat roll, for the whole party: more (or tougher) enemies.'], signed(B.threat.total)),
    'Physical action cost': statTip('Physical action cost', [`From ${S('dexterity')} ${A.dexterity}: higher DEX makes Attack, Advance, Flee and physical cards cheaper`]),
    'Resist debuffs': statTip('Resist debuffs', [`Physical: ${S('constitution')} ${A.constitution} ÷ 200`, `Magic: ${S('charisma')} ${A.charisma} ÷ 200`]),
    Recovery: statTip('Recovery', [`HP from ${S('strength')} ${A.strength}`, d.maxMp ? `MP from ${S('wisdom')} ${A.wisdom}` : null]),
  };
  const hpMeter = meter('HP', Math.max(0, hp), d.maxHp, 'hp');
  const mpMeter = d.maxMp > 0 ? meter('MP', mp, d.maxMp, 'mp') : el('div', { class: 'muted small-text' }, 'No mana');
  return el('div', { class: 'sheet' },
    el('div', { class: 'sheet-head' },
      portrait,
      el('div', {},
        el('div', { class: 'entry-name' }, name, el('span', { class: 'muted' }, ` Level ${d.level}`),
          status && el('span', { class: 'badge' }, status)),
        B ? tipWrap(hpMeter, statTip('Max HP', B.maxHp.lines.map((l) => [l.label, signedFirst(l, B.maxHp.lines)]), String(d.maxHp))) : hpMeter,
        B && d.maxMp > 0 ? tipWrap(mpMeter, statTip('Max MP', [...B.maxMp.lines.map((l) => [l.label, signedFirst(l, B.maxMp.lines)]), B.maxMp.note], String(d.maxMp))) : mpMeter,
        extraMeters,
      ),
    ),
    description && el('p', { class: 'entry-desc' }, description),
    banner,
    el('h3', {}, 'Attributes'),
    el('table', { class: 'stat-table' },
      Object.entries(ATTRIBUTES).map(([key, info]) => el('tr', tipRowAttrs(B, primary.includes(key) ? 'primary' : null, `${info.short} ${d.attributes[key]}: where it comes from`),
        el('th', {}, info.short, primary.includes(key) && el('span', { class: 'primary-mark', title: 'Primary attribute' }, ' ★'),
          B && statTip(`${info.short} ${d.attributes[key]}`, B.attributes[key].lines.map((l) => [l.label, signedFirst(l, B.attributes[key].lines)]), String(d.attributes[key]))),
        el('td', { class: 'num' }, d.attributes[key], gains?.[key] > 0 && el('span', { class: 'attr-gain' }, ` +${gains[key]}`)),
        el('td', { class: 'muted' }, `${describeAttribute(d.attributes[key])} · ${info.about}`)))),
    afterAttributes,
    el('h3', {}, 'Combat'),
    el('table', { class: 'stat-table' },
      [
        ['Basic attack', basicAttackLine(atk, d)],
        ['Spell power', `×${d.spellMultiplier.toFixed(2)} to magical card, spell and item damage`],
        ['Initiative', `0–${formatAp(d.initiative)} AP at the start of a battle`],
        ['AP per round', formatAp(d.apPerRound)],
        ['Dodge bonus', pct(d.evasion)],
        (B ? B.accuracy.total : d.accuracy) ? ['Hit chance bonus', pct(d.accuracy)] : null,
        ['Critical hits', `${Math.round(d.critChance * 1000) / 10}% chance · ${Math.round(d.critDamage * 100)}% damage`],
        d.luck && ['Luck', `${Math.round(d.luck * 1000) / 10}% chance of an extra roll on loot`],
        (d.critAvoidance || d.critResist) && ['Crit defense', [d.critAvoidance && `−${Math.round(d.critAvoidance * 1000) / 10}% to attackers' crit chance`, d.critResist && `−${Math.round(d.critResist * 100)}% to their crit damage`].filter(Boolean).join(' · ')],
        ['Physical action cost', `${Math.round(100 / d.physicalSpeed)}% of normal`],
        ['Resist debuffs', `${Math.round(d.physicalResist * 100)}% physical · ${Math.round(d.magicResist * 100)}% magic`],
        recovery && ['Recovery', `${d.hpRegen} HP${d.maxMp ? `, ${d.mpRegen} MP` : ''} per Explore or journey`],
        d.healingAbsorption ? ['Healing absorption', `${pct(d.healingAbsorption)} HP from every heal received (added to the healer's bonus healing)`] : null,
        d.healing ? ['Bonus healing', `${pct(d.healing)} HP from every heal given`] : null,
        d.xpGain ? ['XP gained', `${pct(d.xpGain)} XP from everything`] : null,
        d.threat ? ['Threat', `${d.threat > 0 ? '+' : '−'}${Math.abs(d.threat)} to every fight (${d.threat > 0 ? 'more' : 'fewer'} enemies)`] : null,
      ].filter(Boolean).map(([k, v]) => el('tr', tipRowAttrs(tips?.[k], null, `${k}: where it comes from`), el('th', {}, k, tips?.[k]), el('td', { colspan: 2 }, String(v))))),
    primary.length > 0 && el('p', { class: 'field-help' }, '★ Primary attributes: each level adds +1 to one of these.'),
    damageSection(d.damageTypes, B?.damageTypes, { bonus: Number(d.damageBonus ?? 0), lines: B?.damage?.lines ?? [] }),
    extraSections,
    footnote && el('p', { class: 'field-help' }, footnote),
  );
}

// ---- Stat tooltips: where a stat comes from ----

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n * 100) / 100)}`;
const pctOf = (x) => `${Math.round(x * 1000) / 10}%`;
const pctSigned = (x) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(Math.round(x * 1000) / 10)}%`;
/** The first line of a breakdown is the starting value ("Base 20"), the rest are changes ("+2"). */
const signedFirst = (l, all) => (l === all[0] ? String(l.amount) : signed(l.amount));

/**
 * A popover listing a stat's sources: rows are [label, value, note?], plain strings, or elements. It sits inside the
 * row (or meter) it explains and opens on hover, or on focus (click or tap).
 */
function statTip(title, rows, total = null) {
  const body = rows.filter(Boolean).map((r) => (Array.isArray(r)
    ? el('div', { class: 'tip-line' }, el('span', {}, r[0]), el('b', {}, r[1]), r[2] && el('span', { class: 'muted tip-note' }, r[2]))
    : typeof r === 'string' ? el('div', { class: 'tip-text muted' }, r) : r));
  return el('div', { class: 'stat-pop', role: 'tooltip' },
    el('div', { class: 'tip-title' }, title),
    body.length ? body : el('div', { class: 'tip-text muted' }, 'Nothing changes this right now.'),
    total != null && el('div', { class: 'tip-line tip-total' }, el('span', {}, 'Total'), el('b', {}, total)));
}

/** Row attributes for a table row with a tooltip: focusable, so a click or tap opens it too. */
function tipRowAttrs(tip, cls, label) {
  return tip ? { class: `has-tip${cls ? ` ${cls}` : ''}`, tabindex: '0', 'aria-label': label } : { class: cls };
}

/** A meter (or anything) with a tooltip. */
function tipWrap(node, tip) {
  return el('div', { class: 'has-tip tip-block', tabindex: '0' }, node, tip);
}

/** XP bar toward the next level, e.g. "XP 14.5 / 30 (4.5 of 20 into level 1)". */
function xpMeter(player) {
  const x = xpProgress(player);
  return el('div', { class: 'xp-meter', title: `${formatXp(x.xp)} of the ${formatXp(x.next)} XP for level ${x.level + 1}` },
    el('div', { class: 'xp-label' },
      el('span', {}, 'XP'),
      el('span', { class: 'muted' }, `${formatXp(x.xp)} / ${formatXp(x.next)} · level ${x.level + 1} in ${formatXp(x.next - x.xp)}`)),
    el('div', { class: 'xp-track' }, el('div', { class: 'xp-fill', style: `width: ${(x.fraction * 100).toFixed(1)}%` })));
}

// ---- Quests ----

/** A small tag that sets repeatable quests apart from storyline quests, or null for a one-off quest. */
const REPEAT_BADGES = {
  daily: ['🔁 Daily', 'Can be done once per real day'],
  weekly: ['🔁 Weekly', 'Can be done once per real week (resets Monday)'],
  immediately: ['🔁 Repeatable', 'Can be taken again as soon as it is turned in'],
  flag: ['🔁 Repeatable', 'Comes back when the situation calls for it again'],
};
function repeatBadge(quest) {
  const b = REPEAT_BADGES[repeatMode(quest)];
  return b ? el('span', { class: `badge repeat ${repeatMode(quest)}`, title: b[1] }, b[0]) : null;
}

/** One quest: name, description, goals with progress, who completes it, rewards. `controls` go top-right. */
function questCard(game, id, { edit, controls = null, done = false, failed = false } = {}) {
  const { db, state } = game;
  const quest = db.quests?.[id];
  if (!quest) return el('p', { class: 'log-error' }, `(Unknown quest "${id}")`);
  const active = state.quests?.[id]?.status === 'active';
  const progress = active ? goalProgress(db, state, id) : [];
  const ready = active && isReady(db, state, id);
  const rewards = describeRewards(db, quest.rewards, state);
  const turnIn = turnInNpcs(db, id).map((n) => label(db.npcs?.[n], n));
  const left = active ? timeLeft(state, id) : null;
  const timer = left
    ? `⏳ ${left.explores != null ? `${left.explores} Explore${left.explores === 1 ? '' : 's'}` : formatWait(left.ms)} left`
    : (!active && !done && !failed && quest.timeLimit ? `⏳ Time limit: ${describeTimeLimit(quest.timeLimit)}` : null);
  const failedBefore = !active && !done && !failed && state.quests?.[id]?.status === 'failed';
  return el('article', { class: `quest-card${ready ? ' ready' : ''}${done || failed ? ' done' : ''}` },
    el('div', { class: 'class-head' },
      icon(db, { kind: 'quests', id }),
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, label(quest, id),
          repeatBadge(quest),
          ready && el('span', { class: 'quest-ready' }, ' ✔ Ready to turn in'),
          done && el('span', { class: 'muted' }, ' · completed'),
          failed && el('span', { class: 'quest-failed' }, ' · failed')),
        timer && el('div', { class: left && (left.explores ?? left.ms / 60e3) <= 2 ? 'quest-timer urgent' : 'quest-timer' }, timer),
        failedBefore && el('div', { class: 'quest-failed small-text' }, 'The party failed this quest before. Try again?'),
        done && repeatNote(db, state, id) && el('div', { class: 'muted small-text' }, repeatNote(db, state, id)),
        quest.description && el('div', { class: 'entry-desc' }, quest.description)),
      controls,
      edit && editButton(() => edit('quests', id)),
    ),
    !done && !failed && el('ul', { class: 'goal-list' }, (quest.goals ?? []).map((g, i) => {
      const target = goalTarget(g);
      const have = progress[i] ?? 0;
      const complete = active && have >= target;
      return el('li', { class: complete ? 'complete' : null },
        el('span', { class: 'goal-check' }, complete ? '☑' : '☐'), ' ', describeGoal(db, g),
        g.type !== 'escort' && (active || target > 1) && el('span', { class: 'muted' }, active ? ` ${have}/${target}` : ` ×${target}`));
    })),
    !done && !failed && el('div', { class: 'quest-meta small-text' },
      rewards.length > 0 && el('div', { class: 'reward-line' }, el('b', {}, 'Rewards: '),
        // An item reward shows the whole item in a tooltip (hover, focus or tap), like item names elsewhere.
        rewards.map((r, i) => (r.icon?.kind === 'items' && db.items?.[r.icon.id]
          ? el('span', { class: 'reward-chip' },
            el('span', { class: 'item-chip', tabindex: '0', style: `color: ${rarityOf(db.items[r.icon.id]).color}`, 'aria-label': `${r.text}: show the item`, onclick: (ev) => ev.stopPropagation() },
              halfIcon(db, r.icon), r.text, itemPop(db, r.icon.id)), i < rewards.length - 1 ? ',' : '')
          : el('span', { class: 'reward-chip' }, r.icon && halfIcon(db, r.icon), r.text, i < rewards.length - 1 ? ',' : '')))),
      turnIn.length > 0 && el('div', { class: 'muted' }, `Turn in to: ${turnIn.join(' or ')}`)),
  );
}

function halfIcon(db, ref) {
  const node = icon(db, ref);
  node.classList.add('half');
  return node;
}

/** Talking to an NPC: quests to turn in, to accept, and ones of theirs still in progress. */
function questGiverView(game, view, edit, close) {
  const { db, state } = game;
  const npc = db.npcs?.[view.npc];
  const obj = !npc ? db.objects?.[view.object] : null;
  const q = game.questsHere();
  const ready = q.turnIns.filter((id) => isReady(db, state, id));
  const pending = [...q.turnIns.filter((id) => !ready.includes(id)), ...q.given];
  const act = (fn, id) => { const err = fn(id); if (err) alertLine(err); else if (!Object.values(game.questsHere()).some((l) => l.length)) close(); };
  const section = (title, ids, controls) => ids.length > 0 && [el('h3', {}, title), ids.map((id) => questCard(game, id, { edit, controls: controls?.(id) }))];
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      npc && icon(db, { kind: 'npcs', id: npc.id }),
      obj && icon(db, { kind: 'objects', id: obj.id }),
      el('h2', {}, `Quests · ${npc?.name ?? obj?.name ?? 'NPC'}`),
      el('button', { class: 'small', onclick: close }, '✕ Close'),
    ),
    el('div', { class: 'scroll-area' },
      section('Ready to turn in', ready, (id) => el('button', { class: 'primary', onclick: () => act(game.completeQuest, id) }, '✔ Complete')),
      section('Available', [...q.offers].sort((a, b) => (repeatMode(db.quests?.[a]) !== 'never') - (repeatMode(db.quests?.[b]) !== 'never')), (id) => el('button', { class: 'primary', onclick: () => act(game.acceptQuest, id) }, 'Accept')),
      section('In progress', pending),
      !ready.length && !q.offers.length && !pending.length && el('p', { class: 'muted' }, 'Nothing for the party right now.'),
    ));
}

/** The Sanctuary's 🕯️ Raise the Dead button (only at a Sanctuary, only while someone is Dead): free. */
function reviveBtn(game) {
  const r = game.sanctuaryReviveInfo();
  if (!r.dead.length) return null;
  const who = r.dead.map((m) => m.name).join(', ');
  return el('button', {
    class: 'primary', disabled: Boolean(r.reason), onclick: () => { const err = game.sanctuaryRevive(); if (err) alertLine(err); },
    title: `${r.reason ? `${r.reason} ` : ''}Brings back ${who} at full health, free (party members, those left at Home and pets).`,
  }, '🕯️ Raise the Dead', el('span', { class: 'cost' }, 'free'));
}

/** Menu → Quests: the party's active quests (with Abandon) and completed ones. */
/** Menu → Inventory: the pack as fixed-size tiles, by item type, with a search box and a type filter. */
function inventoryPanel(g, edit, nav) {
  const owned = Object.entries(g.state.inventory).filter(([id, n]) => n > 0 && g.db.items[id]);
  if (!owned.length) return el('p', { class: 'muted' }, 'The party\'s pack is empty. (Equipped gear is on the Character screen.)');
  // Sections: the item types, then 🗑️ Junk for items only good for selling (shop.js isSellOnly; shops sell them all at once).
  // Food sits right after Consumables; 🗑️ Junk last.
  const groups = Object.fromEntries(Object.entries({ ...ITEM_TYPES, junk: { label: 'Junk', icon: '🗑️' } })
    .flatMap(([k, v]) => (k === 'consumable' ? [[k, v], ['food', { label: 'Food', icon: '🍲' }]] : [[k, v]])));
  const groupOf = (item) => (isSellOnly(item) ? 'junk' : isFood(item) && itemType(item) !== 'gear' ? 'food' : itemType(item) === 'quest' && !itemQuests(g.db, item.id).length ? 'misc' : itemType(item)); // a quest item no quest uses: 📦 Other
  const types = Object.entries(groups).filter(([type]) => owned.some(([id]) => groupOf(g.db.items[id]) === type));
  const want = filterOf('inventory');
  const sections = types.filter(([type]) => want === 'all' || want === type).map(([type, info]) => {
    const rows = owned.filter(([id]) => groupOf(g.db.items[id]) === type)
      // Alphabetical by the item's own name (a gear piece by its base item, so "Keen Iron Dagger" sits with the Iron
      // Daggers), then by its full name.
      .sort(([a], [b]) => {
        const base = (id) => label(g.db.items[String(id).split('#')[0]] ?? g.db.items[id], id);
        return base(a).localeCompare(base(b), undefined, { sensitivity: 'base' }) || label(g.db.items[a], a).localeCompare(label(g.db.items[b], b));
      });
    return el('section', { class: 'inv-section', 'data-sgroup': '' },
      el('h3', {}, `${info.icon} ${info.label} (${rows.length})`, type === 'junk' && el('span', { class: 'muted small-text' }, ' · only good for selling: a shop\'s Sell tab sells it all at once')),
      el('div', { class: 'tile-grid' }, rows.map(([id, count]) => inventoryTile(g, id, count, itemType(g.db.items[id]), edit))));
  });
  return withSearch('inventory', 'Search the pack', sections,
    filterButtons('inventory', [['all', 'All'], ...types.map(([type, info]) => [type, `${info.icon} ${info.label}`])], nav));
}

function inventoryTile(g, id, count, type, edit) {
  const item = g.db.items[id];
  const rarity = rarityOf(item);
  const status = item?.use ? g.itemCharges(id) : null;
  const charges = status && chargesLabel(status);
  const canUse = item?.use && type !== 'gear' && !g.state.battle && usableIn(item, false) && status.usable > 0;
  const broken = Boolean(g.state.gear?.[id]?.broken);
  const ripe = item?.ripens ? g.ripeInfo(id) : null; // eggs that hatch after a while (ripening.js)
  const blocker = canUse ? g.itemUseBlocker(id) : null;
  const pic = icon(g.db, { kind: 'items', id });
  pic.classList.add('clickable');
  pic.addEventListener('click', () => openItemPopup(id));
  const details = type === 'gear' ? item && gearDetails(g.db, item) : item?.pattern ? [patternLine(g.db, item, { chip: false }), resultSummary(g.db, item.pattern.result, item.pattern.enchant)] : item?.gem ? gemLine(g.db, item) : item?.use && el('div', { class: 'use-line' }, describeUse(item, g.db));
  const quick = itemQuickSummary(g.db, item);
  const forQuests = type === 'quest' ? itemQuests(g.db, id).filter((q) => g.db.quests?.[q]) : [];
  const worth = isSellable(item) && priceTag(g.db, itemValue(item));
  const t = tile({
    pic,
    name: el('button', { class: 'link-btn', onclick: () => openItemPopup(id) }, label(item, id)),
    extra: count > 1 && el('span', { class: 'tile-count' }, `×${count}`),
    lines: [
      quick && el('div', { class: 'small-text tile-summary' }, quick),
      forQuests.length > 0 && el('div', { class: 'small-text tile-quests' }, '📜 For ',
        forQuests.map((q, i) => [questChip(g, q), i < forQuests.length - 1 ? (i === forQuests.length - 2 ? ' and ' : ', ') : ''])),
      (worth || broken) && el('div', { class: 'small-text tile-meta' }, worth, broken && brokenBadge()),
      charges && el('div', { class: 'muted small-text' }, charges),
      item?.pattern?.enchant && el('div', { class: 'small-text' }, '🔮 Adds ', g.db.gearModifiers?.[item.pattern.enchant]?.name ?? item.pattern.enchant),
      item?.pattern && g.db.items?.[item.pattern.result] && el('div', { class: 'small-text' }, '📐 Makes ',
        el('span', { style: `color: ${rarityOf(g.db.items[item.pattern.result]).color}` }, g.db.items[item.pattern.result].name)),
      ripe && el('div', { class: ripe.ready ? 'ripe-line ready' : 'ripe-line' },
        ripe.ready ? `⏳ Ready${ripe.total > 1 ? ` (${ripe.ready} of ${ripe.total})` : ''}` : `⏳ Ready in ${timeLeftText(ripe.nextAt - Date.now())}`),
    ],
    controls: [
      canUse && (blocker ? el('button', { class: 'small', disabled: true, title: blocker }, 'Use') : useControl(g, id)),
      item?.pattern && !g.state.battle && learnControl(g, id),
      type === 'gear' && !g.state.battle && el('button', { class: 'small', onclick: () => { const err = g.equipItem(id); if (err) alertLine(err); } }, 'Equip'),
      edit && editButton(() => edit('items', id)),
    ],
    tip: [el('div', { class: 'tip-title', style: `color: ${rarity.color}` }, label(item, id)),
      el('div', { class: 'tip-text muted' }, [rarity.label, item?.slot && slotTypeName(item.slot), worth && 'sells for'].filter(Boolean).join(' · '), worth && [' ', priceTag(g.db, itemValue(item))]),
      item?.description && el('div', { class: 'tip-text' }, item.description), details],
    cls: `inv-tile${broken ? ' broken-gear' : ''}`,
    style: `border-color: ${rarity.color}55`,
  });
  return t;
}

/** A quest's name on a quest item's card; hovering (or tapping) it shows the quest: where it stands, its story and its goals. */
function questChip(g, qid) {
  const { db, state } = g;
  const quest = db.quests[qid];
  const st = state.quests?.[qid]?.status;
  const active = st === 'active';
  const status = active ? (isReady(db, state, qid) ? '✔ Ready to turn in' : 'In progress')
    : st === 'done' ? (repeatMode(quest) !== 'never' ? 'Completed · can be done again' : 'Completed')
      : st === 'failed' ? 'Failed' : 'Not started yet';
  const progress = active ? goalProgress(db, state, qid) : [];
  const turnIn = turnInNpcs(db, qid).map((n) => label(db.npcs?.[n], n));
  const pop = el('div', { class: 'item-pop quest-pop', role: 'tooltip' },
    el('div', { class: 'tip-title' }, label(quest, qid), repeatBadge(quest)),
    el('div', { class: 'tip-text muted' }, [quest.category, status].filter(Boolean).join(' · ')),
    quest.description && el('div', { class: 'tip-text' }, quest.description),
    (quest.goals ?? []).length > 0 && el('ul', { class: 'goal-list' }, quest.goals.map((goal, i) => {
      const target = goalTarget(goal);
      const have = progress[i] ?? 0;
      const complete = st === 'done' || (active && have >= target);
      return el('li', { class: complete ? 'complete' : null }, el('span', { class: 'goal-check' }, complete ? '☑' : '☐'), ' ', describeGoal(db, goal),
        active && goal.type !== 'escort' && el('span', { class: 'muted' }, ` ${have}/${target}`));
    })),
    turnIn.length > 0 && el('div', { class: 'tip-text muted' }, `Turn in to: ${turnIn.join(' or ')}`));
  return el('span', { class: 'item-chip quest-chip wrap', tabindex: '0', 'aria-label': `${label(quest, qid)}: show the quest`, onclick: (ev) => ev.stopPropagation() },
    label(quest, qid), pop);
}

/** A price as the number and an inline icon of the game's currency (no "worth … gold"). */
function priceTag(db, amount, currency = mainCurrency(db)) {
  const coin = icon(db, { kind: 'items', id: currency });
  coin.classList.add('inline-icon');
  return el('span', { class: 'price-tag', title: formatPrice(db, amount, currency) }, String(amount), coin);
}

/**
 * The quick summary on an inventory card: what the item does in a line. Gear: its slot, attack and stats; usable
 * items: their effects (not when, cost or charges: those are in the tooltip); patterns: what they make; gems: their bonus.
 */
function itemQuickSummary(db, item) {
  if (!item) return '';
  if (item.type === 'gear') return [slotTypeName(item.slot), item.twoHanded && 'two-handed', bonusSummary(item, SHORT, db)].filter(Boolean).join(' · ');
  if (item.pattern) return `${db.skills?.[item.pattern.skill]?.name ?? item.pattern.skill} pattern · level ${item.pattern.level ?? 1}`;
  if (item.gem) return describeGem(db, item.gem, gemBonusParts);
  if (item.type === 'crafting') {
    // What it goes into: the patterns that take it, needed or as an optional extra
    const uses = [];
    for (const p of Object.values(db.items ?? {})) {
      if (!p?.pattern) continue;
      const made = db.items?.[p.pattern.result]?.name ?? db.gearModifiers?.[p.pattern.enchant]?.name;
      if (!made) continue;
      if ((p.pattern.components ?? []).some((c) => c.item === item.id)) uses.push(made);
      else if ((p.pattern.optional ?? []).some((c) => c.item === item.id)) uses.push(`${made} (optional)`);
    }
    const list = [...new Set(uses)];
    return list.length ? `Used in ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''}` : '';
  }
  if (item.use) {
    const effects = item.use.effects ?? [];
    const fx = describeAction({ effects }, db).split(' · Tags:')[0].replace(/^Tags:.*$/, '');
    const more = effects.map((e) => (e.type === 'giveItem' ? `gives ${db.items?.[e.item]?.name ?? e.item}`
      : e.type === 'startQuest' ? `starts “${db.quests?.[e.quest]?.name ?? 'a quest'}”`
      : e.type === 'learnSkill' ? `teaches ${db.skills?.[e.skill]?.name ?? e.skill}`
      : e.type === 'learnSpell' ? `teaches ${db.actions?.[e.spell ?? e.action]?.name ?? 'a spell'}`
      : e.type === 'recall' ? `returns the party to ${e.to === 'bound' ? 'its bound place' : db.locations?.[e.to]?.name ?? 'a safe place'}`
      : e.type === 'gainPet' ? `a new pet: ${db.pets?.[e.pet]?.name ?? e.pet}`
      : e.type === 'revive' ? 'revives a Dead party member'
      : e.type === 'openPath' ? `opens the way to ${db.locations?.[e.to]?.name ?? 'somewhere new'}`
      : e.type === 'setWaypoint' ? 'marks a waypoint' : e.type === 'rollLoot' ? 'a random find' : null)).filter(Boolean);
    const fromAction = fx && !/^(heal|gain|remove|inflict|\+|\d)/.test(fx) && more.length ? '' : fx; // a bare description isn't a summary
    return [fromAction, ...more].filter(Boolean).join(', ');
  }
  return '';
}

function questsPanel(game, edit, nav) {
  const { db, state } = game;
  const entries = Object.entries(state.quests ?? {}).filter(([id]) => db.quests?.[id]);
  const active = entries.filter(([, q]) => q.status === 'active').map(([id]) => id);
  const done = entries.filter(([, q]) => q.status === 'done').map(([id]) => id);
  const failed = entries.filter(([, q]) => q.status === 'failed').map(([id]) => id);
  // Two taps (browser confirm() dialogs are blocked in some browsers and app wrappers): the first turns the
  // button into "Abandon? Progress is lost", the second abandons. It resets after a few seconds.
  const abandonButton = (id) => {
    const btn = el('button', { class: 'small', title: 'Give up this quest' }, 'Abandon');
    let armed = false;
    let timer = null;
    btn.onclick = () => {
      if (armed) {
        clearTimeout(timer);
        const err = game.abandonQuest(id);
        if (err) alertLine(err);
        return;
      }
      armed = true;
      btn.className = 'small danger';
      btn.textContent = 'Abandon? Progress is lost';
      timer = setTimeout(() => { armed = false; btn.className = 'small'; btn.textContent = 'Abandon'; }, 4000);
    };
    return btn;
  };
  const want = filterOf('quests', 'active'); // active quests by default; the filter buttons show completed or all
  const show = (k) => want === 'all' || want === k;
  const card = (id, opts) => sitem(questCard(game, id, opts));
  // Sections by zone (the zone the work happens in), the current zone first; daily and weekly faction work gets a
  // section per faction, at the bottom. Each section folds open and closed.
  const visible = [...(show('active') ? active : []), ...(show('done') ? done : []), ...(show('failed') ? failed : [])];
  const hereZone = db.locations?.[state.location]?.zone;
  const isFactionWork = (q) => (q.repeatable === 'daily' || q.repeatable === 'weekly');
  const catOf = (id) => {
    const q = db.quests[id];
    if (isFactionWork(q)) return q.faction ? `f:${q.faction}` : `f:~${q.category || 'Other'}`;
    return q.zone ? `z:${q.zone}` : 'z:~other';
  };
  const catName = (c) => c.startsWith('f:~') || c === 'z:~other' ? (c === 'z:~other' ? 'Other' : c.slice(3))
    : c.startsWith('f:') ? (db.factions?.[c.slice(2)]?.name ?? c.slice(2)) : (db.zones?.[c.slice(2)]?.name ?? c.slice(2));
  const cats = [...new Set(visible.map(catOf))];
  const activeIn = (c) => active.filter((id) => catOf(id) === c).length;
  const rank = (c) => (c === `z:${hereZone}` ? 0 : c.startsWith('z:') ? 1 : 2);
  cats.sort((a, b) => rank(a) - rank(b) || (activeIn(b) > 0) - (activeIn(a) > 0) || catName(a).localeCompare(catName(b)));
  const kindIcon = (c) => {
    if (c.startsWith('f:')) return db.factions?.[c.slice(2)]?.icon ?? '🔁';
    return c === `z:${hereZone}` ? '📍' : '🗺️';
  };
  const sections = cats.map((c) => {
    const a = active.filter((id) => catOf(id) === c), d = done.filter((id) => catOf(id) === c), f = failed.filter((id) => catOf(id) === c);
    if (!(show('active') ? a.length : 0) && !(show('done') ? d.length : 0) && !(show('failed') ? f.length : 0)) return null;
    const counts = [a.length && show('active') && `${a.length} active`, d.length && show('done') && `${d.length} done`, f.length && show('failed') && `${f.length} failed`].filter(Boolean).join(' · ');
    const body = [
      show('active') ? a.map((id) => card(id, { edit, controls: !state.battle && abandonButton(id) })) : [],
      show('done') ? d.map((id) => card(id, { edit, done: true })) : [],
      show('failed') ? f.map((id) => card(id, { edit, failed: true })) : [],
    ];
    const label = catName(c) + (c === `z:${hereZone}` ? ' (here)' : '') + (c.startsWith('f:') ? ' · daily & weekly' : '');
    return questSection(c, label, kindIcon(c), counts, a.length > 0, body);
  }).filter(Boolean);
  return withSearch('quests', 'Search quests', [
    show('active') && !active.length && el('p', { class: 'muted small-text' }, 'No active quests. People the party meets may have work.'),
    sections,
  ], filterButtons('quests', [['active', `Active (${active.length})`], ['all', 'All'], ['done', `Completed (${done.length})`], ...(failed.length ? [['failed', `Failed (${failed.length})`]] : [])], nav, 'active'));
}

// Quest log sections: open or closed per category, remembered on this device (default: open if it has active quests).
const QUEST_CATS_KEY = 'fq.questSections';
const questCatsOpen = (() => { try { return JSON.parse(localStorage.getItem(QUEST_CATS_KEY) ?? '{}') ?? {}; } catch { return {}; } })();

function questSection(key, name, iconText, counts, hasActive, body) {
  return foldSection(questCatsOpen, QUEST_CATS_KEY, key, name, iconText, counts, hasActive, body, hasActive ? ' has-active' : '');
}

/** A section that folds open and closed from its header, remembered on this device under `storeKey`. */
function foldSection(memo, storeKey, key, name, iconText, counts, defaultOpen, body, cls = '') {
  const open = memo[key] ?? defaultOpen;
  let sec = null;
  const head = el('button', { class: 'quest-cat-head', 'aria-expanded': String(open),
    onclick: () => {
      const now = !sec.classList.contains('open');
      sec.classList.toggle('open', now);
      head.setAttribute('aria-expanded', String(now));
      memo[key] = now;
      try { localStorage.setItem(storeKey, JSON.stringify(memo)); } catch { /* this visit only */ }
    } },
    el('span', { class: 'side-caret', 'aria-hidden': 'true' }, '▸'),
    el('span', { class: 'quest-cat-icon' }, iconText), el('b', { class: 'quest-cat-name' }, name),
    el('span', { class: 'muted small-text' }, counts));
  sec = el('section', { class: `quest-cat${open ? ' open' : ''}${cls}`, 'data-sgroup': '' },
    head, el('div', { class: 'quest-cat-body' }, body));
  return sec;
}

// ---- Reputation ----

/** Factions the party has met a member of, or has any reputation with. */
/** Menu → Reputation: one fixed-size tile per faction (standing, bars), description in a tooltip; search and a standing filter. */
const REP_FILTERS = [['all', 'All'], ['allies', '🤝 Friendly or better'], ['neutral', 'Neutral'], ['enemies', '⚔️ Disliked or worse']];
const REP_ZONES_KEY = 'fq.repZones';
const repZonesOpen = (() => { try { return JSON.parse(localStorage.getItem(REP_ZONES_KEY) ?? '{}') ?? {}; } catch { return {}; } })();

function reputationPanel(g, edit, nav) {
  const want = filterOf('reputation');
  const standing = (id) => { const v = reputationOf(g.db, g.state, id); return v >= 1000 ? 'allies' : v > -1000 ? 'neutral' : 'enemies'; };
  const ids = knownFactions(g).filter((id) => want === 'all' || (!g.db.factions[id].hideReputation && standing(id) === want))
    .sort((a, b) => label(g.db.factions[a], a).localeCompare(label(g.db.factions[b], b)));
  const card = (id) => {
    const f = g.db.factions[id];
    return tile({
      pic: icon(g.db, { kind: 'factions', id }), name: label(f, id),
      lines: [f.hideReputation ? el('div', { class: 'muted small-text' }, 'Standing unknown') : repBar(g.db, g.state, id), factionStatBars(g.db, g.state, id)],
      controls: edit && editButton(() => edit('factions', id)),
      tip: [el('div', { class: 'tip-title' }, label(f, id)), f.description && el('div', { class: 'tip-text' }, f.description), ...factionStatTips(g.db, g.state, id)],
      cls: 'rep-tile',
    });
  };
  // Grouped by each faction's primary zone ("zone"): the zone the party is in first, then the zones' own order, then by
  // name; zoneless ones last. Each zone folds open and closed (remembered); the current zone starts open, the rest closed.
  const here = g.db.locations?.[g.state.location]?.zone ?? '';
  const zoneOrder = Object.keys(g.db.zones ?? {});
  const rank = (z) => (z === '' ? 1e9 : z === here ? -1 : zoneOrder.indexOf(z));
  const groups = new Map();
  for (const id of ids) { const z = g.db.zones?.[g.db.factions[id].zone] ? g.db.factions[id].zone : ''; if (!groups.has(z)) groups.set(z, []); groups.get(z).push(id); }
  const sections = [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b))
    .map(([z, list]) => foldSection(repZonesOpen, REP_ZONES_KEY, z || '_elsewhere', z ? label(g.db.zones[z], z) : 'Elsewhere',
      (z && g.db.zones[z].icon) || '🗺️', `${list.length}${z && z === here ? ' · here' : ''}`, z === here,
      el('div', { class: 'tile-grid rep-grid' }, list.map(card)), ' rep-zone'));
  return withSearch('reputation', 'Search factions', sections.length ? sections : el('p', { class: 'muted' }, 'No factions with that standing.'),
    filterButtons('reputation', REP_FILTERS, nav));
}

function knownFactions(g) {
  return [...new Set([...discoveredIds(g.state, 'factions'), ...Object.keys(g.state.reputation ?? {})])].filter((id) => g.db.factions?.[id]);
}

/** Rank, value and a bar toward the next rank: "Friendly · 1,250 — 1,750 to Honored". */
function repBar(db, state, factionId) {
  const value = reputationOf(db, state, factionId);
  const p = rankProgress(value);
  const fmt = (n) => n.toLocaleString('en-US');
  return el('div', { class: 'rep' },
    el('div', { class: 'rep-line' },
      el('b', { style: `color: ${p.rank.color}` }, p.rank.label),
      el('span', { class: 'muted' }, ` · ${value > 0 ? '+' : value < 0 ? '−' : ''}${fmt(Math.abs(value))}`),
      p.next && el('span', { class: 'muted small-text' }, ` — ${fmt(p.to - value)} to ${p.next.label}`),
      !p.next && value >= p.rank.min && p.rank.min > 0 && el('span', { class: 'muted small-text', title: 'Reputation past Champion: losses come out of this before the rank drops.' }, ` — cushion ${fmt(value - p.rank.min)} / ${fmt(p.to - p.rank.min)}`),
      value <= -3000 && el('span', { class: 'rep-hostile' }, ' ⚔ hostile')),
    el('div', { class: 'meter rep-meter' }, el('div', { class: 'fill', style: `width: ${Math.round(Math.max(0, Math.min(1, p.share)) * 100)}%; background: ${p.rank.color}` })));
}

/** For a faction's tooltip: each tracked stat it shows, with its value and what it means. */
function factionStatTips(db, state, factionId) {
  return factionStats(db, state, factionId).map(({ def, value }) => el('div', { class: 'tip-text tip-stat' },
    el('b', {}, `${def.icon ?? '•'} ${def.name ?? def.id}: ${value}${def.counter ? '' : ` / ${def.max ?? 100}`}`),
    def.description && el('span', {}, ` — ${def.description}`)));
}

/** A faction's tracked stats (e.g. 👁️ Suspicion 35/100) under its reputation; red as it nears the top. */
function factionStatBars(db, state, factionId) {
  const stats = factionStats(db, state, factionId);
  if (!stats.length) return null;
  return el('div', { class: 'faction-stats' }, stats.map(({ def, value, share }) => {
    if (def.counter) {
      return el('div', { class: 'faction-stat', title: def.description ?? '' }, el('div', { class: 'rep-line small-text' },
        el('span', {}, `${def.icon ?? '•'} ${def.name ?? def.id}: `), el('b', {}, `${value}`)));
    }
    const danger = def.warnAt != null && value >= def.warnAt;
    const color = def.color ?? (danger ? '#ff5c5c' : share >= 0.5 ? '#e0b44c' : '#8fa3b8');
    return el('div', { class: 'faction-stat', title: def.description ?? '' },
      el('div', { class: 'rep-line small-text' },
        el('span', {}, `${def.icon ?? '•'} ${def.name ?? def.id} `),
        el('b', { style: `color: ${color}` }, `${value}`), el('span', { class: 'muted' }, ` / ${def.max ?? 100}`),
        danger && el('span', { class: 'rep-hostile' }, ' ⚠ danger')),
      el('div', { class: 'meter rep-meter' }, el('div', { class: 'fill', style: `width: ${Math.round(Math.max(0, Math.min(1, share)) * 100)}%; background: ${color}` })));
  }));
}

/** In an NPC's stats popup: which faction they belong to and how it regards the party. */
function factionLine(db, state, entry) {
  const value = reputationOf(db, state, entry.faction);
  const rank = rankOf(value);
  return el('div', { class: 'small-text faction-line' },
    icon(db, { kind: 'factions', id: entry.faction }),
    el('span', {}, label(db.factions[entry.faction], entry.faction), ': ',
      el('b', { style: `color: ${rank.color}` }, rank.label),
      isHostile(db, state, entry) && el('span', { class: 'rep-hostile' }, ' · hostile to the party')));
}

// ---- Currency & shops ----

/** The main currency in the top bar ("🪙 42"), once the party has found some. */
function moneyChip(game) {
  const { db, state } = game;
  const id = mainCurrency(db);
  if (!db.items?.[id] || !state.discovered.items?.[id]) return null;
  const chip = el('span', { class: 'money-chip', title: label(db.items[id], id) }, icon(db, { kind: 'items', id }), String(state.inventory[id] ?? 0));
  chip.querySelector('.icon')?.classList.add('half');
  return chip;
}

/** A shopkeeper's screen: Buy (their wares) and Sell (the party's items), with the party's money at the top. */
/** A shop's one-off modified gear: its full name ("Keen Short Sword") and what the modifiers add. */
function specialOfferRow(game, o, money, onBuy, onCompare = null) {
  const { db } = game;
  const base = db.items[o.item];
  const preview = applyModifiers(db, { ...base, name: o.name }, o.special); // what the piece will be (before sockets)
  const rarity = rarityOf(base);
  return el('li', { class: 'special-offer' },
    clickableIcon(db, o.item),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, el('span', { style: `color: ${rarity.color}` }, o.name),
        el('span', { class: 'rarity', style: `color: ${rarity.color}` }, ` ${rarity.label}`),
        el('span', { class: 'muted small-text' }, o.left ? ' · only one' : ' · sold')),
      base.description && el('div', { class: 'entry-desc' }, base.description),
      gearDetails(db, preview)),
    el('span', { class: 'row-tools' }, money(o.price),
      onCompare && el('button', { class: 'small', title: 'Compare with what the party has equipped', onclick: onCompare }, 'Compare'),
      el('button', { class: 'small primary', disabled: Boolean(o.reason), title: o.reason ?? 'Buy it', onclick: onBuy }, o.left === 0 ? 'Sold out' : 'Buy')));
}

/**
 * A shop's Compare screen for one gear offer: pick a character, then for each of their slots the piece fits, what's
 * there now and the stats that would change if they wore it (as on the Equipment tab's Swap screen), and Buy.
 */
function shopCompare(game, view, o, money, onBuy) {
  const { db, state } = game;
  const SHOP_PREVIEW = '__shop_offer__';
  const base = db.items[o.item];
  const def = o.special ? { ...applyModifiers(db, { ...base, name: o.name }, o.special), id: SHOP_PREVIEW } : null;
  const shown = def ?? base;
  const pdb = def ? { ...db, items: { ...db.items, [SHOP_PREVIEW]: def } } : db;
  const itemId = def ? SHOP_PREVIEW : o.item;
  const rarity = rarityOf(base);
  const back = () => { view.compare = null; game.refresh(); };
  // Every party member and pet with a slot this fits, each compared against what they wear now.
  const members = game.partyMembers().filter((m) => !m.npc).map((pc) => {
    const slots = slotLayout(db, pc).filter((sl) => fits(shown, sl)).map((slot) => ({ slot, pv: game.equipPreview(itemId, slot.id, pc, def) }));
    return { pc, slots };
  }).filter((m) => m.slots.length);
  const can = members.filter((m) => m.slots.some((x) => !x.pv.error));
  const cannot = members.filter((m) => !m.slots.some((x) => !x.pv.error));
  const option = (pc, { slot, pv }) => {
    const current = pc.equipment?.[slot.id];
    const removed = [current, ...(pv.freed ?? []).map((sid) => pc.equipment?.[sid])].filter(Boolean);
    const changes = pv.before ? statChanges(pdb, pv.before, pv.after, itemId, removed) : [];
    const freed = (pv.freed ?? []).map((sid) => db.items[pc.equipment?.[sid]]?.name).filter(Boolean);
    return el('div', { class: 'swap-option' },
      el('div', { class: 'swap-option-head' }, el('b', {}, slot.name ?? slot.id),
        el('span', { class: 'muted small-text' }, current ? ' · equipped now:' : ' · empty')),
      current && gearCard(db, state, current),
      pv.error && el('div', { class: 'warn-line small-text' }, pv.error),
      freed.length > 0 && el('div', { class: 'muted small-text' }, `Two hands: the ${freed.join(' and ')} would go back to the pack.`),
      changes.length
        ? el('ul', { class: 'stat-changes' }, changes.map((c) => el('li', { class: c.tone ?? '' }, el('span', { class: 'sc-label' }, c.label), ' ', el('span', { class: 'sc-from' }, c.from), ' → ', el('b', {}, c.to))))
        : !pv.error && el('div', { class: 'muted small-text' }, 'No change to stats.'));
  };
  return el('div', { class: 'swap-screen' },
    el('div', { class: 'swap-head' },
      el('button', { class: 'small', onclick: back }, '← Back'),
      el('b', { style: `color: ${rarity.color}` }, o.name ?? base.name ?? o.item),
      el('span', { class: 'row-tools' }, money(o.price),
        el('button', { class: 'small primary', disabled: Boolean(o.reason), title: o.reason ?? 'Buy it', onclick: onBuy }, o.left === 0 ? 'Sold out' : 'Buy'))),
    el('div', { class: 'entry-desc' }, gearDetails(db, shown)),
    !can.length && el('p', { class: 'muted' }, 'Nobody in the party can wear this.'),
    can.map(({ pc, slots }) => el('section', { class: 'compare-member' },
      el('h3', {}, `${pc.isPet ? '🐾 ' : ''}${pc.name}`, el('span', { class: 'muted small-text' }, pc.isPet ? ' · pet' : '')),
      el('div', { class: 'swap-list' }, slots.map((x) => option(pc, x))))),
    cannot.length > 0 && el('p', { class: 'muted small-text' }, `Can't wear it now: ${cannot.map(({ pc, slots }) => `${pc.name} (${slots[0].pv.error})`).join('; ')}.`));
}

function shopView(game, view, edit, close) {
  const { db } = game;
  const info = game.currentShop();
  if (!info) return el('section', { class: 'panel-view' }, el('div', { class: 'bar' }, el('h2', {}, 'Shop'), el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('p', { class: 'muted' }, 'The shop is closed.'));
  const { npc, currency } = info;
  const money = (n) => el('span', { class: 'price' }, halfIcon(db, { kind: 'items', id: currency }), String(n));
  const act = (fn, id) => { const err = fn(id); if (err) alertLine(err); };
  const tab = view.tab === 'sell' && info.buys ? 'sell' : 'buy';
  const setTab = (t) => { view.tab = t; game.refresh(); };
  const pct = Math.round((info.factor / (info.haggle?.buy || 1) - 1) * 100); // reputation and the zone (Haggling shown on its own)
  const compare = (o) => { view.compare = { item: o.item, special: Boolean(o.special) }; game.refresh(); };
  // The Compare screen: one offer against what each character has equipped.
  const offer = view.compare && info.offers.find((o) => o.item === view.compare.item && Boolean(o.special) === view.compare.special);
  if (view.compare && !offer) view.compare = null;
  if (offer) {
    return el('section', { class: 'panel-view' },
      el('div', { class: 'bar' },
        icon(db, { kind: 'npcs', id: npc.id }),
        el('h2', {}, `${npc.name ?? npc.id}'s shop`),
        el('span', { class: 'shop-money' }, 'The party has ', money(info.have)),
        el('button', { class: 'small', onclick: close }, '✕ Close')),
      el('div', { class: 'scroll-area' }, shopCompare(game, view, offer, money,
        () => act((id) => game.buy(id, offer.special ? { special: true } : undefined), offer.item))));
  }
  const rows = tab === 'buy'
    ? (info.offers.length ? info.offers.flatMap((o, i) => o.special ? [
      // Special offers (one-off modified gear) come last, under their own heading.
      !info.offers[i - 1]?.special && el('h3', { class: 'shop-today shop-special' }, '✨ Special offers', el('span', { class: 'muted small-text' }, ' · one of each, today only')),
      specialOfferRow(game, o, money, () => act((id) => game.buy(id, { special: true }), o.item), () => compare(o)),
    ].filter(Boolean) : [
      // The rotating stock starts with a heading.
      o.today && !info.offers[i - 1]?.today && el('h3', { class: 'shop-today' }, "Today's wares", el('span', { class: 'muted small-text' }, ' · new stock tomorrow')),
      entryRow(game, 'items', o.item, edit,
      [(game.state.inventory[o.item] ?? 0) > 0 && el('span', { class: 'muted small-text' }, ` · the party has ${game.state.inventory[o.item]}`),
        o.left != null && el('span', { class: 'muted small-text' }, ` · ${o.left} in stock`)],
      db.items[o.item]?.type === 'gear' ? gearDetails(db, db.items[o.item]) : db.items[o.item]?.pattern ? patternLine(db, db.items[o.item]) : db.items[o.item]?.use && el('div', { class: 'use-line' }, describeUse(db.items[o.item], db)),
      el('span', { class: 'row-tools' }, money(o.price),
        db.items[o.item]?.type === 'gear' && el('button', { class: 'small', title: 'Compare with what the party has equipped', onclick: () => compare(o) }, 'Compare'),
        el('button', { class: 'small primary', disabled: Boolean(o.reason), title: o.reason ?? `Buy for ${formatPrice(db, o.price, currency)}`, onclick: () => act(game.buy, o.item) }, o.left === 0 ? 'Sold out' : 'Buy')))].filter(Boolean))
      : [el('p', { class: 'muted' }, 'Nothing for sale right now.')])
    : (info.sales.length ? [junkButton(game, money, act), ...info.sales.map((s) => entryRow(game, 'items', s.item, edit,
      s.count > 1 && el('span', { class: 'muted' }, ` ×${s.count}`), null,
      el('span', { class: 'row-tools' }, money(s.price),
        el('button', { class: 'small', onclick: () => act(game.sell, s.item) }, 'Sell'))))]
      : [el('p', { class: 'muted' }, 'The party has nothing this shop will buy.')]);
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      icon(db, { kind: 'npcs', id: npc.id }),
      el('h2', {}, `${npc.name ?? npc.id}'s shop`),
      el('span', { class: 'shop-money' }, 'The party has ', money(info.have)),
      el('button', { class: 'small', onclick: close }, '✕ Close'),
    ),
    el('div', { class: 'scroll-area' },
      npc.shop.greeting && el('p', { class: 'entry-desc' }, npc.shop.greeting),
      pct !== 0 && el('p', { class: pct < 0 ? 'small-text log-reward' : 'small-text log-hurt' },
        pct < 0 ? `The party's reputation with ${label(db.factions?.[npc.faction], npc.faction)} earns ${-pct}% off.` : `${label(db.factions?.[npc.faction], npc.faction)} distrusts the party: prices are ${pct}% higher.`),
      info.haggle?.level > 0 && el('p', { class: 'small-text log-reward' }, `🤝 Haggling ${info.haggle.level}: ${Math.round((1 - info.haggle.buy) * 100)}% off what the party buys, ${Math.round((info.haggle.sell - 1) * 100)}% more for what it sells.`),
      info.buys && el('div', { class: 'pc-tabs' },
        el('button', { class: tab === 'buy' ? 'tab active' : 'tab', onclick: () => setTab('buy') }, 'Buy'),
        el('button', { class: tab === 'sell' ? 'tab active' : 'tab', onclick: () => setTab('sell') }, `Sell (${Math.round((npc.shop.sellRate ?? 0.5) * 100)}% of value)`)),
      entryList(rows)));
}

// ---- The Auction House ----

/** "23h 5m" (or "under a minute"). */
function untilText(ms) {
  if (ms <= 60_000) return 'under a minute';
  const m = Math.floor(ms / 60_000); const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** An item as listed or mailed: its icon, name, count and (for a gear piece) what it does. */
function auctionItem(db, pkg) {
  const base = db.items?.[pkg?.id];
  const rarity = rarityOf(base);
  let details = null;
  if (base?.type === 'gear') {
    const def = applyModifiers(db, { ...base, name: pkg.name, sockets: (pkg.piece?.sockets ?? []).map((x) => x.color) }, pkg.piece?.mods ?? []);
    details = gearDetails(db, def, pkg.piece ? { ...pkg.piece, base: pkg.id } : null);
  }
  return {
    pic: base ? clickableIcon(db, pkg.id) : el('span', { class: 'icon' }, '❔'),
    name: el('span', {}, el('span', { style: `color: ${rarity.color}` }, pkg?.name ?? pkg?.id ?? '?'), pkg?.count > 1 && el('span', { class: 'muted' }, ` ×${pkg.count}`),
      pkg?.piece?.broken && el('span', { class: 'muted small-text' }, ' (broken)')),
    details,
  };
}

/** The Auction House: Browse (other players' lots), Sell, My Auctions, and the Mailbox. */
function auctionView(game, auction, view, close) {
  const { db } = game;
  const v = auction.view;
  const me = game.state.auctionId;
  const tab = view.tab ?? 'browse';
  const setTab = (t) => { view.tab = t; game.refresh(); };
  const money = (n) => el('span', { class: 'price' }, halfIcon(db, { kind: 'items', id: mainCurrency(db) }), String(n));
  const busy = (fn) => async (e) => { e?.target && (e.target.disabled = true); const err = await fn(); if (err) alertLine(err); };
  view.drafts ??= {};
  const numInput = (key, value, min = 1) => el('input', { type: 'number', min: String(min), step: '1', class: 'small-input', value: String(view.drafts[key] ?? value), oninput: (e) => { view.drafts[key] = e.target.value; } });
  const draft = (key, fallback) => Math.floor(Number(view.drafts[key] ?? fallback));
  const left = (l) => closesAt(l) - v.now;
  const lot = (l, controls, note = null) => {
    const it = auctionItem(db, l.item);
    return el('li', { class: 'entry-top' }, it.pic,
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, it.name, el('span', { class: 'muted small-text' }, ` · from ${withTitle(l.seller.name, l.seller.title)}`)),
        el('div', { class: 'small-text' },
          l.high ? [`Highest bid: `, money(l.high.amount), ` by ${l.high.pid === me ? 'the party' : withTitle(l.high.name, l.high.title)} · ${l.bids} bid${l.bids === 1 ? '' : 's'}`] : ['No bids yet · starts at ', money(l.startPrice)]),
        el('div', { class: 'muted small-text' }, `The gavel falls in ${untilText(left(l))} unless someone bids.`),
        note, it.details),
      controls);
  };

  const mine = v.listings.filter((l) => l.seller.pid === me);
  const others = v.listings.filter((l) => l.seller.pid !== me);
  const leading = others.filter((l) => l.high?.pid === me);
  let rows;
  if (tab === 'browse') {
    rows = others.length ? others.map((l) => lot(l, auction.canWrite && el('span', { class: 'row-tools' },
      numInput(`bid:${l.id}`, minBid(l), minBid(l)),
      el('button', { class: 'small primary', onclick: busy(() => auction.bid(l.id, draft(`bid:${l.id}`, minBid(l)))) }, l.high?.pid === me ? 'Raise' : 'Bid')),
      l.high?.pid === me && el('div', { class: 'small-text log-reward' }, 'The party has the highest bid.')))
      : [el('p', { class: 'muted' }, v.loading ? 'Reading the board…' : 'No other lots are up for auction right now.')];
  } else if (tab === 'sell') {
    const items = auctionables(db, game.state);
    rows = [
      el('p', { class: 'small-text muted' }, `Set a starting price. Each lot runs until a full real-world day passes without a new bid, then goes to the highest bidder. With no bids, it comes back. The house keeps ${Math.round(HOUSE_CUT * 100)}% of each sale. Up to ${MAX_LISTINGS} lots at once.`),
      ...(items.length ? items.map((x) => {
        const count = () => (x.count > 1 ? draft(`n:${x.id}`, x.count) : 1);
        const suggested = Math.max(1, Math.round(Number(db.items[x.id]?.value ?? 1) * count())); // the item's value
        return entryRow(game, 'items', x.id, null, x.count > 1 && el('span', { class: 'muted' }, ` ×${x.count}`), null,
          el('span', { class: 'row-tools auction-sell' },
            x.count > 1 && [el('span', { class: 'muted small-text' }, 'How many'), numInput(`n:${x.id}`, x.count)],
            el('span', { class: 'muted small-text' }, 'Start at'), numInput(`p:${x.id}`, suggested),
            el('button', { class: 'small primary', disabled: !auction.canWrite || null, onclick: busy(() => auction.post(x.id, count(), draft(`p:${x.id}`, suggested))) }, 'Post')));
      })
        : [el('p', { class: 'muted' }, 'The party has nothing it can auction.')]),
    ];
  } else if (tab === 'mine') {
    rows = [
      el('h3', {}, "The party's lots"),
      ...(mine.length ? mine.map((l) => lot(l, el('span', { class: 'row-tools' },
        !l.high && auction.canWrite && el('button', { class: 'small', onclick: busy(() => auction.cancel(l.id)) }, 'Withdraw')),
        l.high && el('div', { class: 'small-text log-reward' }, `If it sells now: ${sellerShare(l.high.amount)} gold after the house's cut.`)))
        : [el('p', { class: 'muted' }, 'The party has nothing up for auction.')]),
      el('h3', {}, 'Leading bids'),
      ...(leading.length ? leading.map((l) => lot(l, null)) : [el('p', { class: 'muted' }, 'The party is not the highest bidder on anything.')]),
    ];
  } else {
    rows = v.mail.length ? [
      ...v.mail.map((m) => { const it = m.item ? auctionItem(db, m.item) : null;
        return el('li', {}, it?.pic ?? halfIcon(db, { kind: 'items', id: mainCurrency(db) }), el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, m.text), m.gold > 0 && el('div', { class: 'small-text' }, money(m.gold)))); }),
      auction.canWrite && el('li', {}, el('button', { class: 'primary', onclick: busy(() => auction.collectAll()) }, '📬 Collect everything')),
    ] : [el('p', { class: 'muted' }, 'The mailbox is empty. Won lots, sale money, refunds and returned items wait here.')];
  }
  if (v.message) { const msg = v.message; v.message = null; setTimeout(() => alertLine(msg), 0); }
  const where = { server: 'Every character on this game server trades here.', shared: auction.canWrite ? 'Everyone playing this playtest trades here.' : "Everyone playing this playtest trades here, but this account can only look: the playtest doesn't let it trade.", local: 'No game server: only the characters saved in this browser trade here.' }[auction.kind] ?? 'Opening the Auction House…';
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      el('span', { class: 'icon' }, '🔨'),
      el('h2', {}, 'The Auction House'),
      el('span', { class: 'shop-money' }, 'The party has ', money(goldOf(db, game.state))),
      el('button', { class: 'small', title: 'Read the board again', onclick: () => auction.refresh() }, '↻'),
      el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('div', { class: 'scroll-area' },
      el('p', { class: 'small-text muted' }, where),
      v.error && el('p', { class: 'small-text log-hurt' }, v.error),
      el('div', { class: 'pc-tabs' },
        el('button', { class: tab === 'browse' ? 'tab active' : 'tab', onclick: () => setTab('browse') }, `Browse (${others.length})`),
        el('button', { class: tab === 'sell' ? 'tab active' : 'tab', onclick: () => setTab('sell') }, 'Sell'),
        el('button', { class: tab === 'mine' ? 'tab active' : 'tab', onclick: () => setTab('mine') }, `My Auctions (${mine.length})`),
        el('button', { class: tab === 'mail' ? 'tab active' : 'tab', onclick: () => setTab('mail') }, `Mailbox${v.mail.length ? ` (${v.mail.length})` : ''}`)),
      entryList(rows)));
}

/** Shop Sell tab: one button that sells every item whose only use is its price (sell-only loot), listed in its tooltip. */
function junkButton(game, money, act) {
  const j = game.junkSales();
  const list = j.lines.map((l) => `${game.db.items[l.item]?.name ?? l.item}${l.count > 1 ? ` ×${l.count}` : ''}`).join(', ');
  return el('div', { class: 'junk-row' },
    el('button', { class: 'primary', disabled: !j.count, title: j.count ? `Sells: ${list}` : 'Nothing in the pack is only good for selling.',
      onclick: () => act(game.sellJunk) },
      '🪙 Sell all useless items', el('span', { class: 'cost' }, j.count ? `${j.count} item${j.count === 1 ? '' : 's'}` : 'none')),
    j.count > 0 && el('span', { class: 'muted small-text' }, ' for ', money(j.total), ` · ${list}`));
}

/** "★ Elite" / "☠ Boss" label (null for normal monsters). With `about`, adds what the rank means. */
function rankBadge(rank, about = false) {
  const r = MONSTER_RANKS[rank];
  if (!r?.badge) return null;
  const text = about
    ? `${r.badge}: ×${r.multiplier} HP, MP, XP and level gains${r.extraHand ? `, +${r.extraHand} starting card${r.extraHand > 1 ? 's' : ''}` : ''}${r.extraDraw ? `, +${r.extraDraw} card per round` : ''}`
    : r.badge;
  return el('span', { class: `rank-badge rank-${rank}`, title: about ? null : `${r.label}: ×${r.multiplier} HP, MP, XP and level gains` }, text);
}

// ---- Skills ----

/** A character's TU with their own Rest button (party members can rest on their own). */
function pcTimeLine(game, pc) {
  const t = game.timeStatus(game.pcKeyOf(pc));
  const rest = game.restInfo(pc);
  return el('div', { class: 'tu-line' },
    el('span', { class: t.tu < 1 ? 'tu-chip empty' : 'tu-chip' }, `⏳ ${t.tu}/${t.max} TU`),
    el('span', { class: 'muted small-text' }, t.nextIn == null ? ' full' : ` · next in ${formatWait(t.nextIn)}`),
    el('button', { class: 'small', disabled: !rest.ok, title: rest.reason ?? `Heals only this character${rest.cost ? ` for ${rest.cost} TU` : ' (free here)'}`,
      onclick: () => { const err = game.rest(game.pcKeyOf(pc)); if (err) alertLine(err); } }, '💤 Rest', el('span', { class: 'cost' }, rest.cost ? `${rest.cost} TU` : 'free')));
}

const skillName = (db, id) => db.skills?.[id]?.name ?? id;
/** A skill use's cost on a button: "2 TU", or "🎁 Free (2 today)" when a free use (freeUses.js) covers it. */
const tuLabel = (o) => (o?.free ? `🎁 Free (${o.freeLeft} today)` : `${o?.tu ?? 0} TU`);
const tuPhrase = (o, who = null) => (o?.free ? `a free use${who ? ` of ${who}'s` : ''}, ${o.freeLeft} left today; no TU` : `${o?.tu ?? 0} TU${who ? ` from ${who}` : ''}`);

/** Gathering here (location or encounter) and gathering from the last battle's remains (optionally for one skill). */
function skillButtons(game, only = null) {
  const { db } = game;
  const act = (fn) => { const err = fn(); if (err) alertLine(err); };
  const btn = (skillId, label, o, reason, onclick) => {
    const b = el('button', { class: `skill-btn${o?.free ? ' free-use' : ''}`, disabled: Boolean(reason), title: reason ?? `${skillName(db, skillId)} (level ${game.skillLevel(skillId).total})`, onclick },
      icon(db, { kind: 'skills', id: skillId }), label, el('span', { class: 'cost' }, tuLabel(o)));
    b.querySelector('.icon')?.classList.add('half');
    return b;
  };
  // On a character's own page: that character does it. (Not `game.pc`: the main screen's API has one too, the leader.)
  if (game.characterView) return [
    ...game.gatheringOptions().filter((o) => !only || o.skill === only).map((o) => { const b = btn(o.skill, `${o.point.label ?? skillName(db, o.skill)} · ${pct(o.odds)}`, o, o.reason, () => act(() => game.gather(o.key))); if (!o.reason) b.title = oddsTip(o); return b; }),
    ...game.remainsOptions().filter((o) => !only || o.skill === only).map((o) => btn(o.skill, `${skillName(db, o.skill)} (${o.count})`, o, o.reason, () => act(() => game.gatherRemains(o.skill)))),
  ];
  // In the story: any PC in the party who can do it (and has the TU) may; with several, the player picks who.
  const pcs = game.partyPcList();
  const rows = new Map(); // one button per gathering point / remains skill
  for (const pc of pcs) {
    const g = game.as(game.pcKeyOf(pc));
    for (const o of g.gatheringOptions()) {
      if (only && o.skill !== only) continue;
      const r = rows.get(`g:${o.key}`) ?? { skill: o.skill, label: o.point.label ?? skillName(db, o.skill), opt: new Map(), who: [], reasons: [], odds: new Map(), spot: o.spot, run: (p) => game.as(game.pcKeyOf(p)).gather(o.key) };
      r.opt.set(pc, o);
      if (o.reason) r.reasons.push(`${pc.name}: ${o.reason}`); else { r.who.push(pc); r.odds.set(pc, o.odds); }
      rows.set(`g:${o.key}`, r);
    }
    for (const o of g.remainsOptions()) {
      if (only && o.skill !== only) continue;
      const r = rows.get(`r:${o.skill}`) ?? { skill: o.skill, label: `${skillName(db, o.skill)} (${o.count})`, opt: new Map(), who: [], reasons: [], run: (p) => game.as(game.pcKeyOf(p)).gatherRemains(o.skill) };
      r.opt.set(pc, o);
      if (o.reason) r.reasons.push(`${pc.name}: ${o.reason}`); else r.who.push(pc);
      rows.set(`r:${o.skill}`, r);
    }
  }
  return [...rows.values()].flatMap((r) => {
    if (r.who.length <= 1) {
      const o = r.odds?.get(r.who[0]);
      const first = r.opt.get(r.who[0]) ?? [...r.opt.values()][0];
      const b = btn(r.skill, r.who.length ? `${r.label} · ${r.who[0].name}${o != null ? ` · ${pct(o)}` : ''}` : r.label, first, r.who.length ? null : r.reasons.join(' · '), () => act(() => r.run(r.who[0])));
      if (r.who.length) b.title = `${r.who[0].name} does it (${tuPhrase(first, r.who[0].name)})${o != null ? `. Spot level ${r.spot}: each find roll succeeds ${pct(o)} of the time.` : ''}`;
      return b;
    }
    // Several can: one full button each (skill, who, their odds, their cost).
    return r.who.map((pc) => {
      const o = r.opt.get(pc);
      const odds = r.odds?.get(pc);
      const b = btn(r.skill, `${r.label} · ${pc.name}${odds != null ? ` · ${pct(odds)}` : ''}`, o, null, () => act(() => r.run(pc)));
      b.title = `${pc.name} does it (${tuPhrase(o, pc.name)})${odds != null ? (o?.lock ? `. Lock level ${r.spot}: ${pct(odds)} to open it.` : `. Spot level ${r.spot}: each find roll succeeds ${pct(odds)} of the time.`) : ''}`;
      return b;
    });
  });
}

/** Tooltip for a gathering button: the spot's level and the odds of each find roll. */
const oddsTip = (o) => o.lock ? `Lock level ${o.spot}, Lockpicking ${o.level}: opens ${pct(o.odds)} of the time (70% at the lock's level, −12% per level below, +5% per level above; one try).` : `Spot level ${o.spot}, ${o.level >= o.spot ? `skill ${o.level}` : `skill ${o.level} (below the spot)`}: each find roll succeeds ${pct(o.odds)} of the time (70% at the spot's level, −20% per level below, +5% per level above).`;

/** Character page → Skills: every skill the character knows, by type, with what can be done with it now. */
function skillsTab(game, edit, view) {
  const { db } = game;
  if (view.crafting && db.skills[view.crafting]) return craftingPage(game, view.crafting, edit, view);
  // Known skills, plus any being learned from a trainer (shown with their progress, even before level 1).
  const training = game.skillTraining();
  const known = [...new Set([...game.knownSkills(), ...Object.keys(training).filter((id) => db.skills[id]), ...Object.keys(db.skills).filter((id) => db.skills[id].untrained)])];
  if (!known.length) {
    return el('div', { class: 'sheet' }, el('p', { class: 'muted' },
      'No skills yet. Learn them from skill trainers, skill potions or class abilities. Skills are used outside battle and cost time units (TU).'),
      pcTimeLine(game, game.pc));
  }
  return el('div', { class: 'sheet' },
    pcTimeLine(game, game.pc),
    Object.entries(SKILL_TYPES).map(([type, info]) => {
      const ids = known.filter((id) => skillType(db.skills[id]) === type);
      if (!ids.length) return null;
      return el('section', {}, el('h3', {}, `${info.icon} ${info.label}`), el('p', { class: 'muted small-text' }, info.about),
        ids.map((id) => skillCard(game, id, edit, view)));
    }));
}

function skillCard(game, id, edit, view) {
  const { db } = game;
  const skill = db.skills[id];
  const lv = game.skillLevel(id);
  const from = [lv.learned && `${lv.learned} learned`, lv.classes && `${lv.classes} from classes`, lv.gear && `+${lv.gear} from gear`, lv.buff && `+${lv.buff} from a potion (24 hours)`].filter(Boolean).join(', ');
  const type = skillType(skill);
  const act = (fn) => { const err = fn(); if (err) alertLine(err); };
  const prog = game.skillTraining()[id];
  const bar = prog && trainingBar(prog.paid, trainingTu(prog.level), prog.level);
  let body = null;
  if (lv.total === 0 && !skill.untrained) {
    body = el('p', { class: 'muted small-text' }, 'Not learned yet. Keep training with a trainer who teaches it to learn level 1.');
  } else if (skill.usedAt) {
    body = el('p', { class: 'muted small-text' }, skill.usedAt);
  } else if (type === 'gathering') {
    const here = skillButtons(game, id);
    body = here.length ? el('div', { class: 'row-tools' }, here) : el('p', { class: 'muted small-text' }, 'No gathering point for this skill here. Look for one at locations and encounters.');
  } else if (type === 'combatGathering') {
    const r = game.remainsOptions().find((o) => o.skill === id);
    body = r ? el('button', { class: 'small primary', disabled: Boolean(r.reason), title: r.reason, onclick: () => act(() => game.gatherRemains(id)) }, `Gather from ${r.count} (${tuLabel(r)})`)
      : el('p', { class: 'muted small-text' }, 'Use it right after winning a battle against suitable creatures.');
  } else if (type === 'crafting') {
    const n = game.recipeCounts(id);
    body = el('div', { class: 'row-tools' },
      el('span', { class: 'small-text' }, `📜 ${n.known} recipe${n.known === 1 ? '' : 's'} known · ${n.ready} can be made with what's in the pack`),
      el('button', { class: 'small primary', onclick: () => { view.crafting = id; game.refresh(); } }, `🔨 Craft`));
  } else if (type === 'passive') {
    body = id === 'leadership' ? leadershipLine(game, game.pc) ?? el('p', { class: 'muted small-text' }, 'Always on.') : el('p', { class: 'muted small-text' }, 'Always on.');
  } else if (skill.use?.effects?.some((e) => e?.type === 'trackQuarry')) {
    // Tracking: pick a creature that hunts this zone, then try to find it.
    const base = game.skillUseInfo(id);
    const list = base.quarry ?? [];
    if (!list.includes(view.trackTarget)) view.trackTarget = list[0] ?? null;
    const u = view.trackTarget ? game.skillUseInfo(id, { target: view.trackTarget }) : base;
    body = el('div', { class: 'row-tools' },
      list.length ? el('select', { onchange: (e) => { view.trackTarget = e.target.value; game.refresh(); } },
        list.map((m) => el('option', { value: m, selected: m === view.trackTarget }, `${db.monsters[m]?.rank === 'elite' ? '★ ' : ''}${db.monsters[m]?.name ?? m}`))) : null,
      el('span', { class: 'muted small-text' }, `${Math.round(u.chance * 100)}% chance · ${tuLabel(u)}`),
      el('button', { class: 'small primary', disabled: Boolean(u.reason), title: u.reason, onclick: () => act(() => game.useSkill(id, { target: view.trackTarget })) }, 'Track'));
  } else {
    const u = game.skillUseInfo(id);
    body = el('div', { class: 'row-tools' },
      el('span', { class: 'muted small-text' }, `${Math.round(u.chance * 100)}% chance · ${tuLabel(u)}${u.mp ? ` · ${u.mp} MP` : ''}`),
      el('button', { class: 'small primary', disabled: Boolean(u.reason), title: u.reason, onclick: () => act(() => game.useSkill(id)) }, 'Use'));
  }
  const openCraft = type === 'crafting' && lv.total > 0 ? () => { view.crafting = id; game.refresh(); } : null;
  return el('article', { class: openCraft ? 'skill-card clickable-card' : 'skill-card', title: openCraft ? `Open ${skill.name ?? id} crafting` : null,
    onclick: openCraft ? (e) => { if (!e.target.closest('button, a, select, input, .edit-btn')) openCraft(); } : null },
    el('div', { class: 'class-head' },
      icon(db, { kind: 'skills', id }),
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, skill.name ?? id, el('span', { class: 'muted' }, ` · level ${lv.total}`), from && el('span', { class: 'muted small-text' }, ` (${from})`)),
        skill.description && el('div', { class: 'entry-desc' }, skill.description)),
      edit && editButton(() => edit('skills', id))),
    bar,
    body,
    freeUsesLine(game, id));
}

/** "🎁 2 of 3 free uses left today (Harefoot Anklet 1, Class abilities 2)", for skills with free uses (freeUses.js). */
function freeUsesLine(game, id) {
  const f = game.freeUses?.(id);
  if (!f?.max) return null;
  return el('div', { class: 'free-uses small-text', title: 'Free uses cost no TU. They come back each game day.' },
    `🎁 ${f.left} of ${f.max} free use${f.max === 1 ? '' : 's'} left today (${f.sources.map((s) => `${s.label} ${s.n}`).join(', ')})`);
}

/** A broken piece someone in the party can repair: 🔧 Repair, by the PC with the best chance (works on companions' gear too). */
function repairButton(game, id) {
  const b = game.bestRepairer(id);
  if (!b.pc && !b.skilled) return null; // nobody in the party knows how
  const tip = b.pc ? `${b.pc.name} repairs it: ${Math.round(b.info.chance * 100)}% (${b.info.tu} TU from ${b.pc.name})` : b.reason;
  return el('button', { class: 'small primary keep-enabled', disabled: !b.pc, title: tip,
    onclick: () => stayOrStory(game, () => game.repairWithBest(id)) },
    '🔧 Repair', b.pc && el('span', { class: 'cost' }, `${Math.round(b.info.chance * 100)}%`));
}

/** The crafting page for one skill: the recipes this character knows, then broken gear this skill repairs. */
function craftingPage(game, skillId, edit, view) {
  const { db } = game;
  const skill = db.skills[skillId];
  const lv = game.skillLevel(skillId);
  const n = game.recipeCounts(skillId);
  return el('div', { class: 'sheet crafting-page' },
    el('div', { class: 'row-tools' },
      el('button', { class: 'small', onclick: () => { delete view.crafting; game.refresh(); } }, '← Skills'),
      icon(db, { kind: 'skills', id: skillId }),
      el('h3', { class: 'grow' }, `${skill.name ?? skillId}`, el('span', { class: 'muted' }, ` · level ${lv.total} · ${n.known} recipe${n.known === 1 ? '' : 's'} known, ${n.ready} ready`)),
      edit && editButton(() => edit('skills', skillId))),
    pcTimeLine(game, game.pc),
    craftingList(game, skillId, view),
    repairList(game, skillId));
}

/** The recipes a character knows for a crafting skill, each with components, optional extras, odds and a Craft button. */
function craftingList(game, skillId, view) {
  const { db, state } = game;
  const patterns = game.patternsFor(skillId);
  if (!patterns.length) return el('p', { class: 'muted small-text' }, `${game.pc.name} doesn't know any recipes for this skill yet. Recipes are items: find or buy one, then use it from the pack to learn it.`);
  view.craft ??= {};
  return el('div', { class: 'pattern-list' }, patterns.map((pid) => {
    if (db.items[pid]?.pattern?.enchant) return enchantRow(game, pid, view);
    if (db.items[pid]?.pattern?.cut) { // a cut pattern with no stone of its tier in the pack
      const p = db.items[pid].pattern;
      return el('div', { class: 'pattern-row' }, el('div', { class: 'class-head' }, icon(db, { kind: 'items', id: pid }),
        el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, db.items[pid].name, el('span', { class: 'muted small-text' }, ` · needs level ${p.level ?? 1}`)),
          el('div', { class: 'muted small-text' }, `✂️ No tier-${p.tier ?? 1} stones to cut in the pack (${stonesFor(db, p).map((sid) => db.items[sid]?.name ?? sid).join(', ')}).`))));
    }
    const chosen = view.craft[pid] ?? [];
    const info = game.craftInfo(pid, chosen);
    const result = db.items[info.pattern.result];
    const toggle = (i) => { view.craft[pid] = chosen.includes(i) ? chosen.filter((x) => x !== i) : [...chosen, i]; game.refresh(); };
    const have = (item, need) => el('span', { class: (state.inventory[item] ?? 0) >= need ? 'have-ok' : 'have-missing' },
      `${db.items[item]?.name ?? item} ${state.inventory[item] ?? 0}/${need}`);
    return el('div', { class: 'pattern-row' },
      el('div', { class: 'class-head' },
        icon(db, { kind: 'items', id: info.pattern.result }),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' }, result ? itemChip(db, info.pattern.result, { wrap: true }) : info.pattern.result, (info.pattern.count ?? 1) > 1 ? ` ×${info.pattern.count}` : '',
            el('span', { class: 'muted small-text' }, ` · ${info.pattern.cutting ? `✂️ ${db.items[info.pattern.cutPattern]?.name?.replace(/^Pattern: /, '') ?? 'Cut a gem'}` : db.items[pid]?.name ?? pid} · needs level ${info.need}`)),
          el('div', { class: 'small-text' }, 'Components: ', (info.pattern.components ?? []).map((c, i) => [i ? ', ' : '', have(c.item, (c.count ?? 1))])),
          info.optional.length > 0 && el('div', { class: 'small-text optional-list' }, 'Optional: ', info.optional.map((o) => el('label', { class: 'optional' },
            el('input', { type: 'checkbox', checked: o.on, disabled: !o.on && o.have < (o.count ?? 1), onchange: () => toggle(o.index) }),
            ` ${db.items[o.item]?.name ?? o.item} ×${o.count ?? 1} (${o.have}) → ${optionalEffect(db, o)}`))),
          craftOddsLine(info)),
        el('button', { class: 'primary', disabled: Boolean(info.reason), title: info.reason ?? (info.free ? `A free use: no TU (${info.freeLeft} left today)` : `Spend ${info.tu} TU`), onclick: () => stayOrStory(game, () => game.craft(pid, chosen)) }, // what was made shows in a popup
          'Craft', el('span', { class: 'cost' }, tuLabel(info)))));
  }));
}

/** A craft's odds (craftOdds): success (masterwork / extra charge), fail keeping or losing the components, and a
 *  warning when the pattern is above the crafter's skill. */
function craftOddsLine(info, note = null) {
  const o = info.odds;
  const pc = (x) => `${Math.round(x * 1000) / 10}%`;
  const mw = info.mwKind === 'charge' ? 'extra charge' : info.pattern?.enchant ? 'masterwork (×1.5)' : 'masterwork';
  return el('div', { class: 'small-text craft-odds' },
    el('span', { class: 'odds-good' }, `${pc(o.success)} success`),
    info.mwKind && el('span', { class: 'muted' }, ` (${pc(o.masterwork)} ${mw})`),
    el('span', { class: 'muted' }, ` · ${pc(o.keep)} fail, components kept`),
    o.loss > 0 && el('span', { class: 'odds-bad' }, ` · ${pc(o.loss)} fail, components lost`),
    info.station?.level > 0 && el('div', { class: 'odds-good' }, `🔥 ${info.station.name}: +${info.station.level} skill${info.station.masterwork ? `, +${pc(info.station.masterwork)} masterwork` : ''}`),
    info.level < info.need && el('div', { class: 'odds-bad' }, `⚠ Above ${info.level > 0 ? 'their' : 'the'} skill (level ${info.level} of ${info.need}): every level short costs 10% success and risks the components.`),
    note && el('div', { class: 'muted' }, note));
}

/** An enchanting pattern: pick a piece of gear, see the odds (lower for every modifier it already has), Enchant. */
function enchantRow(game, pid, view) {
  const { db, state } = game;
  const pattern = db.items[pid].pattern;
  const mod = db.gearModifiers?.[pattern.enchant];
  view.enchant ??= {};
  const targets = game.enchantTargets(pid);
  if (!targets.some((t) => t.id === view.enchant[pid])) view.enchant[pid] = targets[0]?.id ?? null;
  const piece = view.enchant[pid];
  const info = game.enchantInfo(pid, piece);
  const have = (item, need) => el('span', { class: (state.inventory[item] ?? 0) >= need ? 'have-ok' : 'have-missing' },
    `${db.items[item]?.name ?? item} ${state.inventory[item] ?? 0}/${need}`);
  const where = mod?.slots?.length ? mod.slots.map((x) => x.replace('_', ' ')).join(', ') : 'any gear';
  const odds = info ? craftOddsLine(info, info.existing ? `it already has ${info.existing} modifier${info.existing === 1 ? '' : 's'}: success ×${info.penalty}` : null) : '';
  return el('div', { class: 'pattern-row' },
    el('div', { class: 'class-head' },
      icon(db, { kind: 'items', id: pid }),
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, `${mod?.icon ?? '✨'} ${mod?.name ?? pattern.enchant}`, el('span', { class: 'muted small-text' }, ` · ${db.items[pid]?.name ?? pid} · needs level ${info?.need ?? pattern.level} · ${where}`)),
        mod?.description && el('div', { class: 'small-text muted' }, mod.description),
        el('div', { class: 'small-text' }, 'Components: ', (pattern.components ?? []).map((c, i) => [i ? ', ' : '', have(c.item, c.count ?? 1)])),
        targets.length
          ? el('label', { class: 'small-text' }, 'Enchant: ', el('select', { onchange: (e) => { view.enchant[pid] = e.target.value; game.refresh(); } },
            targets.map((t) => el('option', { value: t.id, selected: t.id === piece },
              `${db.items[t.id]?.name ?? t.id}${t.where === 'pack' ? '' : ` (${t.where})`}${state.gear[t.id].mods?.length ? ` · ${state.gear[t.id].mods.length} modifier${state.gear[t.id].mods.length === 1 ? '' : 's'}` : ''}`))))
          : el('div', { class: 'muted small-text' }, `The party has no ${where} this fits.`),
        targets.length > 0 && el('div', { class: 'muted small-text' }, odds)),
      el('button', { class: 'primary', disabled: !info || Boolean(info.reason), title: info?.reason ?? `Spend ${info?.tu} TU`,
        onclick: () => stayOrStory(game, () => game.enchant(pid, piece)) },
        'Enchant', el('span', { class: 'cost' }, info ? tuLabel(info) : '1 TU'))));
}

/** Broken gear the party owns that this crafting skill repairs, each with its odds and a Repair button. */
function repairList(game, skillId) {
  const { db, state } = game;
  const equipped = [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})].flatMap((pc) => Object.values(pc?.equipment ?? {}));
  const broken = Object.entries(state.gear ?? {}).filter(([id, p]) => p.broken
    && ((state.inventory[id] ?? 0) > 0 || equipped.includes(id)) && repairSkillOf(db, db.items[p.base]) === skillId);
  if (!broken.length) return null;
  return el('div', { class: 'pattern-list repair-list' }, el('h4', {}, '🔧 Repairs'), broken.map(([id]) => {
    const r = game.repairInfo(id);
    return el('div', { class: 'pattern-row' },
      el('div', { class: 'class-head' },
        clickableIcon(db, id),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' }, el('button', { class: 'link-btn', onclick: () => openItemPopup(id) }, db.items[id]?.name ?? id),
            el('span', { class: 'muted small-text' }, ` · Taint ${effectiveTaint(db, state.gear[id])}${equipped.includes(id) ? ' · equipped' : ''}`)),
          el('div', { class: 'muted small-text' }, `${Math.round(r.chance * 100)}% success · a failure costs only TU, but 1 in 100 failures destroys it`)),
        el('button', { class: 'primary', disabled: Boolean(r.reason), title: r.reason ?? `Spend ${r.tu} TU`, onclick: () => stayOrStory(game, () => game.repair(id)) },
          'Repair', el('span', { class: 'cost' }, `${r.tu} TU`))));
  }));
}

function optionalEffect(db, o) {
  const parts = describeBonusParts(o.bonuses, 1, SHORT);
  if (o.charges) parts.push(`+${o.charges} charge${o.charges === 1 ? '' : 's'}`);
  const mod = o.modifier && db.gearModifiers?.[o.modifier];
  if (mod) parts.unshift(`${mod.icon ?? ''} ${mod.name}: ${mod.description ?? ''}`.trim());
  if (o.sockets) parts.push(`+${o.sockets} gem socket${o.sockets === 1 ? '' : 's'}`);
  if (o.useCost) parts.push(`${o.useCost} AP to use`);
  if (o.potency) parts.push(`+${Math.round(o.potency * 100)}% healing / MP`);
  if (o.buffDuration) parts.push(`its buffs last ${Math.round(o.buffDuration * 100)}% longer`);
  if (o.extraCount) parts.push(`makes ${o.extraCount} more`);
  if (o.breakResist) parts.push(`${Math.round(o.breakResist * 100)}% less likely to break`);
  if (o.taintResist) parts.push(`ignores ${o.taintResist} Taint`);
  if (o.randomModifier) parts.push('✨ a random enchantment');
  const pct = (x) => `${x > 0 ? '+' : '−'}${Math.round(Math.abs(x) * 1000) / 10}%`;
  if (o.success) parts.push(`${pct(o.success)} success`);
  if (o.masterwork) parts.push(`${pct(o.masterwork)} masterwork`);
  if (o.loss) parts.push(`${pct(o.loss)} chance to lose the components`);
  if (o.extra) parts.push(`${pct(o.extra)} chance of one more`);
  return `${o.name ? `"${o.name}" ` : ''}${parts.join(', ') || 'a better result'}`;
}

/** "Pattern (Alchemy 1): makes Healing Draught from Herb ×3" for pattern items in lists. */
function patternLine(db, item, { chip = true } = {}) {
  const p = item.pattern;
  if (!p) return null;
  const comps = (p.components ?? []).map((c) => `${db.items?.[c.item]?.name ?? c.item} ×${c.count ?? 1}`).join(', ');
  const opt = (p.optional ?? []).length ? ` · optional: ${(p.optional ?? []).map((o) => db.items?.[o.item]?.name ?? o.item).join(', ')}` : '';
  if (p.cut) {
    const stones = stonesFor(db, p).map((sid) => db.items[sid]?.name?.replace(/^Uncut /, '') ?? sid);
    return [el('div', { class: 'use-line' }, `✂️ ${skillName(db, p.skill)} ${p.level ?? 1}: the ${p.cut} cut for tier-${p.tier ?? 1} stones (${stones.join(', ')})`), recipeKnownBy(item)];
  }
  if (p.enchant) {
    const m = db.gearModifiers?.[p.enchant];
    return [el('div', { class: 'use-line' }, `🔮 ${skillName(db, p.skill)} ${p.level ?? 1}: adds ${m?.icon ?? ''} ${m?.name ?? p.enchant} to ${m?.slots?.length ? m.slots.map((x) => x.replace('_', ' ')).join(', ') + ' gear' : 'any gear'}, from ${comps}`), recipeKnownBy(item)];
  }
  return [el('div', { class: 'use-line' }, `📐 ${skillName(db, p.skill)} ${p.level ?? 1}: makes `, chip ? resultChip(db, p.result) : (db.items?.[p.result]?.name ?? p.result), ` from ${comps}${opt}`), recipeKnownBy(item)];
}

/** The party's own characters (in the party or waiting) who have already learned this recipe. */
export function recipeKnowers(state, itemId) {
  if (!state) return [];
  return [state.player, ...Object.values(state.companions ?? {})].filter((pc) => pc && !pc.npc && !pc.isPet && (pc.recipes ?? []).includes(itemId));
}

/** "Known by: …" for a recipe's tooltip and details. */
function recipeKnownBy(item) {
  const state = liveState();
  if (!state || !item?.id) return null;
  const who = recipeKnowers(state, item.id);
  return el('div', { class: 'tip-text known-by' }, who.length ? `📖 Known by: ${who.map((pc) => pc.name).join(', ')}` : '📖 Nobody knows it yet.');
}

/** What a recipe makes, for inside a tooltip: name, rarity, description and what it does. */
function resultSummary(db, id, enchant = null) {
  if (enchant) {
    const m = db.gearModifiers?.[enchant];
    return m && el('div', { class: 'tip-result' }, el('div', { class: 'tip-text muted' }, '🔮 Adds:'), el('div', { class: 'tip-title' }, `${m.icon ?? ''} ${m.name}`), el('div', { class: 'tip-text' }, m.description ?? ''));
  }
  const item = db.items?.[id];
  if (!item) return null;
  const rarity = rarityOf(item);
  const details = item.type === 'gear' ? gearDetails(db, item) : item.use ? el('div', { class: 'use-line' }, describeUse(item, db)) : null;
  return el('div', { class: 'tip-result' },
    el('div', { class: 'tip-text muted' }, '📐 Makes:'),
    el('div', { class: 'tip-title', style: `color: ${rarity.color}` }, item.name ?? id, el('span', { class: 'tip-text muted' }, ` · ${rarity.label}${item.slot ? ` · ${item.slot.replace('_', ' ')}` : ''}`)),
    item.description && el('div', { class: 'tip-text' }, item.description),
    details);
}

/** A recipe's product: its name (rarity-coloured) with the whole item in a tooltip on hover, focus or tap. */
function resultChip(db, id) { return itemChip(db, id); }

/**
 * An item's name (rarity-coloured) with the whole item in a tooltip on hover, focus or tap. Options: piece (a gear
 * piece's own state: sockets and gems), wrap (the name may wrap, for narrow rows), extra (more tooltip lines).
 */
function itemChip(db, id, { piece = null, wrap = false, extra = null } = {}) {
  const item = db.items?.[id];
  if (!item) return id;
  const rarity = rarityOf(item);
  const pic = icon(db, { kind: 'items', id });
  pic.classList.add('inline-icon');
  pic.removeAttribute('title');
  return el('span', { class: `item-chip${wrap ? ' wrap' : ''}`, tabindex: '0', style: `color: ${rarity.color}`, 'aria-label': `${item.name ?? id}: show the item`, onclick: (ev) => ev.stopPropagation() },
    pic, item.name ?? id, itemPop(db, id, { piece, extra }));
}

/** The tooltip body for an item (inside an .item-chip or a .gear-card): name, rarity, description and what it does. */
let popState = null; // the game state, for tooltips that mention it (which gear loadouts a piece is in); set by render
/** "🍴 Eaten by: Ash 😍 Favorite · Brenna 🤢 Hated" for a food's tooltip and details (null if nobody has eaten it). */
function foodOpinionLine(state, id, { always = false } = {}) {
  const who = foodOpinions(state, id);
  if (!who.length) return always ? el('div', { class: 'tip-text food-opinions muted' }, '🍴 No one in the party has eaten it yet.') : null;
  return el('div', { class: 'tip-text food-opinions' }, '🍴 Eaten by: ',
    who.map(([name, op], i) => [i ? ' · ' : '', `${name} `, op ? el('b', { class: `food-op food-op-${op}` }, `${FOOD_OPINIONS[op].icon} ${FOOD_OPINIONS[op].label}`) : el('span', { class: 'muted' }, '(no opinion yet)')]));
}

function itemPop(db, id, { piece = null, extra = null } = {}) {
  const item = db.items?.[id];
  const rarity = rarityOf(item);
  const details = item.type === 'gear' ? gearDetails(db, item, piece) : item.pattern ? patternLine(db, item, { chip: false }) : item.use ? el('div', { class: 'use-line' }, describeUse(item, db)) : null;
  const title = piece?.broken ? (db.items[piece.base]?.name ?? String(item.name ?? id).replace(/ \(broken\)$/, '')) : (item.name ?? id); // one "Broken" is enough
  return el('span', { class: 'item-pop', role: 'tooltip' },
    el('div', { class: 'tip-title', style: `color: ${rarity.color}` }, title),
    el('div', { class: 'tip-text muted' }, `${rarity.label}${item.slot ? ` · ${item.slot.replace('_', ' ')}` : ''}`),
    piece?.broken && el('div', { class: 'broken-line' }, '💔 Broken: it gives nothing (bonuses, cards, attacks) until repaired.'),
    item.description && el('div', { class: 'tip-text' }, item.description),
    details,
    item.type === 'gear' && popState && (() => { // the gear loadouts (loadouts.js) this piece is part of
      const sets = loadoutsWith(popState, id);
      return sets.length ? el('div', { class: 'tip-text loadout-line' }, `🎒 In loadouts: ${sets.map((x) => `${x.name} (${x.who})`).join(', ')}`) : null;
    })(),
    isFood(item) && popState && foodOpinionLine(popState, id, { always: true }),
    extra);
}

/**
 * An equipped piece as a fixed-width card: icon, name and a one-line stat summary, with the full details in a
 * tooltip (hover, focus or tap). A broken piece is greyed out with a single "Broken" badge.
 */
function gearCard(db, state, id, notes = null) {
  const item = db.items?.[id];
  if (!item) return null;
  const piece = state.gear?.[id] ?? null;
  const broken = Boolean(piece?.broken);
  const rarity = rarityOf(item);
  const name = broken ? (db.items[piece.base]?.name ?? String(item.name ?? id).replace(/ \(broken\)$/, '')) : (item.name ?? id);
  const summary = [item.twoHanded && 'Two-handed', bonusSummary(item, SHORT, db)].filter(Boolean).join(' · ');
  const pic = icon(db, { kind: 'items', id });
  pic.removeAttribute('title');
  // Sockets at a glance; a tap or click opens the item's details, where its gems are inserted, swapped and removed.
  const sockets = piece?.sockets ?? [];
  const filled = sockets.filter((x) => x.gem).length;
  const socketLine = sockets.length ? `💎 ${filled}/${sockets.length} gem${sockets.length === 1 ? '' : 's'}` : null;
  return el('div', { class: `gear-card${broken ? ' broken' : ''}`, tabindex: '0', role: 'button', title: 'Details and gems', 'aria-label': `${name}: details and gems`,
    onclick: (ev) => { ev.stopPropagation(); openItemPopup(id); },
    onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openItemPopup(id); } } },
    pic,
    el('div', { class: 'gear-card-body' },
      el('div', { class: 'gear-card-name', style: broken ? '' : `color: ${rarity.color}` }, name),
      broken ? brokenBadge() : el('div', { class: 'gear-card-stats' }, summary || 'No bonuses'),
      (notes || socketLine) && el('div', { class: 'gear-card-notes' }, [socketLine, notes].filter(Boolean).join(' · '))),
    itemPop(db, id, { piece }));
}

// ---- Damage types ----

/**
 * A creature's damage-type stats: a table of the types with anything non-zero (supertype and "all" rows apply
 * to each matching type), and a fold-out with the full table.
 */
const PLAYER_DAMAGE_STAT_TEXT = {
  bonus: 'Flat extra damage on each hit dealt.',
  multiplier: 'Extra damage dealt, as a share (+10% = 10% more).',
  resistance: 'Less damage taken, as a share. Negative means extra damage taken.',
  reduction: 'Taken off the damage of each hit taken, after resistance.',
};

function damageSection(block, breakdown = null, weapon = null) {
  const rows = damageRows(block);
  const fmt = {
    bonus: (v) => (v ? `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v * 100) / 100)}` : '·'),
    multiplier: (v) => (v ? `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 1000) / 10}%` : '·'),
    resistance: (v) => (v ? `${v < 0 ? '−' : ''}${Math.round(Math.abs(v) * 1000) / 10}%` : '·'),
    reduction: (v) => (v ? `${Math.round(v * 100) / 100}` : '·'),
  };
  // A line's amount, signed ("+2", "−10%"); resistance and multiplier are shares.
  const lineFmt = (stat, v) => (stat === 'multiplier' || stat === 'resistance' ? pctSigned(v) : signed(v));
  const statCount = Object.keys(DAMAGE_STATS).length;
  const cell = (r, stat, i) => {
    const info = breakdown?.[r.key]?.[stat];
    const keyInfo = DAMAGE_KEYS[r.key];
    // Which other rows also count for hits of this type: a sub-type uses its supertype and "all".
    const shared = r.key === 'all' ? 'Counts for every damage type.'
      : DAMAGE_TYPES[r.key] ? `${keyInfo.label} hits also add the ${DAMAGE_KEYS[DAMAGE_TYPES[r.key].super].label} and All damage rows.`
      : `Counts for every ${keyInfo.label.toLowerCase()} type, on top of that type's own row.`;
    const effective = DAMAGE_TYPES[r.key] && modsFor(block, r.key)[stat];
    const tip = info && statTip(`${keyInfo.icon ?? ''} ${r.label} ${DAMAGE_STATS[stat].label.toLowerCase()}`.trim(), [
      ...info.lines.map((l) => [l.label, lineFmt(stat, l.amount)]),
      PLAYER_DAMAGE_STAT_TEXT[stat],
      shared,
      effective != null && effective !== r[stat] ? ['With those rows', fmt[stat](effective) === '·' ? '0' : fmt[stat](effective)] : null,
    ], info.lines.length ? (fmt[stat](r[stat]) === '·' ? '0' : fmt[stat](r[stat])) : null);
    if (tip && i >= statCount - 2) tip.classList.add('tip-left');
    return el('td', { class: [r[stat] ? null : 'muted', tip && 'has-tip tip-cell'].filter(Boolean).join(' ') || null,
      ...(tip ? { tabindex: '0', 'aria-label': `${r.label} ${DAMAGE_STATS[stat].label}: where it comes from` } : {}) }, fmt[stat](r[stat]), tip);
  };
  // Flat damage on weapon hits (gems like Onyx, some gear and buffs): added to the weapon roll, before the type rows.
  const weaponRow = weapon?.bonus ? el('tr', { class: 'weapon-hits' },
    el('th', {}, '⚔️ Weapon hits'),
    Object.keys(DAMAGE_STATS).map((stat, i) => {
      if (stat !== 'bonus') return el('td', { class: 'muted' }, '·');
      const tip = statTip('⚔️ Weapon hits bonus', [...weapon.lines.map((l) => [l.label, signed(l.amount)]),
        'Flat damage on every basic attack and attack card, added to the weapon roll (× STR) before damage types. Not on spells\' own damage or poisons: those use the All row.'], signed(weapon.bonus));
      if (i >= Object.keys(DAMAGE_STATS).length - 2) tip.classList.add('tip-left');
      return el('td', { class: 'has-tip tip-cell', tabindex: '0', 'aria-label': 'Weapon hits bonus: where it comes from' }, fmt.bonus(weapon.bonus), tip);
    })) : null;
  const table = (list, withWeapon = true) => el('table', { class: 'stats damage-table' },
    el('tr', {}, el('th', {}, 'Type'), Object.entries(DAMAGE_STATS).map(([k, s]) => el('th', { title: s.about }, s.label))),
    withWeapon && weaponRow,
    list.map((r) => el('tr', { class: r.resistance < 0 ? 'vulnerable' : null },
      el('th', {}, `${DAMAGE_KEYS[r.key]?.icon ?? ''} ${r.label}`),
      Object.keys(DAMAGE_STATS).map((s, i) => cell(r, s, i)))));
  const all = Object.keys(DAMAGE_KEYS).map((key) => rows.find((r) => r.key === key) ?? { key, label: DAMAGE_KEYS[key].label, bonus: 0, multiplier: 0, resistance: 0, reduction: 0 });
  return el('section', { class: 'damage-types' },
    el('h3', {}, 'Damage types'),
    rows.length || weaponRow ? table(rows) : el('p', { class: 'muted small-text' }, 'No damage-type bonuses, resistances or weaknesses.'),
    el('details', {}, el('summary', { class: 'small-text muted' }, 'Show all damage types'), table(all, false),
      el('p', { class: 'field-help' }, `Bonus and Multiplier raise damage dealt; Resistance (a share) and Reduction (flat) lower damage taken. Physical/Magical/All rows apply to each matching type.${breakdown ? ' Hover or tap a number to see where it comes from.' : ''}`)));
}

// ---- Stances ----

/** A small chip with the creature's current stance (Balanced is shown too, so everyone has one). */
function stanceBadge(db, id) {
  const st = id && db.stances?.[id];
  if (!st) return null;
  return el('span', { class: `stance-badge${st.rules?.bad ? ' bad' : ''}${st.basic ? '' : ' special'}`, title: `${st.name ?? id} stance: ${st.description ?? ''}` }, `${st.icon ?? '🔀'} ${st.name ?? id}`);
}

// ---- Admin settings ----

/** Admin → Settings: game-wide options stored in game.json (start and respawn locations). */
function settingsView(game, admin, close) {
  const { db } = game;
  const locations = Object.values(db.locations ?? {}).sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
  const option = (loc, selected) => el('option', { value: loc.id, selected: loc.id === selected }, `${loc.icon ?? '📍'} ${loc.name ?? loc.id}${loc.sanctuary ? ' (sanctuary)' : ''}`);
  const start = el('select', {}, locations.map((l) => option(l, db.config.startLocation)));
  const respawn = el('select', {},
    el('option', { value: '', selected: !db.config.respawnLocation }, '— Same as the starting location —'),
    locations.map((l) => option(l, db.config.respawnLocation)));
  const gm = db.config.gearModifiers ?? {};
  const pctInput = (v, dflt) => el('input', { type: 'number', min: '0', max: '100', step: '0.5', value: String(Math.round(Number(v ?? dflt) * 1000) / 10) });
  const modChance = pctInput(gm.chance, MODIFIER_CHANCE);
  const modSecond = pctInput(gm.secondChance, SECOND_MODIFIER_CHANCE);
  const modShop = pctInput(gm.shopChance, SHOP_MODIFIER_CHANCE);
  const note = el('div', { class: 'small-note' });
  const saveBtn = el('button', { class: 'primary' }, '💾 Save settings');
  saveBtn.onclick = async () => {
    const pct = (input, dflt) => { const n = Number(input.value); return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : dflt; };
    const changes = { startLocation: start.value, respawnLocation: respawn.value || null,
      gearModifiers: { chance: pct(modChance, MODIFIER_CHANCE), secondChance: pct(modSecond, SECOND_MODIFIER_CHANCE), shopChance: pct(modShop, SHOP_MODIFIER_CHANCE) } };
    saveBtn.disabled = true;
    note.textContent = 'Saving…';
    admin.setPending({ view: { type: 'settings' }, message: 'Saved settings.' });
    try {
      await admin.backend.saveConfig(changes);
      setTimeout(() => location.reload(), admin.backend.local ? 0 : 1500);
    } catch (err) {
      admin.clearPending();
      saveBtn.disabled = false;
      note.textContent = `Couldn't save: ${err.message}`;
    }
  };
  const field = (labelText, control, help) => el('label', { class: 'field' },
    el('span', { class: 'field-label' }, labelText), control, el('span', { class: 'field-help' }, help));
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' }, el('h2', {}, '⚙️ Admin settings'), el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('div', { class: 'scroll-area settings' },
      field('Starting location', start, 'Where a new game begins. Games already in progress stay where they are.'),
      field('Home (respawn location)', respawn, 'Home: where the party wakes up after being defeated (or collapsing outside a battle), and where companions can join or leave the party.'),
      field('Gear modifier chance (%)', modChance, 'Chance that a piece of gear that drops gets a modifier (a prefix like "Flaming" or a suffix like "of the Wolf"). Bought and crafted gear never does.'),
      field('Second modifier chance (%)', modSecond, 'Then the chance it gets a second one too (one prefix and one suffix).'),
      field('Shop special offer chance (%)', modShop, 'Each day, the chance for each piece of gear a shop sells that it also has one modified copy on offer.'),
      el('div', { class: 'row-tools' }, saveBtn),
      el('p', { class: 'small-note' }, admin.backend.local ? admin.backend.describe() : 'Saves to content/game.json.'),
      note));
}

// ---- Item details (popup) ----

/** "💔 Broken" tag for gear pieces that give nothing until repaired (the row around it is greyed out). */
function brokenBadge() {
  return el('span', { class: 'broken-badge', title: 'Broken: it gives nothing (bonuses, cards, attacks) until repaired.' }, '💔 Broken');
}

function clickableIcon(db, id) {
  const pic = icon(db, { kind: 'items', id });
  pic.classList.add('clickable');
  pic.title = 'Details';
  pic.addEventListener('click', () => openItemPopup(id));
  return pic;
}

const colorChip = (c) => el('span', { class: `socket-chip socket-${c}` }, `${GEM_COLORS[c]?.icon ?? ''} ${GEM_COLORS[c]?.label ?? c}`);

/** Everything about one item: stats, use, cards; for gear pieces sockets/gems, taint and repair; for gems what they do. */
function itemDetails(game, id) {
  const { db, state } = game;
  const item = db.items[id];
  const rarity = rarityOf(item);
  const piece = game.piece(id);
  const act = (fn) => { const err = fn(); if (err) alertLine(err); };
  const owned = (state.inventory[id] ?? 0) + [state.player, ...Object.values(state.companions ?? {}), ...Object.values(state.pets ?? {})].flatMap((pc) => Object.values(pc?.equipment ?? {})).filter((e) => e === id).length;
  const gem = item.gem;
  const fitsList = gem ? Object.keys(GEM_COLORS).filter((c) => gemFits(gem.color, c)) : [];
  const describeBonuses = (b) => describeBonusParts(b, 1, SHORT);
  const sections = [];

  if (piece) {
    const base = db.items[piece.base];
    const taint = effectiveTaint(db, piece);
    const repair = game.repairInfo(id);
    const skill = repairSkillOf(db, base);
    sections.push(el('section', {},
      el('h3', {}, 'Condition'),
      el('p', { class: piece.broken ? 'broken-line' : 'muted small-text' },
        piece.broken ? '💔 Broken: it gives nothing until repaired.' : '✔ In working order.',
        ` Taint ${piece.taint}${taint !== piece.taint ? ` (${taint} after gems)` : ''}.`),
      skill && el('p', { class: 'small-text muted' }, `Repaired with ${db.skills?.[skill]?.name ?? skill}: 50% +2% per skill level −1% per Taint −5% per rarity step (now ${Math.round(repair.chance * 100)}%). A failure costs only the TU, but 1% of failures destroy it (gems are saved).`),
      piece.broken && el('button', { class: 'primary', disabled: Boolean(repair.reason), title: repair.reason ?? '', onclick: () => stayOrStory(game, () => game.repair(id)) },
        `🔧 Repair · ${Math.round(repair.chance * 100)}%`, el('span', { class: 'cost' }, `${repair.tu} TU`)),
      piece.broken && repair.reason && el('div', { class: 'field-help' }, repair.reason)));
    sections.push(el('section', {},
      el('h3', {}, `Sockets (${piece.sockets.length})`),
      !piece.sockets.length && el('p', { class: 'muted small-text' }, 'No sockets.'),
      el('ul', { class: 'socket-list' }, piece.sockets.map((s, i) => {
        const g = s.gem && db.items[s.gem];
        const choices = owned > 0 && !state.battle ? game.gemsForSocket(id, i) : [];
        let insert = null;
        if (choices.length) {
          // Every gem that fits, with what it would give in this socket, and its own Insert/Swap button.
          insert = el('details', { class: 'gem-choices', open: !g },
            el('summary', { class: 'small-text' }, `${g ? 'Swap for' : 'Insert'} a gem (${choices.length} fit${choices.length === 1 ? 's' : ''})`),
            el('ul', { class: 'gem-choice-list' }, choices.map((gid) => {
              const gi = db.items[gid];
              return el('li', { class: 'gem-choice' },
                el('div', { class: 'grow' }, el('b', {}, `${gi.icon ? `${gi.icon} ` : ''}${gi.name ?? gid}`), el('span', { class: 'muted small-text' }, ` ×${state.inventory[gid]}`),
                  el('div', { class: 'small-text' }, describeGem(db, gi.gem, gemBonusParts) || 'no bonuses')),
                el('button', { class: 'small primary', 'aria-label': `${g ? 'Swap in' : 'Insert'} ${gi.name ?? gid}`, onclick: () => act(() => game.insertGem(id, i, gid)) }, g ? 'Swap' : 'Insert'));
            })));
        }
        return el('li', { class: 'socket-row' },
          colorChip(s.color),
          el('div', { class: 'grow' },
            g ? [el('b', {}, g.name ?? s.gem), el('div', { class: 'small-text muted' }, describeGem(db, g.gem, gemBonusParts))] : el('span', { class: 'muted' }, '(empty)'),
            insert),
          g && !state.battle && el('button', { class: 'small', onclick: () => act(() => game.removeGem(id, i)) }, 'Remove'));
      })),
      state.battle && el('p', { class: 'field-help' }, "Gems can't be changed during a battle.")));
  } else if (item.type === 'gear') {
    const range = SOCKETS_BY_RARITY[item.rarity];
    sections.push(el('p', { class: 'small-text muted' }, Array.isArray(item.sockets)
      ? `Each one has these sockets: ${item.sockets.map((c) => GEM_COLORS[c]?.icon ?? c).join(' ')}`
      : range ? `Each one comes with ${range[0]}–${range[1]} random gem sockets.` : 'No gem sockets (Common).'));
  }
  if (gem) {
    sections.push(el('section', {},
      el('h3', {}, 'Gemstone'),
      el('p', {}, colorChip(gem.color), ' ', describeGem(db, gem, gemBonusParts) || 'No bonuses.'),
      el('p', { class: 'small-text muted' }, 'Fits sockets: ', fitsList.map((c) => colorChip(c))),
      gem.cuts && el('div', { class: 'small-text' }, el('p', {}, `✂️ Uncut (tier ${gem.tier ?? 1}): Jewelcrafting with a tier-${gem.tier ?? 1} cut pattern cuts it into:`),
        el('ul', {}, Object.values(gem.cuts).filter((cid) => db.items[cid]).map((cid) => el('li', {}, itemChip(db, cid, { wrap: true }), ` (${describeGem(db, db.items[cid].gem ?? {}, gemBonusParts) || 'no bonuses'})`))))));
  }
  return el('div', { class: 'sheet item-details' },
    el('div', { class: 'class-head' },
      icon(db, { kind: 'items', id }),
      el('div', { class: 'grow' },
        el('div', { class: 'entry-name' }, el('span', { style: `color: ${rarity.color}` }, item.name ?? id), el('span', { class: 'rarity', style: `color: ${rarity.color}` }, rarity.label),
          el('span', { class: 'muted small-text' }, ` · ${ITEM_TYPES[itemType(item)]?.label ?? item.type}${owned > 1 ? ` · the party has ${owned}` : ''}`)),
        item.description && el('div', { class: 'entry-desc' }, item.description))),
    item.type === 'gear' ? gearDetails(db, item) : item.pattern ? patternLine(db, item) : item.use && el('div', { class: 'use-line' }, describeUse(item, db)),
    isSellable(item) && el('p', { class: 'small-text muted' }, `Worth ${formatPrice(db, itemValue(item), mainCurrency(db))}.`),
    itemSetOf(db, item) && el('section', {}, el('h3', {}, 'Gear set'), setBox(db, itemSetOf(db, item), { pieces: true })),
    sections);
}

// ---- Party: companions, pets, taverns, fast travel ----

/** Talking to a companion for hire: who they are, their terms, and Hire (or Join) / Leave. */
function hireOffer(game, open = {}) {
  const { db } = game;
  const o = game.hireTalk();
  if (!o) return [el('button', { onclick: () => game.choose(0) }, 'Back')];
  const t = o.tpl;
  const short = (k) => ATTRIBUTES[k]?.short ?? k;
  const classes = Object.entries(t.classes ?? {}).map(([c, n]) => `${db.classes?.[c]?.name ?? c} ${n}`).join(', ');
  const attrs = Object.entries(t.attributes ?? {}).map(([k, v]) => `${short(k)} ${v}`).join(', ');
  const gear = (t.equipment ?? []).map((id) => db.items?.[id]?.name ?? id).join(', ');
  const faction = t.faction && db.factions?.[t.faction];
  const act = () => { const err = game.hire(o.id); if (err) alertLine(err); };
  return [
    el('div', { class: 'hire-offer' },
      el('div', { class: 'entry-name' }, t.name ?? o.id, el('span', { class: 'muted' }, ` · level ${t.level ?? 0}${t.race ? ` ${db.races?.[t.race]?.name ?? t.race}` : ''}`)),
      t.description && el('div', { class: 'entry-desc' }, t.description),
      el('div', { class: 'small-text' }, [classes && `Classes: ${classes}`, attrs && `Attributes: ${attrs}`, gear && `Gear: ${gear}`].filter(Boolean).join(' · ')),
      el('div', { class: 'small-text' }, o.free
        ? el('b', {}, `Joins for free (the party is friends with ${faction?.name ?? t.faction}) and stays while that lasts.`)
        : `Contract: ${formatPrice(db, o.price, o.currency)} for ${formatDays(o.days)}. Companions fight beside the party but choose their own gear and tactics. If they fall they come back here to recover and can rejoin while the contract lasts; when it ends they come back for good.`),
      faction && !o.free && el('div', { class: 'muted small-text' }, `Joins for free at ${rankOf(o.freeAt).label} with ${faction.name}.`),
      t.freeHint && !o.free && el('div', { class: 'muted small-text' }, `🤝 ${t.freeHint}`),
      leadershipLine(game, null),
      o.reason && el('p', { class: 'field-help' }, o.reason)),
    el('button', { class: 'primary', disabled: Boolean(o.reason), title: o.reason ?? '', onclick: act },
      o.free ? '🤝 Join' : '🤝 Hire', el('span', { class: 'cost' }, o.free ? 'free' : formatPrice(db, o.price, o.currency))),
    questButton(game, open),
    el('button', { onclick: () => game.choose(0) }, 'Back'),
  ];
}

/** The 📜 Quests button for whoever the party is talking to (null if they have none). */
function questButton(game, open) {
  const q = game.questsHere();
  if (!(q.offers.length || q.turnIns.length || q.given.length)) return null;
  const ready = q.turnIns.filter((id) => isReady(game.db, game.state, id)).length;
  const note = ready ? `✔ ${ready} ready` : q.offers.length ? `${q.offers.length} new` : 'in progress';
  return el('button', { class: ready ? 'quest-btn ready' : 'quest-btn', onclick: open.quests }, '📜 Quests', el('span', { class: 'cost' }, note));
}

/** One party member row: portrait, name, level, HP, status, and controls. */
function memberRow(g, m, controls, note = null) {
  const d = derive(g.playerSheet(g.pcKeyOf(m)));
  return sitem(el('li', { class: m.dead ? 'member-row dead' : 'member-row' },
    memberPortrait(g, m),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, m.name, el('span', { class: 'muted' }, ` Lv ${m.stats?.level ?? 0}`),
        m === g.leader() && el('span', { class: 'muted' }, ' (leader)'), m.dead && el('span', { class: 'dead-badge' }, '💀 Dead')),
      meter('HP', m.dead ? 0 : m.hp, d.maxHp, 'hp'),
      note && el('div', { class: 'muted small-text' }, note)),
    el('span', { class: 'row-tools' }, controls)));
}

/** Menu → Party: who is in the party, who waits at Home, Leadership. At Home, companions can join or leave. */
function partyPanel(g, edit, nav) {
  const { db, state } = g;
  const home = g.canChangeParty();
  const errandPcs = g.errandPcs(); // (finishes any errands that are done)
  const act = (fn) => { const err = fn(); if (err) alertLine(err); };
  const d = g.disorganization();
  const leader = g.leader();
  const pcs = [leader, ...g.partyPcs().filter((p) => p !== leader), ...g.partyCompanions()];
  const waiting = g.companionsAtHome();
  const away = g.companionsAway();
  const busy = Boolean(state.scene || state.battle);
  const petNote = (pc) => { const ps = g.petIdsOf(pc).map((id) => state.pets?.[id]).filter(Boolean); return ps.length ? `🐾 ${ps.map((pet) => `${pet.name}${db.pets?.[pet.template]?.mount ? ' (mount)' : ''}`).join(', ')}` : null; };
  const note = (pc) => [pc !== state.player && g.contractLine(pc), petNote(pc)].filter(Boolean).join(' · ');
  return [
    el('p', { class: d.stacks ? 'warn-line' : 'muted small-text' },
      `🧭 ${d.pcs} character${d.pcs === 1 ? '' : 's'}${d.companions ? ` + ${d.companions} companion${d.companions === 1 ? '' : 's'} (half each)` : ''} in the party · best Leadership ${d.leadership}`,
      d.stacks ? ` · everyone is Disorganized ×${d.stacks} (−${d.stacks} to all attributes). Raise Leadership or leave someone at Home.` : ' · no penalty'),
    el('p', { class: 'field-help' }, home
      ? 'The party is at a Sanctuary: choose its leader here, and which characters and companions (with their pets) come along. Those left behind wait at Home, where PCs can run errands.'
      : 'The leader can be changed, and characters can join or leave the party, at any Sanctuary. Errands can be given from anywhere.'),
    el('p', { class: 'muted small-text' }, `👑 ${leader.name} leads the party: the story follows ${leader.name}, and checks that don't say who use ${leader.name}.`),
    g.title() && el('p', { class: 'muted small-text' }, `🎖️ Known abroad as ${g.titledName()}. The title is chosen on the Achievements screen.`),
    el('h3', {}, 'In the party'),
    el('ul', { class: 'entries members' }, pcs.map((pc) => memberRow(g, pc, [
      pc === leader && el('span', { class: 'leader-badge', title: 'Party leader' }, '👑 Leader'),
      el('button', { class: 'small', onclick: () => nav.openCharacter(g.pcKeyOf(pc)) }, 'Open'),
      pc !== leader && !pc.dead && !pc.npc && el('button', { class: 'small', disabled: !home || busy, title: home ? `Make ${pc.name} the party leader` : 'Only at Home', onclick: () => act(() => g.setLeader(pc === state.player ? null : pc.id)) }, '👑 Make leader'),
      home && pcs.length > 1 && el('button', { class: 'small', disabled: busy, onclick: () => act(() => g.removeFromParty(pc === state.player ? 'player' : pc.id)) }, 'Leave behind'),
    ], note(pc)))),
    waiting.length > 0 && [
      el('h3', {}, 'Waiting at Home'),
      el('ul', { class: 'entries members' }, waiting.map((pc) => [
        memberRow(g, pc, [
          el('button', { class: 'small', onclick: () => nav.openCharacter(g.pcKeyOf(pc)) }, 'Open'),
          el('button', { class: 'small primary', disabled: !home || Boolean(state.scene || state.battle) || Boolean(pc.errand), title: pc.errand ? 'On an errand: recall them first' : home ? '' : 'Only at a Sanctuary', onclick: () => act(() => g.addToParty(pc === state.player ? 'player' : pc.id)) }, 'Add to party'),
        ], note(pc)),
        errandPcs.includes(pc) && errandBlock(g, pc),
      ])),
    ],
    mishapBlock(g),
    (errandPcs.length > 0 || g.errandStash().length > 0) && stashBlock(g),
    away.length > 0 && [
      el('h3', {}, 'Waiting elsewhere'),
      el('p', { class: 'field-help' }, 'Companions who fell went back to their own home to recover. Go there to pick them up again.'),
      el('ul', { class: 'entries members' }, away.map((pc) => memberRow(g, pc, [
        el('button', { class: 'small', onclick: () => nav.openCharacter(g.pcKeyOf(pc)) }, 'Open'),
        el('button', { class: 'small primary', disabled: state.location !== pc.waitAt || busy, title: state.location === pc.waitAt ? '' : `At ${db.locations?.[pc.waitAt]?.name ?? pc.waitAt}`, onclick: () => act(() => g.rejoin(pc.id)) }, 'Rejoin'),
      ], [`⏳ at ${db.locations?.[pc.waitAt]?.name ?? pc.waitAt}`, g.contractLine(pc)].filter(Boolean).join(' · ')))),
    ],
  ];
}

// ---- Errands (engine/errands.js): PCs at Home working while the party is away ----

const shipForm = {}; // the Ships panel's picks (destinations, names)
const errandForms = {}; // pc key → the errand being set up ({ open, type, …spec })

/** One PC's errand line under their row: status, Recall / Assign, the set-up form and recent reports. */
function errandBlock(g, pc) {
  const { db } = g;
  const key = g.pcKeyOf(pc);
  const st = g.errandStatus(key);
  const f = (errandForms[key] ??= { open: false, type: 'work', count: 10 });
  const act = (fn) => { const err = fn(); if (err) alertLine(err); else g.refresh(); };
  const e = pc.errand;
  const status = st.state === 'errand'
    ? el('span', {}, `${g.errandTypes[e.type]?.icon ?? '📦'} ${e.title} · back in ${formatWait(st.msLeft)}`)
    : st.state === 'resting'
      ? el('span', { class: 'muted' }, `💤 Resting: ${Math.floor(pc.tu ?? 0)}/30 TU · ready in ${formatWait(Math.max(0, st.msLeft))}`)
      : el('span', {}, `✅ Ready for an errand (${Math.floor(pc.tu ?? 0)} TU to spend)`);
  const log = pc.errandLog ?? [];
  return el('li', { class: 'errand-block' },
    el('div', { class: 'row-tools' }, status,
      st.state === 'errand' && el('button', { class: 'small', title: `Costs ${Math.max(1, e.travel ?? 0)} of ${pc.name}'s TU; the errand ends with no effect`, onclick: () => act(() => g.recallErrand(key)) }, `↩ Recall (−${Math.max(1, e.travel ?? 0)} TU)`),
      st.state === 'ready' && el('button', { class: 'small primary', onclick: () => { f.open = !f.open; g.refresh(); } }, f.open ? 'Cancel' : '🧭 Assign an errand')),
    st.state === 'ready' && f.open && errandForm(g, pc, key, f),
    log.length > 0 && el('details', { class: 'errand-log' },
      el('summary', { class: 'small-text' }, `📜 Errand reports (${log.length})`),
      el('ul', { class: 'small-text' }, log.map((r) => el('li', { class: r.failed ? 'muted' : '' },
        el('b', {}, r.title), ` · ${new Date(r.at).toLocaleString()}: ${r.text}`)))));
}

function errandForm(g, pc, key, f) {
  const { db } = g;
  const ch = g.errandChoices(key);
  const set = (k, v) => { f[k] = v; g.refresh(); };
  const sel = (k, options, placeholder) => el('select', { onchange: (ev) => set(k, ev.target.value) },
    el('option', { value: '', selected: !f[k] }, placeholder),
    options.map((o) => el('option', { value: o.value, selected: String(f[k]) === String(o.value) }, o.text)));
  const place = (lid) => (lid ? `${label(db.locations?.[lid], lid)} (Lv ${g.areaLevel(lid)})` : 'Home');
  const zoneOf = (lid) => (lid ? db.locations?.[lid]?.zone ?? '' : '');
  const zoneName = (z) => (z ? `${label(db.zones?.[z], z)} (Lv ${db.zones?.[z]?.level ?? 0})` : 'Home');
  const zoneSort = (a, b) => (db.zones?.[a]?.level ?? -1) - (db.zones?.[b]?.level ?? -1) || zoneName(a).localeCompare(zoneName(b));
  // A long pick list in two steps: a group first (a zone, a skill…), then the choice within it (f.grp, f.pick). Lists of
  // 20 or fewer stay one list unless "always". Returns the chosen option, or undefined.
  const twoStep = (list, { groupOf, groupName, sort = (a, b) => groupName(a).localeCompare(groupName(b)), text, inner = text, empty, first, second, groupWord, itemWord, always = false }) => {
    if (!list.length) { parts.push(sel('pick', [], empty)); return undefined; }
    if (!always && list.length <= 20) {
      parts.push(sel('pick', list.map((o, i) => ({ value: i, text: text(o) })), first));
      return list[f.pick];
    }
    const counts = new Map();
    for (const o of list) counts.set(groupOf(o), (counts.get(groupOf(o)) ?? 0) + 1);
    const groups = [...counts.keys()].sort(sort);
    parts.push(el('label', {}, `${groupWord}: `, el('select', { onchange: (ev) => { delete f.pick; set('grp', ev.target.value); } },
      el('option', { value: '', selected: f.grp === undefined }, `Choose a ${groupWord.toLowerCase()} (${groups.length})`),
      groups.map((gk) => el('option', { value: gk, selected: f.grp === gk }, `${groupName(gk)} · ${counts.get(gk)}`)))));
    if (f.grp === undefined) return undefined;
    const within = list.map((o, i) => ({ o, i })).filter(({ o }) => groupOf(o) === f.grp);
    if (within.length === 1) f.pick = within[0].i;
    parts.push(el('label', {}, `${itemWord}: `, sel('pick', within.map(({ o, i }) => ({ value: i, text: inner(o) })), `${second} (${within.length})`)));
    return within.find(({ i }) => String(i) === String(f.pick))?.o;
  };
  const parts = [];
  parts.push(el('label', {}, 'Errand: ', el('select', { onchange: (ev) => { for (const k of Object.keys(f)) if (!['open', 'type', 'count'].includes(k)) delete f[k]; set('type', ev.target.value); } },
    Object.entries(g.errandTypes).map(([id, t]) => el('option', { value: id, selected: f.type === id }, `${t.icon} ${t.name}`)))));
  parts.push(el('div', { class: 'muted small-text' }, g.errandTypes[f.type]?.about));
  const defaultCount = ['trainClass', 'lockboxes'].includes(f.type) ? 1 : 10; // the number the box shows before it's changed
  let spec = { type: f.type, count: Number(f.count) || defaultCount };
  let counted = true;
  switch (f.type) {
    case 'train': { // first the skill, then (when more than one teaches it) the trainer
      const skills = [...new Set(ch.train.map((o) => o.skill))].sort((a, b) => label(db.skills[a], a).localeCompare(label(db.skills[b], b)));
      const skillSel = el('select', { onchange: (ev) => { delete f.pick; set('skill', ev.target.value); } },
        el('option', { value: '', selected: !f.skill }, skills.length ? 'Choose a skill' : 'No skill trainers met yet'),
        skills.map((id) => el('option', { value: id, selected: f.skill === id },
          `${label(db.skills[id], id)} (Lv ${skillLevel(db, pc, id).total})`)));
      parts.push(el('label', {}, 'Skill: ', skillSel));
      const trainers = f.skill ? ch.train.map((o, i) => ({ o, i })).filter(({ o }) => o.skill === f.skill) : [];
      const text = (o) => `${label(db.npcs[o.npc], o.npc)} · ${place(o.location)}`;
      if (trainers.length > 1) {
        parts.push(el('label', {}, 'Trainer: ', sel('pick', trainers.map(({ o, i }) => ({ value: i, text: text(o) })), `Choose a trainer (${trainers.length})`)));
      } else if (trainers.length === 1) {
        f.pick = trainers[0].i;
        parts.push(el('div', { class: 'small-text' }, `Trainer: ${text(trainers[0].o)}`));
      }
      const o = trainers.find((t) => String(t.i) === String(f.pick))?.o;
      if (o) spec = { type: 'train', npc: o.npc, skill: o.skill };
      counted = false; break;
    }
    case 'trainClass':
      const pickedClass = twoStep(ch.trainClass, { groupOf: (o) => o.class, groupName: (c) => label(db.classes[c], c), groupWord: 'Class', itemWord: 'Trainer',
        text: (o) => `${label(db.classes[o.class], o.class)} ${o.level} → ${o.level + 1} with ${label(db.npcs[o.npc], o.npc)} · ${place(o.location)}`,
        inner: (o) => `${label(db.npcs[o.npc], o.npc)} · ${place(o.location)} (${o.level} → ${o.level + 1})`,
        empty: 'No class trainers met who teach anything now', first: 'Choose a trainer and class', second: 'Choose a trainer' });
      parts.push(el('div', { class: (pc.levelPoints ?? 0) > 0 ? 'small-text' : 'field-help' }, `⭐ ${pc.name} has ${pc.levelPoints ?? 0} level point${pc.levelPoints === 1 ? '' : 's'}.`));
      if (pickedClass) spec = { ...spec, npc: pickedClass.npc, class: pickedClass.class };
      break;
    case 'gather':
    { const o = twoStep(ch.gather, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Point',
        text: (x) => `${label(db.skills[x.skill], x.skill)}: ${x.name} (Lv ${g.areaLevel(x.location)})`, empty: 'No gathering points found yet', first: 'Choose a gathering point', second: 'Choose a gathering point' });
      if (o) spec = { ...spec, place: o.place, point: o.point }; }
      break;
    case 'combatGather':
    { const o = twoStep(ch.combatGather, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Area',
        text: (x) => `${label(db.skills[x.skill], x.skill)} · ${place(x.location)}`, empty: 'No combat-gathering skill, or no places yet', first: 'Choose a place and skill', second: 'Choose an area and skill' });
      if (o) spec = { ...spec, location: o.location, skill: o.skill }; }
      break;
    case 'loot':
    { const o = twoStep(ch.loot, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Area', always: true,
        text: (x) => place(x.location), empty: 'No explorable places found yet', first: 'Choose an explorable place', second: 'Choose an area' });
      if (o) spec = { ...spec, location: o.location }; }
      break;
    case 'reputation':
    { const o = twoStep(ch.reputation, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Faction',
        text: (x) => `${label(db.factions[x.faction], x.faction)} · ${place(x.location)}`, empty: 'No factions with daily work known yet', first: 'Choose a faction', second: 'Choose a faction' });
      if (o) spec = { ...spec, faction: o.faction }; }
      break;
    case 'craft':
    { const o = twoStep(ch.craft, { groupOf: (x) => x.skill, groupName: (k) => label(db.skills[k], k), groupWord: 'Skill', itemWord: 'Pattern',
        text: (x) => `${x.name} (${label(db.skills[x.skill], x.skill)}) · materials for ${x.max}`, inner: (x) => `${x.name} · materials for ${x.max}`,
        empty: 'No patterns known', first: 'Choose a pattern', second: 'Choose a pattern' });
      if (o) spec = { ...spec, pattern: o.pattern }; }
      break;
    case 'lockboxes':
      if (!ch.lockpicking) { parts.push(el('p', { class: 'muted small-text' }, `${pc.name} doesn't know Lockpicking (a trainer, a skill potion or skill gear gives a level).`)); counted = false; break; }
      parts.push(sel('pick', ch.lockboxes.map((o, i) => ({ value: i, text: `${o.name} ×${o.count} · lock ${o.level} · ${Math.round(o.odds * 100)}% each` })),
        ch.lockboxes.length ? 'Choose the chests' : 'No locked chests in the stash or inventory'));
      if (f.pick !== undefined && ch.lockboxes[f.pick]) spec = { ...spec, item: ch.lockboxes[f.pick].item };
      break;
    case 'repair':
      f.pieces ??= [];
      parts.push(ch.repair.length ? el('div', { class: 'small-text' }, ch.repair.map((o) => el('label', { class: 'errand-check' },
        el('input', { type: 'checkbox', checked: f.pieces.includes(o.piece) || null, onchange: (ev) => { f.pieces = ev.target.checked ? [...f.pieces, o.piece] : f.pieces.filter((x) => x !== o.piece); g.refresh(); } }),
        ` ${o.name} (${Math.round(o.chance * 100)}%) `))) : el('p', { class: 'muted small-text' }, `No broken gear in the inventory that ${pc.name} can repair.`));
      spec = { type: 'repair', pieces: f.pieces };
      counted = false; break;
    case 'pets':
      parts.push(el('p', { class: 'small-text' }, ch.pets.length ? `At Home: ${ch.pets.map((x) => `${x.name} (Lv ${x.level})`).join(', ')}.` : 'No pets are at Home.'));
      break;
    case 'study': break;
    case 'sell':
      f.items ??= [];
      const shop = twoStep(ch.shops, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Shop',
        text: (x) => `${label(db.npcs[x.npc], x.npc)} · ${place(x.location)} · pays ${Math.round(x.rate * 100)}%`, empty: 'No shops found yet', first: 'Choose a shop', second: 'Choose a shop' });
      parts.push(ch.sell.length ? el('div', { class: 'small-text errand-pick-list' }, ch.sell.map((o) => el('label', { class: 'errand-check' },
        el('input', { type: 'checkbox', checked: f.items.includes(o.item) || null, onchange: (ev) => { f.items = ev.target.checked ? [...f.items, o.item] : f.items.filter((x) => x !== o.item); g.refresh(); } }),
        ` ${o.name}${o.count > 1 ? ` ×${o.count}` : ''}${o.inStash ? ' 📦' : ''} `))) : el('p', { class: 'muted small-text' }, 'Nothing to sell.'));
      if (shop) spec = { type: 'sell', npc: shop.npc, items: f.items };
      else spec = { type: 'sell', items: f.items };
      counted = false; break;
    case 'courier':
    { const o = twoStep(ch.courier, { groupOf: (x) => zoneOf(x.location), groupName: zoneName, sort: zoneSort, groupWord: 'Zone', itemWord: 'Town',
        text: (x) => place(x.location), empty: "No market towns found yet (or the Merchant's Guild won't hire)", first: 'Choose a market town', second: 'Choose a market town' });
      if (o) spec = { type: 'courier', location: o.location }; }
      counted = false; break;
    case 'voyage': {
      parts.push(sel('pick', ch.ships.map((o, i) => ({ value: i, text: `${o.name} at ${label(db.locations?.[o.port], o.port)}${o.reason ? ` (${o.reason})` : ''}` })), ch.ships.length ? 'Choose a ship' : 'No ships in port'));
      const o = f.pick !== undefined ? ch.ships[f.pick] : null;
      parts.push(sel('kind', [{ value: 'trade', text: '📦 Trading run' }, { value: 'fish', text: '🎣 Fishing run (needs nets)' }, { value: 'salvage', text: '⚓ Salvage run (needs a crane)' }], 'What kind of run'));
      if (o) parts.push(sel('to', o.ports.map((p) => ({ value: p, text: g.portName(p) })), 'To which port'));
      parts.push(el('div', { class: 'muted small-text' }, `${pc.name}'s Sailing: ${ch.sailing}.`));
      spec = { type: 'voyage', ship: o?.ship, kind: f.kind, to: f.to };
      counted = false; break;
    }
    case 'caravan': {
      const c = ch.caravan;
      if (!c.open) { parts.push(el('p', { class: 'muted small-text' }, "Caravans are run from the Caravan Board: meet Caravan Master Odalys in Halward's Well first.")); counted = false; break; }
      const post = (id) => ({ value: id, text: label(db.locations?.[id], id) === 'The Caravan Ground' ? 'The Gates of Qasrimar' : label(db.locations?.[id], id) });
      parts.push(sel('from', c.posts.map(post), c.posts.length ? 'From which post' : 'No trading posts found yet'));
      parts.push(sel('to', c.posts.filter((p) => p !== f.from).map(post), 'To which post'));
      const num = (k, what, cost) => el('label', {}, `${what} (${cost} gold each): `,
        el('input', { type: 'number', min: 0, max: c.maxHires, value: f[k] ?? 0, class: 'short-num', onchange: (ev) => set(k, Math.max(0, Math.min(c.maxHires, Math.floor(Number(ev.target.value) || 0)))) }));
      parts.push(el('div', { class: 'row-tools' }, num('guards', '🛡️ Guards', c.hires[0]), num('carters', '🐪 Carters', c.hires[1])));
      parts.push(el('div', { class: 'muted small-text' }, `Road Safety: ${c.roads.map((r) => `${r.icon} ${r.name} ${r.value}${r.hazard ? ' ⚠️' : ''}`).join(' · ')} · ${pc.name}'s Caravaneering: ${c.caravaneering}.`));
      spec = { type: 'caravan', from: f.from, to: f.to, guards: Number(f.guards ?? 0), carters: Number(f.carters ?? 0) };
      counted = false; break;
    }
    case 'scout':
      parts.push(sel('pick', ch.zones.map((o, i) => ({ value: i, text: `${o.name} (Lv ${db.zones[o.zone]?.level ?? 0})` })), 'Choose a zone'));
      if (f.pick !== undefined && ch.zones[f.pick]) spec = { type: 'scout', zone: ch.zones[f.pick].zone };
      counted = false; break;
    default: break;
  }
  if (counted) parts.push(el('label', {}, ['work', 'reputation', 'pets', 'study'].includes(f.type) ? 'TU of work: ' : f.type === 'trainClass' ? 'Levels: ' : 'How many: ',
    el('input', { type: 'number', min: 1, max: 30, value: f.count ?? defaultCount, class: 'short-num', onchange: (ev) => set('count', Math.max(1, Math.floor(Number(ev.target.value) || 1))) })));
  const plan = g.planErrand(key, spec);
  const cur = label(db.items?.gold, 'gold');
  parts.push(el('p', { class: plan.reason ? 'field-help' : 'small-text' }, plan.reason ?? [
    `${plan.travel ? `${plan.travel} TU to get there + ` : ''}${plan.work} TU of work = ${plan.total} TU`,
    `back in ${formatWait(plan.ms)}`,
    plan.type === 'voyage' ? `${Math.round(plan.fail * 100)}% chance of a mishap at sea` : plan.type === 'caravan' ? `${Math.round(plan.fail * 100)}% chance of trouble on the road` : plan.location ? `${Math.round(plan.fail * 100)}% chance of turning back on the road` : 'at Home, no risk',
    plan.type === 'voyage' ? `about ${plan.payoff} ${cur} in value${plan.gold ? `; crew wages ${plan.gold} ${cur} up front` : ''}` : null,
    plan.gold && plan.type === 'train' ? `${plan.gold} ${cur} up front` : null,
    plan.type === 'caravan' ? `about ${plan.payoff} ${cur}${plan.toll ? ` after the Sirocco Pact's ${Math.round(plan.toll * 100)}% toll` : ''}${plan.gold ? `; hires ${plan.gold} ${cur} up front` : ''}` : null,
    plan.type === 'courier' ? `pays ${plan.gold} ${cur} and ${plan.rep} Merchant's Guild reputation` : null,
    plan.type === 'sell' && plan.estimate ? `about ${plan.estimate} ${cur}` : null,
    plan.odds != null ? `each find roll ${pct(plan.odds)}` : null,
  ].filter(Boolean).join(' · ')));
  parts.push(el('button', { class: 'primary', disabled: Boolean(plan.reason), onclick: () => { const err = g.startErrand(key, spec); if (err) alertLine(err); else { f.open = false; g.refresh(); } } }, `Send ${pc.name}`));
  return el('div', { class: 'errand-form' }, parts);
}

/** PCs stranded at a far dock or held captive after an errand went wrong (mishaps.js). */
function mishapBlock(g) {
  const { db, state } = g;
  const stranded = g.strandedPcs(); const captive = g.captivePcs();
  if (!stranded.length && !captive.length) return null;
  const busy = Boolean(state.scene || state.battle);
  const place = (id) => label(db.locations?.[id], id);
  return [
    el('h3', {}, '⚠️ Away from Home'),
    el('ul', { class: 'entries members' }, [
      ...stranded.map((pc) => memberRow(g, pc, [
        el('button', { class: 'small primary', disabled: busy || state.location !== pc.stranded.location, title: state.location === pc.stranded.location ? '' : `At ${place(pc.stranded.location)}`,
          onclick: () => { const err = g.addToParty(pc === state.player ? 'player' : pc.id); if (err) alertLine(err); } }, 'Pick up'),
      ], `⚓ Stranded at ${place(pc.stranded.location)}: pick them up there.`)),
      ...captive.map((pc) => memberRow(g, pc, [], `⛓️ Held captive${pc.captive.captors ? ` by ${pc.captive.captors}` : ''}: a way to the captors' hideout opens from ${place(pc.captive.near)}.`)),
    ]),
  ];
}

/** Menu → Ships: the party's ships, where they are, and what can be done with them here (shipyard, crew, repairs, sailing). */
function shipsPanel(g, edit, nav) {
  const { db, state } = g;
  const act = (fn) => { const err = fn(); if (err) alertLine(err); };
  const busy = Boolean(state.scene || state.battle);
  const gold = state.inventory?.gold ?? 0;
  const yard = g.shipyardHere();
  const ships = g.ships();
  const ports = g.knownPorts();
  const f = shipForm;
  const out = [];
  out.push(el('p', { class: 'field-help' }, 'Each ship stays at the port she last arrived at, and sails only from there. Bigger hulls need a crew (paid each voyage) and quarters for them, and a captain with enough Sailing. A damaged ship must be repaired in port before she sails. Send an off-duty PC out with a ship from the Party panel (⛵ Ship errand).'));
  if (state.voyage) {
    const sh = ships.find((x) => x.id === state.voyage.ship);
    out.push(el('p', { class: 'warn-line' }, `⛵ At sea in ${sh?.name ?? 'your ship'}, bound for ${g.portName(state.voyage.to)} (${state.voyage.legs} sea encounter${state.voyage.legs === 1 ? '' : 's'}). Explore to sail on, then travel into port.`));
  }
  if (!ships.length) out.push(el('p', { class: 'muted small-text' }, 'The party owns no ships yet.'));
  for (const sh of ships) {
    const st = g.shipStats(sh.id);
    const hull = db.ships?.[sh.hull];
    const here = sh.port && sh.port === state.location;
    const where = sh.sunk ? `🌊 Sunk${sh.wreck ? ` off ${g.portName(sh.wreck)}` : ''}` : sh.errand ? '⛵ Out on an errand' : sh.port ? `⚓ At ${g.portName(sh.port)}` : '⛵ At sea';
    const crew = db.shipCrews?.[sh.crew];
    const lines = [
      `${hull?.icon ?? '⛵'} ${label(hull, sh.hull)} · ${where}`,
      `Hull ${sh.durability}/${st.maxDurability}${sh.durability < st.maxDurability * 0.5 ? ' (damaged)' : ''} · speed ${st.speed} · guns ${st.guns} · cargo ${st.cargo}${st.nets ? ` · nets ${st.nets}` : ''}${st.crane ? ` · crane ${st.crane}` : ''}`,
      st.crewNeed ? `Crew: ${crew ? `${label(crew)} (${g.crewCost(sh.id)} gold a voyage)` : `none hired (needs ${st.crewNeed})`} · quarters for ${st.quarters}` : 'Sails without a crew',
      `Captain needs Sailing ${st.sailing} · the party's best: ${g.bestSailor().level}`,
      `Fittings: ${(sh.slots ?? []).map((x, i) => `${hull?.slots?.[i] ?? '?'}: ${x ? `${label(db.shipUpgrades?.[x.upgrade], x.upgrade)}${db.shipUpgrades?.[x.upgrade]?.tiers?.length > 1 ? ` ${x.tier}` : ''}` : 'empty'}`).join(' · ')}`,
    ];
    const controls = [];
    const fk = (k) => `${sh.id}:${k}`;
    controls.push(el('button', { class: 'small', disabled: busy, onclick: () => { const n = prompt('Rename the ship', sh.name); if (n) act(() => g.renameShip(sh.id, n)); } }, '✏️ Rename'));
    const atYard = Boolean(yard && (yard.port ?? state.location) === sh.port);
    if ((here || atYard) && !sh.sunk) {
      const rc = g.repairCost(sh.id);
      if (rc) controls.push(el('button', { class: 'small', disabled: busy || gold < rc, onclick: () => act(() => g.repairShip(sh.id)) }, `🔧 Repair (${rc} gold)`));
    }
    if (here && !sh.sunk) {
      // Crew
      const crews = g.crewOffers(sh.id);
      if (crews.length) controls.push(el('select', { onchange: (ev) => { if (ev.target.value) act(() => g.hireCrew(sh.id, ev.target.value)); } },
        el('option', { value: '' }, crew ? 'Change crew…' : 'Hire a crew…'),
        crews.map((c) => el('option', { value: c.id, disabled: Boolean(c.reason) }, `${label(c.crew)} · ${c.cost} gold a voyage${c.reason ? ` (${c.reason})` : ''}`))));
      if (crew) controls.push(el('button', { class: 'small', disabled: busy, onclick: () => act(() => g.dismissCrew(sh.id)) }, 'Pay off the crew'));
      // Set sail
      const dests = ports.filter((p) => p !== sh.port);
      const blocker = g.sailBlocker(sh.id);
      controls.push(el('select', { onchange: (ev) => { f[fk('to')] = ev.target.value; g.refresh(); } },
        el('option', { value: '' }, 'Sail to…'), dests.map((p) => el('option', { value: p, selected: f[fk('to')] === p }, `${g.portName(p)} (${g.voyageLegs(sh.id, p)} sea encounters)`))));
      controls.push(el('button', { class: 'small primary', disabled: busy || !f[fk('to')] || Boolean(blocker), title: blocker ?? '', onclick: () => act(() => g.setSail(sh.id, f[fk('to')])) }, '⛵ Set sail'));
      if (blocker) lines.push(`⚠️ ${blocker}`);
    } else if (sh.port && !sh.sunk && !atYard) lines.push(`Go to ${g.portName(sh.port)} to crew her or set sail.`);
    // Fittings at the shipyard of her port
    if (atYard && !sh.sunk) {
      (hull?.slots ?? []).forEach((type, slot) => {
        const offers = g.upgradeOffers(sh.id, slot);
        if (!offers.length) return;
        controls.push(el('select', { onchange: (ev) => {
          const [up, how] = ev.target.value.split('|'); if (up) act(() => g.installUpgrade(sh.id, slot, up, { kit: how === 'kit' }));
        } }, el('option', { value: '' }, `Fit the ${type} slot…`),
        offers.flatMap((o) => [
          el('option', { value: `${o.upgrade}|gold`, disabled: gold < o.price }, `${label(o.def)}${o.def.tiers.length > 1 ? ` ${o.tier}` : ''} · ${o.price} gold${o.replaces ? ' (replaces the old fitting)' : ''}`),
          o.kit && el('option', { value: `${o.upgrade}|kit` }, `${label(o.def)}${o.def.tiers.length > 1 ? ` ${o.tier}` : ''} · from your crafted fitting`),
        ].filter(Boolean))));
      });
    }
    const raise = !here && sh.sunk ? g.raiseInfo(sh.id) : null;
    if (raise) controls.push(el('button', { class: 'small', disabled: busy || Boolean(raise.reason), title: raise.reason ?? '', onclick: () => act(() => g.raiseShip(sh.id)) }, `🧜 Raise her (${raise.cost} gold)`));
    out.push(el('div', { class: 'ship-card' }, el('strong', {}, sh.name), lines.map((t) => el('div', { class: 'small-text' }, t)), el('div', { class: 'ship-controls' }, controls)));
  }
  if (yard) {
    out.push(el('h3', {}, `🔨 ${label(db.locations[state.location])}`));
    for (const o of g.hullOffers()) {
      const h = o.hull;
      const key = `buy:${o.id}`;
      out.push(el('div', { class: 'shipyard-hull' },
        el('strong', {}, `${h.icon ?? '⛵'} ${label(h)}`),
        el('div', { class: 'small-text muted' }, h.description),
        el('div', { class: 'small-text' }, `Speed ${h.speed} · hull ${h.durability} · ${h.slots.length} slot${h.slots.length === 1 ? '' : 's'} (${h.slots.join(', ')}) · ${h.crew ? `crew of ${h.crew}` : 'no crew'} · Sailing ${h.sailing}`),
        el('div', { class: 'ship-controls' },
        el('input', { type: 'text', placeholder: 'Her name', value: f[key] ?? '', maxlength: 32, oninput: (ev) => { f[key] = ev.target.value; } }),
        o.price != null && el('button', { class: 'small primary', disabled: busy || !o.canBuy, title: o.open ? (o.canBuy ? '' : 'Not enough gold') : 'Not for sale to the party yet', onclick: () => act(() => g.buyHull(o.id, f[key])) }, `Buy (${o.price} gold)`),
        h.kit && el('button', { class: 'small', disabled: busy || !o.canLaunch, title: o.canLaunch ? '' : `Craft the ${label(db.items?.[h.kit], h.kit)} first`, onclick: () => act(() => g.buyHull(o.id, f[key], { kit: true })) }, 'Launch from a kit')),
      ));
    }
  }
  return out;
}

/** The stash at Home: what errands brought back, collected at any Sanctuary. */
function stashBlock(g) {
  const { db, state } = g;
  const list = g.errandStash();
  const here = Boolean(db.locations?.[state.location]?.sanctuary);
  return [
    el('h3', {}, '📦 Stash at Home'),
    el('p', { class: 'field-help' }, 'What errands bring back waits here until the party collects it at any Sanctuary. Errands are given from anywhere; characters join or leave the party only at a Sanctuary.'),
    !list.length ? el('p', { class: 'muted small-text' }, 'Empty.') : [
      el('ul', { class: 'stash-list small-text' }, [...list].sort((a, b) => label(db.items?.[a.item], a.item).localeCompare(label(db.items?.[b.item], b.item)))
        .map((x) => el('li', {}, itemChip(db, x.item, { wrap: true }), x.count > 1 ? ` ×${x.count}` : ''))),
      el('button', { class: 'primary', disabled: !here || Boolean(state.scene || state.battle), title: here ? '' : 'Only at a Sanctuary', onclick: () => { const err = g.collectStash(); if (err) alertLine(err); } }, '📦 Collect'),
    ],
  ];
}

/** Menu → Pets: every pet the party has, whose pet it is, and a link to its page. */
function petsPanel(g, edit, nav) {
  const { db } = g;
  return [
    el('p', { class: 'field-help' }, "Give a pet to a character on that character's page (Summary). A pet comes along while its character is in the party."),
    el('ul', { class: 'entries members' }, g.pets().map((pet) => {
      const owner = g.petOwner(pet.id);
      const tpl = db.pets?.[pet.template];
      return memberRow(g, pet, [
        el('button', { class: 'small', onclick: () => nav.openCharacter(g.pcKeyOf(pet)) }, 'Open'),
        edit && tpl && editButton(() => edit('pets', pet.template)),
      ], [`${tpl?.name ?? pet.template}`, owner ? `${owner.name}'s pet` : 'no owner', tpl?.mount && `mount (carries ${tpl.mount.capacity})`].filter(Boolean).join(' · '));
    })),
  ];
}

/** Fast travel: ride to any discovered place the party can reach. */
function fastTravelView(game, close) {
  const { db } = game;
  const m = game.mountCapacity();
  const opts = game.fastTravelOptions();
  const act = (id) => { const err = game.fastTravel(id); if (err) alertLine(err); else close(); };
  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' }, el('h2', {}, '🐎 Fast travel'), el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('div', { class: 'scroll-area' },
      el('p', { class: m.ok ? 'muted small-text' : 'warn-line' }, `Mounts carry ${m.capacity}; the party needs ${m.riders} seat${m.riders === 1 ? '' : 's'}.`),
      el('p', { class: 'field-help' }, `Costs 1 TU from every character per ${FAST_TRAVEL_EXPLORES} Explores the trip would normally take (rounded up).`),
      !opts.length && el('p', { class: 'muted' }, "There's nowhere else discovered that the party can reach from here."),
      el('ul', { class: 'entries' }, opts.map((o) => el('li', {},
        icon(db, { kind: 'locations', id: o.id }),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' }, label(db.locations[o.id], o.id)),
          el('div', { class: 'muted small-text' }, `${o.explores} Explore${o.explores === 1 ? '' : 's'} away on foot`),
          o.reason && el('div', { class: 'field-help' }, o.reason)),
        el('button', { class: 'primary', disabled: Boolean(o.reason), onclick: () => act(o.id) }, 'Ride', el('span', { class: 'cost' }, o.tu ? `${o.tu} TU each` : 'free')))))));
}

// ---- Character creation (new game) ----

/** Name, gender and race for a new main character. `pick` keeps the choices between renders. */
const ATTR_NAMES = { strength: 'Strength', agility: 'Agility', dexterity: 'Dexterity', constitution: 'Constitution', wisdom: 'Wisdom', intelligence: 'Intelligence', charisma: 'Charisma', perception: 'Perception' };
const ATTR_PLAIN = {
  strength: 'harder weapon hits, faster healing, and heavier gear before it slows you',
  agility: 'dodging attacks, and acting more often in battle',
  dexterity: 'cheaper physical actions, and going first',
  constitution: 'more HP, and shrugging off poisons and wounds',
  wisdom: 'MP comes back faster, resisting magic, and more magical gear',
  intelligence: 'more MP, and stronger spells',
  charisma: 'better luck, resisting curses, and more magical gear',
  perception: 'going first, and acting more often in battle',
};

function creationView(game, edit, pick) {
  const { db } = game;
  const races = game.playableRaces().map((id) => db.races[id]);
  pick.race ??= races[0]?.id ?? null;
  const rerender = () => game.refresh();
  const nameInput = el('input', { type: 'text', maxlength: 24, value: pick.name, placeholder: db.config.player?.name ?? 'Character name', 'aria-label': 'Name', autocomplete: 'off' });
  nameInput.addEventListener('input', () => { pick.name = nameInput.value; begin.disabled = !ready(); });
  const genderless = () => Boolean(db.races?.[pick.race]?.genderless);
  const ready = () => Boolean(pick.name.trim() && (pick.gender || genderless()) && pick.race);
  const begin = el('button', {
    class: 'primary begin-btn', disabled: !ready(),
    onclick: () => { const err = game.createCharacter(pick); if (err) alertLine(err); else { pick.name = ''; pick.gender = null; } },
  }, 'Begin the adventure');
  const attrRow = (race) => el('div', { class: 'race-attrs' }, Object.keys(ATTRIBUTES).map((k) => {
    const v = Number(race.attributes?.[k] ?? 20);
    return el('span', { class: v > 20 ? 'attr up' : v < 20 ? 'attr down' : 'attr', title: `${ATTR_NAMES[k]}: ${ATTR_PLAIN[k]}` }, `${ATTRIBUTES[k].short} ${v}`);
  }));
  // What each attribute does, in plain words (the character sheet's Summary has the exact rules).
  const attrGuide = el('details', { class: 'attr-guide' },
    el('summary', {}, 'What the attributes do'),
    el('div', { class: 'attr-guide-grid small-text' }, Object.keys(ATTRIBUTES).map((k) => el('div', {},
      el('b', {}, `${ATTRIBUTES[k].short} `), el('span', { class: 'muted' }, `${ATTR_NAMES[k]}: `), ATTR_PLAIN[k]))),
    el('p', { class: 'muted small-text' }, '20 is average. Every attribute is also rolled in story challenges, and classes and gear raise them as you go.'));
  return el('section', { class: 'panel-view creation' },
    el('div', { class: 'bar' }, el('h2', {}, `⚔️ ${db.config.title ?? 'New game'}: create a character`)),
    el('div', { class: 'scroll-area' },
      el('div', { class: 'creation-row' },
        el('label', { class: 'creation-field' }, el('b', {}, 'Name'), nameInput),
        !genderless() && el('div', { class: 'creation-field' }, el('b', {}, 'Gender'),
          el('div', { class: 'choice-row', role: 'radiogroup', 'aria-label': 'Gender' }, Object.entries(GENDERS).map(([id, text]) => el('button', {
            class: pick.gender === id ? 'choice active' : 'choice', role: 'radio', 'aria-checked': String(pick.gender === id),
            onclick: () => { pick.gender = id; rerender(); },
          }, text))))),
      el('h3', {}, 'Race'),
      attrGuide,
      el('div', { class: 'race-grid', role: 'radiogroup', 'aria-label': 'Race' }, races.map((r) => {
        const cards = Object.entries(countList(r.deck)).map(([id, n]) => `${db.actions?.[id]?.name ?? id}${n > 1 ? ` ×${n}` : ''}`);
        const bonus = describeBonusParts(r.bonuses ?? {}, 1, SHORT);
        return el('article', {
          class: pick.race === r.id ? 'race-card active' : 'race-card', role: 'radio', tabindex: 0, 'aria-checked': String(pick.race === r.id),
          onclick: () => { pick.race = r.id; rerender(); },
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.race = r.id; rerender(); } },
        },
          el('div', { class: 'class-head' }, icon(db, { kind: 'races', id: r.id }),
            el('div', { class: 'grow' }, el('div', { class: 'entry-name' }, r.name ?? r.id),
              r.description && el('div', { class: 'entry-desc' }, r.description)),
            edit && editButton(() => edit('races', r.id))),
          attrRow(r),
          (cards.length > 0 || bonus.length > 0) && el('div', { class: 'small-text' },
            cards.length > 0 && el('div', {}, el('b', {}, '🃏 Cards: '), ...cardChips(db, r.deck)),
            bonus.length > 0 && el('div', {}, el('b', {}, '✨ Bonuses: '), bonus.join(', '))));
      })),
      !races.length && el('p', { class: 'muted' }, 'No playable races yet: add one in admin mode (Content → Races, "Playable").'),
      (() => { // races still to earn: reach a rank with their people
        const locked = Object.values(db.races ?? {}).filter((r) => !r.playable && r.unlock?.faction && !races.includes(r));
        return locked.length > 0 && el('p', { class: 'muted small-text locked-races' }, el('b', {}, '🔒 More races: '),
          locked.map((r) => `${r.name} (reach ${RANKS.find((k) => k.id === (r.unlock.rank ?? 'champion'))?.label ?? 'Champion'} with ${db.factions?.[r.unlock.faction]?.name ?? r.unlock.faction})`).join(' · '));
      })(),
      el('div', { class: 'creation-go' }, begin, !ready() && el('span', { class: 'muted small-text' }, ' Choose a name, a gender and a race.'),
        game.characters().slots.some((s) => !s.creating) && el('button', {
          class: 'small cancel-create', onclick: () => { const err = game.cancelCreation(); if (err) alertLine(err); },
        }, '✕ Cancel (back to the other characters)'))));
}

/** Plain-words notes for a stance's special rules. */
function stanceRuleNotes(rules = {}) {
  const out = [];
  if (rules.noMove) out.push("can't Advance or Flee");
  if (rules.failChance) out.push(`${Math.round(rules.failChance * 100)}% of actions fail`);
  if (rules.flying) out.push('flying: out of melee with anyone not flying');
  if (rules.rangedDodge) out.push(`+${Math.round(rules.rangedDodge * 100)}% dodge vs ranged`);
  if (rules.magicAccuracy) out.push(`${rules.magicAccuracy > 0 ? '+' : ''}${Math.round(rules.magicAccuracy * 100)}% hit chance with magic`);
  if (rules.mounted) out.push('riding a mount');
  if (rules.bad) out.push('a bad spot to be in');
  return out;
}


// ---- Achievements ----
// Tabs: All + one per category; a filter for earned / not yet. Secret achievements show "???" until earned.
let achTab = 'all';
let achFilter = 'all';
let achZone = 'all';

function achievementsPanel(game, edit, nav) {
  const { db, state } = game;
  const tot = achievementTotals(db, state);
  const ids = Object.keys(db.achievements ?? {}).filter((id) => achTab === 'all' || db.achievements[id].category === achTab)
    .filter((id) => achFilter === 'all' || (achFilter === 'earned') === isEarned(state, id))
    .filter((id) => achZone === 'all' || (achZone === 'none' ? !db.achievements[id].zone : db.achievements[id].zone === achZone));
  const zonesWith = [...new Set(Object.values(db.achievements ?? {}).map((x) => x.zone).filter(Boolean))].filter((z) => db.zones?.[z]);
  // Earned first (newest first), then closest to done.
  ids.sort((a, b) => (isEarned(state, b) - isEarned(state, a))
    || (isEarned(state, a) ? (state.achievements[b].at ?? 0) - (state.achievements[a].at ?? 0) : achievementFraction(db, state, b) - achievementFraction(db, state, a)));
  const tab = (id, text) => el('button', { class: achTab === id ? 'tab active' : 'tab', 'aria-pressed': String(achTab === id), onclick: () => { achTab = id; nav.refresh(); } }, text);
  const filt = (id, text) => el('button', { class: achFilter === id ? 'small active' : 'small', 'aria-pressed': String(achFilter === id), onclick: () => { achFilter = id; nav.refresh(); } }, text);
  return [
    el('div', { class: 'ach-summary' },
      el('div', {}, el('b', {}, `🏆 ${tot.earned} / ${tot.total}`), el('span', { class: 'muted' }, ' achievements earned')),
      el('div', {}, el('b', {}, `⭐ ${tot.points}`), el('span', { class: 'muted' }, ` / ${tot.maxPoints} points`)),
      el('div', { class: 'meter ach-meter' }, el('div', { class: 'fill', style: `width: ${tot.total ? Math.round((tot.earned / tot.total) * 100) : 0}%` }))),
    titlePicker(game, nav),
    el('div', { class: 'tabs', role: 'tablist' }, tab('all', 'All'),
      Object.entries(ACH_CATEGORIES).map(([id, c]) => { const t = achievementTotals(db, state, id); return tab(id, `${c.icon} ${c.label} ${t.earned}/${t.total}`); })),
    achTab !== 'all' && el('p', { class: 'muted small-text' }, ACH_CATEGORIES[achTab]?.blurb),
    el('div', { class: 'ach-filters' }, filt('all', 'All'), filt('earned', 'Earned'), filt('open', 'Not yet'),
      zonesWith.length > 0 && el('select', { 'aria-label': 'Zone', onchange: (e) => { achZone = e.target.value; nav.refresh(); } },
        el('option', { value: 'all', selected: achZone === 'all' }, 'Every zone'), el('option', { value: 'none', selected: achZone === 'none' }, 'General (no zone)'),
        zonesWith.map((z) => el('option', { value: z, selected: achZone === z }, label(db.zones[z], z))))),
    ids.length ? el('ul', { class: 'entries ach-list' }, ids.map((id) => achievementRow(game, id, edit)))
      : el('p', { class: 'muted' }, achFilter === 'earned' ? 'None earned here yet.' : 'Nothing here.'),
  ];
}

// The title worn after the leader's name (titles.js): every earned title, or none.
function titlePicker(game, nav) {
  const titles = game.titles();
  const worn = game.state.title ?? '';
  return el('div', { class: 'ach-title-picker' },
    el('label', {}, el('b', {}, '🎖️ Title '),
      titles.length
        ? el('select', { 'aria-label': 'Title', onchange: (e) => { game.setTitle(e.target.value || null); nav.refresh(); } },
          el('option', { value: '', selected: !worn }, 'None'),
          titles.map((t) => el('option', { value: t.id, selected: worn === t.id, title: `From ${t.from}` }, t.title)))
        : el('span', { class: 'muted' }, 'None earned yet. Some achievements, and Champion standing with a faction, grant one.')),
    el('span', { class: 'muted small-text' }, ` Shown as ${game.titledName()} on leaderboards, the auction house and the Trophy Wall.`));
}

function achievementRow(game, id, edit) {
  const { db, state } = game;
  const a = db.achievements[id];
  const earned = isEarned(state, id);
  const secret = a.hidden && !earned;
  const diff = achRarity(a);
  const cat = ACH_CATEGORIES[a.category];
  const goals = secret ? [] : achievementProgress(db, state, id);
  const rewards = secret ? [] : describeAchievementRewards(db, a);
  const talentIds = (a.rewards ?? []).filter((e) => e.type === 'unlockTalent').map((e) => e.talent);
  const li = sitem(el('li', { class: earned ? 'ach-row earned' : 'ach-row' },
    el('span', { class: 'ach-icon', 'aria-hidden': 'true' }, secret ? '❔' : a.icon ?? '🏆'),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, secret ? '??? Secret achievement' : label(a, id),
        el('span', { class: 'ach-badge', style: `border-color: ${diff.color}; color: ${diff.color}` }, diff.label),
        el('span', { class: 'muted small-text' }, ` ${cat?.icon ?? ''} ${cat?.label ?? a.category} · ⭐ ${achievementPoints(a)}`),
        earned && el('span', { class: 'ach-earned' }, ` ✔ Earned ${new Date(state.achievements[id].at ?? Date.now()).toLocaleDateString()}`)),
      el('div', { class: 'entry-desc' }, secret ? 'Keep exploring. Some things are only found by those who look.' : a.description),
      !secret && a.title && el('div', { class: 'small-text' }, '🎖️ Title: ', el('b', {}, a.title), earned ? '' : el('span', { class: 'muted' }, ' (when earned)')),
      goals.length > 0 && !earned && el('ul', { class: 'goal-list' }, goals.map((g) => el('li', { class: g.done ? 'done' : '' },
        el('span', { class: 'goal-check' }, g.done ? '☑' : '☐'), ' ', g.text,
        g.need > 1 && el('span', { class: 'muted' }, ` ${g.have.toLocaleString('en-US')}/${g.need.toLocaleString('en-US')}`),
        g.need > 1 && el('div', { class: 'meter goal-meter' }, el('div', { class: 'fill', style: `width: ${Math.round((g.have / g.need) * 100)}%` }))))),
      el('div', { class: 'reward-line' }, el('b', {}, 'Reward: '),
        secret ? el('span', { class: 'muted' }, '???')
          : rewards.length ? rewards.map((r, i) => el('span', { class: 'reward-chip', title: r.icon?.kind === 'talents' ? talentSummary(db, r.icon.id) : '' }, r.icon && halfIcon(db, r.icon), r.text, i < rewards.length - 1 ? ',' : ''))
            : el('span', { class: 'muted' }, 'Bragging rights')),
      !secret && talentIds.map((t) => db.talents?.[t] && el('div', { class: 'muted small-text ach-talent-note' }, `✨ ${label(db.talents[t], t)}: ${talentSummary(db, t)}`))),
    edit && editButton(() => edit('achievements', id))));
  return li;
}

// ---- Talents ----
// Party-wide bonuses. Slots across the top; unlocked talents to slot in; locked ones say which achievement gives them.

/** What a talent does, in one line: its description, else its bonuses. */
function talentSummary(db, id) {
  const t = db.talents?.[id];
  if (!t) return '';
  if (t.description) return t.description;
  const parts = describeBonusParts(t.bonuses ?? {}, 1, SHORT);
  for (const [sk, n] of Object.entries(t.skillBonuses ?? {})) parts.push(`+${n} ${label(db.skills?.[sk], sk)}`);
  for (const [sk, n] of Object.entries(t.freeSkillUses ?? {})) parts.push(`🎁 ${n} free ${label(db.skills?.[sk], sk)} use${n === 1 ? '' : 's'} a day`);
  for (const [sk, n] of Object.entries(t.trainedSkillBonuses ?? {})) parts.push(`+${n} ${label(db.skills?.[sk], sk)} (if trained)`);
  for (const p of t.procs ?? []) parts.push(describeProc(p, db));
  return parts.join(', ');
}

/** Achievements that unlock a talent. */
const talentSources = (db, id) => Object.values(db.achievements ?? {}).filter((a) => (a.rewards ?? []).some((e) => e.type === 'unlockTalent' && e.talent === id));

// Filters on the Talents screen.
let talentTheme = 'all';
let talentShow = 'all'; // all | active | off | locked

function talentsPanel(game, edit, nav) {
  const { db, state } = game;
  const busy = Boolean(state.battle);
  const budget = talentBudget(db, state);
  const chosen = chosenTalents(db, state);
  const used = pointsUsed(db, state);
  const left = budget - used;
  const counts = themeCounts(db, state);
  const reached = new Set(activeResonance(db, state));
  const tiers = resonanceTiers(db);
  const trimmed = (talentState(state).trimmed ?? []).filter((id) => db.talents[id]);
  const act = (fn) => { const err = fn(); if (err) alertLine(err); nav.refresh(); };
  const all = Object.keys(db.talents ?? {}).filter((id) => !isResonance(db.talents[id]));
  const ids = all
    .filter((id) => talentTheme === 'all' || themesOf(db.talents[id]).includes(talentTheme))
    .filter((id) => talentShow === 'all' || (talentShow === 'active' ? chosen.includes(id) : talentShow === 'off' ? isUnlocked(state, id) && !chosen.includes(id) : !isUnlocked(state, id)))
    .sort((x, y) => (chosen.includes(y) - chosen.includes(x)) || (isUnlocked(state, y) - isUnlocked(state, x)) || costOf(db.talents[y]) - costOf(db.talents[x]));
  const themeChip = (th) => el('span', { class: 'talent-theme', title: THEMES[th].blurb }, `${THEMES[th].icon} ${THEMES[th].label}`);
  const row = (id) => {
    const t = db.talents[id]; const r = rarityOf(t);
    const on = chosen.includes(id); const unlocked = isUnlocked(state, id);
    const cost = costOf(t);
    let control;
    if (!unlocked) {
      const src = talentSources(db, id);
      control = el('span', { class: 'muted small-text' }, `🔒 ${src.length ? src.map((a) => (a.hidden && !isEarned(state, a.id) ? 'a secret achievement' : `🏆 ${label(a, a.id)}`)).join(' or ') : 'Not yet available'}`);
    } else if (on) control = el('button', { class: 'small active', disabled: busy, 'aria-pressed': 'true', onclick: () => act(() => game.deactivateTalent(id)) }, '✔ On');
    else control = el('button', { class: 'small', disabled: busy || cost > left, 'aria-pressed': 'false', title: cost > left ? `Needs ${cost} points; ${left} free` : 'Switch it on', onclick: () => act(() => game.activateTalent(id)) }, 'Switch on');
    return sitem(el('div', { class: `talent-card${on ? ' active' : ''}${unlocked ? '' : ' locked'}`, style: `border-color: ${r.color}` },
      el('div', { class: 'talent-head' }, el('span', { class: 'talent-icon', 'aria-hidden': 'true' }, t.icon ?? '✨'),
        el('b', {}, label(t, id)), el('span', { class: 'rarity small-text', style: `color: ${r.color}` }, ` ${r.label}`),
        el('span', { class: 'talent-cost', title: 'Talent points' }, `${cost} pt${cost === 1 ? '' : 's'}`)),
      el('div', { class: 'talent-themes' }, themesOf(t).map(themeChip)),
      el('div', { class: 'small-text' }, talentSummary(db, id)),
      el('div', { class: 'talent-controls' }, control),
      edit && editButton(() => edit('talents', id))));
  };
  const themeCounter = (th) => {
    const mine = tiers.filter((x) => x.theme === th);
    const next = mine.find((x) => counts[th] < x.count);
    return el('button', { class: `talent-res${talentTheme === th ? ' active' : ''}`, 'aria-pressed': String(talentTheme === th), title: mine.map((x) => `${x.count}: ${x.talent.description}`).join('\n'),
      onclick: () => { talentTheme = talentTheme === th ? 'all' : th; nav.refresh(); } },
      el('span', {}, `${THEMES[th].icon} ${THEMES[th].label} `), el('b', {}, String(counts[th])),
      el('span', { class: 'muted small-text' }, next ? ` / ${next.count}` : ' ✔'),
      el('span', { class: 'res-pips', 'aria-hidden': 'true' }, mine.map((x) => el('span', { class: reached.has(x.id) ? 'on' : '' }))));
  };
  const show = (id, text) => el('button', { class: talentShow === id ? 'small active' : 'small', 'aria-pressed': String(talentShow === id), onclick: () => { talentShow = id; nav.refresh(); } }, text);
  return [
    el('p', { class: 'muted small-text' }, `Talents are bonuses for the whole party: every character and pet in the party gets each one that is switched on. Each costs talent points by rarity (common 1, uncommon 2, rare 3, epic 5, legendary 8). The budget grows with achievement points and a few achievements. Talents that share a theme add up to resonance bonuses at 3, 5 and 7.${busy ? ' (Not during a battle.)' : ''}`),
    el('div', { class: 'talent-budget' },
      el('div', {}, el('b', {}, `✨ ${used} / ${budget}`), el('span', { class: 'muted' }, ` talent points used · ${chosen.length} talent${chosen.length === 1 ? '' : 's'} on`)),
      el('div', { class: 'meter talent-meter' }, el('div', { class: 'fill', style: `width: ${budget ? Math.min(100, Math.round((used / budget) * 100)) : 0}%` }))),
    trimmed.length > 0 && el('p', { class: 'warn-line small-text' }, `The talent grid became a points budget. These didn't fit and were switched off: ${trimmed.map((id) => label(db.talents[id], id)).join(', ')}.`),
    el('h3', {}, 'Resonance'),
    el('div', { class: 'talent-res-row' }, Object.keys(THEMES).map(themeCounter)),
    reached.size > 0 && el('ul', { class: 'small-text talent-res-list' }, [...reached].map((rid) => el('li', {}, `${db.talents[rid].icon ?? ''} ${db.talents[rid].description}`))),
    el('div', { class: 'ach-filters' }, show('all', 'All'), show('active', 'On'), show('off', 'Off'), show('locked', 'Locked'),
      talentTheme !== 'all' && el('button', { class: 'small', onclick: () => { talentTheme = 'all'; nav.refresh(); } }, `${THEMES[talentTheme].icon} ${THEMES[talentTheme].label} ✕`)),
    ids.length ? el('div', { class: 'talent-grid' }, ids.map(row)) : el('p', { class: 'muted small-text' }, 'Nothing here.'),
  ];
}


/** Inventory line for a gemstone: what it gives once socketed into gear (and what it cuts into, if uncut). */
function gemLine(db, item) {
  const gem = item.gem ?? {};
  const cuts = Object.values(gem.cuts ?? {}).filter((cid) => db.items[cid]);
  return el('div', { class: 'use-line gem-line' },
    `💎 Socketed: ${describeGem(db, gem, gemBonusParts) || 'no bonuses'}`,
    gem.color && el('span', { class: 'muted small-text' }, ` · fits ${gem.color} sockets`),
    cuts.length > 0 && el('div', { class: 'muted small-text' }, `✂️ Uncut (tier ${gem.tier ?? 1}): a tier-${gem.tier ?? 1} cut pattern makes it ${cuts.map((cid) => db.items[cid].name).join(', ')}`));
}

/** A gem's stat bonuses as phrases ("+2 STR"), for describeGem. */
function gemBonusParts(bonuses) { return describeBonusParts(bonuses ?? {}, 1, SHORT); }
