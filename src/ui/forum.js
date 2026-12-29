// ============================================================================
//  THE FORUM — Menu → 💬 Forum, on the online playtest (server/worker.js "The forum").
// ============================================================================
//
// Categories (admins make them) → topics (anyone starts one, except in admin-only categories like Game Updates)
// → replies. Each post shows its author's highest-level PC and the title their party wears, as when they posted.
// Admins can close or remove (and restore) a topic, remove a single post, and add or delete categories.
//
// forumView(f, close, rerender) draws the page from f, the forum's own state:
//   f.at = { kind: 'home' } | { kind: 'category', id, page } | { kind: 'topic', id, page }
// and loads what it needs (one request at a time) the first time it is drawn there.

import { el } from './dom.js';
import { withTitle } from '../engine/titles.js';

const api = async (path, body) => {
  try {
    const r = await fetch(`/api/forum${path}`, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => null);
    return data ?? { ok: false, error: 'The forum is only on the online playtest.' };
  } catch { return { ok: false, error: "Couldn't reach the forum. Check your connection." }; }
};

/** A fresh forum state (kept by render.js while the game runs). */
export const newForum = () => ({ at: { kind: 'home' }, data: null, loadedFor: null, loading: false, error: null, draft: {}, busy: false });

const ago = (t) => {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
};

/** "Ash, Trophy Hunter · Lv 12" (+ an admin badge). */
function byline(a) {
  const who = a?.name ? withTitle(a.name, a.title) : 'A new adventurer';
  return [
    el('b', { class: 'forum-author' }, who),
    a?.level != null && a?.name ? el('span', { class: 'muted' }, ` · Lv ${a.level}`) : null,
    a?.admin ? el('span', { class: 'forum-admin' }, '🛡️ Admin') : null,
  ];
}

const keyOf = (at) => `${at.kind}:${at.id ?? ''}:${at.page ?? 1}`;

export function forumView(f, close, rerender) {
  const go = (at) => { f.at = at; f.error = null; f.draft = {}; rerender(); };
  const load = async (force = false) => {
    const key = keyOf(f.at);
    if (f.loading || (!force && f.loadedFor === key)) return;
    f.loading = true;
    const path = f.at.kind === 'home' ? '' : `/${f.at.kind}/${f.at.id}?page=${f.at.page ?? 1}`;
    const data = await api(path);
    f.loading = false;
    if (keyOf(f.at) !== key) return load(); // moved on while loading
    f.loadedFor = key;
    if (data.ok) { f.data = data; f.error = null; if (data.page && f.at.page !== data.page) f.at.page = data.page; f.loadedFor = keyOf(f.at); }
    else { f.data = null; f.error = data.error ?? 'Something went wrong.'; }
    rerender();
  };
  /** Send something, then show the result (an error stays on screen). */
  const send = async (body, path, after) => {
    if (f.busy) return;
    f.busy = true; rerender();
    const r = await api(path, body);
    f.busy = false;
    if (!r.ok) { f.error = r.error ?? 'Something went wrong.'; rerender(); return; }
    f.error = null;
    await after?.(r);
    f.loadedFor = null; load(true);
  };
  const admin = Boolean(f.data?.admin);
  const ready = f.loadedFor === keyOf(f.at) && !f.loading;
  if (!ready) load();

  const crumbs = [el('button', { class: 'link-btn', onclick: () => go({ kind: 'home' }) }, 'Forum')];
  if (f.at.kind !== 'home' && f.data?.category && ready) {
    crumbs.push(' › ', f.at.kind === 'topic'
      ? el('button', { class: 'link-btn', onclick: () => go({ kind: 'category', id: f.data.category.id }) }, f.data.category.name)
      : el('span', {}, f.data.category.name));
  }
  if (f.at.kind === 'topic' && f.data?.topic && ready) crumbs.push(' › ', el('span', {}, f.data.topic.title));

  let body;
  if (!ready && !f.error) body = el('p', { class: 'muted' }, 'Loading…');
  else if (!f.data) body = null;
  else if (f.at.kind === 'home') body = homeBody(f, go, send, admin);
  else if (f.at.kind === 'category') body = categoryBody(f, go, send, admin);
  else body = topicBody(f, go, send, admin);

  return el('section', { class: 'panel-view forum' },
    el('div', { class: 'bar' },
      el('span', { class: 'icon' }, '💬'),
      el('h2', {}, 'Forum'),
      el('button', { class: 'small', title: 'Load again', onclick: () => { f.loadedFor = null; rerender(); } }, '↻'),
      el('button', { class: 'small', onclick: close }, '✕ Close')),
    el('div', { class: 'scroll-area' },
      el('div', { class: 'forum-crumbs small-text' }, crumbs),
      f.error && el('p', { class: 'small-text log-hurt' }, f.error),
      body));
}

function pager(f, go) {
  const { page = 1, pages = 1 } = f.data ?? {};
  if (pages <= 1) return null;
  return el('div', { class: 'forum-pager small-text' },
    el('button', { class: 'small', disabled: page <= 1 || null, onclick: () => go({ ...f.at, page: page - 1 }) }, f.at.kind === 'topic' ? '‹ Back' : '‹ Newer'),
    ` Page ${page} of ${pages} `,
    el('button', { class: 'small', disabled: page >= pages || null, onclick: () => go({ ...f.at, page: page + 1 }) }, f.at.kind === 'topic' ? 'Next ›' : 'Older ›'));
}

// data-forum-field: render.js puts the cursor back in the box being typed in when the page is redrawn.
const field = (f, key, attrs, tag = 'input') => el(tag, { ...attrs, 'data-forum-field': key, value: tag === 'input' ? (f.draft[key] ?? '') : null,
  oninput: (e) => { f.draft[key] = e.target.value; } }, tag === 'textarea' ? (f.draft[key] ?? '') : null);

function homeBody(f, go, send, admin) {
  const cats = f.data.categories ?? [];
  return [
    el('p', { class: 'small-text muted' }, 'Talk with everyone playing the playtest. Your posts show your highest-level character and the title your party wears.'),
    el('ul', { class: 'forum-list' }, cats.map((c) => el('li', { class: 'forum-row' },
      el('button', { class: 'forum-row-main', onclick: () => go({ kind: 'category', id: c.id }) },
        el('div', { class: 'forum-row-title' }, c.name, c.adminTopics ? el('span', { class: 'muted small-text' }, ' · news from the admins') : null),
        c.description && el('div', { class: 'muted small-text' }, c.description)),
      el('div', { class: 'forum-row-stats small-text muted' }, `${c.topics} topic${c.topics === 1 ? '' : 's'} · ${c.posts} post${c.posts === 1 ? '' : 's'}`,
        c.lastPostAt ? el('div', {}, `last ${ago(c.lastPostAt)}`) : null),
      admin && !c.topics && el('button', { class: 'small', title: 'Delete this empty category', onclick: () => send({ action: 'deleteCategory', category: c.id }, '/admin') }, '🗑')))),
    admin && el('details', { class: 'forum-form' },
      el('summary', {}, '＋ New category (admins)'),
      field(f, 'catName', { placeholder: 'Name', maxlength: '60' }),
      field(f, 'catDesc', { placeholder: 'Description (optional)', maxlength: '200' }),
      el('label', { class: 'small-text' }, el('input', { type: 'checkbox', checked: f.draft.catAdmin || null, onchange: (e) => { f.draft.catAdmin = e.target.checked; } }), ' Only admins start topics'),
      el('button', { class: 'primary', disabled: f.busy || null, onclick: () => send({ action: 'createCategory', name: f.draft.catName, description: f.draft.catDesc, adminTopics: Boolean(f.draft.catAdmin) }, '/admin', () => { f.draft = {}; }) }, 'Create')),
  ];
}

function categoryBody(f, go, send, admin) {
  const { category, topics = [] } = f.data;
  const canStart = admin || !category.adminTopics;
  return [
    category.description && el('p', { class: 'small-text muted' }, category.description),
    canStart ? el('details', { class: 'forum-form', open: f.draft.open || null, ontoggle: (e) => { f.draft.open = e.target.open; } },
      el('summary', {}, '＋ New topic'),
      field(f, 'title', { placeholder: 'Title', maxlength: '120' }),
      field(f, 'body', { placeholder: 'What would you like to say?', rows: '6', maxlength: '6000' }, 'textarea'),
      el('button', { class: 'primary', disabled: f.busy || null, onclick: () => send({ category: category.id, title: f.draft.title, body: f.draft.body }, '/topic', (r) => { f.at = { kind: 'topic', id: r.topic }; f.draft = {}; }) }, 'Post topic'))
      : el('p', { class: 'small-text muted' }, 'The admins post news here. You can reply to their topics.'),
    !topics.length ? el('p', { class: 'muted' }, 'No topics yet.') : el('ul', { class: 'forum-list' }, topics.map((t) => el('li', { class: `forum-row${t.removed ? ' forum-removed' : ''}` },
      el('button', { class: 'forum-row-main', onclick: () => go({ kind: 'topic', id: t.id }) },
        el('div', { class: 'forum-row-title' }, t.closed ? '🔒 ' : '', t.removed ? '🗑 ' : '', t.title),
        el('div', { class: 'small-text' }, byline(t.author), el('span', { class: 'muted' }, ` · ${ago(t.createdAt)}`))),
      el('div', { class: 'forum-row-stats small-text muted' }, `${t.replies} repl${t.replies === 1 ? 'y' : 'ies'}`, el('div', {}, `last ${ago(t.lastPostAt)}`))))),
    pager(f, go),
  ];
}

function topicBody(f, go, send, admin) {
  const { topic, posts = [] } = f.data;
  const canReply = !topic.removed && (!topic.closed || admin);
  return [
    el('h3', { class: 'forum-topic-title' }, topic.closed ? '🔒 ' : '', topic.title),
    topic.removed && el('p', { class: 'small-text log-hurt' }, 'Removed: only admins see this topic.'),
    admin && el('div', { class: 'forum-admin-bar small-text' }, '🛡️ ',
      el('button', { class: 'small', disabled: f.busy || null, onclick: () => send({ action: 'closeTopic', topic: topic.id, closed: !topic.closed }, '/admin') }, topic.closed ? '🔓 Reopen' : '🔒 Close'),
      ' ',
      el('button', { class: 'small', disabled: f.busy || null, onclick: () => send({ action: 'removeTopic', topic: topic.id, removed: !topic.removed }, '/admin', () => { if (!topic.removed) f.at = { kind: 'category', id: f.data.category.id }; }) }, topic.removed ? '↩ Restore topic' : '🗑 Remove topic')),
    pager(f, go),
    el('ol', { class: 'forum-posts' }, posts.map((p) => el('li', { class: `forum-post${p.removed ? ' forum-removed' : ''}${p.author?.admin ? ' forum-by-admin' : ''}` },
      el('div', { class: 'forum-post-head small-text' }, byline(p.author), el('span', { class: 'muted' }, ` · ${ago(p.createdAt)}`),
        admin && el('button', { class: 'small forum-post-tool', disabled: f.busy || null, onclick: () => send({ action: 'removePost', post: p.id, removed: !p.removed }, '/admin') }, p.removed ? '↩ Restore' : '🗑')),
      p.removed && !admin ? el('p', { class: 'muted small-text' }, '(removed by an admin)')
        : el('div', { class: 'forum-post-body' }, p.removed ? el('span', { class: 'muted small-text' }, '(removed) ') : null, p.body)))),
    pager(f, go),
    canReply ? el('div', { class: 'forum-form forum-reply' },
      field(f, 'reply', { placeholder: topic.closed ? 'Reply (closed: admins only)' : 'Write a reply…', rows: '4', maxlength: '6000' }, 'textarea'),
      el('button', { class: 'primary', disabled: f.busy || null, onclick: () => send({ topic: topic.id, body: f.draft.reply }, '/reply', () => { f.draft = {}; f.at = { kind: 'topic', id: topic.id, page: 'last' }; }) }, 'Reply'))
      : !topic.removed && el('p', { class: 'small-text muted' }, '🔒 This topic is closed.'),
  ];
}
