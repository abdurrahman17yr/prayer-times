/* Application entry: loads the timetable, keeps the clock and countdown running and
 * connects the controls. The page never needs a manual reload, also past midnight.
 */
import { initAnalytics } from "./analytics.js";
import { getMonth, latestCached, peekMonth, serverClockOffset } from "./api.js";
import { createCalendar } from "./calendar.js";
import { CONFIG, DEFAULT_SETTINGS } from "./config.js";
import { buildTimeline, computeState, split } from "./countdown.js";
import { banglaDate, dhakaNow, hijriDate, lastDayOfMonth, shiftMonth, weekday } from "./dates.js";
import { $, h, icon, setText } from "./dom.js";
import {
  banglaDateText, clockText, getLang, gregorianText, hijriDateText, momentText, nameOf, num, ownerName, pad,
  setLang, shortDate, t, timeParts, timeText, translatePage,
} from "./i18n.js";
import { detectDistrict, loadDistricts, permissionState, saveChoice, savedChoice } from "./location.js";
import { createRamadan } from "./ramadan.js";
import { createSunPath } from "./sunpath.js";
import { initTheme } from "./theme.js";

const CARD_FIELDS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
const OFFSET_FIELDS = ["sehri", ...CARD_FIELDS];

const state = {
  geo: null, // { divisions, districts }
  district: null,
  today: null, // 'YYYY-MM-DD' in Dhaka
  days: new Map(), // date -> day, covering yesterday, today and tomorrow
  result: null, // the month being shown (see api.js)
  oldDate: null, // set when only an earlier day's timetable is available
  failed: false,
  timeline: [],
  clockOffset: 0,
  clockCheckedAt: 0,
  loadedAt: 0,
  loadId: 0,
  cardKey: "",
};

let theme;
let sunPath;
let calendar;
let ramadan;
let toastTimer;

const now = () => Date.now() + state.clockOffset;
const settings = () => state.result?.data.settings ?? DEFAULT_SETTINGS;
const localName = (item) => (getLang() === "bn" ? item.bn : item.en);
const districtName = () => (state.district ? localName(state.district) : "");
const prayerKey = (field, iso) => (field === "dhuhr" && iso && weekday(iso) === 5 ? "jumua" : field);
const prayerName = (field, iso) => nameOf(prayerKey(field, iso));
const findDistrict = (id) => state.geo?.districts.find((district) => district.id === id);

function savedText(epochMs) {
  const moment = dhakaNow(epochMs);
  return t("savedAt", { date: shortDate(moment.iso), time: momentText(moment) });
}

function toast(message) {
  const element = $("toast");
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (element.hidden = true), 5000);
}

/* rendering ----------------------------------------------------------------- */

function renderHeader() {
  if (!state.district) return;
  const name = districtName();
  setText($("district-button-label"), name);
  $("district-button").setAttribute("aria-label", t("changeDistrict", { name }));
  setText($("hero-title"), t("heroTitle", { name }));
}

function renderDates() {
  const iso = state.today;
  if (!iso) return;
  setText($("date-bn"), banglaDateText(banglaDate(iso)));
  setText($("date-en"), gregorianText(iso, weekday(iso)));
  const hijri = hijriDate(iso, settings());
  setText($("date-hijri"), hijri ? hijriDateText(hijri) : "");
}

function card(field, day) {
  const { period, time } = timeParts(day.times[field], field);
  const periodNode = h("span", { class: "period" }, period);
  return h(
    "li",
    { class: "card", "data-prayer": field },
    icon(field, "icon-lg"),
    h("h3", {}, prayerName(field, day.date)),
    h("span", { class: "badge" }),
    h(
      "p",
      { class: "time" },
      getLang() === "bn" ? [periodNode, time] : [time, periodNode],
      day.verified.includes(field) && h("span", { class: "dot", title: t("verifiedMark") }),
    ),
  );
}

function renderCards() {
  const list = $("prayer-cards");
  const day = state.days.get(state.oldDate ?? state.today);
  const key = day ? `${getLang()}|${day.date}|${JSON.stringify(day.times)}|${day.verified}` : `empty|${state.failed}|${getLang()}`;
  if (key === state.cardKey) return;
  state.cardKey = key;
  if (!day) {
    list.replaceChildren(h("li", { class: "placeholder" }, state.failed ? t("errorNoData") : t("loading")));
    return;
  }
  list.replaceChildren(...CARD_FIELDS.map((field) => card(field, day)));
}

function renderStatus() {
  const { result, failed, oldDate } = state;
  let message = "";
  if (failed) message = t("errorNoData");
  else if (oldDate) message = t("notToday", { date: `${shortDate(oldDate)} ${num(oldDate.slice(0, 4))}` });
  else if (result?.offline) message = t("offline", { when: savedText(result.savedAt) });
  else if (result?.data.stale) message = t("staleData", { when: savedText(result.data.fetched_at * 1000) });
  else if (result?.data.source === "calculated") message = t("calculated");

  const banner = $("status");
  banner.hidden = !message;
  banner.classList.toggle("is-error", failed || Boolean(oldDate));
  setText($("status-text"), message);
}

function renderFooter() {
  const { offsets } = settings();
  const signed = (value) => (value > 0 ? `+${num(value)}` : value < 0 ? `−${num(-value)}` : num(0));
  const list = OFFSET_FIELDS.map((field) => `${nameOf(field)} ${signed(offsets[field])}`).join(", ");
  setText($("method-note"), t("method", { list }));
  const official = state.result?.data.official_source;
  setText($("official-source"), official ? official[getLang()] : "");
}

function renderAll() {
  renderHeader();
  renderDates();
  renderCards();
  renderStatus();
  renderFooter();
  sunPath.set(state.oldDate ? null : state.days.get(state.today));
  ramadan.update();
  calendar.refresh();
  renderLive(now());
}

/* the parts that change every second ---------------------------------------- */

function renderCountdown(time) {
  const live = state.oldDate ? null : computeState(state.timeline, time);
  const fill = $("progress-fill");
  const cards = $("prayer-cards").querySelectorAll(".card");

  if (!live) {
    setText($("next-name"), "…");
    for (const id of ["next-time", "progress-from", "progress-to", "current-waqt"]) setText($(id), "");
    for (const id of ["cd-h", "cd-m", "cd-s"]) setText($(id), "--");
    fill.style.width = "0";
    for (const item of cards) item.classList.remove("is-current", "is-next");
    return;
  }

  const { previous, current, next, progress, remaining } = live;
  const tomorrow = next.iso !== state.today;
  setText($("next-name"), prayerName(next.name, next.iso));
  setText($("next-time"), `${timeText(next.time, next.name)}${tomorrow ? `, ${t("tomorrow")}` : ""}`);

  const { hours, minutes, seconds } = split(remaining);
  setText($("cd-h"), num(pad(hours)));
  setText($("cd-m"), num(pad(minutes)));
  setText($("cd-s"), num(pad(seconds)));

  fill.style.width = `${(progress * 100).toFixed(2)}%`;
  $("progress").setAttribute("aria-valuenow", String(Math.round(progress * 100)));
  setText($("progress-from"), previous ? `${prayerName(previous.name, previous.iso)} ${timeText(previous.time, previous.name)}` : "");
  setText($("progress-to"), `${prayerName(next.name, next.iso)} ${timeText(next.time, next.name)}`);

  let running = "";
  if (current?.name === "fajr") {
    running = t("fajrNow", { time: timeText(state.days.get(current.iso).times.sunrise, "sunrise") });
  } else if (current) {
    running = t("currentNow", { name: ownerName(prayerKey(current.name, current.iso)) });
  } else if (previous) {
    running = t("noWaqt");
  }
  setText($("current-waqt"), running);

  // Cards show today's times, so only today's events are highlighted.
  for (const item of cards) {
    const field = item.dataset.prayer;
    const isCurrent = current?.iso === state.today && current.name === field;
    const isNext = next.iso === state.today && next.name === field;
    item.classList.toggle("is-current", isCurrent);
    item.classList.toggle("is-next", isNext);
    if (isCurrent) item.setAttribute("aria-current", "time");
    else item.removeAttribute("aria-current");
    setText(item.querySelector(".badge"), isCurrent ? t("badgeCurrent") : isNext ? t("badgeNext") : "");
  }
}

function renderLive(time) {
  renderCountdown(time);
  if (!state.oldDate) sunPath.update(time);
  ramadan.tick(time);
}

function tick() {
  const time = now();
  const moment = dhakaNow(time);
  setText($("clock"), clockText(moment));
  if (!state.district || !state.today) return;
  if (moment.iso !== state.today) {
    load(); // a new day in Bangladesh: fetch and show it without a page reload
    return;
  }
  if (Date.now() - state.loadedAt > CONFIG.refreshAfterMs) load();
  renderLive(time);
}

function runClock() {
  tick();
  setTimeout(runClock, 1000 - (now() % 1000) + 15); // stay in step with the second
}

/* data ---------------------------------------------------------------------- */

function apply(result, neighbours = []) {
  state.days = new Map();
  for (const entry of [...neighbours, result]) {
    for (const day of entry.data.days) state.days.set(day.date, day);
  }
  state.result = result;
  state.failed = false;
  state.oldDate = state.days.has(state.today) ? null : result.data.days.at(-1).date;
  state.timeline = buildTimeline(state.days, state.today);
  renderAll();
}

function clearData(failed = false) {
  state.days = new Map();
  state.result = null;
  state.oldDate = null;
  state.timeline = [];
  state.failed = failed;
  renderAll();
}

async function load({ force = false } = {}) {
  const ticket = ++state.loadId;
  const { district } = state;
  const today = dhakaNow(now()).iso;
  const dayChanged = today !== state.today;
  state.today = today;
  state.loadedAt = Date.now();

  const [year, month, day] = today.split("-").map(Number);
  const wanted = [[year, month]];
  if (day === 1) wanted.push(shiftMonth(year, month, -1)); // yesterday's Isha
  if (day === lastDayOfMonth(year, month)) wanted.push(shiftMonth(year, month, 1)); // tomorrow's Fajr

  // 1. Show the browser's saved copy at once when it covers today.
  const saved = wanted.map(([y, m]) => peekMonth(district.id, y, m));
  if (saved[0]) apply({ ...saved[0], offline: false }, saved.slice(1).filter(Boolean));
  else if (dayChanged || state.result?.data.district !== district.id) clearData();

  // 2. Then bring it up to date.
  const [first, ...rest] = await Promise.allSettled(wanted.map(([y, m]) => getMonth(district, y, m, { force })));
  if (ticket !== state.loadId) return; // the district or day changed meanwhile
  if (first.status === "fulfilled") {
    apply(first.value, rest.map((outcome) => outcome.value).filter(Boolean));
    return;
  }
  const old = latestCached(district.id, year, month);
  if (old) apply({ ...old, offline: true });
  else clearData(true);
}

/* district and location ------------------------------------------------------ */

function setDistrict(id, manual) {
  const district = findDistrict(id);
  if (!district) return;
  saveChoice(id, manual);
  if (state.district?.id === id) return;
  state.district = district;
  renderHeader();
  load();
}

function fillDistricts(divisionId, selected) {
  const options = state.geo.districts
    .filter((district) => district.division === divisionId)
    .sort((a, b) => localName(a).localeCompare(localName(b), getLang()))
    .map((district) => h("option", { value: district.id }, localName(district)));
  if (!selected) options.unshift(h("option", { value: "" }, t("pickDistrict")));
  const select = $("district-select");
  select.replaceChildren(...options);
  select.value = selected ?? "";
}

function openDialog() {
  if (!state.geo) return;
  const divisions = $("division-select");
  divisions.replaceChildren(...state.geo.divisions.map((d) => h("option", { value: d.id }, localName(d))));
  divisions.value = state.district.division;
  fillDistricts(state.district.division, state.district.id);
  $("location-dialog").showModal();
}

async function useGps({ quiet = false } = {}) {
  if (!quiet) toast(t("finding"));
  const { district, problem } = await detectDistrict(state.geo.districts);
  if (problem) {
    if (!quiet) toast(t(problem));
    return;
  }
  const changed = district.id !== state.district.id;
  setDistrict(district.id, false);
  if (!quiet || changed) toast(t("found", { name: localName(district) }));
}

async function offerLocation() {
  const saved = savedChoice();
  const permission = await permissionState();
  if (permission === "granted" && !saved?.manual) useGps({ quiet: true });
  else if (!saved && permission !== "denied") $("location-offer").hidden = false;
}

/* controls ------------------------------------------------------------------ */

function applyLanguage() {
  translatePage();
  const toggle = $("lang-toggle");
  toggle.textContent = t("langButton");
  toggle.setAttribute("aria-label", t("langLabel"));
  $("progress").setAttribute("aria-label", t("progressLabel"));
  theme.refresh();
  state.cardKey = "";
}

function bindControls() {
  $("lang-toggle").addEventListener("click", () => {
    setLang(getLang() === "bn" ? "en" : "bn");
    applyLanguage();
    renderAll();
    setText($("clock"), clockText(dhakaNow(now())));
  });

  const dialog = $("location-dialog");
  $("district-button").addEventListener("click", openDialog);
  $("dialog-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });
  $("division-select").addEventListener("change", (event) => fillDistricts(event.target.value, null));
  $("district-select").addEventListener("change", (event) => {
    if (!event.target.value) return;
    dialog.close();
    setDistrict(event.target.value, true);
  });
  $("gps-button").addEventListener("click", () => {
    dialog.close();
    useGps();
  });

  $("offer-allow").addEventListener("click", () => {
    $("location-offer").hidden = true;
    saveChoice(state.district.id, false);
    useGps();
  });
  $("offer-later").addEventListener("click", () => {
    $("location-offer").hidden = true;
    saveChoice(state.district.id, false);
  });

  $("retry").addEventListener("click", () => {
    if (!state.district) start();
    else load({ force: true });
  });

  window.addEventListener("online", () => state.district && load({ force: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !state.district) return;
    tick();
    const troubled = state.failed || state.oldDate || state.result?.offline;
    if (troubled && Date.now() - state.loadedAt > 60_000) load();
    if (Date.now() - state.clockCheckedAt > 10 * 60_000) syncClock();
  });
}

async function syncClock() {
  state.clockCheckedAt = Date.now();
  try {
    state.clockOffset = await serverClockOffset();
  } catch {
    /* no server: trust the device clock */
  }
}

async function start() {
  try {
    state.geo = await loadDistricts();
  } catch {
    clearData(true);
    return;
  }
  state.district = findDistrict(savedChoice()?.id) ?? findDistrict(CONFIG.defaultDistrict);
  renderHeader();
  load();
  offerLocation();
  syncClock();
  if (CONFIG.analytics) initAnalytics();
}

const context = () => ({
  district: state.district,
  districtName: districtName(),
  settings: settings(),
  today: state.today,
  days: state.days,
  version: state.result?.savedAt ?? 0,
  savedText,
});
const loadForViews = (year, month, options) => getMonth(state.district, year, month, options);

sunPath = createSunPath($("sun-path"));
calendar = createCalendar({ context, load: loadForViews, peek: (y, m) => peekMonth(state.district.id, y, m) });
ramadan = createRamadan({ context, load: loadForViews });
theme = initTheme($("theme-toggle"));
applyLanguage();
bindControls();
runClock();
start();
