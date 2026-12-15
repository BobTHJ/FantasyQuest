// Tutorial tips: short coach marks that point at a part of the screen, for a new character.
//   - "intro": the main screen, the first time the party is out of a battle and not in a conversation
//   - "combat": the battle controls, at the party's first turn in a battle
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
    { target: q('.story .log'), title: '📜 The story', text: 'Everything that happens appears here, newest at the bottom. Scroll up to read what came before.' },
    { target: q('.story > .bar'), title: '📍 Where the party is', text: 'The current location, with its region, the weather and the date. Time in the world moves with real time.' },
    { target: q('.story > .actions'), title: '🧭 What to do next', text: 'Explore to find encounters here, Rest to heal, and Travel to the places the party knows. Exploring and resting cost TU (time units), which refill over real time.' },
    { target: q('.creatures'), title: '👥 The party', text: 'The party and whoever it meets. Tap a character for its stats. Tap a party member\'s portrait to open their character sheet: gear, skills, cards and behaviors.' },
    { target: q('.menu-wrap > button'), title: '☰ Menu', text: 'New characters, switching between saves, the account, and screens that open up as the game goes on.' },
  ],
  combat: [
    { target: q('.turn-line'), title: '⚔️ Whose turn', text: 'Characters act in turn. Each action costs AP (action points), which build up every round: cheap actions come round sooner.' },
    { target: q('.creatures'), title: '🎯 Friends and foes', text: 'Everyone in the fight, with HP and AP. ⚔→ shows who a character is fighting in melee, ⚔← who is fighting them. Tap anyone for their full stats.' },
    { target: q('.basic-row'), title: '🗡️ Basic actions', text: 'Advance on an enemy to fight it in melee, then Attack. Withdraw steps out of melee; Flee leaves the battle. A greyed-out action shows why it can\'t be used.' },
    { target: q('.hand-row'), title: '🃏 Cards', text: 'Special actions from classes, gear and race, drawn from the deck: 3 at the start and one more each round. The AP cost is in the corner.' },
    { target: q('.auto-btn'), title: '▶ Auto-battle', text: 'Let the party fight on its own, following each character\'s Behaviors. It hands control back if someone gets badly hurt.' },
  ],
  sheet: [
    { target: tab('Summary'), title: '🧍 Summary', text: 'Level, attributes and what they do, HP, MP and buffs. Hover or tap a value to see how it adds up.' },
    { target: tab('Equipment'), title: '🛡️ Equipment', text: 'What this character wears and wields. Equip, swap and repair gear here.' },
    { target: tab('Skills'), title: '📘 Skills', text: 'Gathering, crafting and other skills, with their levels and what they let the party do.' },
    { target: tab('Behaviors'), title: '🧠 Behaviors', text: 'How this character fights on ▶ Auto-battle: a ranked list read from the top every turn.' },
    { target: tab('Deck'), title: '🃏 Deck', text: 'The cards this character takes into battle. Cards come from classes, gear and race; choose which ones go in the deck.' },
  ],
};

/** What each screen is for, shown when its button first appears. */
const PANEL_TIPS = {
  inventory: { name: 'Inventory', title: '🎒 Inventory', text: 'Items the party carries: gear to equip, potions to use, materials to craft or sell.' },
  quests: { name: 'Quests', title: '📜 Quests', text: 'Quests the party has taken, with what each one still needs and where to turn it in.' },
  reputation: { name: 'Reputation', title: '🏛️ Reputation', text: 'How each faction regards the party. Standing opens up (or closes off) quests, shops and trainers.' },
  archive: { name: 'Archive', title: '📚 Archive', text: 'Everything the party has come across: creatures, places, people, items and more.' },
  achievements: { name: 'Achievements', title: '🏆 Achievements', text: 'Milestones for the things the party does. Some come with rewards.' },
  talents: { name: 'Talents', title: '✨ Talents', text: 'Talents unlocked by achievements. Choose which ones are active.' },
  party: { name: 'Party', title: '👥 Party (in the Menu)', text: 'Companions who travel with the party: who leads, who comes along and who waits at Home.' },
  pets: { name: 'Pets', title: '🐾 Pets (in the Menu)', text: 'The party\'s pets: which character each one follows into battle.' },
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
  if (ctx.view === 'character') return group('sheet');
  if (ctx.view !== 'story' || ctx.popupOpen) return [];
  if (s.battle) return s.battle.turn && !s.battle.auto ? group('combat') : [];
  if (s.scene) return [];
  if (!seen.intro) return group('intro');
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
