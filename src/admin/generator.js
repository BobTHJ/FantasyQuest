// Admin "✨ Generate" screen: describe what you want, get drafts back, review, then save.
// State lives in the view object so it survives redraws (and opening a draft in the editor).

import { el } from '../ui/dom.js';
import { iconForEntry } from '../ui/icons.js';
import { kindLabel } from './fields.js';
import { aiStatus, buildCopyPrompt, checkDrafts, generate, parsePasted } from './ai.js';

const HINTS = [
  ['', 'Whatever fits the request'],
  ['A new location, with its encounters and anything they need (monsters, items, NPCs)', 'A location (with encounters)'],
  ['New encounters for the current location (add them to its table)', 'Encounters for this location'],
  ['Monsters', 'Monsters'],
  ['Items', 'Items'],
  ['NPCs, each with at least one story encounter where the player meets them', 'NPCs (with encounters)'],
];

/**
 * view: { request, hint, linkLocation, status, message, summary, drafts, usage, copyOpen, pasteText }
 * actions: { rerender(), close(), editDraft(index), saveAll(drafts) }
 */
export function generatorView(game, view, actions) {
  const { db } = game;
  view.request ??= '';
  view.hint ??= '';
  view.linkLocation ??= true;
  view.status ??= 'idle';
  view.drafts ??= [];
  const loc = game.currentLocation();

  const status = el('div', { class: `gen-status ${view.status}` }, view.message ?? '');
  const setStatus = (state, message) => { view.status = state; view.message = message; actions.rerender(); };

  // ---- Request form ----
  const request = el('textarea', {
    rows: 4,
    placeholder: 'e.g. "An abandoned mill east of the village, haunted by a miller\'s ghost. 4 encounters, one rare item."',
    'aria-label': 'Describe what to create',
  });
  request.value = view.request;
  request.addEventListener('input', () => { view.request = request.value; });

  const hint = el('select', { 'aria-label': 'What to make' }, HINTS.map(([v, l]) => el('option', { value: v }, l)));
  hint.value = view.hint;
  hint.addEventListener('change', () => { view.hint = hint.value; });

  const link = el('input', { type: 'checkbox', id: 'gen-link' });
  link.checked = view.linkLocation;
  link.addEventListener('change', () => { view.linkLocation = link.checked; });

  const opts = () => ({ kindHint: view.hint || undefined, location: view.linkLocation ? game.state.location : undefined });

  const generateBtn = el('button', {
    class: 'primary',
    disabled: view.status === 'running',
    onclick: async () => {
      if (!view.request.trim()) return setStatus('error', 'Describe what you want first.');
      view.drafts = [];
      view.summary = null;
      setStatus('running', 'Generating…');
      try {
        const result = await generate(db, view.request, opts(), (m) => setStatus('running', m));
        Object.assign(view, { drafts: result.drafts, summary: result.summary, usage: result.usage });
        const bad = result.drafts.filter((d) => d.problems.length).length;
        setStatus(bad ? 'error' : 'done', bad
          ? `Done, but ${bad} draft(s) still have problems. Edit them, or remove them before saving.`
          : `Done. Review the drafts below, then Save all.${usageText(result)}`);
      } catch (err) {
        setStatus('error', err.message);
      }
    },
  }, view.status === 'running' ? 'Generating…' : '✨ Generate');

  const setupNote = el('div', { class: 'gen-setup' });
  aiStatus().then((s) => {
    if (s.configured) {
      setupNote.replaceChildren(el('span', { class: 'muted' }, `Using ${s.model}.`));
      return;
    }
    generateBtn.disabled = true;
    setupNote.replaceChildren(s.devServer
      ? 'No API key yet: add ANTHROPIC_API_KEY to .env.local and restart npm run dev (see README). Meanwhile, "Use a chat instead" works without one.'
      : 'Generate needs the dev server (npm run dev) and an API key. Here you can still use "Use a chat instead".');
  });

  // ---- Copy / paste fallback ----
  const copyArea = view.copyOpen && copyPaste(db, view, opts, setStatus);

  return el('section', { class: 'panel-view' },
    el('div', { class: 'bar' },
      el('h2', {}, '✨ Generate content'),
      el('button', { class: 'small', onclick: actions.close }, '✕ Close'),
    ),
    el('div', { class: 'scroll-area gen-body' },
      el('div', { class: 'form' },
        el('div', { class: 'field' }, el('span', { class: 'field-label' }, 'What should I create?'), request),
        el('div', { class: 'gen-row' },
          el('label', { class: 'field-label' }, 'Make ', hint),
          loc && el('label', { class: 'gen-check', for: 'gen-link' }, link, ` Connect to current location (${loc.name ?? loc.id})`),
        ),
        el('div', { class: 'gen-row' },
          generateBtn,
          el('button', { class: 'small', onclick: () => { view.copyOpen = !view.copyOpen; actions.rerender(); } },
            view.copyOpen ? 'Hide chat option' : 'Use a chat instead'),
        ),
        setupNote,
        copyArea,
        status,
      ),
      view.drafts.length > 0 && draftList(game, view, actions),
    ),
    view.drafts.length > 0 && el('div', { class: 'editor-footer' },
      el('div', { class: 'editor-buttons' },
        el('button', {
          class: 'primary',
          onclick: () => {
            const bad = view.drafts.filter((d) => d.problems.length);
            if (bad.length && !view.confirmSave) {
              view.confirmSave = true;
              return setStatus('error', `${bad.length} draft(s) have problems. Click "Save all anyway" to save them as they are.`);
            }
            actions.saveAll(view.drafts);
          },
        }, view.confirmSave ? 'Save all anyway' : `Save all (${view.drafts.length})`),
        el('span', { class: 'spacer' }),
        el('button', { class: 'danger-outline', onclick: () => { view.drafts = []; view.summary = null; setStatus('idle', ''); } }, 'Discard all'),
      ),
    ),
  );
}

function draftList(game, view, actions) {
  return el('div', { class: 'drafts' },
    view.summary && el('p', { class: 'gen-summary' }, view.summary),
    el('ul', { class: 'entries' },
      view.drafts.map((d, i) => el('li', {},
        iconForEntry(d.kind, d.entry, d.entry.id),
        el('div', { class: 'grow' },
          el('div', { class: 'entry-name' },
            d.entry.name ?? d.entry.id,
            el('span', { class: 'muted id' }, ` ${kindLabel(d.kind)} · ${d.entry.id}`),
            el('span', { class: d.isUpdate ? 'badge update' : 'badge new' }, d.isUpdate ? 'update' : 'new')),
          el('div', { class: 'entry-desc' }, d.entry.text ?? d.entry.description ?? '', el('span', { class: 'file' }, ` → ${d.file}`)),
          d.problems.map((p) => el('div', { class: 'draft-problem' }, `✖ ${p}`)),
          d.warnings.map((w) => el('div', { class: 'draft-warning' }, `⚠ ${w}`)),
        ),
        el('span', { class: 'row-tools' },
          el('button', { class: 'small', onclick: () => actions.editDraft(i) }, '✏️ Review'),
          el('button', {
            class: 'small',
            onclick: () => {
              view.drafts.splice(i, 1);
              checkDrafts(game.db, view.drafts);
              view.confirmSave = false;
              actions.rerender();
            },
          }, '✕')),
      ))),
  );
}

function copyPaste(db, view, opts, setStatus) {
  const prompt = el('textarea', { class: 'code', rows: 6, readonly: true });
  const copy = el('button', {
    class: 'small',
    onclick: async () => {
      if (!view.request.trim()) return setStatus('error', 'Describe what you want first, then copy the prompt.');
      prompt.value = buildCopyPrompt(db, view.request, opts());
      try { await navigator.clipboard.writeText(prompt.value); copy.textContent = 'Copied ✓'; }
      catch { prompt.select(); copy.textContent = 'Press Ctrl+C to copy'; }
    },
  }, '1. Copy prompt');
  const paste = el('textarea', { class: 'code', rows: 6, placeholder: '3. Paste Claude\'s JSON reply here' });
  paste.value = view.pasteText ?? '';
  paste.addEventListener('input', () => { view.pasteText = paste.value; });

  return el('div', { class: 'copy-paste' },
    el('p', { class: 'field-help' }, 'No API key needed: copy the prompt, paste it into a Claude chat (claude.ai), then paste the reply back here.'),
    el('div', { class: 'gen-row' }, copy, el('span', { class: 'muted' }, '2. Paste it into a Claude chat')),
    prompt,
    paste,
    el('button', {
      class: 'small',
      onclick: () => {
        try {
          const { summary, drafts } = parsePasted(db, view.pasteText ?? '');
          Object.assign(view, { summary, drafts, confirmSave: false });
          const bad = drafts.filter((d) => d.problems.length).length;
          setStatus(bad ? 'error' : 'done', bad ? `${bad} draft(s) have problems. You can paste them back into the chat to fix, or edit them here.` : 'Loaded. Review the drafts below, then Save all.');
        } catch (err) {
          setStatus('error', `Couldn't read that: ${err.message}`);
        }
      },
    }, '4. Use pasted result'),
  );
}

function usageText({ usage, model }) {
  if (!usage?.input_tokens) return '';
  return ` (${model ?? 'model'}: ${usage.input_tokens.toLocaleString()} tokens in, ${usage.output_tokens.toLocaleString()} out)`;
}
