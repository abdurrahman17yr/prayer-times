/* Getting timetables, and remembering the last good one in the browser.
 *
 * Order of preference for a month:
 *   1. our own server (includes the admin's verified timetables)
 *   2. a saved copy from our server
 *   3. the Aladhan API called directly (same method, offsets and built-in verified times)
 *   4. any saved copy, clearly marked as old on the page
 */
import { CONFIG, DEFAULT_SETTINGS } from "./config.js";
import { lastDayOfMonth, shiftMonth } from "./dates.js";
import { pad } from "./i18n.js";

const PREFIX = "waqt:v1:";
const MONTHS_KEPT = 10;
const PRAYERS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

const memory = new Map(); // fallback when localStorage is blocked or full

function read(key) {
  try {
    const text = localStorage.getItem(PREFIX + key);
    if (text) return JSON.parse(text);
  } catch {
    /* blocked or damaged entry */
  }
  return memory.get(key) ?? null;
}

function write(key, value) {
  memory.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* the in-memory copy still works for this visit */
  }
}

const monthKey = (districtId, year, month) => `month:${districtId}:${year}-${pad(month)}`;

export function peekMonth(districtId, year, month) {
  const entry = read(monthKey(districtId, year, month));
  return entry?.data?.days?.length ? entry : null;
}

function savedMonthKeys() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(`${PREFIX}month:`))
      .map((key) => key.slice(PREFIX.length));
  } catch {
    return [...memory.keys()].filter((key) => key.startsWith("month:"));
  }
}

function prune() {
  const keys = savedMonthKeys();
  if (keys.length <= MONTHS_KEPT) return;
  const byAge = keys.sort((a, b) => (read(a)?.savedAt ?? 0) - (read(b)?.savedAt ?? 0));
  for (const key of byAge.slice(0, keys.length - MONTHS_KEPT)) {
    memory.delete(key);
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* nothing to do */
    }
  }
}

function save(data, origin) {
  const savedAt = Date.now();
  write(monthKey(data.district, data.year, data.month), { data, origin, savedAt });
  prune();
  return { data, origin, savedAt, offline: false };
}

/** The newest saved month of a district up to (year, month): used when nothing current exists. */
export function latestCached(districtId, year, month) {
  for (let back = 0; back < 24; back += 1) {
    const [y, m] = shiftMonth(year, month, -back);
    const entry = peekMonth(districtId, y, m);
    if (entry) return entry;
  }
  return null;
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fromServer(district, year, month) {
  const query = new URLSearchParams({ district: district.id, year, month });
  const data = await fetchJson(`api/calendar?${query}`);
  if (!Array.isArray(data.days) || !data.days.length) throw new Error("unexpected server response");
  write("settings", data.settings);
  return data;
}

const toMinutes = (text) => {
  const match = /^\s*(\d{1,2}):(\d{2})/.exec(text ?? "");
  if (!match) throw new Error("bad time in API response");
  return Number(match[1]) * 60 + Number(match[2]);
};
const toClock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
const capital = (word) => word[0].toUpperCase() + word.slice(1);

let officialPromise = null;
function officialTimes() {
  officialPromise ??= fetchJson("assets/official-times.json").catch((error) => {
    officialPromise = null;
    throw error;
  });
  return officialPromise;
}

/** Turns one Aladhan day into the same shape our server returns. */
function buildDay(item, settings, verifiedTable, fields) {
  const [day, month, year] = item.date.gregorian.date.split("-"); // DD-MM-YYYY
  const iso = `${year}-${month}-${day}`;
  if (item.meta?.school && item.meta.school.toUpperCase() !== "HANAFI") throw new Error("Hanafi rule missing");
  const raw = {};
  for (const prayer of PRAYERS) raw[prayer] = toMinutes(item.timings[capital(prayer)]);
  if (PRAYERS.some((prayer, i) => i && raw[prayer] <= raw[PRAYERS[i - 1]])) throw new Error("implausible API times");

  const minutes = {};
  for (const prayer of PRAYERS) minutes[prayer] = raw[prayer] + settings.offsets[prayer];
  minutes.sehri = raw.fajr + settings.offsets.sehri;
  minutes.iftar = minutes.maghrib;

  const times = {};
  for (const [field, value] of Object.entries(minutes)) times[field] = toClock(value);

  const verified = [];
  (verifiedTable?.[iso] ?? []).forEach((value, index) => {
    times[fields[index]] = value;
    verified.push(fields[index]);
    if (fields[index] === "iftar") {
      times.maghrib = value;
      verified.push("maghrib");
    }
  });
  return { date: iso, times, verified: verified.sort() };
}

async function fromAladhan(district, year, month) {
  const query = new URLSearchParams({
    latitude: district.lat,
    longitude: district.lon,
    method: "1", // University of Islamic Sciences, Karachi
    school: "1", // Hanafi
    timezonestring: "Asia/Dhaka",
  });
  const payload = await fetchJson(`${CONFIG.aladhanBase}/calendar/${year}/${month}?${query}`);
  if (payload?.code !== 200 || !Array.isArray(payload.data)) throw new Error("unexpected API response");
  if (payload.data.length !== lastDayOfMonth(year, month)) throw new Error("incomplete month");

  const settings = read("settings") ?? DEFAULT_SETTINGS;
  const official = await officialTimes().catch(() => null);
  const table = official?.districts?.[district.id];
  const days = payload.data.map((item) => buildDay(item, settings, table, official?.fields));
  return {
    district: district.id,
    year,
    month,
    source: "aladhan",
    stale: false,
    fetched_at: Math.floor(Date.now() / 1000),
    official_source: official?.source,
    settings,
    days,
  };
}

const isFresh = (entry) =>
  entry.data.source === "aladhan" && !entry.data.stale && Date.now() - entry.savedAt < CONFIG.refreshAfterMs;

const inFlight = new Map(); // so the page and the calendar never ask twice at once

/** Returns { data, origin, savedAt, offline }. Throws only if nothing at all is available. */
export function getMonth(district, year, month, { force = false } = {}) {
  const key = `${monthKey(district.id, year, month)}:${force}`;
  if (!inFlight.has(key)) {
    inFlight.set(key, loadMonth(district, year, month, force).finally(() => inFlight.delete(key)));
  }
  return inFlight.get(key);
}

async function loadMonth(district, year, month, force) {
  const cached = peekMonth(district.id, year, month);
  if (!force && cached?.origin === "server" && isFresh(cached)) return { ...cached, offline: false };
  try {
    return save(await fromServer(district, year, month), "server");
  } catch (serverError) {
    if (cached?.origin === "server") return { ...cached, offline: true };
    if (!force && cached && isFresh(cached)) return { ...cached, offline: false };
    try {
      return save(await fromAladhan(district, year, month), "aladhan");
    } catch (apiError) {
      if (cached) return { ...cached, offline: true };
      throw apiError;
    }
  }
}

/** How far this device's clock is from the server's, ignoring small differences. */
export async function serverClockOffset() {
  const started = Date.now();
  const { epoch_ms: serverNow } = await fetchJson("api/time", { cache: "no-store" });
  const offset = serverNow - (started + Date.now()) / 2;
  return Number.isFinite(offset) && Math.abs(offset) > 30_000 ? offset : 0;
}
