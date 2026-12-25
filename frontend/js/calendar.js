/* Monthly timetable: browse months, highlight today, print. */
import { hijriDate, shiftMonth, weekday } from "./dates.js";
import { $, h, icon, printSection, setText } from "./dom.js";
import { hijriMonthName, monthName, nameOf, num, t, tableTime, weekdayName } from "./i18n.js";

const FIELDS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
const FIRST_YEAR = 2020; // limits of the server API
const LAST_YEAR = 2100;

/**
 * context() -> { district, districtName, settings, today }
 * load(year, month, options) -> month result;  peek(year, month) -> saved result or null
 */
export function createCalendar({ context, load, peek }) {
  const section = $("calendar-section");
  const table = $("calendar");
  const label = $("month-label");
  const legend = $("calendar-legend");
  const note = $("calendar-note");

  let view = null; // { year, month }
  let result = null;
  let failed = false;
  let followToday = true;
  let requested = 0;
  let loadedKey = "";
  let scrolledKey = "";
  let visible = !("IntersectionObserver" in window);

  const currentMonth = () => {
    const [year, month] = context().today.split("-").map(Number);
    return { year, month };
  };
  const keyOf = ({ year, month }) => `${context().district.id}:${year}-${month}`;

  async function fetchView({ force = false } = {}) {
    const ticket = ++requested;
    const key = keyOf(view);
    loadedKey = key;
    result = peek(view.year, view.month);
    failed = false;
    render();
    try {
      const fresh = await load(view.year, view.month, { force });
      if (ticket !== requested) return;
      result = fresh;
    } catch {
      if (ticket !== requested) return;
      failed = !result;
      loadedKey = ""; // try again next time
    }
    render();
  }

  function render() {
    if (!view) return;
    const { district, districtName, settings, today } = context();
    const title = `${monthName(view.month)} ${num(view.year)}`;
    setText(label, title);
    setText($("print-heading"), t("printTitle", { district: districtName, month: title }));
    $("prev-month").disabled = view.year === FIRST_YEAR && view.month === 1;
    $("next-month").disabled = view.year === LAST_YEAR && view.month === 12;

    const days = result?.data.district === district.id ? result.data.days : null;
    if (!days) {
      legend.hidden = true;
      note.hidden = true;
      const message = h("p", { class: "placeholder" }, failed ? t("calendarError") : t("loading"));
      if (failed) {
        const retry = h("button", { type: "button", class: "btn" }, icon("retry"), t("retry"));
        retry.addEventListener("click", () => fetchView({ force: true }));
        message.append(h("br"), retry);
      }
      table.replaceChildren(message);
      return;
    }

    const rows = days.map((day) => ({ day, hijri: hijriDate(day.date, settings) }));
    const fields = rows.some((row) => row.hijri?.month === 9) ? ["sehri", ...FIELDS] : FIELDS;

    const head = h(
      "tr",
      {},
      h("th", { scope: "col" }, t("dateColumn")),
      fields.map((field) => h("th", { scope: "col" }, nameOf(field))),
    );
    const body = rows.map(({ day, hijri }) => {
      const dayNumber = Number(day.date.slice(8));
      const week = weekday(day.date);
      const classes = [day.date === today && "is-today", week === 5 && "is-friday"].filter(Boolean).join(" ");
      return h(
        "tr",
        { class: classes || undefined, "aria-current": day.date === today ? "date" : undefined },
        h(
          "th",
          { scope: "row" },
          `${num(dayNumber)} ${weekdayName(week, true)}`,
          hijri && h("small", {}, `${num(hijri.day)} ${hijriMonthName(hijri.month)}`),
        ),
        fields.map((field) =>
          h("td", { class: day.verified.includes(field) ? "is-verified" : undefined }, tableTime(day.times[field])),
        ),
      );
    });
    table.replaceChildren(h("table", { class: "times" }, h("thead", {}, head), h("tbody", {}, body)));

    legend.hidden = !days.some((day) => fields.some((field) => day.verified.includes(field)));
    const warning = result.offline
      ? t("offline", { when: context().savedText(result.savedAt) })
      : result.data.source === "calculated"
        ? t("calculated")
        : "";
    note.hidden = !warning;
    setText(note, warning);

    // Bring today's row into view inside the table, without moving the page.
    const row = table.querySelector("tr.is-today");
    if (row && scrolledKey !== keyOf(view) && table.clientHeight) {
      scrolledKey = keyOf(view);
      table.scrollTop = Math.max(0, row.offsetTop - table.clientHeight / 2);
    }
  }

  function show(target) {
    view = target;
    const now = currentMonth();
    followToday = target.year === now.year && target.month === now.month;
    fetchView();
  }

  /** Called when the data, the day, the district or the language changes. */
  function refresh() {
    const { district, today } = context();
    if (!district || !today || !visible) return;
    if (!view || followToday) view = currentMonth();
    if (loadedKey !== keyOf(view)) fetchView();
    else {
      const newer = peek(view.year, view.month);
      if (newer && newer.savedAt !== result?.savedAt) result = newer;
      render();
    }
  }

  const step = (delta) => {
    if (!view) return;
    const [year, month] = shiftMonth(view.year, view.month, delta);
    if (year >= FIRST_YEAR && year <= LAST_YEAR) show({ year, month });
  };
  $("prev-month").addEventListener("click", () => step(-1));
  $("next-month").addEventListener("click", () => step(1));
  $("this-month").addEventListener("click", () => {
    scrolledKey = "";
    show(currentMonth());
  });
  $("print-calendar").addEventListener("click", () => printSection("calendar"));
  window.addEventListener("beforeprint", () => {
    visible = true;
    refresh();
  });

  // Build the table only when the person gets near it.
  if (!visible) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        visible = true;
        refresh();
      },
      { rootMargin: "400px" },
    );
    observer.observe(section);
  }

  return { refresh };
}
