"""Small in-memory rate limiters (single server instance)."""
import math
import threading
import time
from collections import deque


class SlidingWindow:
    """Allow at most `limit` events per key inside `window` seconds."""

    def __init__(self, limit: int, window: float, clock=time.monotonic, max_keys: int = 20000):
        self.limit = limit
        self.window = window
        self._clock = clock
        self._max_keys = max_keys
        self._events: dict[str, deque] = {}
        self._lock = threading.Lock()

    def _trim(self, key: str, now: float) -> deque:
        if key not in self._events and len(self._events) >= self._max_keys:
            self._events.clear()  # bounded memory beats perfect accounting
        events = self._events.setdefault(key, deque())
        while events and now - events[0] >= self.window:
            events.popleft()
        return events

    def retry_after(self, key: str) -> int:
        """Seconds until `key` may try again (0 means allowed now)."""
        with self._lock:
            now = self._clock()
            events = self._trim(key, now)
            if len(events) < self.limit:
                return 0
            return max(1, math.ceil(self.window - (now - events[0])))

    def hit(self, key: str) -> None:
        with self._lock:
            now = self._clock()
            self._trim(key, now).append(now)

    def allow(self, key: str) -> bool:
        with self._lock:
            now = self._clock()
            events = self._trim(key, now)
            if len(events) >= self.limit:
                return False
            events.append(now)
            return True


class DistinctWindow:
    """Allow at most `limit` different values per key inside a fixed window.

    Used to stop one network address from inventing unlimited "new visitors". The
    limit is generous because mobile operators put many people behind one address.
    """

    def __init__(self, limit: int, window: float, clock=time.monotonic, max_keys: int = 20000):
        self.limit = limit
        self.window = window
        self._clock = clock
        self._max_keys = max_keys
        self._buckets: dict[str, tuple[float, set]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, value: str) -> bool:
        with self._lock:
            now = self._clock()
            started, values = self._buckets.get(key, (now, set()))
            if now - started >= self.window:
                started, values = now, set()
            if value not in values:
                if len(values) >= self.limit:
                    return False
                values.add(value)
            if key not in self._buckets and len(self._buckets) >= self._max_keys:
                self._buckets.clear()
            self._buckets[key] = (started, values)
            return True
