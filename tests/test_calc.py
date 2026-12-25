"""Accuracy checks for the independent calculation and the default precaution offsets."""
from datetime import date

from backend import calc
from backend.config import FRONTEND_DIR
from backend.prayer import DEFAULT_SETTINGS, apply_offsets, from_hhmm, load_districts, load_official

DHAKA = load_districts(FRONTEND_DIR / "assets" / "districts.json")["dhaka"]


def test_matches_a_published_dhaka_day():
    # Dhaka, 16 December 2026, as published by Risingbd (astronomical values).
    published = {"fajr": "05:13", "sunrise": "06:33", "dhuhr": "11:54", "asr": "15:38",
                 "maghrib": "17:15", "isha": "18:36"}
    ours = calc.calculate(date(2026, 12, 16), DHAKA.lat, DHAKA.lon)
    for prayer, value in published.items():
        assert abs(ours[prayer] - from_hhmm(value)) <= 1, prayer


def test_default_offsets_are_on_the_safe_side_of_islamic_foundation_ramadan_1448():
    official, _ = load_official(FRONTEND_DIR / "assets" / "official-times.json")
    assert len(official["dhaka"]) == 30
    for iso, theirs in official["dhaka"].items():
        raw = calc.calculate(date.fromisoformat(iso), DHAKA.lat, DHAKA.lon)
        ours = apply_offsets(raw, DEFAULT_SETTINGS["offsets"])
        assert -2 <= ours["sehri"] - theirs["sehri"] <= 0, f"sehri never later: {iso}"
        assert 0 <= ours["iftar"] - theirs["iftar"] <= 1, f"iftar never earlier: {iso}"
        assert -1 <= ours["fajr"] - theirs["fajr"] <= 0, f"fajr: {iso}"


def test_every_district_has_ordered_times_all_year():
    districts = load_districts(FRONTEND_DIR / "assets" / "districts.json")
    assert len(districts) == 64
    for district in districts.values():
        for month in range(1, 13):
            t = calc.calculate(date(2027, month, 15), district.lat, district.lon)
            assert t["fajr"] < t["sunrise"] < t["dhuhr"] < t["asr"] < t["maghrib"] < t["isha"]


def test_western_districts_are_later_than_eastern_ones():
    districts = load_districts(FRONTEND_DIR / "assets" / "districts.json")
    day = date(2026, 12, 23)
    sylhet = calc.calculate(day, districts["sylhet"].lat, districts["sylhet"].lon)
    rajshahi = calc.calculate(day, districts["rajshahi"].lat, districts["rajshahi"].lon)
    assert rajshahi["dhuhr"] - sylhet["dhuhr"] in range(12, 15)
