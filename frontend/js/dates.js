/* Calendar arithmetic. A day is always the 'YYYY-MM-DD' of that day in Bangladesh. */
const DHAKA_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

let umalquraFormat = null;
try {
  umalquraFormat = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
    timeZone: "UTC",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  });
} catch {
  /* very old browsers: Hijri date is hidden instead of being wrong */
}

/** Date and time in Dhaka for an instant, whatever the device's own time zone is. */
export function dhakaNow(epochMs) {
  const parts = {};
  for (const { type, value } of DHAKA_FORMAT.formatToParts(new Date(epochMs))) parts[type] = value;
  return {
    iso: `${parts.year}-${parts.month}-${parts.day}`,
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

const asUTC = (iso) => new Date(`${iso}T00:00:00Z`);
export const weekday = (iso) => asUTC(iso).getUTCDay(); // 0 = Sunday
export const daysBetween = (from, to) => Math.round((asUTC(to) - asUTC(from)) / 86_400_000);
export const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function addDays(iso, count) {
  const date = asUTC(iso);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** [year, month] moved by a number of months. */
export function shiftMonth(year, month, delta) {
  const index = year * 12 + (month - 1) + delta;
  return [Math.floor(index / 12), (index % 12) + 1];
}

/** Instant of a Bangladesh wall-clock time (UTC+6, no daylight saving). */
export const epochOf = (iso, hhmm) => Date.parse(`${iso}T${hhmm}:00+06:00`);

/** Bangladesh national calendar (2019 revision): 1 Boishakh is always 14 April. */
export function banglaDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const startYear = month > 4 || (month === 4 && day >= 14) ? year : year - 1;
  const leap = lastDayOfMonth(startYear + 1, 2) === 29; // Falgun then has 30 days
  const lengths = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, leap ? 30 : 29, 30];
  let remaining = daysBetween(`${startYear}-04-14`, iso);
  let index = 0;
  while (remaining >= lengths[index]) remaining -= lengths[index++];
  return { day: remaining + 1, month: index, year: startYear - 593 };
}

function umalqura(iso) {
  if (!umalquraFormat) return null;
  const parts = {};
  for (const { type, value } of umalquraFormat.formatToParts(asUTC(iso))) parts[type] = value;
  const year = Number.parseInt(parts.year ?? parts.relatedYear, 10);
  if (!year || year > 1700) return null; // the browser silently fell back to another calendar
  return { day: Number(parts.day), month: Number(parts.month), year };
}

/**
 * Hijri date in Bangladesh. Months confirmed by moon sighting ("anchors", editable by the
 * admin) win; otherwise the Umm al-Qura estimate is shifted by the configured offset.
 */
export function hijriDate(iso, settings) {
  const anchors = [...(settings.hijri_anchors || [])];
  const { start, end } = settings.ramadan || {};
  if (start && end) {
    const year = umalqura(addDays(start, 10))?.year;
    if (year) {
      anchors.push({ date: start, month: 9, year });
      anchors.push({ date: addDays(end, 1), month: 10, year });
    }
  }
  const anchor = anchors
    .filter((a) => a.date <= iso)
    .sort((a, b) => a.date.localeCompare(b.date))
    .pop();
  if (anchor) {
    const day = daysBetween(anchor.date, iso) + 1;
    if (day <= 30) return { day, month: anchor.month, year: anchor.year };
  }
  return umalqura(addDays(iso, settings.hijri_offset || 0));
}

/** Where `iso` stands relative to Ramadan. Configured dates come first. */
export function ramadanInfo(iso, settings) {
  const { start, end, verified } = settings.ramadan;
  const hijri = hijriDate(iso, settings);
  if (iso >= start && iso <= end) {
    return { active: true, day: daysBetween(start, iso) + 1, start, end, verified, year: hijri?.year };
  }
  // A later (or earlier) year that has not been configured yet: estimate from the Hijri date.
  if (hijri?.month === 9 && Math.abs(daysBetween(start, iso)) > 200) {
    const first = addDays(iso, 1 - hijri.day);
    return { active: true, day: hijri.day, start: first, end: addDays(first, 29), verified: false, year: hijri.year };
  }
  const until = daysBetween(iso, start);
  return {
    active: false,
    daysUntil: until > 0 ? until : null,
    start,
    end,
    verified,
    year: umalqura(addDays(start, 10))?.year,
  };
}
