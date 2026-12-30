// Tutorial tips: short coach marks that point at a part of the screen, for a new character.
//   - "intro": the main screen, the first time the party is out of a battle and not in a conversation
//   - "combat": the battle controls, at the party's first turn in a battle
//   - "challenge": a story challenge's steps and odds, the first time one is on screen
//   - "levelPoint": how to train a class, once the main character has a level point and no class
//   - "gearLoadouts" / "deckLoadouts": the Equipment and Deck tabs' loadout bars, the first time each is on screen
//   - "foods": the character sheet's Foods tab, the first time it's there (after a character's first meal)
//   - "sheet": the character sheet's tabs, the first time a sheet is opened
//   - "panel:<id>": a screen that just became available in the toolbar or the Menu (Inventory, Quests…)
// What has been seen is kept in the save (state.tutorial.seen), so it follows the character to other devices.
// Characters made before tips existed start with tips off; the Menu turns them on (or off) for any character.

import { el } from './dom.js';

const q = (sel) => () => document.querySelector(sel);
/** The tab button on the character sheet whose label includes `text`. */
const tab = (text) => () => [...document.querySelectorAll('.pc-tabs .tab')].find((b) => b.textContent.includes(text));
/** A toolbar button by its name, else the Menu button (for screens that live in the Menu). */
const toolOrMenu = (name) => () => document.querySelector(`.tool-btn[aria-label="${name}"]`) ?? document.querySelector('.menu-wrap > button');

export const TIP_GROUPS = {
  intro: [
    { target: q('.story .log'), title: '📜 The story', text: 'What happens appears here, newest at the bottom. Scroll up to read what came before.' },
    { target: q('.story > .bar'), title: '📍 Where you are', text: 'The place, its region, anything happening there (like 🐺 The Wolf Winter), the weather and the date. The world\'s clock runs in real time: a game day is 4 real hours.' },
    { target: q('.creatures .talk-btn'), title: '💬 Start here', text: 'People give quests (\"Quest Offered\" under a name means one is waiting), train classes and skills, and sell things. Talk to Guild Captain Garrett for your first quest.' },
    { target: q('.story > .actions'), title: '🧭 Getting around', text: '🔍 Explore finds encounters in places outside town (it\'s free). 🧭 Travel goes to places you know; far ones need a few Explores first. 💤 Rest heals the party.' },
    { target: q('.creatures'), title: '⏳ Your character', text: 'Win fights and finish quests to level up. TU (time units) pay for resting, gathering, crafting and some choices: 30 at most, refilling over real time (about 6 every 4 hours). Tap your portrait for your character sheet.' },
    { target: q('.menu-wrap > button'), title: '☰ Menu', text: 'Your characters, new games, more screens as they open up, and these tips (on or off).' },
  ],
  combat: [
    { target: q('.turn-line'), title: '⚔️ Whose turn', text: 'Characters take turns. Each action costs AP (action points), which build up every round, so cheap actions come round sooner.' },
    { target: q('.creatures'), title: '🎯 Friends and foes', text: 'Everyone in the fight, with HP and AP. ⚔→ shows who a character is fighting in melee, ⚔← who is fighting them. Tap anyone for their full stats.' },
    { target: q('.basic-row'), title: '🗡️ Basic actions', text: 'Advance on an enemy to fight it in melee, then Attack. Withdraw steps out of melee; Flee leaves the battle. A greyed-out action says why it can\'t be used.' },
    { target: q('.hand-row'), title: '🃏 Cards', text: 'Special actions from your race, classes and gear: 3 in hand at the start, one more each round. The AP cost is in the corner.' },
    { target: q('.auto-btn'), title: '▶ Auto-battle', text: 'Let the party fight on its own, following each character\'s Behaviors. It stops and hands control back if someone gets badly hurt.' },
  ],
  challenge: [
    { target: q('.story-challenge .sc-head'), title: '🎲 A challenge', text: 'Some encounters are a few steps, each a roll against one attribute (STR, DEX, INT…). Reach enough successes before too many setbacks.' },
    { target: q('.story-challenge .sc-who'), title: '🎯 Your odds', text: 'The button shows the attribute used and the chance of success. Higher attributes, gear and some feats make it easier; with companions, choose who tries.' },
  ],
  levelPoint: [
    { target: q('.creatures .creature.player'), title: '🎓 A level point!', text: 'Each level gives a level point to spend on a class. Find a trainer (they show 🎓 Trains …, like Guild Trainer Brenna in the Guild Hall) and Talk to them to train. Your first class brings new cards and bonuses.' },
  ],
  foodsNew: [
    { target: q('.creatures .creature.player'), title: '🍽️ A new tab: Foods', text: 'After a first meal, each character\'s sheet gets a Foods tab: what they\'ve eaten, what they think of it, and the best thing to eat next. Tap a portrait to open the sheet.' },
  ],
  foods: [
    { target: tab('Foods'), title: '🍽️ Foods', text: 'Everything this character has eaten and what they think of it. A favorite food gives Comfort Food (+3 to every attribute for an hour); a hated one makes them Queasy. Tasting new foods reaches milestones with permanent bonuses, and a varied diet gives a bonus of its own. Eat from the pack right here.' },
  ],
  gearLoadouts: [
    { target: q('.loadout-bar[data-kind="gear"]'), title: '🎒 Gear loadouts', text: 'Save what this character wears as a named set, then put the whole set back on with Equip, from the pack or from whoever is wearing those pieces. Handy for a fighting kit and a gathering kit, say.' },
  ],
  deckLoadouts: [
    { target: q('.loadout-bar[data-kind="deck"]'), title: '🃏 Saved decks', text: 'Save this deck under a name and Load it again later: a deck for bosses, one for crowds. Cards the character has lost since come in at fewer copies.' },
  ],
  sheet: [
    { target: tab('Summary'), title: '🧍 Summary', text: 'Level, attributes and what they do, HP, MP and buffs. Hover or tap a value to see how it adds up.' },
    { target: tab('Equipment'), title: '🛡️ Equipment', text: 'What this character wears and wields. Equip, swap and repair gear here.' },
    { target: tab('Skills'), title: '📘 Skills', text: 'Gathering, crafting and other skills. Skill trainers (📚 Learn Skills) teach new levels for gold and TU.' },
    { target: tab('Feats'), title: '🌟 Feats', text: 'A star map of this character\'s own bonuses. Each level gives a feat point; light a star next to one already lit.' },
    { target: tab('Behaviors'), title: '🧠 Behaviors', text: 'How this character fights on ▶ Auto-battle: a ranked list, read from the top every turn.' },
    { target: tab('Deck'), title: '🃏 Deck', text: 'The cards this character takes into battle, from race, classes and gear. Choose which ones go in.' },
  ],
};

/** What each screen is for, shown when its button first appears. */
const PANEL_TIPS = {
  inventory: { name: 'Inventory', title: '🎒 Inventory', text: 'What the party carries: gear to equip, potions to use, materials to craft with or sell.' },
  quests: { name: 'Quests', title: '📜 Quests', text: 'Quests the party has taken, sorted by zone: what each still needs and who to turn it in to.' },
  reputation: { name: 'Reputation', title: '🏛️ Reputation', text: 'How each faction sees the party. Standing opens (or closes) quests, shops, trainers and titles.' },
  archive: { name: 'Archive', title: '📚 Archive', text: 'Everything the party has come across: creatures, places, people, items and more.' },
  achievements: { name: 'Achievements', title: '🏆 Achievements', text: 'Milestones for what the party does. Some give rewards or a title to wear after your name.' },
  talents: { name: 'Talents', title: '✨ Talents', text: 'Bonuses for the whole party, unlocked by achievements. Each costs talent points; pick which ones are on, within your budget.' },
  party: { name: 'Party', title: '👥 Party (in the Menu)', text: 'Who travels with the party and who leads. Characters left at Home can run errands while you play.' },
  pets: { name: 'Pets', title: '🐾 Pets (in the Menu)', text: 'The party\'s pets, and which character each one follows into battle.' },
};
const panelTip = (id, title) => {
  const t = PANEL_TIPS[id] ?? { name: title.replace(/^\S+\s/, ''), title, text: 'A new screen is available.' };
  return { target: toolOrMenu(t.name), title: t.title, text: t.text };
};

/** Tips to show on this screen, in order: [{ key, tip }], or []. */
function dueTips(game, ctx) {
  const tut = game.state?.tutorial;
  if (!tut || tut.off || game.creating) return [];
  const seen = tut.seen ?? {};
  const group = (name) => (seen[name] ? [] : TIP_GROUPS[name].map((tip, i) => ({ key: name, last: i === TIP_GROUPS[name].length - 1, tip })));
  const s = game.state;
  if (ctx.view === 'character') {
    const tabs = group('sheet').filter((d) => d.tip.target());
    if (tabs.length) return group('sheet');
    // Loadouts and saved decks, the first time their bar is on screen (once they unlock).
    for (const name of ['foods', 'gearLoadouts', 'deckLoadouts']) if (!seen[name] && TIP_GROUPS[name][0].target()) return group(name);
    return [];
  }
  if (ctx.view !== 'story' || ctx.popupOpen) return [];
  if (s.battle) return s.battle.turn && !s.battle.auto ? group('combat') : [];
  if (s.scene) return document.querySelector('.story-challenge .sc-who') ? group('challenge') : [];
  if (!seen.intro) return group('intro');
  // A level point and no class yet: how to train one.
  const lead = s.player;
  if (!seen.levelPoint && (lead?.levelPoints ?? 0) > 0 && !Object.keys(lead?.classes ?? {}).length) return group('levelPoint');
  // A character's first meal: their sheet now has a Foods tab.
  if (!seen.foodsNew && !seen.foods && [s.player, ...Object.values(s.companions ?? {})].some((pc) => pc && Object.keys(pc.palate?.foods ?? {}).length)) return group('foodsNew');
  // A screen that just became available.
  return ctx.panels.filter((p) => !seen[`panel:${p.id}`]).map((p) => ({ key: `panel:${p.id}`, last: true, tip: panelTip(p.id, p.title) }));
}

let overlay = null;
let step = 0;        // index within the current group
let showingKey = null;

function close() { overlay?.remove(); overlay = null; }

/**
 * Called after every render: show the next tip that's due on this screen (pointing at its element), if any.
 * ctx: { view: 'story' | 'character' | …, panels: [{ id, title }] (visible screens), popupOpen: bool }
 */
export function updateTutorial(game, ctx) {
  const due = dueTips(game, ctx).filter((d) => d.tip.target());
  if (!due.length) { close(); showingKey = null; return; }
  const key = due[0].key;
  if (key !== showingKey) { showingKey = key; step = 0; }
  const list = due.filter((d) => d.key === key);
  const cur = list[Math.min(step, list.length - 1)];
  draw(game, cur, list.length, () => {
    if (step < list.length - 1) { step++; updateTutorial(game, ctx); return; }
    game.tutorialSeen([key]);
    showingKey = null;
    updateTutorial(game, ctx);
  }, () => { game.setTutorial(false); close(); });
}

function draw(game, cur, count, next, skipAll) {
  const target = cur.tip.target();
  const r = target.getBoundingClientRect();
  close();
  const pad = 6;
  const hole = el('div', { class: 'tut-hole', style: `left:${r.left - pad}px; top:${r.top - pad}px; width:${r.width + pad * 2}px; height:${r.height + pad * 2}px` });
  const bubble = el('div', { class: 'tut-bubble', role: 'dialog', 'aria-label': cur.tip.title },
    el('div', { class: 'tut-title' }, cur.tip.title),
    el('div', { class: 'tut-text' }, cur.tip.text),
    el('div', { class: 'tut-buttons' },
      el('button', { class: 'small tut-skip', onclick: skipAll, title: 'Turn tips off (the Menu turns them back on)' }, 'Skip all tips'),
      count > 1 && el('span', { class: 'muted small-text' }, `${step + 1} / ${count}`),
      el('button', { class: 'small primary tut-next', onclick: next }, step < count - 1 ? 'Next ›' : 'Got it')));
  overlay = el('div', { class: 'tut-overlay' }, hole, bubble);
  document.body.appendChild(overlay);
  // Below the highlighted part if there's room, else above it; kept inside the window.
  const w = Math.min(320, window.innerWidth - 24);
  bubble.style.width = `${w}px`;
  const h = bubble.offsetHeight;
  const below = r.bottom + pad + 10;
  const top = below + h <= window.innerHeight - 8 ? below : Math.max(8, r.top - pad - 10 - h);
  const fits = top + h <= window.innerHeight - 8 && (top >= r.bottom || top + h <= r.top);
  bubble.style.top = `${fits ? top : Math.max(8, (window.innerHeight - h) / 2)}px`;
  bubble.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12))}px`;
  bubble.querySelector('.tut-next')?.focus();
}

/** Redraw on resize/rotate, so the highlight follows the element. */
export function watchTutorial(redraw) {
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (overlay) redraw(); }, 150); });
}
