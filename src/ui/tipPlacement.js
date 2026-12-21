// Keeps hover tooltips on screen. Every tooltip (.stat-pop, .item-pop) opens below its owner by default; when that would
// run past the bottom of the window (or of the scrolling panel it sits in) and there is more room above, it opens above
// instead ("tip-up"). One that would run past the right edge lines up with its owner's right edge ("tip-left").
const OWNERS = '.has-tip, .item-chip, .gear-card';
const POPS = ':scope > .stat-pop, :scope > .item-pop, :scope > * > .stat-pop';

function clipBox(node) { // the visible area: the window, cut down by any scrolling ancestor
  let top = 0, bottom = window.innerHeight, right = window.innerWidth;
  for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll' || o === 'hidden') { const r = p.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); right = Math.min(right, r.right); }
  }
  return { top, bottom, right };
}

function place(owner) {
  for (const pop of owner.querySelectorAll(POPS)) {
    pop.classList.remove('tip-up', 'tip-left');
    if (getComputedStyle(pop).display === 'none' || getComputedStyle(pop).position === 'fixed') continue; // phones: pinned to the bottom
    const box = clipBox(owner);
    const o = owner.getBoundingClientRect();
    const r = pop.getBoundingClientRect();
    if (r.bottom > box.bottom - 4 && o.top - box.top > box.bottom - o.bottom) pop.classList.add('tip-up');
    if (r.right > box.right - 4) pop.classList.add('tip-left');
  }
}

export function installTipPlacement() {
  const on = (ev) => { const owner = ev.target.closest?.(OWNERS); if (owner) requestAnimationFrame(() => place(owner)); };
  document.addEventListener('mouseover', on);
  document.addEventListener('focusin', on);
}
