"""Runtime configuration read from environment variables (and `.env` locally)."""
import logging
import os
import secrets
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT / "frontend"
ADMIN_DIR = ROOT / "admin"

log = logging.getLogger("prayer.config")

# Python weekday numbers: Monday = 0 ... Sunday = 6
WEEK_STARTS = {"sat": 5, "sun": 6, "mon": 0}


@dataclass(frozen=True)
class Settings:
    production: bool = False
    secret_key: str = ""
    admin_username: str = "admin"
    admin_password_hash: str = ""
    database_url: str = ""
    sqlite_path: str = str(ROOT / "data" / "app.db")
    site_url: str = ""
    trusted_proxy_hops: int = 0
    client_ip_header: str = ""
    week_start: int = 5
    session_hours: int = 8
    aladhan_base: str = "https://api.aladhan.com/v1"
    aladhan_timeout: float = 8.0


def load_settings(env=None) -> Settings:
    if env is None:
        try:
            from dotenv import load_dotenv

            load_dotenv(ROOT / ".env")
        except ImportError:
            pass
        env = os.environ

    production = env.get("ENVIRONMENT", "development").strip().lower() == "production"

    secret_key = env.get("SECRET_KEY", "").strip()
    if len(secret_key) < 32:
        if production:
            raise RuntimeError("SECRET_KEY must be at least 32 characters in production.")
        secret_key = secrets.token_urlsafe(48)
        log.warning("SECRET_KEY is not set; using a temporary key for this run.")

    database_url = env.get("DATABASE_URL", "").strip()
    if production and not database_url:
        log.warning(
            "DATABASE_URL is not set. SQLite files are lost when most free hosts restart, "
            "so visitor statistics will not be kept."
        )

    return Settings(
        production=production,
        secret_key=secret_key,
        admin_username=env.get("ADMIN_USERNAME", "admin").strip() or "admin",
        admin_password_hash=env.get("ADMIN_PASSWORD_HASH", "").strip(),
        database_url=database_url,
        sqlite_path=env.get("SQLITE_PATH", "").strip() or str(ROOT / "data" / "app.db"),
        site_url=env.get("SITE_URL", "").strip().rstrip("/"),
        trusted_proxy_hops=int(env.get("TRUSTED_PROXY_HOPS", "1" if production else "0")),
        # Render runs Cloudflare and its own proxy in front of the app, so X-Forwarded-For ends
        # in proxy addresses there; CF-Connecting-IP carries the visitor's own address.
        client_ip_header=env.get("CLIENT_IP_HEADER", "cf-connecting-ip" if env.get("RENDER") else "").strip().lower(),
        week_start=WEEK_STARTS.get(env.get("WEEK_START", "sat").strip().lower(), 5),
        session_hours=int(env.get("SESSION_HOURS", "8")),
        aladhan_base=env.get("ALADHAN_BASE", "https://api.aladhan.com/v1").strip().rstrip("/"),
        aladhan_timeout=float(env.get("ALADHAN_TIMEOUT", "8")),
    )
