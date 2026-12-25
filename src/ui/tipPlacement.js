// Keeps hover tooltips on screen. Every tooltip (.stat-pop, .item-pop) opens below its owner by default (CSS).
// When it is shown this places it:
//   - it fits below, inside the window and any scrolling panel it sits in (the log, the inventory): left as it is;
//   - otherwise it is lifted out of the panel's clipping (position: fixed, in window coordinates) and put below or above
//     its owner, whichever side of the window has room (the roomier one if neither does), and kept inside the window.
// It is placed again after a redraw (the game re-renders while the mouse rests on a name) and on scroll.
const OWNERS = '.has-tip, .item-chip, .gear-card';
const POPS = ':scope > .stat-pop, :scope > .item-pop, :scope > * > .stat-pop';
const GAP = 4;
const EDGE = 8;

function clipBox(node) { // the visible area: the window, cut down by any scrolling ancestor
  let top = 0, bottom = window.innerHeight, left = 0, right = window.innerWidth;
  for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) {
      const r = p.getBoundingClientRect();
      top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); left = Math.max(left, r.left); right = Math.min(right, r.right);
    }
  }
  return { top, bottom, left, right };
}

const RESET = { position: '', top: '', bottom: '', left: '', right: '', width: '', maxHeight: '', overflowY: '' };

function place(owner) {
  for (const pop of owner.querySelectorAll(POPS)) {
    Object.assign(pop.style, RESET);
    pop.classList.remove('tip-fixed');
    if (getComputedStyle(pop).display === 'none' || getComputedStyle(pop).position === 'fixed') continue; // hidden, or pinned (phones)
    const box = clipBox(owner);
    const o = owner.getBoundingClientRect();
    const r = pop.getBoundingClientRect();
    if (r.bottom <= box.bottom - EDGE && r.right <= box.right - EDGE && r.left >= box.left) continue; // fits as it is
    // Out of the panel: fixed, in window coordinates.
    const vh = window.innerHeight, vw = window.innerWidth;
    const width = Math.min(r.width, vw - 2 * EDGE);
    const below = vh - o.bottom - GAP - EDGE, above = o.top - GAP - EDGE;
    const down = r.height <= below || below >= above;
    const room = Math.max(60, down ? below : above);
    const height = Math.min(r.height, room);
    const top = down ? o.bottom + GAP : o.top - GAP - height;
    const left = Math.max(EDGE, Math.min(r.left, vw - width - EDGE));
    pop.classList.add('tip-fixed');
    Object.assign(pop.style, { position: 'fixed', top: `${top}px`, bottom: 'auto', left: `${left}px`, right: 'auto', width: `${width}px`,
      ...(height < r.height ? { maxHeight: `${height}px`, overflowY: 'auto' } : {}) });
  }
}

/** Owners the pointer is over or that have focus, innermost last. */
const activeOwners = () => [...document.querySelectorAll(':is(.has-tip, .item-chip, .gear-card):hover, :is(.has-tip, .item-chip, .gear-card):focus-within')];

const tipOpen = (owner) => [...owner.querySelectorAll(POPS)].some((pop) => getComputedStyle(pop).display !== 'none');

/**
 * Touch screens: a tap opens a name's or card's tooltip (it takes focus, and the tap leaves it "hovered"); tapping the same
 * thing again closes it. The owner gets .tip-closed (CSS hides its tooltip) and loses focus; the next tap opens it again.
 */
function installTapToClose() {
  let closing = null;
  document.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse') return;
    const owner = ev.target.closest?.(OWNERS);
    if (!owner || ev.target.closest('.stat-pop, .item-pop')) { closing = null; return; } // a tap inside the tooltip itself
    if (owner.classList.contains('tip-closed')) { owner.classList.remove('tip-closed'); closing = null; return; }
    closing = tipOpen(owner) ? owner : null;
  }, true);
  document.addEventListener('click', (ev) => {
    const owner = closing; closing = null;
    if (!owner || !owner.contains(ev.target)) return;
    owner.classList.add('tip-closed');
    if (owner.contains(document.activeElement)) document.activeElement.blur();
  }, true);
  // A mouse coming over it later (a laptop with a touch screen) shows it as usual.
  document.addEventListener('pointerover', (ev) => {
    if (ev.pointerType === 'mouse') ev.target.closest?.('.tip-closed')?.classList.remove('tip-closed');
  });
}

export function installTipPlacement() {
  installTapToClose();
  const on = (ev) => { const owner = ev.target.closest?.(OWNERS); if (owner) requestAnimationFrame(() => place(owner)); };
  document.addEventListener('mouseover', on);
  document.addEventListener('focusin', on);
  let queued = false;
  const again = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; for (const o of activeOwners()) place(o); }); };
  new MutationObserver(again).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('scroll', again, true); // any scrolling panel
  window.addEventListener('resize', again);
}
