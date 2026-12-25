/* Tiny DOM helpers. Text is always set as text, never parsed as HTML. */
const SVG_NS = "http://www.w3.org/2000/svg";

export const $ = (id) => document.getElementById(id);

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== undefined && child !== null && child !== false));
  return node;
}

export function svg(tag, attributes = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name, className = "icon") {
  const node = svg("svg", { class: className, "aria-hidden": "true" });
  node.append(svg("use", { href: `assets/icons/sprite.svg#${name}` }));
  return node;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** Prints only one section of the page (see the print rules in responsive.css). */
export function printSection(name) {
  document.body.dataset.print = name;
  window.addEventListener("afterprint", () => delete document.body.dataset.print, { once: true });
  window.print();
}
