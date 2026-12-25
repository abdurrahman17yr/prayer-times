from backend.auth import SessionStore, hash_password, verify_password
from backend.database import Database
from backend.ratelimit import DistinctWindow, SlidingWindow


def test_password_hash():
    stored = hash_password("a long test passphrase")
    assert stored.startswith("scrypt:") and "$" not in stored
    assert verify_password("a long test passphrase", stored)
    assert not verify_password("a long test passphrasE", stored)
    assert not verify_password("anything", "") and not verify_password("x", "scrypt:bad")


def test_sessions_expire_and_follow_the_password(tmp_path):
    clock = {"now": 1000}
    store = SessionStore(Database(sqlite_path=str(tmp_path / "s.db")), "k" * 40, hours=1, clock=lambda: clock["now"])
    token = store.create("admin", "hash-1")
    assert store.lookup(token, "hash-1") == "admin"
    assert store.lookup(token, "hash-2") is None
    assert store.lookup("forged", "hash-1") is None
    store.revoke(token)
    assert store.lookup(token, "hash-1") is None
    token = store.create("admin", "hash-1")
    clock["now"] += 3601
    assert store.lookup(token, "hash-1") is None


def test_rate_limits():
    clock = {"now": 0.0}
    limiter = SlidingWindow(limit=2, window=10, clock=lambda: clock["now"])
    assert limiter.allow("ip") and limiter.allow("ip") and not limiter.allow("ip")
    assert limiter.retry_after("ip") == 10
    clock["now"] = 11
    assert limiter.allow("ip")
    distinct = DistinctWindow(limit=2, window=10, clock=lambda: clock["now"])
    assert distinct.allow("ip", "a") and distinct.allow("ip", "b") and distinct.allow("ip", "a")
    assert not distinct.allow("ip", "c")
