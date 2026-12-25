/* Ramadan mode: theme, sehri and iftar with a live countdown, and the full timetable.
 * Add ?preview=ramadan to the address to see the design outside Ramadan.
 */
import { split } from "./countdown.js";
import { addDays, daysBetween, epochOf, ramadanInfo, shiftMonth, weekday } from "./dates.js";
import { $, h, icon, printSection, setText } from "./dom.js";
import { getLang, nameOf, num, pad, shortDate, t, tableTime, timeText, weekdayName } from "./i18n.js";

const TEASER_DAYS = 90;

/**
 * context() -> { district, districtName, settings, today, days, version }
 * load(year, month, options) -> month result
 */
export function createRamadan({ context, load }) {
  const panel = $("ramadan");
  const fasting = $("fasting");
  const toggle = $("ramadan-toggle");
  const printButton = $("print-ramadan");
  const schedule = $("ramadan-schedule");
  const preview = new URLSearchParams(window.location.search).get("preview") === "ramadan";

  let info = null;
  let open = false;
  let scheduleKey = "";
  let requested = 0;

  function headline() {
    const year = num(info.year ?? "");
    if (info.active) return t("ramadanDay", { day: num(info.day), year });
    if (info.daysUntil === 1) return t("ramadanEve");
    if (info.daysUntil) return t("ramadanSoon", { days: num(info.daysUntil), year });
    return t("ramadanTitle", { year });
  }

  function update() {
    const { district, settings, today } = context();
    if (!district || !today) return;
    info = ramadanInfo(today, settings);
    const active = info.active || preview;
    const teaser = !active && info.daysUntil !== null && info.daysUntil <= TEASER_DAYS;
    panel.hidden = !(active || teaser);
    document.documentElement.classList.toggle("ramadan", active);
    if (panel.hidden) return;

    setText($("ramadan-title"), headline());
    let note = t(info.verified ? "ramadanVerified" : "ramadanEstimated");
    if (preview && !info.active) note = t("ramadanPreview");
    setText($("ramadan-note"), note);
    fasting.hidden = !(active || info.daysUntil === 1);

    if (open) renderSchedule();
  }

  /** Every second: which fast, its two times and the time left. */
  function tick(now) {
    if (panel.hidden || fasting.hidden || !info) return;
    const { today, days } = context();
    const todayData = days.get(today);
    const tomorrowData = days.get(addDays(today, 1));
    const eve = info.daysUntil === 1 && !preview;
    const afterIftar = todayData && now >= epochOf(today, todayData.times.iftar);
    const useTomorrow = eve || afterIftar;
    const fast = useTomorrow ? tomorrowData : todayData;

    if (!fast) {
      setText($("sehri-time"), "--");
      setText($("iftar-time"), "--");
      setText($("fast-label"), "");
      setText($("fast-countdown"), "--:--:--");
      return;
    }
    if (info.active && fast.date > info.end) {
      fasting.hidden = true;
      setText($("ramadan-note"), t("eid"));
      return;
    }

    setText($("sehri-time"), timeText(fast.times.sehri, "sehri"));
    setText($("iftar-time"), timeText(fast.times.iftar, "iftar"));

    let target = epochOf(fast.date, fast.times.sehri);
    let label = "untilSehri";
    if (!useTomorrow && now >= target) {
      target = epochOf(fast.date, fast.times.iftar);
      label = "untilIftar";
    }
    const which = useTomorrow ? "nextFast" : "todayFast";
    setText($("fast-label"), `${t(which)}: ${t(label)}`);
    const { hours, minutes, seconds } = split(target - now);
    setText($("fast-countdown"), num(`${pad(hours)}:${pad(minutes)}:${pad(seconds)}`));
  }

  async function renderSchedule({ force = false } = {}) {
    const { district, districtName, version } = context();
    const { start, end } = info;
    const key = `${district.id}:${start}:${end}:${getLang()}:${version}`;
    if (key === scheduleKey && !force) return;
    scheduleKey = key;
    const ticket = ++requested;
    printButton.hidden = true;
    schedule.replaceChildren(h("p", { class: "placeholder" }, t("loading")));

    const months = [];
    let [year, month] = start.split("-").map(Number);
    const last = end.slice(0, 7);
    while (`${year}-${pad(month)}` <= last && months.length < 3) {
      months.push([year, month]);
      [year, month] = shiftMonth(year, month, 1);
    }

    let results;
    try {
      results = await Promise.all(months.map(([y, m]) => load(y, m, { force })));
    } catch {
      if (ticket !== requested) return;
      scheduleKey = "";
      const retry = h("button", { type: "button", class: "btn" }, icon("retry"), t("retry"));
      retry.addEventListener("click", () => renderSchedule({ force: true }));
      schedule.replaceChildren(h("p", { class: "placeholder" }, t("scheduleError"), h("br"), retry));
      return;
    }
    if (ticket !== requested) return;

    const rows = results.flatMap((r) => r.data.days).filter((d) => d.date >= start && d.date <= end);
    const { today } = context();
    const head = h(
      "tr",
      {},
      ["rozaColumn", "dateColumn"].map((key) => h("th", { scope: "col" }, t(key))),
      ["sehri", "fajr", "iftar"].map((field) => h("th", { scope: "col" }, nameOf(field))),
    );
    const cell = (day, field) =>
      h("td", { class: day.verified.includes(field) ? "is-verified" : undefined }, tableTime(day.times[field]));
    const body = rows.map((day) =>
      h(
        "tr",
        { class: day.date === today ? "is-today" : undefined },
        h("th", { scope: "row" }, num(daysBetween(start, day.date) + 1)),
        h("td", {}, shortDate(day.date), h("small", {}, weekdayName(weekday(day.date)))),
        cell(day, "sehri"),
        cell(day, "fajr"),
        cell(day, "iftar"),
      ),
    );
    schedule.replaceChildren(
      h("p", { class: "print-heading" }, t("printRamadan", { district: districtName, year: num(info.year ?? "") })),
      h("table", { class: "times" }, h("thead", {}, head), h("tbody", {}, body)),
    );
    printButton.hidden = false;
  }

  toggle.addEventListener("click", () => {
    open = !open;
    toggle.setAttribute("aria-expanded", String(open));
    const text = toggle.querySelector("span");
    text.dataset.i18n = open ? "hideSchedule" : "fullRamadan";
    text.textContent = t(text.dataset.i18n);
    schedule.hidden = !open;
    if (open) renderSchedule();
    printButton.hidden = !(open && schedule.querySelector("table"));
  });
  printButton.addEventListener("click", () => printSection("ramadan"));

  return { update, tick };
}
