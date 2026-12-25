// Non-modal feedback popups at the top of the screen ("toasts") for actions taken away from the story log: buying and
// selling, using an item, using a skill, crafting… The lines still go to the log too.
//
// Repeated results combine: the same line again (or the same line with different numbers: "Bought 2 Arrows for 4 gold",
// "Bought 3 Arrows for 6 gold") updates one popup and counts it ("×3"), so clicking a button over and over is easy to follow.
// The popups live outside the app's root, so a redraw never touches them, and they never take the clicks meant for the
// page under them except on themselves.

const LIFETIME = 4500; // ms after the last update
const MAX = 5;          // shown at once (the oldest go first)
const list = [];        // { key, text, count, style, node, timer }

function host() {
  let h = document.querySelector('.toast-host');
  if (!h) {
    h = document.createElement('div');
    h.className = 'toast-host';
    h.setAttribute('role', 'status');
    h.setAttribute('aria-live', 'polite');
    document.body.appendChild(h);
  }
  return h;
}

/** Group key: the line with its numbers blanked out, so "Bought 2 …" and "Bought 3 …" combine. */
const keyOf = (text, style) => `${style}|${String(text).replace(/[−-]?\d+(?:[.,]\d+)?/g, '#')}`;

function remove(t) {
  clearTimeout(t.timer);
  const i = list.indexOf(t);
  if (i >= 0) list.splice(i, 1);
  t.node.classList.add('leaving');
  setTimeout(() => t.node.remove(), 200);
}

function arm(t) {
  clearTimeout(t.timer);
  if (t.node.matches(':hover')) return; // re-armed when the pointer leaves
  t.timer = setTimeout(() => remove(t), LIFETIME);
}

function paint(t) {
  t.node.querySelector('.toast-text').textContent = t.text;
  const badge = t.node.querySelector('.toast-count');
  badge.textContent = t.count > 1 ? `×${t.count}` : '';
  badge.hidden = t.count <= 1;
  t.node.classList.remove('bump');
  void t.node.offsetWidth; // restart the little bump animation
  t.node.classList.add('bump');
}

/** Show one line ("narration", "good", "bad", "error"…). Returns nothing. */
export function toast(text, style = 'narration') {
  if (!text || typeof document === 'undefined') return;
  const key = keyOf(text, style);
  let t = list.find((x) => x.key === key);
  if (t) {
    t.count += 1;
    t.text = text;
  } else {
    const node = document.createElement('div');
    node.className = `toast toast-${String(style).replace(/[^a-z-]/gi, '')}`;
    const span = document.createElement('span'); span.className = 'toast-text';
    const badge = document.createElement('b'); badge.className = 'toast-count';
    const close = document.createElement('button');
    close.className = 'toast-close'; close.type = 'button'; close.setAttribute('aria-label', 'Dismiss'); close.textContent = '✕';
    node.append(span, badge, close);
    t = { key, text, count: 1, style, node, timer: null };
    close.addEventListener('click', () => remove(t));
    node.addEventListener('mouseenter', () => clearTimeout(t.timer));
    node.addEventListener('mouseleave', () => arm(t));
    list.push(t);
    host().appendChild(node);
    while (list.length > MAX) remove(list[0]);
  }
  paint(t);
  arm(t);
}

/** Several log entries at once ({ text, style }), e.g. what one click added to the log. */
export function toastLines(entries) {
  // Flavor text (a quest's offer and completion speeches) stays in the log: the popups show what the action did.
  // Party XP: one popup with the total ("+12 XP (split by party)"), not one per member; the log keeps every share.
  const shared = (entries ?? []).some((e) => e?.style === 'xp' && /^Experience: /.test(e.text ?? ''));
  // Reputation and other faction values (Suspicion, Dread…): one popup summing up every change, when there are several.
  const changes = (entries ?? []).filter((e) => e?.factionChange && !e.flavor);
  if (changes.length > 1) toast(factionSummary(changes.map((e) => e.factionChange)), 'reputation');
  for (const e of entries ?? []) {
    if (!e?.text || e.style === 'round' || e.flavor) continue;
    if (changes.length > 1 && e.factionChange) continue;
    if (shared && (e.style === 'xp-gain' || e.style === 'xp-none')) continue;
    toast(shared && e.style === 'xp' ? xpTotalLine(e.text) : e.text, e.style ?? 'narration');
  }
}

const signed = (n) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;

/**
 * Several faction changes as one line, totals per faction (and per value):
 * "Reputation: +5 Greenwood Village, −2 Thieves' Guild · Suspicion +15 (Nestor, 40/100) · Dread: 3"
 */
export function factionSummary(list) {
  const rep = new Map(); const stats = new Map();
  for (const c of list) {
    if (c.stat == null) rep.set(c.faction, (rep.get(c.faction) ?? 0) + Number(c.delta ?? 0));
    else {
      const k = `${c.stat}\u0000${c.faction}`;
      const s = stats.get(k) ?? { ...c, delta: 0 };
      stats.set(k, { ...s, delta: s.delta + Number(c.delta ?? 0), value: c.value, max: c.max });
    }
  }
  const parts = [];
  const r = [...rep].filter(([, n]) => n).map(([f, n]) => `${signed(n)} ${f}`);
  if (r.length) parts.push(`Reputation: ${r.join(', ')}`);
  for (const s of stats.values()) {
    if (s.counter) parts.push(`${s.stat}: ${s.value}`);
    else if (s.delta) parts.push(`${s.stat} ${signed(s.delta)} (${s.faction}${s.max != null ? `, ${s.value}/${s.max}` : ''})`);
  }
  return parts.join(' · ') || 'Reputation unchanged';
}

/** "Experience: 12 XP (3 defeated), shared by 3." → "+12 XP (split by party)"; a solo battle's line → "+12 XP". */
function xpTotalLine(text) {
  const m = /^Experience: ([\d.,]+) XP/.exec(text);
  if (!m) return text;
  return `+${m[1]} XP${/shared by \d+/.test(text) ? ' (split by party)' : ''}`;
}

/** For tests: the popups showing now. */
export const activeToasts = () => list.map(({ text, count, style }) => ({ text, count, style }));
