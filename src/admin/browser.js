// Admin "Content" screen: every entry of every kind (discovered or not),
// with search, Edit, + New, 🎲 Random Object (edit a random entry of any kind) and quick test buttons.

import { el } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { CORE_KINDS } from '../engine/content.js';
import { kindLabel, kindPlural } from './fields.js';

/**
 * view: { kind, filter }   (kept between redraws)
 * actions: { edit(kind,id), create(kind), generate(), goTo(id), run(id), close(), rerender() }
 */
export function contentBrowser(game, view, backend, actions) {
  const { db } = game;
  const kinds = [...new Set([...CORE_KINDS, ...Object.keys(db).filter((k) => k !== 'config')])];
  view.kind ??= 'locations';
  view.filter ??= '';

  const list = el('ul', { class: 'entries' });
  const drawList = () => {
    const q = view.filter.trim().toLowerCase();
    const entries = Object.values(db[view.kind] ?? {})
      .filter((e) => !e._crafted) // crafted item variants live in saves, not content
      .filter((e) => !q || `${e.id} ${e.name ?? ''} ${e.text ?? ''} ${e.description ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
    list.replaceChildren(...(entries.length
      ? entries.map((e) => row(e))
      : [el('li', { class: 'muted' }, q ? 'Nothing matches.' : `No ${view.kind} yet.`)]));
  };

  const row = (e) => el('li', {},
    icon(db, { kind: view.kind, id: e.id }),
    el('div', { class: 'grow' },
      el('div', { class: 'entry-name' }, e.name ?? e.id, el('span', { class: 'muted id' }, ` ${e.id}`),
        e._changed && el('span', { class: 'badge' }, 'edited in browser')),
      el('div', { class: 'entry-desc' }, e.type ? `${e.type} · ` : '', e._file),
      e.tags?.length > 0 && el('div', { class: 'tag-chips' }, e.tags.map((t) => el('span', { class: 'tag-chip' }, `#${db.tags?.[t]?.name ?? t}`)))),
    el('span', { class: 'row-tools' },
      view.kind === 'locations' && el('button', { class: 'small', title: 'Teleport here', onclick: () => actions.goTo(e.id) }, 'Go'),
      view.kind === 'encounters' && el('button', { class: 'small', title: 'Start this encounter now', onclick: () => actions.run(e.id) }, '▶ Run'),
      el('button', { class: 'small', onclick: () => actions.edit(view.kind, e.id) }, '✏️ Edit')),
  );

  // Any entry of any kind, each equally likely (crafted item variants excluded, as in the list).
  const openRandom = () => {
    const all = kinds.flatMap((k) => Object.values(db[k] ?? {})
      .filter((e) => e && typeof e === 'object' && e.id && !e._crafted)
      .map((e) => [k, e.id]));
    if (!all.length) return;
    const [kind, id] = all[Math.floor(Math.random() * all.length)];
    view.kind = kind; // back on the matching tab after closing the editor
    view.filter = '';
    actions.edit(kind, id);
  };

  const search = el('input', { type: 'search', placeholder: `Search ${view.kind}…`, 'aria-label': 'Search' });
  search.value = view.filter;
  search.addEventListener('input', () => { view.filter = search.value; drawList(); });
  drawList();

  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      el('h2', {}, '🗂 Content'),
      el('button', { class: 'small', onclick: actions.close }, '✕ Close'),
    ),
    el('nav', { class: 'kind-tabs' },
      kinds.map((k) => el('button', {
        class: k === view.kind ? 'tab active' : 'tab',
        onclick: () => { view.kind = k; view.filter = ''; actions.rerender(); },
      }, kindPlural(k), el('span', { class: 'count' }, ` ${Object.keys(db[k] ?? {}).length}`)))),
    backend.local && localChanges(backend, actions),
    el('div', { class: 'browser-tools' },
      search,
      el('button', { title: 'Open the editor for a random entry of any kind', onclick: openRandom }, '🎲 Random Object'),
      el('button', { onclick: actions.generate }, '✨ Generate'),
      el('button', { class: 'primary', onclick: () => actions.create(view.kind) }, `+ New ${kindLabel(view.kind).toLowerCase()}`)),
    el('div', { class: 'scroll-area' }, list),
  );
}

// Built game only: edits live in this browser until copied into the content files.
function localChanges(backend, actions) {
  const count = backend.count();
  const out = el('div', { class: 'export-area' });
  let confirmDiscard = false;
  const discard = el('button', {
    class: 'small',
    onclick: () => {
      if (!confirmDiscard) { confirmDiscard = true; discard.textContent = 'Really discard?'; return; }
      backend.discard();
      location.reload();
    },
  }, 'Discard');
  return el('div', { class: 'local-note' },
    el('div', {}, `No dev server, so edits are saved in this browser only. ${count} change(s).`),
    count > 0 && el('div', { class: 'row-tools' },
      el('button', {
        class: 'small',
        onclick: () => {
          const area = el('textarea', { class: 'code', rows: 10, readonly: true });
          area.value = backend.exportText();
          const copy = el('button', {
            class: 'small',
            onclick: async () => {
              try { await navigator.clipboard.writeText(area.value); copy.textContent = 'Copied'; }
              catch { area.select(); copy.textContent = 'Press Ctrl+C to copy'; }
            },
          }, 'Copy');
          out.replaceChildren(area, copy);
        },
      }, 'Export'),
      discard),
    out,
  );
}
