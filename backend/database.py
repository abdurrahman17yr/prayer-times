"""Database layer: SQLite for local development, PostgreSQL (e.g. Supabase) in production.

SQL is written once with `?` placeholders and stays inside the subset both engines
understand. Dates are stored as 'YYYY-MM-DD' text and timestamps as epoch seconds.
"""
import queue
import sqlite3
import threading
from pathlib import Path

TABLES = ("visitors", "daily_visits", "admin_sessions", "app_settings", "time_overrides", "api_cache")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS visitors (
        visitor_id TEXT PRIMARY KEY,
        first_day  TEXT NOT NULL,
        last_seen  BIGINT NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_visitors_last_seen ON visitors (last_seen)",
    """CREATE TABLE IF NOT EXISTS daily_visits (
        day        TEXT NOT NULL,
        visitor_id TEXT NOT NULL,
        page_views INTEGER NOT NULL DEFAULT 0,
        is_new     INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, visitor_id)
    )""",
    """CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash     TEXT PRIMARY KEY,
        username       TEXT NOT NULL,
        pw_fingerprint TEXT NOT NULL,
        expires_at     BIGINT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS app_settings (
        name  TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS time_overrides (
        district TEXT NOT NULL,
        day      TEXT NOT NULL,
        prayer   TEXT NOT NULL,
        minutes  INTEGER NOT NULL,
        source   TEXT NOT NULL,
        PRIMARY KEY (district, day, prayer)
    )""",
    """CREATE TABLE IF NOT EXISTS api_cache (
        district   TEXT NOT NULL,
        year       INTEGER NOT NULL,
        month      INTEGER NOT NULL,
        payload    TEXT NOT NULL,
        fetched_at BIGINT NOT NULL,
        PRIMARY KEY (district, year, month)
    )""",
)


class Database:
    def __init__(self, url: str = "", sqlite_path: str = "data/app.db", pool_size: int = 5):
        self.url = url
        self.sqlite_path = sqlite_path
        self.is_postgres = url.startswith(("postgres://", "postgresql://"))
        if url and not self.is_postgres:
            raise ValueError("DATABASE_URL must start with postgresql://")
        self._pool: queue.LifoQueue = queue.LifoQueue()
        for _ in range(pool_size):
            self._pool.put(None)  # connections are opened on first use
        self._schema_ready = False
        self._schema_lock = threading.Lock()

    # -- public API ---------------------------------------------------------

    def execute(self, sql: str, params=()) -> list:
        """Run one statement and return its rows (empty list for writes)."""
        return self.transaction(lambda run: run(sql, params))

    def transaction(self, work):
        """Run `work(run)` atomically; `run(sql, params)` executes one statement."""
        self.ensure_schema()
        return self._with_retry(work)

    def ensure_schema(self) -> None:
        if self._schema_ready:
            return
        with self._schema_lock:
            if self._schema_ready:
                return

            def create(run):
                for statement in SCHEMA:
                    run(statement)
                if self.is_postgres:
                    # Supabase exposes the public schema over its REST API. Row level
                    # security with no policies blocks that route; this server connects
                    # as the table owner and is unaffected.
                    for table in TABLES:
                        run(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")

            self._with_retry(create)
            self._schema_ready = True

    # -- internals ----------------------------------------------------------

    def _connect(self):
        if self.is_postgres:
            import psycopg

            # prepare_threshold=None keeps Supabase's connection pooler happy.
            return psycopg.connect(self.url, autocommit=True, prepare_threshold=None, connect_timeout=8)
        Path(self.sqlite_path).parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.sqlite_path, isolation_level=None, check_same_thread=False, timeout=10)
        conn.execute("PRAGMA journal_mode=WAL")
        return conn

    def _with_retry(self, work):
        # Hosted PostgreSQL drops idle connections, so retry once on a fresh one.
        attempts = 2 if self.is_postgres else 1
        for attempt in range(attempts):
            conn = self._pool.get(timeout=10)
            try:
                if conn is None:
                    conn = self._connect()
                return self._atomic(conn, work)
            except Exception as exc:
                if conn is not None:
                    try:
                        conn.close()
                    except Exception:
                        pass
                    conn = None
                if attempt + 1 >= attempts or not self._is_connection_error(exc):
                    raise
            finally:
                self._pool.put(conn)

    def _atomic(self, conn, work):
        def run(sql, params=()):
            if self.is_postgres:
                sql = sql.replace("?", "%s")
            cursor = conn.execute(sql, tuple(params))
            return cursor.fetchall() if cursor.description else []

        if self.is_postgres:
            with conn.transaction():
                return work(run)

        conn.execute("BEGIN IMMEDIATE")
        try:
            result = work(run)
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        conn.execute("COMMIT")
        return result

    def _is_connection_error(self, exc: Exception) -> bool:
        if not self.is_postgres:
            return False
        import psycopg

        return isinstance(exc, (psycopg.OperationalError, psycopg.InterfaceError))
