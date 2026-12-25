"""Visitor counting rules, using a controllable clock."""
from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from backend.analytics import Analytics, is_bot
from backend.database import Database

DHAKA = ZoneInfo("Asia/Dhaka")
ALICE = "11111111-1111-4111-8111-111111111111"
BOB = "22222222-2222-4222-9222-222222222222"
CHROME = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"


class Clock:
    def set(self, *parts):
        self.now = datetime(*parts, tzinfo=DHAKA).timestamp()

    def __call__(self):
        return self.now


@pytest.fixture
def env(tmp_path):
    clock = Clock()
    clock.set(2026, 12, 22, 23, 50)
    return Analytics(Database(sqlite_path=str(tmp_path / "a.db")), week_start=5, clock=clock), clock


def test_unique_visitors_and_page_views_are_separate(env):
    stats, _ = env
    for _ in range(3):
        stats.record(ALICE)
    stats.record(BOB)
    stats.record(BOB, "heartbeat")
    today = stats.summary()["periods"]["today"]
    assert (today["visitors"], today["page_views"], today["new_visitors"]) == (2, 4, 2)


def test_day_changes_at_midnight_in_dhaka_and_returning_visitors(env):
    stats, clock = env
    stats.record(ALICE)
    clock.set(2026, 12, 23, 0, 10)
    stats.record(ALICE)
    stats.record(BOB)
    summary = stats.summary()
    periods = summary["periods"]
    assert summary["date"] == "2026-12-23"
    assert periods["yesterday"]["visitors"] == 1
    assert (periods["today"]["new_visitors"], periods["today"]["returning_visitors"]) == (1, 1)
    assert periods["total"]["visitors"] == 2 and periods["total"]["page_views"] == 3
    assert summary["repeat_visitors"] == 1  # one of the two came back on a second day
    assert (periods["month"]["visitors"], periods["month"]["new_visitors"]) == (2, 2)


def test_online_means_active_in_the_last_five_minutes(env):
    stats, clock = env
    stats.record(ALICE)
    clock.set(2026, 12, 22, 23, 54)
    stats.record(BOB)
    assert stats.online() == 2
    clock.set(2026, 12, 22, 23, 57)
    assert stats.online() == 1


def test_week_starts_on_saturday(env):
    stats, _ = env
    assert stats.week_of(date(2026, 12, 23)) == date(2026, 12, 19)  # Wednesday -> Saturday
    assert stats.week_of(date(2026, 12, 19)) == date(2026, 12, 19)


def test_series_and_date_range(env):
    stats, clock = env
    stats.record(ALICE)
    clock.set(2027, 1, 5, 9, 0)
    stats.record(ALICE)
    assert [len(stats.series(g)) for g in ("daily", "weekly", "monthly", "yearly")] == [30, 12, 12, 5]
    assert [m["visitors"] for m in stats.series("monthly")[-2:]] == [1, 1]
    assert [y["visitors"] for y in stats.series("yearly")[-2:]] == [1, 1]
    result = stats.date_range(date(2026, 12, 1), date(2027, 1, 31))
    assert result["granularity"] == "daily" and result["totals"]["visitors"] == 1
    assert stats.date_range(date(2026, 1, 1), date(2026, 12, 31))["granularity"] == "weekly"
    assert stats.date_range(date(2025, 1, 1), date(2026, 12, 31))["granularity"] == "monthly"
    with pytest.raises(ValueError):
        stats.date_range(date(2027, 1, 2), date(2027, 1, 1))


def test_one_browser_cannot_inflate_page_views_without_limit(env):
    stats, _ = env
    for _ in range(520):
        stats.record(ALICE)
    assert stats.summary()["periods"]["today"]["page_views"] == 500


def test_bot_filter():
    assert not is_bot(CHROME)
    assert not is_bot(CHROME.replace("K)", "CUBOT P60)"))
    for agent in (None, "", "curl/8.0", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
                  CHROME.replace("Chrome", "HeadlessChrome"), "python-requests/2.32 (long enough agent string)"):
        assert is_bot(agent), agent
