/* Stacked column chart of visitors: returning (bottom) + new (top) = unique visitors.
 * Hover, tap or keyboard focus shows all numbers; a table view sits under each chart.
 */
const SVG_NS = "http://www.w3.org/2000/svg";
const HEIGHT = 220;
const PAD = { top: 10, right: 6, bottom: 26, left: 40 };
const MAX_BAR = 24;
const GAP = 2;
const RADIUS = 4;

export const number = new Intl.NumberFormat("bn-BD");

export const SERIES = [
  { key: "returning_visitors", name: "ফিরে আসা", className: "s-returning" },
  { key: "new_visitors", name: "নতুন", className: "s-new" },
];

function svg(tag, attributes = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

/** A clean upper bound with four whole-number steps. */
export function niceScale(max) {
  const raw = Math.max(1, max) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw && Number.isInteger(s));
  step ??= Math.max(1, Math.ceil(raw));
  return { step, top: step * 4 };
}

/** Column with a flat base and, if `rounded`, 4px rounded top corners. */
function column(x, y, width, height, rounded) {
  const r = rounded ? Math.min(RADIUS, width / 2, height) : 0;
  return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}z`;
}

export function legend() {
  return el(
    "div",
    "chart-legend",
    ...SERIES.map((series) => el("span", null, el("i", `key ${series.className}`), series.name)),
  );
}

/**
 * options.tick(row) -> short axis label, options.title(row) -> full label.
 * Returns { update(rows) }.
 */
export function createChart(container, options) {
  const plot = el("div", "plot");
  const tooltip = el("div", "chart-tooltip");
  tooltip.hidden = true;
  const details = el("details", "table-view");
  const summary = el("summary", null, "টেবিল দেখুন");
  const tableBox = el("div", "table-wrap");
  details.append(summary, tableBox);
  plot.append(tooltip);
  container.replaceChildren(legend(), plot, details);

  let rows = [];
  let drawnWidth = 0;

  function showTooltip(row, centerX) {
    const line = (label, value, key) =>
      el("div", "tt-row", key ? el("i", `line-key ${key}`) : el("i", "line-key none"), el("strong", null, number.format(value)), el("span", null, label));
    tooltip.replaceChildren(
      el("p", "tt-title", options.title(row)),
      line("মোট ভিজিটর", row.visitors),
      ...SERIES.slice().reverse().map((s) => line(s.name, row[s.key], s.className)),
      line("পেজ ভিউ", row.page_views),
    );
    tooltip.hidden = false;
    const width = tooltip.offsetWidth;
    const left = centerX + 12 + width > plot.clientWidth ? centerX - 12 - width : centerX + 12;
    tooltip.style.left = `${Math.max(0, left)}px`;
  }

  function draw() {
    plot.querySelector("svg")?.remove();
    tooltip.hidden = true;
    if (!rows.length) return;
    drawnWidth = plot.clientWidth;
    const width = Math.max(260, drawnWidth);
    const innerW = width - PAD.left - PAD.right;
    const innerH = HEIGHT - PAD.top - PAD.bottom;
    const base = PAD.top + innerH;
    const { step, top } = niceScale(Math.max(...rows.map((row) => row.visitors)));
    const y = (value) => base - (value / top) * innerH;
    const band = innerW / rows.length;
    const bar = Math.max(2, Math.min(MAX_BAR, band - GAP));
    const root = svg("svg", { viewBox: `0 0 ${width} ${HEIGHT}`, width, height: HEIGHT });

    for (let value = 0; value <= top; value += step) {
      root.append(
        svg("line", { class: value ? "gridline" : "axis", x1: PAD.left, x2: width - PAD.right, y1: y(value), y2: y(value) }),
        svg("text", { class: "tick y", x: PAD.left - 6, y: y(value) + 4 }, number.format(value)),
      );
    }

    const every = Math.max(1, Math.ceil(46 / band));
    rows.forEach((row, index) => {
      const x = PAD.left + index * band + (band - bar) / 2;
      const center = x + bar / 2;
      const group = svg("g", {
        class: "bar",
        tabindex: "0",
        role: "img",
        "aria-label": `${options.title(row)}: মোট ভিজিটর ${number.format(row.visitors)}, নতুন ${number.format(row.new_visitors)}, ফিরে আসা ${number.format(row.returning_visitors)}, পেজ ভিউ ${number.format(row.page_views)}`,
      });
      group.append(svg("rect", { class: "hit", x: PAD.left + index * band, y: PAD.top, width: band, height: innerH }));

      let floor = base;
      const present = SERIES.filter((series) => row[series.key] > 0);
      present.forEach((series, i) => {
        const height = Math.max(1, (row[series.key] / top) * innerH);
        const gap = i ? GAP : 0;
        const segment = Math.max(1, height - gap);
        floor -= gap;
        group.append(
          svg("path", { class: series.className, d: column(x, floor - segment, bar, segment, i === present.length - 1) }),
        );
        floor -= segment;
      });

      group.addEventListener("pointerenter", () => showTooltip(row, center));
      group.addEventListener("pointerdown", () => showTooltip(row, center));
      group.addEventListener("focus", () => showTooltip(row, center));
      group.addEventListener("blur", () => (tooltip.hidden = true));
      root.append(group);

      // Label every n-th column, counted from the newest so today is always named.
      if ((rows.length - 1 - index) % every === 0) {
        const edge = Math.min(width - 16, Math.max(PAD.left + 8, center));
        root.append(svg("text", { class: "tick x", x: edge, y: HEIGHT - 8 }, options.tick(row)));
      }
    });
    root.addEventListener("pointerleave", () => (tooltip.hidden = true));
    plot.prepend(root);
  }

  function table() {
    const headings = ["সময়", "ভিজিটর", "নতুন", "ফিরে আসা", "পেজ ভিউ"];
    const head = el("tr", null, ...headings.map((text) => Object.assign(el("th", null, text), { scope: "col" })));
    const body = [...rows]
      .reverse()
      .map((row) =>
        el(
          "tr",
          null,
          Object.assign(el("th", null, options.title(row)), { scope: "row" }),
          ...["visitors", "new_visitors", "returning_visitors", "page_views"].map((key) => el("td", null, number.format(row[key]))),
        ),
      );
    tableBox.replaceChildren(el("table", "times", el("thead", null, head), el("tbody", null, ...body)));
  }

  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      if (rows.length && plot.clientWidth && plot.clientWidth !== drawnWidth) draw();
    }).observe(plot);
  }

  return {
    update(next) {
      rows = next;
      draw();
      table();
    },
  };
}
