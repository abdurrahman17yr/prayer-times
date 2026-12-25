"""Prayer time data: Aladhan API, cache, cross-check, offsets and verified timetables.

Priority for every value shown on the site:
  1. timetable entered by the admin (e.g. Islamic Foundation or local mosque)
  2. built-in verified timetable (frontend/assets/official-times.json)
  3. Aladhan API (or the local calculation if the API is unavailable) + offsets
"""
import csv
import io
import json
import logging
import re
import threading
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

from . import calc
from .database import Database

log = logging.getLogger("prayer.times")

PRAYERS = ("fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha")
FIELDS = ("sehri", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha", "iftar")
RAW_FIELD = {**{p: p for p in PRAYERS}, "sehri": "fajr", "iftar": "maghrib"}
PM_FIELDS = {"asr", "maghrib", "isha", "iftar"}

UPSTREAM_TOLERANCE_MINUTES = 4  # API values further than this from our calculation are rejected
CACHE_TTL_SECONDS = 7 * 86400
RETRY_AFTER_FAILURE_SECONDS = 120
MAX_OFFSET_MINUTES = 15
MAX_OFFICIAL_DEVIATION_MINUTES = 15  # catches typing / AM-PM mistakes in imported timetables
MAX_CSV_BYTES = 500_000

# Offsets are minutes added to the astronomical time (precaution). Defaults are
# calibrated against the Islamic Foundation's Ramadan 1448 timetable for Dhaka.
DEFAULT_SETTINGS = {
    "offsets": {"sehri": -2, "fajr": 2, "sunrise": 0, "dhuhr": 1, "asr": 0, "maghrib": 2, "isha": 2},
    "hijri_offset": -1,  # Bangladesh is usually one day behind the Umm al-Qura calendar
    "hijri_anchors": [{"date": "2026-12-11", "month": 7, "year": 1448}],  # Rajab moon sighting
    "ramadan": {"start": "2027-02-09", "end": "2027-03-10", "verified": False},
}


@dataclass(frozen=True)
class District:
    id: str
    name_en: str
    name_bn: str
    division: str
    lat: float
    lon: float


def load_districts(path: Path) -> dict[str, District]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return {
        d["id"]: District(d["id"], d["en"], d["bn"], d["division"], d["lat"], d["lon"])
        for d in data["districts"]
    }


def to_hhmm(minutes: int) -> str:
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def from_hhmm(text: str) -> int:
    match = re.match(r"\s*(\d{1,2}):(\d{2})", text)
    if not match:
        raise ValueError(f"bad time: {text!r}")
    hours, minutes = int(match[1]), int(match[2])
    if hours > 23 or minutes > 59:
        raise ValueError(f"bad time: {text!r}")
    return hours * 60 + minutes


def month_days(year: int, month: int) -> list[date]:
    day = date(year, month, 1)
    days = []
    while day.month == month:
        days.append(day)
        day += timedelta(days=1)
    return days


def load_official(path: Path) -> tuple[dict, dict]:
    """Return ({district: {iso_date: {field: minutes}}}, source labels)."""
    data = json.loads(path.read_text(encoding="utf-8"))
    table = {}
    for district, days in data["districts"].items():
        table[district] = {}
        for iso, values in days.items():
            entry = {field: from_hhmm(value) for field, value in zip(data["fields"], values)}
            if "iftar" in entry:
                entry["maghrib"] = entry["iftar"]
            table[district][iso] = entry
    return table, data["source"]


# -- upstream -----------------------------------------------------------------


def parse_aladhan(payload: dict, year: int, month: int) -> dict[str, dict[str, int]]:
    """Validate an Aladhan calendar response and return {iso_date: {prayer: minutes}}."""
    if payload.get("code") != 200 or not isinstance(payload.get("data"), list):
        raise ValueError("unexpected API response")
    result = {}
    for item in payload["data"]:
        day, mon, yr = item["date"]["gregorian"]["date"].split("-")  # DD-MM-YYYY
        school = item.get("meta", {}).get("school")
        if school and school.upper() != "HANAFI":
            raise ValueError("API did not apply the Hanafi Asr rule")
        timings = item["timings"]
        result[f"{yr}-{mon}-{day}"] = {p: from_hhmm(timings[p.capitalize()]) for p in PRAYERS}
    expected = {d.isoformat() for d in month_days(year, month)}
    if set(result) != expected:
        raise ValueError("API response does not cover the whole month")
    return result


class AladhanClient:
    def __init__(self, base_url: str = "https://api.aladhan.com/v1", timeout: float = 8.0):
        self.base_url = base_url
        self.timeout = timeout

    def __call__(self, district: District, year: int, month: int) -> dict:
        query = urllib.parse.urlencode(
            {
                "latitude": district.lat,
                "longitude": district.lon,
                "method": 1,  # University of Islamic Sciences, Karachi
                "school": 1,  # Hanafi
                "timezonestring": "Asia/Dhaka",
            }
        )
        request = urllib.request.Request(
            f"{self.base_url}/calendar/{year}/{month}?{query}",
            headers={"Accept": "application/json", "User-Agent": "prayer-times-bd/1.0"},
        )
        with urllib.request.urlopen(request, timeout=self.timeout) as response:
            payload = json.load(response)
        return parse_aladhan(payload, year, month)


def calculated_month(district: District, year: int, month: int) -> dict[str, dict[str, int]]:
    result = {}
    for day in month_days(year, month):
        times = calc.calculate(day, district.lat, district.lon)
        result[day.isoformat()] = {p: times[p] for p in PRAYERS}
    return result


def max_difference(raw: dict, district: District) -> int:
    """Largest gap (minutes) between upstream values and the independent calculation."""
    worst = 0
    for iso, values in raw.items():
        expected = calc.calculate(date.fromisoformat(iso), district.lat, district.lon)
        worst = max(worst, *(abs(values[p] - expected[p]) for p in PRAYERS))
    return worst


def apply_offsets(raw: dict[str, int], offsets: dict[str, int]) -> dict[str, int]:
    times = {p: raw[p] + offsets[p] for p in PRAYERS}
    times["sehri"] = raw["fajr"] + offsets["sehri"]
    times["iftar"] = times["maghrib"]
    return times


# -- imported timetables ------------------------------------------------------

_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def parse_clock(value: str, field: str) -> int:
    """Parse '5:18', '05:18 AM', '৫:৫২' ...; infer AM/PM from the prayer when missing."""
    text = value.translate(_DIGITS).strip().lower().replace("a.m.", "am").replace("p.m.", "pm")
    match = re.fullmatch(r"(\d{1,2})[:.](\d{2})\s*(am|pm)?", text)
    if not match:
        raise ValueError(f"'{value}' is not a time")
    hours, minutes, half = int(match[1]), int(match[2]), match[3]
    if minutes > 59 or hours > 23 or (half and not 1 <= hours <= 12):
        raise ValueError(f"'{value}' is not a time")
    if half:
        hours = hours % 12 + (12 if half == "pm" else 0)
    elif field in PM_FIELDS and hours < 12:
        hours += 12
    elif field == "dhuhr" and hours < 10:
        hours += 12
    return hours * 60 + minutes


def parse_date(value: str) -> date:
    text = value.translate(_DIGITS).strip()
    match = re.fullmatch(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", text)  # DD-MM-YYYY
    if match:
        return date(int(match[3]), int(match[2]), int(match[1]))
    return date.fromisoformat(text)


def parse_official_csv(text: str, default_district: str, districts: dict[str, District]):
    """Return (entries, errors); an entry is (district_id, iso_date, field, minutes)."""
    if len(text.encode()) > MAX_CSV_BYTES:
        return [], ["ফাইলটি অনেক বড় (সর্বোচ্চ ৫০০ KB)।"]
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff").strip()))
    headers = [h.strip().lower() for h in (reader.fieldnames or [])]
    fields = [f for f in FIELDS if f in headers]
    if "date" not in headers or not fields:
        return [], ["প্রথম লাইনে 'date' এবং অন্তত একটি সময়ের কলাম থাকতে হবে (যেমন: date,sehri,fajr,iftar)।"]
    reader.fieldnames = headers

    names = {}
    for d in districts.values():
        names.update({d.id: d.id, d.name_en.lower(): d.id, d.name_bn: d.id})

    entries, errors = [], []
    for line_number, row in enumerate(reader, start=2):
        try:
            district_text = (row.get("district") or default_district).strip()
            district_id = names.get(district_text.lower())
            if not district_id:
                raise ValueError(f"অজানা জেলা '{district_text}'")
            day = parse_date(row.get("date") or "")
            district = districts[district_id]
            astronomical = calc.calculate(day, district.lat, district.lon)
            for field in fields:
                value = (row.get(field) or "").strip()
                if not value:
                    continue
                minutes = parse_clock(value, field)
                gap = minutes - astronomical[RAW_FIELD[field]]
                if abs(gap) > MAX_OFFICIAL_DEVIATION_MINUTES:
                    raise ValueError(f"{field} = {value} জ্যোতির্বৈজ্ঞানিক হিসাব থেকে {abs(gap)} মিনিট আলাদা")
                entries.append((district_id, day.isoformat(), field, minutes))
        except (ValueError, KeyError) as exc:
            errors.append(f"লাইন {line_number}: {exc}")
        if len(errors) >= 50 or len(entries) > 40_000:
            break
    return entries, errors


# -- service ------------------------------------------------------------------


class PrayerService:
    def __init__(self, db: Database, districts, official, official_source, fetcher, clock=time.time):
        self.db = db
        self.districts = districts
        self.official = official
        self.official_source = official_source
        self._fetch = fetcher
        self._clock = clock
        self._memory: dict[tuple, tuple] = {}
        self._failures: dict[tuple, float] = {}
        self._locks: dict[tuple, threading.Lock] = {}

    # settings -----------------------------------------------------------------

    def get_settings(self) -> dict:
        settings = json.loads(json.dumps(DEFAULT_SETTINGS))
        try:
            rows = self.db.execute("SELECT value FROM app_settings WHERE name = ?", ("prayer",))
        except Exception:
            log.exception("Settings could not be read; using defaults")
            return settings
        if rows:
            saved = json.loads(rows[0][0])
            settings.update({k: v for k, v in saved.items() if k in settings})
            settings["offsets"] = {**DEFAULT_SETTINGS["offsets"], **settings["offsets"]}
        return settings

    def save_settings(self, settings: dict) -> None:
        self.db.execute(
            "INSERT INTO app_settings (name, value) VALUES (?, ?) "
            "ON CONFLICT (name) DO UPDATE SET value = excluded.value",
            ("prayer", json.dumps(settings)),
        )

    # raw data -----------------------------------------------------------------

    def _read_cache(self, key):
        if key in self._memory:
            return self._memory[key]
        try:
            rows = self.db.execute(
                "SELECT payload, fetched_at FROM api_cache WHERE district = ? AND year = ? AND month = ?", key
            )
        except Exception:
            log.exception("Cache read failed")
            return None
        if not rows:
            return None
        self._memory[key] = (json.loads(rows[0][0]), int(rows[0][1]))
        return self._memory[key]

    def _write_cache(self, key, raw, fetched_at):
        self._memory[key] = (raw, fetched_at)
        try:
            self.db.execute(
                "INSERT INTO api_cache (district, year, month, payload, fetched_at) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT (district, year, month) DO UPDATE SET "
                "payload = excluded.payload, fetched_at = excluded.fetched_at",
                (*key, json.dumps(raw), fetched_at),
            )
        except Exception:
            log.exception("Cache write failed")

    def raw_month(self, district: District, year: int, month: int):
        """Return (raw_days, source, stale, fetched_at)."""
        key = (district.id, year, month)
        with self._locks.setdefault(key, threading.Lock()):
            now = int(self._clock())
            cached = self._read_cache(key)
            if cached and now - cached[1] < CACHE_TTL_SECONDS:
                return cached[0], "aladhan", False, cached[1]
            if now - self._failures.get(key, 0) >= RETRY_AFTER_FAILURE_SECONDS:
                try:
                    raw = self._fetch(district, year, month)
                    gap = max_difference(raw, district)
                    if gap > UPSTREAM_TOLERANCE_MINUTES:
                        raise ValueError(f"API values differ from calculation by {gap} minutes")
                    self._write_cache(key, raw, now)
                    self._failures.pop(key, None)
                    return raw, "aladhan", False, now
                except Exception as exc:
                    log.warning("Aladhan fetch failed for %s %s-%02d: %s", district.id, year, month, exc)
                    self._failures[key] = now
            if cached:
                return cached[0], "aladhan", True, cached[1]
            return calculated_month(district, year, month), "calculated", False, now

    # output -------------------------------------------------------------------

    def overrides(self, district_id: str, first: date, last: date) -> dict:
        """Verified values for a period: {iso: {field: minutes}} (admin beats built-in)."""
        result: dict[str, dict[str, int]] = {}
        for iso, entry in self.official.get(district_id, {}).items():
            if first.isoformat() <= iso <= last.isoformat():
                result[iso] = dict(entry)
        try:
            rows = self.db.execute(
                "SELECT day, prayer, minutes FROM time_overrides WHERE district = ? AND day BETWEEN ? AND ?",
                (district_id, first.isoformat(), last.isoformat()),
            )
        except Exception:
            log.exception("Overrides could not be read")
            rows = []
        custom: dict[str, dict[str, int]] = {}
        for iso, field, minutes in rows:
            custom.setdefault(iso, {})[field] = int(minutes)
        for iso, entry in custom.items():
            if "iftar" in entry:
                entry.setdefault("maghrib", entry["iftar"])
            if "maghrib" in entry:
                entry.setdefault("iftar", entry["maghrib"])
            result.setdefault(iso, {}).update(entry)
        return result

    def month(self, district_id: str, year: int, month: int) -> dict:
        district = self.districts[district_id]
        raw, source, stale, fetched_at = self.raw_month(district, year, month)
        settings = self.get_settings()
        dates = month_days(year, month)
        verified = self.overrides(district_id, dates[0], dates[-1])
        days = []
        for day in dates:
            iso = day.isoformat()
            times = apply_offsets(raw[iso], settings["offsets"])
            times.update(verified.get(iso, {}))
            days.append(
                {
                    "date": iso,
                    "times": {f: to_hhmm(times[f]) for f in FIELDS},
                    "verified": sorted(verified.get(iso, {})),
                }
            )
        return {
            "district": district_id,
            "year": year,
            "month": month,
            "source": source,
            "stale": stale,
            "fetched_at": fetched_at,
            "official_source": self.official_source,
            "settings": settings,
            "days": days,
        }

    # admin tools --------------------------------------------------------------

    def preview_import(self, text: str, default_district: str) -> dict:
        """Compare an imported timetable with what the site would otherwise show."""
        entries, errors = parse_official_csv(text, default_district, self.districts)
        offsets = self.get_settings()["offsets"]
        rows, stats = [], {}
        cache = {}
        for district_id, iso, field, minutes in entries:
            if (district_id, iso) not in cache:
                district = self.districts[district_id]
                raw = calc.calculate(date.fromisoformat(iso), district.lat, district.lon)
                cache[(district_id, iso)] = apply_offsets(raw, offsets)
            ours = cache[(district_id, iso)][field]
            diff = minutes - ours
            rows.append(
                {
                    "district": district_id,
                    "date": iso,
                    "field": field,
                    "official": to_hhmm(minutes),
                    "calculated": to_hhmm(ours),
                    "diff": diff,
                }
            )
            stats.setdefault(field, []).append(diff)
        summary = {
            field: {"count": len(d), "min": min(d), "max": max(d), "average": round(sum(d) / len(d), 1)}
            for field, d in stats.items()
        }
        return {"rows": rows[:2000], "total": len(entries), "summary": summary, "errors": errors}

    def save_import(self, text: str, default_district: str, source: str) -> dict:
        entries, errors = parse_official_csv(text, default_district, self.districts)
        if errors:
            return {"saved": 0, "errors": errors}

        def work(run):
            for district_id, iso, field, minutes in entries:
                run(
                    "INSERT INTO time_overrides (district, day, prayer, minutes, source) VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT (district, day, prayer) DO UPDATE SET "
                    "minutes = excluded.minutes, source = excluded.source",
                    (district_id, iso, field, minutes, source),
                )

        self.db.transaction(work)
        return {"saved": len(entries), "errors": []}

    def list_overrides(self) -> list[dict]:
        rows = self.db.execute(
            "SELECT district, source, MIN(day), MAX(day), COUNT(*) FROM time_overrides "
            "GROUP BY district, source ORDER BY MIN(day) DESC, district"
        )
        return [
            {"district": d, "source": s, "from": first, "to": last, "values": int(count)}
            for d, s, first, last, count in rows
        ]

    def delete_overrides(self, district_id: str, first: date, last: date) -> int:
        params = (district_id, first.isoformat(), last.isoformat())

        def work(run):
            count = run(
                "SELECT COUNT(*) FROM time_overrides WHERE district = ? AND day BETWEEN ? AND ?", params
            )[0][0]
            run("DELETE FROM time_overrides WHERE district = ? AND day BETWEEN ? AND ?", params)
            return int(count)

        return self.db.transaction(work)

    def verify_month(self, district_id: str, year: int, month: int) -> dict:
        """Side by side: upstream API, independent calculation and the value shown."""
        district = self.districts[district_id]
        raw, source, stale, _ = self.raw_month(district, year, month)
        shown = {d["date"]: d for d in self.month(district_id, year, month)["days"]}
        days, worst = [], 0
        for iso, values in sorted(raw.items()):
            own = calc.calculate(date.fromisoformat(iso), district.lat, district.lon)
            worst = max(worst, *(abs(values[p] - own[p]) for p in PRAYERS))
            days.append(
                {
                    "date": iso,
                    "api": {p: to_hhmm(values[p]) for p in PRAYERS},
                    "calculated": {p: to_hhmm(own[p]) for p in PRAYERS},
                    "shown": shown[iso]["times"],
                    "verified": shown[iso]["verified"],
                }
            )
        return {"source": source, "stale": stale, "max_difference": worst, "days": days}
