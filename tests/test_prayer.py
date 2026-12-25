"""Priority rules, fallbacks and timetable import. The upstream API is replaced by a stub."""
from datetime import date

import pytest

from backend.config import FRONTEND_DIR
from backend.database import Database
from backend.prayer import (
    PrayerService, calculated_month, load_districts, load_official, parse_aladhan, parse_clock, parse_official_csv,
)

DISTRICTS = load_districts(FRONTEND_DIR / "assets" / "districts.json")
OFFICIAL, SOURCE = load_official(FRONTEND_DIR / "assets" / "official-times.json")


class Upstream:
    def __init__(self):
        self.calls, self.fail, self.shift = 0, False, 0

    def __call__(self, district, year, month):
        self.calls += 1
        if self.fail:
            raise OSError("network down")
        raw = calculated_month(district, year, month)
        return {iso: {p: m + self.shift for p, m in v.items()} for iso, v in raw.items()}


@pytest.fixture
def env(tmp_path):
    clock = {"now": 1_800_000_000}
    upstream = Upstream()
    db = Database(sqlite_path=str(tmp_path / "t.db"))
    service = PrayerService(db, DISTRICTS, OFFICIAL, SOURCE, upstream, clock=lambda: clock["now"])
    return service, upstream, clock


def day(data, iso):
    return next(d for d in data["days"] if d["date"] == iso)


def test_one_api_request_per_district_month(env):
    service, upstream, _ = env
    first = service.month("dhaka", 2026, 12)
    second = service.month("dhaka", 2026, 12)
    assert upstream.calls == 1
    assert first["source"] == second["source"] == "aladhan"
    assert len(first["days"]) == 31


def test_built_in_verified_timetable_wins_over_the_api(env):
    service, _, _ = env
    times = day(service.month("dhaka", 2027, 2), "2027-02-09")
    assert (times["times"]["sehri"], times["times"]["fajr"], times["times"]["iftar"]) == ("05:18", "05:21", "17:52")
    assert times["times"]["maghrib"] == "17:52"
    assert "sehri" in times["verified"]
    assert day(service.month("sylhet", 2027, 2), "2027-02-09")["verified"] == []


def test_admin_entry_wins_over_everything(env):
    service, _, _ = env
    result = service.save_import("date,sehri,iftar\n2027-02-09,5:16,5:55", "dhaka", "মসজিদ কমিটি")
    assert result == {"saved": 2, "errors": []}
    times = day(service.month("dhaka", 2027, 2), "2027-02-09")["times"]
    assert (times["sehri"], times["iftar"], times["maghrib"], times["fajr"]) == ("05:16", "17:55", "17:55", "05:21")
    assert service.list_overrides()[0]["values"] == 2
    assert service.delete_overrides("dhaka", date(2027, 2, 1), date(2027, 2, 28)) == 2


def test_api_outage_falls_back_to_calculation_then_recovers(env):
    service, upstream, clock = env
    upstream.fail = True
    data = service.month("dhaka", 2026, 12)
    assert data["source"] == "calculated" and len(data["days"]) == 31
    service.month("dhaka", 2026, 12)
    assert upstream.calls == 1  # no hammering during the retry window
    upstream.fail = False
    clock["now"] += 200
    assert service.month("dhaka", 2026, 12)["source"] == "aladhan"


def test_old_cache_is_marked_stale_when_the_api_fails(env):
    service, upstream, clock = env
    service.month("dhaka", 2026, 12)
    upstream.fail = True
    clock["now"] += 8 * 86400
    data = service.month("dhaka", 2026, 12)
    assert data["stale"] is True and data["source"] == "aladhan"


def test_wrong_api_values_are_rejected(env):
    service, upstream, _ = env
    upstream.shift = 40  # e.g. wrong time zone or wrong method
    assert service.month("dhaka", 2026, 12)["source"] == "calculated"


def test_changing_offsets_applies_immediately(env):
    service, _, _ = env
    before = day(service.month("dhaka", 2026, 12), "2026-12-23")["times"]["maghrib"]
    settings = service.get_settings()
    settings["offsets"]["maghrib"] += 3
    service.save_settings(settings)
    after = day(service.month("dhaka", 2026, 12), "2026-12-23")["times"]["maghrib"]
    assert int(after[-2:]) - int(before[-2:]) in (3, -57)


def test_aladhan_response_is_parsed_and_checked():
    item = lambda d: {
        "timings": {"Fajr": "05:17 (+06)", "Sunrise": "06:36 (+06)", "Dhuhr": "11:56 (+06)",
                    "Asr": "15:40 (+06)", "Maghrib": "17:17 (+06)", "Isha": "18:36 (+06)"},
        "date": {"gregorian": {"date": f"{d:02d}-02-2027"}},
        "meta": {"school": "HANAFI"},
    }
    payload = {"code": 200, "data": [item(d) for d in range(1, 29)]}
    assert parse_aladhan(payload, 2027, 2)["2027-02-01"]["fajr"] == 317
    with pytest.raises(ValueError):
        parse_aladhan({"code": 200, "data": payload["data"][:-1]}, 2027, 2)


@pytest.mark.parametrize("text,field,expected", [
    ("5:18", "sehri", 318), ("৫:৫২", "iftar", 1072), ("5.52 PM", "iftar", 1072),
    ("12:05", "dhuhr", 725), ("1:05", "dhuhr", 785), ("3:40", "asr", 940), ("17:52", "maghrib", 1072),
])
def test_clock_parsing(text, field, expected):
    assert parse_clock(text, field) == expected


def test_import_reports_mistakes():
    text = "date,district,sehri,iftar\n09-02-2027,ঢাকা,5:18,5:52\n2027-02-10,nowhere,5:17,5:52\n2027-02-11,dhaka,7:45,5:53"
    entries, errors = parse_official_csv(text, "dhaka", DISTRICTS)
    assert len(entries) == 2 and len(errors) == 2
    assert parse_official_csv("a,b\n1,2", "dhaka", DISTRICTS)[0] == []
