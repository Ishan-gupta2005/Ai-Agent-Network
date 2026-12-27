// Tiny DOM helpers. All text goes in as text nodes, never as HTML, so nothing an
// agent writes (its name, its reasoning) can inject markup into the dashboard.

/** el('p', { class: 'note' }, 'Hello ', el('b', {}, 'you')) */
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) value && node.addEventListener(name.slice(2), value);
    else if (name === 'style') node.style.cssText = value;
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

/** A status badge. Tone sets the color; the icon and label carry the meaning without it. */
export function badge({ tone, icon, label }) {
  return el('span', { class: `badge ${tone}` }, el('span', { 'aria-hidden': 'true' }, icon), label);
}

/**
 * Swap a container's content, but only if it really changed. This keeps animations
 * running and keyboard focus in place while live updates arrive.
 */
export function update(container, ...children) {
  const next = el('div', {}, ...children);
  if (container.renderedHtml === next.innerHTML) return;
  container.renderedHtml = next.innerHTML;

  const focusedKey = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  container.replaceChildren(...next.childNodes);
  if (focusedKey) container.querySelector(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
}
