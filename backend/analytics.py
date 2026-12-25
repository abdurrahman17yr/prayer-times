"""Privacy-friendly visitor statistics.

Stored per visitor: a hash of a random browser ID, the first visit date and the last
activity time. No IP address, location, name or browser details are saved.
"""
import hashlib
import re
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from .database import Database

DHAKA = ZoneInfo("Asia/Dhaka")
ONLINE_WINDOW_SECONDS = 300
MAX_PAGE_VIEWS_PER_DAY = 500  # beyond this one visitor's reloads stop counting
MAX_BUCKETS = 400
DEFAULT_PERIODS = {"daily": 30, "weekly": 12, "monthly": 12, "yearly": 5}

BOT_PATTERN = re.compile(
    r"(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|preview|"
    r"monitor|pingdom|uptime|curl|wget|python|httpx|okhttp|axios|node-fetch|go-http|libwww|java/|"
    r"scrapy|phantomjs|selenium|puppeteer|playwright",
    re.IGNORECASE,
)


def is_bot(user_agent: str | None) -> bool:
    agent = (user_agent or "").strip()
    return len(agent) < 30 or bool(BOT_PATTERN.search(agent))


def hash_visitor(visitor_id: str) -> str:
    return hashlib.sha256(visitor_id.encode()).hexdigest()[:32]


def add_months(day: date, months: int) -> date:
    index = day.year * 12 + day.month - 1 + months
    return date(index // 12, index % 12 + 1, 1)


class Analytics:
    def __init__(self, db: Database, week_start: int = 5, clock=time.time):
        self.db = db
        self.week_start = week_start
        self._clock = clock

    def today(self) -> date:
        return datetime.fromtimestamp(self._clock(), DHAKA).date()

    # -- writing --------------------------------------------------------------

    def record(self, visitor_id: str, kind: str = "pageview") -> None:
        """Count one page view, or (kind='heartbeat') only mark the visitor active."""
        key = hash_visitor(visitor_id)
        today = self.today().isoformat()
        now = int(self._clock())
        views = 1 if kind == "pageview" else 0

        def work(run):
            run(
                "INSERT INTO visitors (visitor_id, first_day, last_seen) VALUES (?, ?, ?) "
                "ON CONFLICT (visitor_id) DO UPDATE SET last_seen = excluded.last_seen",
                (key, today, now),
            )
            first_day = run("SELECT first_day FROM visitors WHERE visitor_id = ?", (key,))[0][0]
            run(
                "INSERT INTO daily_visits (day, visitor_id, page_views, is_new) VALUES (?, ?, ?, ?) "
                "ON CONFLICT (day, visitor_id) DO UPDATE SET page_views = CASE "
                "WHEN daily_visits.page_views >= ? THEN daily_visits.page_views "
                "ELSE daily_visits.page_views + excluded.page_views END",
                (today, key, views, int(first_day == today), MAX_PAGE_VIEWS_PER_DAY),
            )

        self.db.transaction(work)

    # -- reading --------------------------------------------------------------

    def _aggregate(self, buckets: list[tuple[str, date, date]]) -> list[dict]:
        """Count unique visitors, page views and new visitors for each date bucket."""
        if not buckets:
            return []
        values = ", ".join(["(CAST(? AS INTEGER), CAST(? AS TEXT), CAST(? AS TEXT))"] * len(buckets))
        params = []
        for index, (_, start, end) in enumerate(buckets):
            params += [index, start.isoformat(), end.isoformat()]
        rows = self.db.execute(
            f"WITH buckets (idx, first_day, last_day) AS (VALUES {values}) "
            "SELECT b.idx, COUNT(DISTINCT d.visitor_id), COALESCE(SUM(d.page_views), 0), "
            "COUNT(DISTINCT CASE WHEN d.is_new = 1 THEN d.visitor_id END) "
            "FROM buckets b LEFT JOIN daily_visits d ON d.day BETWEEN b.first_day AND b.last_day "
            "GROUP BY b.idx ORDER BY b.idx",
            params,
        )
        result = []
        for index, visitors, page_views, new in rows:
            label, start, end = buckets[int(index)]
            result.append(
                {
                    "label": label,
                    "start": start.isoformat(),
                    "end": end.isoformat(),
                    "visitors": int(visitors),
                    "page_views": int(page_views),
                    "new_visitors": int(new),
                    "returning_visitors": int(visitors) - int(new),
                }
            )
        return result

    def week_of(self, day: date) -> date:
        return day - timedelta(days=(day.weekday() - self.week_start) % 7)

    def online(self) -> int:
        since = int(self._clock()) - ONLINE_WINDOW_SECONDS
        return int(self.db.execute("SELECT COUNT(*) FROM visitors WHERE last_seen > ?", (since,))[0][0])

    def summary(self) -> dict:
        today = self.today()
        yesterday = today - timedelta(days=1)
        periods = [
            ("today", today, today),
            ("yesterday", yesterday, yesterday),
            ("week", self.week_of(today), today),
            ("month", today.replace(day=1), today),
            ("year", today.replace(month=1, day=1), today),
            ("total", date(2000, 1, 1), date(9999, 12, 31)),
        ]
        stats = {row["label"]: row for row in self._aggregate(periods)}
        return {
            "date": today.isoformat(),
            "online": self.online(),
            "repeat_visitors": self.repeat_visitors(),
            "periods": stats,
        }

    def repeat_visitors(self) -> int:
        """Visitors seen on more than one day (all time)."""
        rows = self.db.execute(
            "SELECT COUNT(*) FROM (SELECT visitor_id FROM daily_visits "
            "GROUP BY visitor_id HAVING COUNT(*) > 1) AS repeaters"
        )
        return int(rows[0][0])

    def buckets(self, granularity: str, start: date, end: date) -> list[tuple[str, date, date]]:
        result = []
        cursor = start
        while cursor <= end:
            if granularity == "daily":
                first = last = cursor
            elif granularity == "weekly":
                first = self.week_of(cursor)
                last = first + timedelta(days=6)
            elif granularity == "monthly":
                first = cursor.replace(day=1)
                last = add_months(first, 1) - timedelta(days=1)
            elif granularity == "yearly":
                first = date(cursor.year, 1, 1)
                last = date(cursor.year, 12, 31)
            else:
                raise ValueError("unknown granularity")
            clipped_first, clipped_last = max(first, start), min(last, end)
            result.append((clipped_first.isoformat(), clipped_first, clipped_last))
            if len(result) > MAX_BUCKETS:
                raise ValueError("date range is too large")
            cursor = last + timedelta(days=1)
        return result

    def series(self, granularity: str) -> list[dict]:
        """The most recent days / weeks / months / years, ending today."""
        today = self.today()
        count = DEFAULT_PERIODS[granularity]
        if granularity == "daily":
            start = today - timedelta(days=count - 1)
        elif granularity == "weekly":
            start = self.week_of(today) - timedelta(weeks=count - 1)
        elif granularity == "monthly":
            start = add_months(today.replace(day=1), -(count - 1))
        else:
            start = date(today.year - (count - 1), 1, 1)
        return self._aggregate(self.buckets(granularity, start, today))

    def date_range(self, start: date, end: date) -> dict:
        if end < start:
            raise ValueError("end date is before start date")
        days = (end - start).days + 1
        if days <= 62:
            granularity = "daily"
        elif days <= 400:
            granularity = "weekly"
        elif days <= 365 * 10:
            granularity = "monthly"
        else:
            raise ValueError("date range is too large")
        totals = self._aggregate([("range", start, end)])[0]
        return {
            "granularity": granularity,
            "totals": totals,
            "series": self._aggregate(self.buckets(granularity, start, end)),
        }
