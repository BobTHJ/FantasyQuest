// A small form engine: turns field definitions (fields.js) into inputs that edit
// a plain object in place. Empty values are removed so the saved JSON stays tidy.

import { el } from '../ui/dom.js';

let uid = 0;

/** ctx = { db, rerender, invalid } — invalid tracks JSON fields that don't parse yet. */
export function createFormContext(db, rerender) {
  return { db, rerender, invalid: new Map(), computed: [] };
}

export function hasInvalid(ctx) {
  for (const keys of ctx.invalid.values()) if (keys.size) return true;
  return false;
}

export function renderFields(fields, obj, ctx, opts = {}) {
  return fields
    .filter((f) => !f.showIf || f.showIf(obj))
    .map((f) => renderField(f, obj, ctx, opts));
}

function set(obj, key, value) {
  if (value === '' || value == null || (Array.isArray(value) && !value.length)) delete obj[key];
  else obj[key] = value;
}

function renderField(field, obj, ctx, opts) {
  const id = `field-${++uid}`;
  const value = obj[field.key];
  let control;

  switch (field.type) {
    case 'textarea': {
      control = el('textarea', { id, rows: field.rows ?? 3, placeholder: field.placeholder ?? '' });
      control.value = value ?? '';
      control.addEventListener('input', () => set(obj, field.key, control.value));
      break;
    }
    case 'number': {
      control = el('input', { id, type: 'number', step: 'any', placeholder: field.placeholder ?? '' });
      control.value = value ?? '';
      control.addEventListener('input', () => set(obj, field.key, control.value === '' ? undefined : Number(control.value)));
      break;
    }
    case 'bool': {
      control = el('input', { id, type: 'checkbox' });
      // invert: a ticked box stores false (e.g. "Only sells" → "buys": false); unticked removes the key.
      control.checked = field.invert ? value === false : Boolean(value);
      control.addEventListener('change', () => {
        set(obj, field.key, field.invert ? (control.checked ? false : undefined) : (control.checked || undefined));
        if (field.rerender) ctx.rerender();
      });
      break;
    }
    case 'select': {
      const options = field.options.map((o) => (typeof o === 'object' ? o : { value: o, label: o })); // strings, or { value, label }
      control = selectEl(id, options, value, { required: field.required, placeholder: field.placeholder }, (v) => {
        set(obj, field.key, v);
        if (field.rerender) ctx.rerender();
      });
      break;
    }
    case 'ref': {
      control = selectEl(id, refOptions(ctx.db, field.kind), value, { required: field.required }, (v) => { set(obj, field.key, v); if (field.rerender) ctx.rerender(); });
      break;
    }
    case 'refList': {
      const list = Array.isArray(value) ? value : [];
      const names = Object.fromEntries(refOptions(ctx.db, field.kind).map((o) => [o.value, o.label]));
      control = el('div', { class: 'chips' },
        list.map((v, i) => el('span', { class: names[v] ? 'chip' : 'chip missing' },
          names[v] ?? `⚠ ${v}`,
          el('button', {
            type: 'button', class: 'chip-x', 'aria-label': `Remove ${v}`,
            onclick: () => { set(obj, field.key, list.filter((_, j) => j !== i)); ctx.rerender(); },
          }, '×'))),
        selectEl(id, refOptions(ctx.db, field.kind).filter((o) => !list.includes(o.value)), '', { placeholder: '+ Add…' }, (v) => {
          if (!v) return;
          set(obj, field.key, [...list, v]);
          ctx.rerender();
        }),
      );
      break;
    }
    case 'json': {
      control = jsonField(id, field, obj, ctx);
      break;
    }
    case 'list': {
      control = listField(id, field, obj, ctx, opts);
      break;
    }
    case 'checks': {
      // Pick several from a fixed list, e.g. primary attributes. options: [{ value, label }]
      const picked = Array.isArray(value) ? value : [];
      control = el('div', { class: 'checks' }, field.options.map((o) => {
        const box = el('input', { type: 'checkbox' });
        box.checked = picked.includes(o.value);
        box.addEventListener('change', () => {
          const now = Array.isArray(obj[field.key]) ? obj[field.key] : [];
          set(obj, field.key, box.checked ? [...now.filter((v) => v !== o.value), o.value] : now.filter((v) => v !== o.value));
        });
        return el('label', { class: 'check', title: o.title ?? null }, box, o.label);
      }));
      break;
    }
    case 'computed': {
      // Read-only, recalculated as you type (e.g. attributes at the current level).
      control = el('div', { class: 'computed' });
      const update = () => control.replaceChildren(...[field.render(obj, ctx.db)].flat().filter(Boolean));
      update();
      ctx.computed.push(update);
      break;
    }
    case 'group': {
      // A nested object (e.g. "attributes"). Empty groups are removed when saving.
      if (!obj[field.key] || typeof obj[field.key] !== 'object' || Array.isArray(obj[field.key])) obj[field.key] = {};
      control = el('div', { class: 'group', style: field.columns ? `--cols: ${field.columns}` : null },
        renderFields(field.fields, obj[field.key], ctx, { ...opts, lockId: false }));
      break;
    }
    default: {
      const locked = field.key === 'id' && opts.lockId;
      control = el('input', { id, type: 'text', placeholder: field.placeholder ?? '', disabled: locked, autocomplete: 'off', spellcheck: field.key === 'id' ? 'false' : null });
      control.value = value ?? '';
      control.addEventListener('input', () => set(obj, field.key, control.value));
      // "suggest": (db) => [values]: offer the values already in use (a datalist; any other text is fine too)
      if (field.suggest) {
        const list = el('datalist', { id: `${id}-list` }, (field.suggest(ctx.db) ?? []).map((v) => el('option', { value: v })));
        control.setAttribute('list', list.id);
        control = el('span', { class: 'suggest-wrap' }, control, list);
      }
    }
  }

  const isGroup = ['list', 'refList', 'group', 'checks', 'computed'].includes(field.type);
  return el('div', { class: `field field-${field.type}`, title: field.title ?? null },
    el(isGroup ? 'span' : 'label', { class: 'field-label', for: isGroup ? null : id },
      field.label, field.required && el('span', { class: 'req' }, ' *')),
    control,
    field.help && el('span', { class: 'field-help' }, field.help),
  );
}

function jsonField(id, field, obj, ctx) {
  const raw = ctx.invalid.get(obj)?.get(field.key);
  const textarea = el('textarea', {
    id, class: raw != null ? 'code invalid' : 'code', rows: field.rows ?? 3,
    spellcheck: 'false', placeholder: field.placeholder ?? '',
  });
  // One-line boxes (e.g. [min, max]) stay on one line; bigger ones are indented for reading.
  textarea.value = raw ?? (obj[field.key] === undefined ? '' : field.rows === 1 ? JSON.stringify(obj[field.key]).replace(/,/g, ', ') : JSON.stringify(obj[field.key], null, 2));
  const error = el('span', { class: 'field-error' }, raw != null ? 'Invalid JSON' : '');

  textarea.addEventListener('input', () => {
    const text = textarea.value;
    let keys = ctx.invalid.get(obj);
    try {
      if (!text.trim()) set(obj, field.key, undefined);
      else {
        const parsed = JSON.parse(text);
        if (field.array && !Array.isArray(parsed)) throw new Error('Should be a list: [ ... ]');
        set(obj, field.key, parsed);
      }
      keys?.delete(field.key);
      textarea.classList.remove('invalid');
      error.textContent = '';
    } catch (err) {
      if (!keys) ctx.invalid.set(obj, (keys = new Map()));
      keys.set(field.key, text);
      textarea.classList.add('invalid');
      error.textContent = err.message;
    }
  });
  return el('div', {}, textarea, error);
}

function listField(id, field, obj, ctx, opts) {
  let items = Array.isArray(obj[field.key]) ? obj[field.key] : [];
  if (field.normalizeItem && items.length) obj[field.key] = items = items.map(field.normalizeItem);
  const update = (next) => { set(obj, field.key, next); ctx.rerender(); };
  const move = (i, d) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    update(next);
  };

  return el('div', { class: 'list' },
    items.map((item, i) => el('div', { class: 'list-item' },
      el('div', { class: 'list-item-bar' },
        el('span', {}, `${field.itemLabel ?? 'Item'} ${i + 1}`),
        el('span', { class: 'list-item-tools' },
          el('button', { type: 'button', class: 'small', disabled: i === 0, 'aria-label': 'Move up', onclick: () => move(i, -1) }, '↑'),
          el('button', { type: 'button', class: 'small', disabled: i === items.length - 1, 'aria-label': 'Move down', onclick: () => move(i, 1) }, '↓'),
          el('button', {
            type: 'button', class: 'small',
            onclick: () => { ctx.invalid.delete(item); update(items.filter((_, j) => j !== i)); },
          }, '✕ Remove'),
        ),
      ),
      renderFields(field.fields, item, ctx, { ...opts, lockId: false }),
    )),
    el('button', {
      id, type: 'button', class: 'small add',
      onclick: () => update([...items, field.newItem?.() ?? {}]),
    }, `+ Add ${(field.itemLabel ?? 'item').toLowerCase()}`),
  );
}

function selectEl(id, options, value, { required = false, placeholder } = {}, onChange) {
  const select = el('select', { id });
  const list = [...options];
  if (value && !list.some((o) => o.value === value)) list.unshift({ value, label: `⚠ ${value} (missing)` });
  if (!required || !value) list.unshift({ value: '', label: placeholder ?? (required ? '— choose —' : '(none)') });
  for (const o of list) select.append(el('option', { value: o.value }, o.label));
  select.value = value ?? '';
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

export function refOptions(db, kind) {
  return Object.values(db[kind] ?? {})
    .filter((e) => !e._crafted)
    .map((e) => ({ value: e.id, label: e.name ? `${e.name} (${e.id})` : e.id }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
