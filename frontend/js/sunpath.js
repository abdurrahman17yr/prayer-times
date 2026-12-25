/* The hero's signature: today's path of the sun with the six waqt marked on it. */
import { epochOf } from "./dates.js";
import { svg as el } from "./dom.js";
import { nameOf, t, timeText } from "./i18n.js";

const MARKS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
// Where each label sits so that it stays clear of the curve: [dx, dy, anchor]
const LABELS = {
  fajr: [0, 17, "middle"],
  sunrise: [-6, -5, "end"],
  dhuhr: [0, -10, "middle"],
  asr: [6, -5, "start"],
  maghrib: [6, -5, "start"],
  isha: [0, 17, "middle"],
};
const MARGIN_TIME = 95 * 60_000; // night shown before Fajr and after Isha

export function createSunPath(root) {
  let day = null;
  let scene = null;
  let lastNow = null;
  let drawnWidth = 0;

  function draw() {
    root.replaceChildren();
    scene = null;
    if (!day) return;

    drawnWidth = Math.round(root.clientWidth) || 320;
    const width = Math.max(280, drawnWidth);
    const height = width > 560 ? 150 : 126;
    const horizon = Math.round(height * 0.68);
    const rise = horizon - 28;
    const dip = 14;
    const margin = 18;
    root.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const at = Object.fromEntries(MARKS.map((name) => [name, epochOf(day.date, day.times[name])]));
    const start = at.fajr - MARGIN_TIME;
    const end = at.isha + MARGIN_TIME;
    const x = (time) => margin + ((time - start) / (end - start)) * (width - 2 * margin);
    const y = (time) => {
      if (time < at.sunrise) return horizon + dip * Math.sin((Math.PI / 2) * ((at.sunrise - time) / (at.sunrise - start)));
      if (time > at.maghrib) return horizon + dip * Math.sin((Math.PI / 2) * ((time - at.maghrib) / (end - at.maghrib)));
      return horizon - rise * Math.sin(Math.PI * ((time - at.sunrise) / (at.maghrib - at.sunrise)));
    };
    const curve = (from, to) =>
      Array.from({ length: 41 }, (_, i) => {
        const time = from + ((to - from) * i) / 40;
        return `${i ? "L" : "M"}${x(time).toFixed(1)} ${y(time).toFixed(1)}`;
      }).join(" ");

    root.append(
      el("line", { class: "horizon", x1: 0, x2: width, y1: horizon, y2: horizon }),
      el("path", { class: "night-arc", d: curve(start, at.sunrise) }),
      el("path", { class: "day-arc", d: curve(at.sunrise, at.maghrib) }),
      el("path", { class: "night-arc", d: curve(at.maghrib, end) }),
    );
    for (const name of MARKS) {
      const cx = x(at[name]);
      const cy = y(at[name]);
      const [dx, dy, anchor] = LABELS[name];
      root.append(
        el("circle", { class: "mark", cx, cy, r: 3.5 }),
        el("text", { x: cx + dx, y: cy + dy, class: `at-${anchor}` }, nameOf(name)),
      );
    }
    const orb = el("g");
    root.append(orb);
    const list = MARKS.map((name) => `${nameOf(name)} ${timeText(day.times[name], name)}`).join(", ");
    root.setAttribute("aria-label", t("sunPath", { list }));
    scene = { x, y, start, end, at, orb, daylight: null };
    if (lastNow) place(lastNow);
  }

  /** Moves the sun (day) or crescent (night) to the current moment. */
  function place(now) {
    lastNow = now;
    if (!scene) return;
    const { x, y, start, end, at, orb } = scene;
    const daylight = now >= at.sunrise && now < at.maghrib;
    if (daylight !== scene.daylight) {
      scene.daylight = daylight;
      orb.replaceChildren(
        ...(daylight
          ? [el("circle", { class: "orb-glow", r: 14 }), el("circle", { class: "orb", r: 7 })]
          : [el("path", { class: "moon", d: "M2-7a7.5 7.5 0 1 0 5.5 11.5A6 6 0 0 1 2-7z" })]),
      );
    }
    const time = Math.min(end, Math.max(start, now));
    orb.setAttribute("transform", `translate(${x(time).toFixed(1)} ${y(time).toFixed(1)})`);
  }

  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      if (day && Math.round(root.clientWidth) !== drawnWidth) draw();
    }).observe(root);
  }

  return {
    set(next) {
      day = next ?? null;
      draw();
    },
    update: place,
  };
}
