/* Admin dashboard: visitor statistics, timetable verification and site settings.
 * Every request carries the session cookie; a 401 sends the person back to sign in.
 */
import { initTheme } from "../js/theme.js";
import { createChart, el, number } from "./charts.js";

const $ = (id) => document.getElementById(id);
const MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
const SHORT_MONTHS = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
const HIJRI_MONTHS = ["মুহররম", "সফর", "রবিউল আউয়াল", "রবিউস সানি", "জমাদিউল আউয়াল", "জমাদিউস সানি", "রজব", "শাবান", "রমজান", "শাওয়াল", "জিলকদ", "জিলহজ"];
const FIELDS = {
  sehri: "সেহরি শেষ", fajr: "ফজর", sunrise: "সূর্যোদয়", dhuhr: "যোহর",
  asr: "আসর", maghrib: "মাগরিব", isha: "ইশা", iftar: "ইফতার",
};
const RAW_FIELD = { sehri: "fajr", iftar: "maghrib" };
const OFFSET_FIELDS = ["sehri", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

let districtNames = new Map();

async function api(path, { method = "GET", body } = {}) {
  let response;
  try {
    response = await fetch(`../api/admin/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("সার্ভারে সংযোগ হচ্ছে না।");
  }
  if (response.status === 401) {
    location.replace("login.html");
    throw new Error("আবার লগইন করুন।");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (typeof data?.detail === "string") throw new Error(data.detail);
    throw new Error(response.status === 422 ? "ফর্মের কোনো তথ্য ঠিক নেই।" : `সমস্যা হয়েছে (কোড ${response.status})।`);
  }
  return data;
}

function showError(error) {
  const box = $("page-error");
  box.textContent = error.message;
  box.hidden = false;
}
const clearError = () => ($("page-error").hidden = true);

/* dates --------------------------------------------------------------------- */

const parts = (iso) => iso.split("-").map(Number);
const plain = (value) => number.format(value).replace(/,/g, ""); // years must not be grouped
const dayText = (iso, months = MONTHS) => {
  const [year, month, day] = parts(iso);
  return `${plain(day)} ${months[month - 1]} ${plain(year)}`;
};
const shortDay = (iso) => `${plain(parts(iso)[2])} ${SHORT_MONTHS[parts(iso)[1] - 1]}`;
const todayInDhaka = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const addDays = (iso, count) => new Date(Date.parse(`${iso}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

const LABELS = {
  daily: {
    tick: (row) => `${plain(parts(row.start)[2])} ${SHORT_MONTHS[parts(row.start)[1] - 1]}`,
    title: (row) => dayText(row.start),
  },
  weekly: {
    tick: (row) => `${plain(parts(row.start)[2])} ${SHORT_MONTHS[parts(row.start)[1] - 1]}`,
    title: (row) => `${dayText(row.start, SHORT_MONTHS)} থেকে ${dayText(row.end, SHORT_MONTHS)}`,
  },
  monthly: {
    tick: (row) => `${SHORT_MONTHS[parts(row.start)[1] - 1]} ${plain(parts(row.start)[0] % 100)}`,
    title: (row) => `${MONTHS[parts(row.start)[1] - 1]} ${plain(parts(row.start)[0])}`,
  },
  yearly: {
    tick: (row) => plain(parts(row.start)[0]),
    title: (row) => plain(parts(row.start)[0]),
  },
};

/* statistics ---------------------------------------------------------------- */

function tile(label, value, note, hero = false) {
  return el(
    "div",
    hero ? "tile tile-hero" : "tile",
    el("p", "tile-label", label),
    el("p", "tile-value", number.format(value)),
    note ? el("p", "tile-note", note) : null,
  );
}

function dataTable(headings, rows) {
  const head = el("tr", null, ...headings.map((text) => Object.assign(el("th", null, text), { scope: "col" })));
  const body = rows.map(([first, ...rest]) =>
    el(
      "tr",
      null,
      Object.assign(el("th", null, first), { scope: "row" }),
      ...rest.map((cell) => (cell instanceof Node ? cell : el("td", null, cell))),
    ),
  );
  return el("table", "times", el("thead", null, head), el("tbody", null, ...body));
}

async function loadSummary() {
  const summary = await api("summary");
  const p = summary.periods;
  const views = (period) => `পেজ ভিউ ${number.format(period.page_views)}`;
  $("tiles").replaceChildren(
    tile("মোট ভিজিটর", p.total.visitors, views(p.total), true),
    tile("আজ", p.today.visitors, `গতকাল ${number.format(p.yesterday.visitors)}`),
    tile("এই সপ্তাহ", p.week.visitors, views(p.week)),
    tile("এই মাস", p.month.visitors, views(p.month)),
    tile("অনলাইনে", summary.online, "এই মুহূর্তে (আনুমানিক)"),
  );
  const names = { today: "আজ", yesterday: "গতকাল", week: "এই সপ্তাহ", month: "এই মাস", year: "এই বছর", total: "মোট" };
  const rows = Object.entries(names).map(([key, name]) => {
    const row = p[key];
    const split = key === "total" ? ["—", "—"] : [number.format(row.new_visitors), number.format(row.returning_visitors)];
    return [name, number.format(row.visitors), number.format(row.page_views), ...split];
  });
  $("period-table").replaceChildren(dataTable(["সময়কাল", "ভিজিটর", "পেজ ভিউ", "নতুন", "ফিরে আসা"], rows));
  $("repeat-note").textContent =
    `মোট ${number.format(p.total.visitors)} জনের মধ্যে ${number.format(summary.repeat_visitors)} জন একাধিক দিন এসেছেন।`;
}

const charts = {};
async function loadCharts() {
  await Promise.all(
    Object.keys(LABELS).map(async (granularity) => {
      const { series } = await api(`series?granularity=${granularity}`);
      charts[granularity] ??= createChart($(`chart-${granularity}`), LABELS[granularity]);
      charts[granularity].update(series);
    }),
  );
}

let rangeChart = null;
let rangeKind = "";

function rangeMessage(text) {
  if (text.includes("before start")) return "শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।";
  if (text.includes("too large")) return "সময়সীমাটি খুব বড়। ছোট সময়কাল বাছুন।";
  return text;
}
async function loadRange() {
  const errorBox = $("range-error");
  errorBox.hidden = true;
  const start = $("range-start").value;
  const end = $("range-end").value;
  if (!start || !end) return;
  $("chart-range").classList.add("loading");
  try {
    const data = await api(`range?start=${start}&end=${end}`);
    const t = data.totals;
    $("range-tiles").replaceChildren(
      tile("ভিজিটর", t.visitors),
      tile("পেজ ভিউ", t.page_views),
      tile("নতুন", t.new_visitors),
      tile("ফিরে আসা", t.returning_visitors),
    );
    if (rangeKind !== data.granularity) {
      rangeKind = data.granularity;
      rangeChart = createChart($("chart-range"), LABELS[data.granularity]);
    }
    rangeChart.update(data.series);
  } catch (error) {
    errorBox.textContent = rangeMessage(error.message);
    errorBox.hidden = false;
  } finally {
    $("chart-range").classList.remove("loading");
  }
}

function setRange(days) {
  const today = todayInDhaka();
  $("range-end").value = today;
  $("range-start").value = addDays(today, 1 - days);
  for (const button of document.querySelectorAll("[data-days]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.days) === days));
  }
}

/* verification and imports --------------------------------------------------- */

let verifyData = null;

/** "17:05" -> "১৭:০৫" (24-hour, so verification is unambiguous). */
const clock = (text) => text.replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);

function renderVerify() {
  if (!verifyData) return;
  const field = $("verify-field").value;
  const raw = RAW_FIELD[field] ?? field;
  const toMinutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
  const rows = verifyData.days.map((day) => {
    const difference = toMinutes(day.api[raw]) - toMinutes(day.calculated[raw]);
    const differenceCell = el("td", Math.abs(difference) >= 2 ? "is-off" : null, number.format(difference));
    return [
      shortDay(day.date),
      clock(day.api[raw]),
      clock(day.calculated[raw]),
      differenceCell,
      clock(day.shown[field]),
      day.verified.includes(field) ? "হ্যাঁ" : "না",
    ];
  });
  $("verify-table").replaceChildren(
    dataTable(["তারিখ", "API", "হিসাব", "পার্থক্য (মি.)", "সাইটে", "যাচাইকৃত"], rows),
  );
}

async function verify() {
  const summary = $("verify-summary");
  summary.textContent = "যাচাই হচ্ছে…";
  const query = new URLSearchParams({
    district: $("verify-district").value,
    year: $("verify-year").value,
    month: $("verify-month").value,
  });
  try {
    verifyData = await api(`verify?${query}`);
    summary.textContent =
      verifyData.source === "calculated"
        ? "API থেকে তথ্য পাওয়া যায়নি, তাই দুই কলামেই নিজস্ব হিসাব দেখানো হচ্ছে। পরে আবার চেষ্টা করুন।"
        : `API ও নিজস্ব হিসাবের সর্বোচ্চ পার্থক্য ${number.format(verifyData.max_difference)} মিনিট${verifyData.stale ? " (পুরোনো সংরক্ষিত তথ্য)" : ""}।`;
    renderVerify();
  } catch (error) {
    verifyData = null;
    $("verify-table").replaceChildren();
    summary.textContent = error.message;
  }
}

const importBody = () => ({
  csv: $("import-csv").value,
  district: $("import-district").value,
  source: $("import-source").value.trim() || "অ্যাডমিন যাচাইকৃত",
});

function errorList(errors) {
  return el("ul", "error-list", ...errors.map((text) => el("li", null, text)));
}

async function previewImport() {
  const result = $("import-result");
  $("import-save").disabled = true;
  if (!$("import-csv").value.trim()) {
    result.replaceChildren(el("p", "form-error", "আগে CSV ফাইল বাছুন বা লেখা দিন।"));
    return;
  }
  result.replaceChildren(el("p", "muted", "দেখা হচ্ছে…"));
  try {
    const data = await api("overrides/preview", { method: "POST", body: importBody() });
    const stats = Object.entries(data.summary).map(([field, s]) => [
      FIELDS[field], number.format(s.count), number.format(s.min), number.format(s.max), number.format(s.average),
    ]);
    const rows = data.rows.slice(0, 120).map((row) => [
      `${dayText(row.date, SHORT_MONTHS)}, ${districtNames.get(row.district) ?? row.district}`,
      FIELDS[row.field], clock(row.official), clock(row.calculated), number.format(row.diff),
    ]);
    const content = [];
    if (data.errors.length) content.push(el("p", "form-error", "ভুল আছে। ঠিক না করা পর্যন্ত সংরক্ষণ হবে না:"), errorList(data.errors));
    if (data.total) {
      content.push(
        el("p", null, `${number.format(data.total)}টি সময় পাওয়া গেছে। আমাদের হিসাবের সঙ্গে পার্থক্য (মিনিট):`),
        el("div", "table-wrap", dataTable(["ওয়াক্ত", "সংখ্যা", "সর্বনিম্ন", "সর্বোচ্চ", "গড়"], stats)),
        el("div", "table-wrap preview-rows", dataTable(["তারিখ ও জেলা", "ওয়াক্ত", "আপনার সূচি", "আমাদের", "পার্থক্য"], rows)),
      );
    } else if (!data.errors.length) {
      content.push(el("p", "form-error", "কোনো সময় পাওয়া যায়নি।"));
    }
    result.replaceChildren(...content);
    $("import-save").disabled = Boolean(data.errors.length) || !data.total;
  } catch (error) {
    result.replaceChildren(el("p", "form-error", error.message));
  }
}

async function saveImport(event) {
  event.preventDefault();
  const result = $("import-result");
  $("import-save").disabled = true;
  try {
    const data = await api("overrides", { method: "POST", body: importBody() });
    if (data.errors.length) {
      result.replaceChildren(errorList(data.errors));
      return;
    }
    result.replaceChildren(el("p", "form-ok", `${number.format(data.saved)}টি সময় সংরক্ষণ করা হয়েছে।`));
    await loadOverrides();
  } catch (error) {
    result.replaceChildren(el("p", "form-error", error.message));
    $("import-save").disabled = false;
  }
}

async function loadOverrides() {
  const { overrides } = await api("overrides");
  const list = $("override-list");
  if (!overrides.length) {
    list.replaceChildren(el("p", "muted", "এখনো কোনো সূচি যোগ করা হয়নি। ওপরের ফর্ম থেকে CSV যোগ করতে পারেন।"));
    return;
  }
  const items = overrides.map((item) => {
    const name = districtNames.get(item.district) ?? item.district;
    const remove = el("button", "btn btn-small", "মুছুন");
    remove.type = "button";
    remove.setAttribute("aria-label", `${name} জেলার ${item.source} মুছুন`);
    remove.addEventListener("click", async () => {
      const question = `${name} জেলার ${dayText(item.from)} থেকে ${dayText(item.to)} পর্যন্ত আমদানি করা সব সময় মুছবেন?`;
      if (!window.confirm(question)) return;
      remove.disabled = true;
      try {
        const query = new URLSearchParams({ district: item.district, start: item.from, end: item.to });
        await api(`overrides?${query}`, { method: "DELETE" });
        await loadOverrides();
      } catch (error) {
        showError(error);
        remove.disabled = false;
      }
    });
    const period = item.from === item.to
      ? dayText(item.from)
      : `${dayText(item.from, SHORT_MONTHS)} থেকে ${dayText(item.to, SHORT_MONTHS)}`;
    return el(
      "li",
      null,
      el(
        "div",
        null,
        el("p", null, el("strong", null, name), `, ${item.source}`),
        el("p", "muted text-sm", `${period}, মোট ${number.format(item.values)}টি সময়`),
      ),
      remove,
    );
  });
  list.replaceChildren(el("ul", "override-items", ...items));
}

/* settings ------------------------------------------------------------------ */

function anchorRow(anchor = { date: todayInDhaka(), month: 1, year: 1448 }) {
  const date = Object.assign(el("input"), { type: "date", required: true, value: anchor.date });
  const month = el("select", null, ...HIJRI_MONTHS.map((name, i) => new Option(name, i + 1)));
  month.value = String(anchor.month);
  const year = Object.assign(el("input"), { type: "number", min: 1440, max: 1600, required: true, value: anchor.year });
  const remove = Object.assign(el("button", "btn btn-small", "বাদ দিন"), { type: "button" });
  const row = el(
    "div",
    "anchor-row filters",
    el("label", "field", "শুরুর ইংরেজি তারিখ", date),
    el("label", "field", "হিজরি মাস", month),
    el("label", "field", "হিজরি সাল", year),
    remove,
  );
  remove.addEventListener("click", () => row.remove());
  row.read = () => ({ date: date.value, month: Number(month.value), year: Number(year.value) });
  return row;
}

function fillSettings(settings) {
  for (const field of OFFSET_FIELDS) $(`offset-${field}`).value = settings.offsets[field];
  $("hijri-offset").value = settings.hijri_offset;
  $("ramadan-start").value = settings.ramadan.start;
  $("ramadan-end").value = settings.ramadan.end;
  $("ramadan-verified").checked = settings.ramadan.verified;
  $("anchor-list").replaceChildren(...settings.hijri_anchors.map(anchorRow));
}

async function saveSettings(event) {
  event.preventDefault();
  const status = $("settings-status");
  status.className = "";
  if (!event.target.reportValidity()) return;
  const body = {
    offsets: Object.fromEntries(OFFSET_FIELDS.map((f) => [f, Number($(`offset-${f}`).value)])),
    hijri_offset: Number($("hijri-offset").value),
    hijri_anchors: [...$("anchor-list").children].map((row) => row.read()),
    ramadan: { start: $("ramadan-start").value, end: $("ramadan-end").value, verified: $("ramadan-verified").checked },
  };
  status.textContent = "সংরক্ষণ হচ্ছে…";
  try {
    fillSettings(await api("settings", { method: "PUT", body }));
    status.textContent = "সংরক্ষিত হয়েছে। দর্শকদের কাছে পৌঁছাতে সর্বোচ্চ এক ঘণ্টা লাগতে পারে।";
    status.className = "form-ok";
  } catch (error) {
    status.textContent = error.message;
    status.className = "form-error";
  }
}

/* tabs and start-up ---------------------------------------------------------- */

function initTabs(onFirstOpen) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const opened = new Set(["tab-stats"]);
  function select(tab) {
    for (const item of tabs) {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      $(item.getAttribute("aria-controls")).hidden = !active;
    }
    clearError();
    if (!opened.has(tab.id)) {
      opened.add(tab.id);
      onFirstOpen[tab.id]?.().catch((error) => {
        opened.delete(tab.id);
        showError(error);
      });
    }
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (event) => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!move) return;
      const next = tabs[(index + move + tabs.length) % tabs.length];
      next.focus();
      select(next);
    });
  });
}

async function loadDistrictOptions() {
  const response = await fetch("../assets/districts.json");
  const { districts } = await response.json();
  districtNames = new Map(districts.map((d) => [d.id, d.bn]));
  const sorted = [...districts].sort((a, b) => a.bn.localeCompare(b.bn, "bn"));
  for (const id of ["verify-district", "import-district"]) {
    $(id).replaceChildren(...sorted.map((d) => new Option(d.bn, d.id)));
    $(id).value = "dhaka";
  }
}

function buildForms() {
  const [year, month] = parts(todayInDhaka());
  $("verify-month").replaceChildren(...MONTHS.map((name, i) => new Option(name, i + 1)));
  $("verify-month").value = String(month);
  $("verify-year").value = year;
  $("verify-field").replaceChildren(...Object.entries(FIELDS).map(([value, name]) => new Option(name, value)));
  $("verify-field").value = "fajr";
  $("offset-fields").replaceChildren(
    ...OFFSET_FIELDS.map((field) => {
      const input = Object.assign(el("input"), { type: "number", id: `offset-${field}`, min: -15, max: 15, required: true });
      return el("label", "field", FIELDS[field], input);
    }),
  );
}

function bind() {
  $("logout").addEventListener("click", async () => {
    try {
      await api("logout", { method: "POST" });
      location.replace("login.html");
    } catch (error) {
      showError(error);
    }
  });
  $("range-form").addEventListener("submit", (event) => {
    event.preventDefault();
    for (const button of document.querySelectorAll("[data-days]")) button.setAttribute("aria-pressed", "false");
    loadRange();
  });
  for (const button of document.querySelectorAll("[data-days]")) {
    button.addEventListener("click", () => {
      setRange(Number(button.dataset.days));
      loadRange();
    });
  }
  $("verify-form").addEventListener("submit", (event) => {
    event.preventDefault();
    verify();
  });
  $("verify-field").addEventListener("change", renderVerify);
  $("import-preview").addEventListener("click", previewImport);
  $("import-form").addEventListener("submit", saveImport);
  // Any change after a preview requires a new preview before saving.
  for (const id of ["import-csv", "import-district", "import-source"]) {
    $(id).addEventListener("input", () => ($("import-save").disabled = true));
  }
  $("import-file").addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    if (file.size > 500_000) {
      $("import-result").replaceChildren(el("p", "form-error", "ফাইলটি অনেক বড় (সর্বোচ্চ ৫০০ KB)।"));
      return;
    }
    $("import-csv").value = await file.text();
    previewImport();
  });
  $("add-anchor").addEventListener("click", () => $("anchor-list").append(anchorRow()));
  $("settings-form").addEventListener("submit", saveSettings);
}

async function start() {
  initTheme($("theme-toggle"));
  buildForms();
  bind();
  initTabs({
    "tab-times": async () => {
      await loadOverrides();
      await verify();
    },
    "tab-settings": async () => fillSettings(await api("settings")),
  });
  try {
    await loadDistrictOptions();
    setRange(30);
    await Promise.all([loadSummary(), loadCharts()]);
    await loadRange();
  } catch (error) {
    showError(error);
  }
  // Keep the "online now" figure and today's numbers current while the page is open.
  setInterval(() => {
    if (document.visibilityState === "visible" && !$("panel-stats").hidden) loadSummary().catch(showError);
  }, 60_000);
}

start();
