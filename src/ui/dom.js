/** Tiny DOM helper: el('button', { class: 'x', onclick: fn }, 'text', childNode, [more]) */

// Narration tokens ({leader}, {he}, {party}… see engine/narration.js) are filled in for the current game's party leader
// in every text node and tooltip. Editable fields (textarea, input values) and code views keep the raw text, so the
// editor never saves filled-in names back into content.
let narrator = null;
/** Set the function that fills in narration tokens (render.js calls this with the current game). */
export function setNarrator(fn) { narrator = fn; }
const RAW_TAGS = new Set(['TEXTAREA', 'PRE', 'CODE', 'SCRIPT', 'STYLE']);
const say = (text) => (narrator && text.includes('{') ? narrator(text) : text);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const raw = RAW_TAGS.has(node.tagName);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value != null && value !== false) node.setAttribute(key, (key === 'title' || key === 'aria-label') && typeof value === 'string' ? say(value) : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(raw ? String(child) : say(String(child))));
  }
  return node;
}
