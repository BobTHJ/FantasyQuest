// The edit / create screen for one content entry.
// Form view for the common fields; JSON view for everything (including fields the form doesn't know).

import { el } from '../ui/dom.js';
import { iconForEntry } from '../ui/icons.js';
import { validate } from '../engine/validate.js';
import { fieldsFor, templateFor, kindLabel } from './fields.js';
import { renderFields, createFormContext, hasInvalid } from './form.js';
import { aiStatus, revise } from './ai.js';
import { referencesTo } from './references.js';

const ID_PATTERN = /^[a-z0-9_]+$/;

/**
 * hooks: { onClose(), onDuplicate(entry), beforeWrite(message), written(), writeFailed(), onDone(entry, file) }
 *
 * Draft mode (draft = { entry, file }): edits an AI-generated draft. "Done" hands the entry back
 * through hooks.onDone instead of saving, so several drafts can be saved together.
 */
export function createEditor({ db, kind, id = null, copyFrom = null, draft: aiDraft = null, backend, hooks }) {
  const draftMode = Boolean(aiDraft);
  const existing = id ? db[kind]?.[id] : null;
  const isNew = !existing;
  const fields = fieldsFor(kind);
  const noun = kindLabel(kind);
  const saveLabel = draftMode ? 'Done' : 'Save';

  let draft = aiDraft
    ? clean(aiDraft.entry)
    : existing
      ? clean(existing)
      : copyFrom
        ? { ...clean(copyFrom), id: `${copyFrom.id}_copy` }
        : templateFor(kind);
  let file = existing?._file
    ?? (aiDraft ? (aiDraft.file === `${kind}/${aiDraft.entry.id}.json` ? '' : aiDraft.file) : null)
    ?? (copyFrom?._file && !copyFrom._changed ? copyFrom._file : ''); // '' = new file
  let mode = 'form';
  let jsonText = null;
  let jsonError = null;
  let confirmAnyway = false;
  let confirmDelete = false;
  let busy = false;

  const ctx = createFormContext(db, () => renderBody());
  const preview = el('div', { class: 'editor-preview' });
  const body = el('div', { class: 'scroll-area editor-body' });
  const messages = el('div', { class: 'editor-messages' });
  const modeBtn = el('button', { class: 'small', onclick: toggleMode }, 'JSON view');
  const saveBtn = el('button', { class: 'primary', onclick: save }, saveLabel);
  const deleteBtn = !isNew && !draftMode && el('button', { class: 'danger-outline', onclick: remove }, 'Delete');
  const aiBtn = el('button', { class: 'small', onclick: () => { aiOpen = !aiOpen; renderBody(); } }, '✨ AI');
  let aiOpen = false;
  let aiRequest = '';
  let aiBusy = false;

  const node = el('section', { class: 'panel-view editor' },
    el('div', { class: 'bar' },
      preview,
      el('h2', {}, draftMode ? `Review ${noun} draft` : isNew ? `New ${noun}` : `Edit ${noun}`),
      aiBtn,
      modeBtn,
      el('button', { class: 'small', onclick: () => hooks.onClose() }, '✕ Close'),
    ),
    body,
    el('div', { class: 'editor-footer' },
      messages,
      el('div', { class: 'editor-buttons' },
        saveBtn,
        !isNew && !draftMode && el('button', { onclick: () => hooks.onDuplicate({ ...tidy(ordered(draft)), _file: existing._file, _changed: existing._changed }) }, 'Duplicate'),
        el('span', { class: 'spacer' }),
        deleteBtn,
      ),
    ),
  );

  // Any edit cancels a pending "Save anyway" / "Delete?" confirmation and refreshes the preview.
  node.addEventListener('input', changed);
  node.addEventListener('change', changed);
  renderBody();
  return node;

  function changed(e) {
    if (e.target.closest?.('.editor-buttons, .ai-box')) return;
    updatePreview();
    for (const update of ctx.computed) update();
    if (confirmAnyway) { confirmAnyway = false; saveBtn.textContent = saveLabel; }
  }

  function renderBody() {
    updatePreview();
    ctx.computed.length = 0;
    const head = el('div', { class: 'editor-file muted' },
      isNew ? fileChooser() : `File: content/${existing._file}${existing._changed ? ' (browser copy)' : ''}`,
      el('div', { class: 'small-note' }, draftMode ? 'AI draft: not saved yet.' : backend.local ? backend.describe() : ''),
    );
    const ai = aiOpen && aiBox();

    if (mode === 'form') {
      const known = new Set(fields.map((f) => f.key));
      const extra = Object.keys(draft).filter((k) => !known.has(k) && !k.startsWith('_'));
      body.replaceChildren(...[
        head,
        ai,
        el('div', { class: 'form' }, renderFields(fields, draft, ctx, { lockId: !isNew })),
        extra.length > 0 && el('p', { class: 'field-help' }, `Also has: ${extra.join(', ')} — edit these in JSON view.`),
        !isNew && referencesSection(),
      ].filter(Boolean));
    } else {
      const area = el('textarea', { class: 'code json-all', spellcheck: 'false' });
      area.value = jsonText ?? JSON.stringify(ordered(draft), null, 2);
      const error = el('span', { class: 'field-error' }, jsonError ?? '');
      area.addEventListener('input', () => {
        jsonText = area.value;
        try {
          const parsed = JSON.parse(area.value);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Must be a single { ... } object');
          draft = parsed;
          jsonError = null;
        } catch (err) {
          jsonError = err.message;
        }
        area.classList.toggle('invalid', Boolean(jsonError));
        error.textContent = jsonError ?? '';
      });
      body.replaceChildren(...[head, ai, area, error, !isNew && referencesSection()].filter(Boolean));
    }
  }

  // References: everything that points at this entry, and how; each links to that entry's editor.
  function referencesSection() {
    const refs = referencesTo(db, kind, id);
    return el('section', { class: 'editor-references' },
      el('h3', {}, `References${refs.length ? ` (${refs.length})` : ''}`),
      refs.length === 0
        ? el('p', { class: 'field-help' }, `Nothing else refers to this ${noun.toLowerCase()} yet.`)
        : el('ul', { class: 'ref-list' }, refs.map((r) => {
          const entry = db[r.kind]?.[r.id];
          const name = r.kind === 'config' ? 'Game settings (game.json)' : entry?.name ?? r.id;
          const link = r.kind === 'config' || !hooks.open
            ? el('span', { class: 'ref-name' }, name)
            : el('a', { href: '#', class: 'ref-name', title: `Open ${kindLabel(r.kind).toLowerCase()} "${r.id}" in the editor`,
              onclick: (e) => { e.preventDefault(); hooks.open(r.kind, r.id); } }, name);
          return el('li', {},
            entry && iconForEntry(r.kind, entry, r.id),
            el('span', { class: 'ref-kind' }, r.kind === 'config' ? 'Settings' : kindLabel(r.kind)),
            link,
            r.how.length > 0 && el('span', { class: 'ref-how muted' }, r.how.join(' · ')));
        })));
  }

  // ✨ AI: describe a change ("make it creepier", "add a choice to bribe the guard") and get a revised draft.
  function aiBox() {
    const input = el('textarea', {
      rows: 2,
      placeholder: isNew ? `Describe the ${noun.toLowerCase()} to fill in…` : 'Describe the change, e.g. "add a choice to bribe the guard"',
      'aria-label': 'Describe the change for the AI',
    });
    input.value = aiRequest;
    input.addEventListener('input', () => { aiRequest = input.value; });
    const go = el('button', { class: 'small primary', disabled: aiBusy }, aiBusy ? 'Working…' : 'Apply');
    const note = el('span', { class: 'field-help' });
    aiStatus().then((s) => {
      if (!s.configured) {
        go.disabled = true;
        note.textContent = s.devServer ? 'Needs an API key in .env.local (see README).' : 'Needs npm run dev and an API key (see README).';
      }
    });
    go.addEventListener('click', async () => {
      if (!aiRequest.trim() || aiBusy) return;
      if (jsonError || hasInvalid(ctx)) return showMessages(['Fix the invalid JSON first.'], 'error');
      aiBusy = true;
      renderBody();
      try {
        const current = tidy(ordered(draft));
        const { entry, others } = await revise(db, kind, current, aiRequest, (m) => showMessages([m]));
        draft = isNew ? entry : { ...entry, id };
        jsonText = null;
        aiRequest = '';
        showMessages([`AI changes applied. Review them, then ${saveLabel}.${others ? ` (It also suggested ${others} other entr${others === 1 ? 'y' : 'ies'}; use ✨ Generate in Content for multi-entry changes.)` : ''}`]);
      } catch (err) {
        showMessages([`AI request failed: ${err.message}`], 'error');
      } finally {
        aiBusy = false;
        renderBody();
      }
    });
    return el('div', { class: 'ai-box' }, input, el('div', { class: 'gen-row' }, go, note));
  }

  function toggleMode() {
    if (mode === 'json') {
      if (jsonError) return showMessages(['Fix the JSON before switching back to the form.'], 'error');
      mode = 'form';
      jsonText = null;
      modeBtn.textContent = 'JSON view';
    } else {
      if (hasInvalid(ctx)) return showMessages(['Fix the invalid JSON field(s) first.'], 'error');
      mode = 'json';
      modeBtn.textContent = 'Form view';
    }
    showMessages([]);
    renderBody();
  }

  function fileChooser() {
    const files = [...new Set(Object.values(db[kind] ?? {}).filter((e) => !e._changed).map((e) => e._file))].sort();
    const select = el('select', { 'aria-label': 'Save to file' },
      el('option', { value: '' }, `New file: ${kind}/${draft.id || '<id>'}.json`),
      files.map((f) => el('option', { value: f }, `Add to: ${f}`)));
    select.value = file;
    select.addEventListener('change', () => { file = select.value; });
    return el('label', { class: 'file-choice' }, 'Save in ', select);
  }

  function updatePreview() {
    preview.replaceChildren(iconForEntry(kind, draft, draft.id || '?'));
  }

  async function save() {
    if (busy) return;
    const entry = tidy(ordered(draft));
    const problems = [];
    if (jsonError || hasInvalid(ctx)) problems.push('Fix the invalid JSON first.');
    if (!entry.id) problems.push('ID is required.');
    else if (!ID_PATTERN.test(entry.id)) problems.push('ID can only use lowercase letters, numbers and underscores.');
    if (isNew && entry.id && db[kind]?.[entry.id]) problems.push(`There's already a ${noun.toLowerCase()} with the ID "${entry.id}".`);
    if (!isNew && entry.id !== id) problems.push(`The ID can't be changed (other content may point to "${id}"). Use Duplicate to make a copy with a new ID.`);
    for (const f of fields) {
      if (f.required && f.key !== 'id' && (!f.showIf || f.showIf(entry)) && (entry[f.key] == null || entry[f.key] === '')) {
        problems.push(`${f.label} is required.`);
      }
    }
    if (problems.length) return showMessages(problems, 'error');

    const targetFile = (isNew ? file || `${kind}/${entry.id}.json` : existing._file).slice(kind.length + 1);

    // Check the entry against the rest of the content before saving.
    const testDb = { ...db, [kind]: { ...db[kind], [entry.id]: { ...entry, _file: `${kind}/${targetFile}` } } };
    const prefix = `${kind}/${targetFile} (${entry.id})`;
    const mine = validate(testDb).errors.filter((m) => m.startsWith(prefix)).map((m) => m.slice(prefix.length).replace(/^[:\s›]+/, ''));
    if (mine.length && !confirmAnyway) {
      confirmAnyway = true;
      saveBtn.textContent = 'Save anyway';
      return showMessages(['This entry has problems (you can still save it and fix them later):', ...mine], 'error');
    }

    if (draftMode) return hooks.onDone(entry, `${kind}/${targetFile}`);
    await write(`Saved ${noun.toLowerCase()} "${entry.name ?? entry.id}".`, () => backend.save(kind, entry, { file: targetFile }));
  }

  async function remove() {
    if (busy) return;
    if (!confirmDelete) {
      confirmDelete = true;
      deleteBtn.textContent = 'Really delete?';
      const users = referencesTo(db, kind, id).map((r) => (r.kind === 'config' ? 'game.json' : `${r.kind}/${r.id}`));
      showMessages(users.length
        ? [`Still referenced by: ${users.join(', ')}. Deleting will break those references.`]
        : ['Click again to delete. This removes it from the content files.'], users.length ? 'error' : '');
      setTimeout(() => { confirmDelete = false; if (deleteBtn.isConnected) deleteBtn.textContent = 'Delete'; }, 4000);
      return;
    }
    await write(`Deleted ${noun.toLowerCase()} "${id}".`, () => backend.remove(kind, id));
  }

  async function write(message, action) {
    busy = true;
    saveBtn.disabled = true;
    showMessages(['Saving…']);
    hooks.beforeWrite(message);
    try {
      await action();
      hooks.written();
    } catch (err) {
      hooks.writeFailed();
      busy = false;
      saveBtn.disabled = false;
      showMessages([`Couldn't save: ${err.message}`], 'error');
    }
  }

  function showMessages(lines, kindClass = '') {
    messages.className = `editor-messages ${kindClass}`;
    messages.replaceChildren(...lines.map((l) => el('div', {}, l)));
  }

  // Put keys in form order (then any extras), so saved files read nicely.
  function ordered(obj) {
    const out = {};
    for (const f of fields) if (f.key in obj) out[f.key] = obj[f.key];
    for (const [k, v] of Object.entries(obj)) if (!(k in out) && !k.startsWith('_')) out[k] = v;
    return out;
  }
}

function clean(entry) {
  return structuredClone(Object.fromEntries(Object.entries(entry).filter(([k]) => !k.startsWith('_'))));
}

function tidy(entry) {
  const empty = (v) => v === '' || v == null || (Array.isArray(v) && !v.length)
    || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
  return Object.fromEntries(Object.entries(entry).filter(([, v]) => !empty(v)));
}
