/* Which waqt is running, which comes next and how long is left. Pure functions. */
import { addDays, epochOf } from "./dates.js";

export const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
const EVENTS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

/** Events of yesterday, today and tomorrow in time order. `days` maps iso date -> day. */
export function buildTimeline(days, today) {
  const events = [];
  for (const iso of [addDays(today, -1), today, addDays(today, 1)]) {
    const day = days.get(iso);
    if (!day) continue;
    for (const name of EVENTS) {
      events.push({ name, iso, time: day.times[name], at: epochOf(iso, day.times[name]) });
    }
  }
  return events;
}

/**
 * Returns null if the next prayer is unknown. `current` is null between sunrise and Dhuhr,
 * when no obligatory waqt is running.
 */
export function computeState(events, now) {
  let previous = null;
  let next = null;
  let sunrise = null;
  for (const event of events) {
    if (event.name === "sunrise") {
      if (event.at <= now) sunrise = event;
      continue;
    }
    if (event.at > now) {
      next = event;
      break;
    }
    previous = event;
  }
  if (!next) return null;

  const fajrIsOver = previous?.name === "fajr" && sunrise?.iso === previous.iso;
  const progress = previous ? (now - previous.at) / (next.at - previous.at) : 0;
  return {
    previous,
    next,
    current: fajrIsOver ? null : previous,
    progress: Math.min(1, Math.max(0, progress)),
    remaining: next.at - now,
  };
}

/** Milliseconds -> { hours, minutes, seconds }, counting a started second as remaining. */
export function split(milliseconds) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  return { hours: Math.floor(total / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}
