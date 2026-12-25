"""FastAPI application: public API, visitor analytics, admin API and static files.

Run locally:  uvicorn backend.main:create_app --factory --reload
"""
import datetime as dt
import hmac
import ipaddress
import logging
import time
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .analytics import Analytics, is_bot
from .auth import SessionStore, verify_password
from .config import ADMIN_DIR, FRONTEND_DIR, Settings, load_settings
from .database import Database
from .prayer import (
    MAX_CSV_BYTES,
    MAX_OFFSET_MINUTES,
    AladhanClient,
    PrayerService,
    load_districts,
    load_official,
)
from .ratelimit import DistinctWindow, SlidingWindow

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("prayer.app")

SESSION_COOKIE = "admin_session"
ADMIN_ASSETS = {"login.html", "login.js", "dashboard.css", "dashboard.js", "charts.js"}
VISITOR_ID_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
CSP = (
    "default-src 'self'; script-src 'self'; "
    "style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data:; connect-src 'self' https://api.aladhan.com; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)


# -- request bodies -------------------------------------------------------------


class CollectIn(BaseModel):
    visitor_id: str = Field(pattern=VISITOR_ID_PATTERN)
    kind: Literal["pageview", "heartbeat"] = "pageview"


class LoginIn(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=256)


Offset = Field(ge=-MAX_OFFSET_MINUTES, le=MAX_OFFSET_MINUTES)


class OffsetsIn(BaseModel):
    sehri: int = Offset
    fajr: int = Offset
    sunrise: int = Offset
    dhuhr: int = Offset
    asr: int = Offset
    maghrib: int = Offset
    isha: int = Offset


class AnchorIn(BaseModel):
    date: dt.date
    month: int = Field(ge=1, le=12)
    year: int = Field(ge=1440, le=1600)


class RamadanIn(BaseModel):
    start: dt.date
    end: dt.date
    verified: bool = False


class SettingsIn(BaseModel):
    offsets: OffsetsIn
    hijri_offset: int = Field(ge=-3, le=3)
    hijri_anchors: list[AnchorIn] = Field(max_length=60)
    ramadan: RamadanIn


class ImportIn(BaseModel):
    csv: str = Field(max_length=MAX_CSV_BYTES)
    district: str = "dhaka"
    source: str = Field(default="অ্যাডমিন যাচাইকৃত", max_length=120)


# -- helpers ----------------------------------------------------------------------


def client_ip(request: Request, settings: Settings) -> str:
    """The visitor's address. Used only for in-memory rate limits and never stored."""
    if settings.client_ip_header:
        value = request.headers.get(settings.client_ip_header, "").strip()
        try:
            return str(ipaddress.ip_address(value))
        except ValueError:
            pass  # header missing or not an address: fall through
    forwarded = request.headers.get("x-forwarded-for", "")
    hops = settings.trusted_proxy_hops
    if hops > 0 and forwarded:
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return request.client.host if request.client else "unknown"


def same_origin(request: Request, site_url: str) -> bool:
    source = request.headers.get("origin") or request.headers.get("referer")
    if not source:
        return False
    host = urlsplit(source).netloc.lower()
    allowed = {request.headers.get("host", "").lower(), urlsplit(site_url).netloc.lower()}
    return bool(host) and host in allowed


# -- application ------------------------------------------------------------------


def create_app(settings: Settings | None = None, fetcher=None) -> FastAPI:
    settings = settings or load_settings()
    db = Database(settings.database_url, settings.sqlite_path)
    districts = load_districts(FRONTEND_DIR / "assets" / "districts.json")
    official, official_source = load_official(FRONTEND_DIR / "assets" / "official-times.json")
    prayer = PrayerService(
        db, districts, official, official_source,
        fetcher or AladhanClient(settings.aladhan_base, settings.aladhan_timeout),
    )
    analytics = Analytics(db, settings.week_start)
    sessions = SessionStore(db, settings.secret_key, settings.session_hours)

    login_per_ip = SlidingWindow(limit=5, window=900)
    login_global = SlidingWindow(limit=100, window=900)
    hits_per_ip = SlidingWindow(limit=600, window=60)
    hits_per_visitor = SlidingWindow(limit=30, window=60)
    visitors_per_ip = DistinctWindow(limit=300, window=3600)

    app = FastAPI(title="Prayer Times Bangladesh", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        headers = response.headers
        headers["Content-Security-Policy"] = CSP
        headers["X-Content-Type-Options"] = "nosniff"
        headers["X-Frame-Options"] = "DENY"
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()"
        if settings.production:
            headers["Strict-Transport-Security"] = "max-age=31536000"
        path = request.url.path
        if path.startswith(("/js/", "/css/")):
            headers["Cache-Control"] = "public, max-age=3600"
        elif path.startswith("/assets/"):
            headers["Cache-Control"] = "public, max-age=86400"
        elif path.startswith("/admin"):
            headers["Cache-Control"] = "no-store"
        return response

    # -- public API -------------------------------------------------------------

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/api/time")
    def server_time(response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"epoch_ms": int(time.time() * 1000)}

    @app.get("/api/settings")
    def public_settings(response: Response):
        response.headers["Cache-Control"] = "public, max-age=300"
        return prayer.get_settings()

    @app.get("/api/calendar")
    def calendar(
        response: Response,
        year: int = Query(ge=2020, le=2100),
        month: int = Query(ge=1, le=12),
        district: str = Query(default="dhaka"),
    ):
        if district not in districts:
            raise HTTPException(404, "Unknown district")
        data = prayer.month(district, year, month)
        # Fallback data must not stick in caches once the API recovers.
        fresh = data["source"] == "aladhan" and not data["stale"]
        response.headers["Cache-Control"] = "public, max-age=600" if fresh else "no-cache"
        return data

    @app.post("/api/analytics/collect", status_code=204)
    def collect(payload: CollectIn, request: Request):
        ignored = Response(status_code=204)
        if is_bot(request.headers.get("user-agent")) or not same_origin(request, settings.site_url):
            return ignored
        if request.headers.get("sec-gpc") == "1" or request.headers.get("dnt") == "1":
            return ignored
        ip = client_ip(request, settings)
        if not hits_per_ip.allow(ip) or not hits_per_visitor.allow(payload.visitor_id):
            return ignored
        if not visitors_per_ip.allow(ip, payload.visitor_id):
            return ignored
        try:
            analytics.record(payload.visitor_id, payload.kind)
        except Exception:
            log.exception("Visit could not be recorded")
        return ignored

    # -- admin authentication ---------------------------------------------------

    def current_admin(request: Request) -> str | None:
        token = request.cookies.get(SESSION_COOKIE, "")
        return sessions.lookup(token, settings.admin_password_hash)

    def require_admin(request: Request) -> str:
        user = current_admin(request)
        if not user:
            raise HTTPException(401, "লগইন প্রয়োজন")
        return user

    def require_same_origin(request: Request) -> None:
        if not same_origin(request, settings.site_url):
            raise HTTPException(403, "Cross-origin request blocked")

    @app.post("/api/admin/login", dependencies=[Depends(require_same_origin)])
    def login(payload: LoginIn, request: Request, response: Response):
        if not settings.admin_password_hash:
            raise HTTPException(503, "অ্যাডমিন অ্যাকাউন্ট সেট করা হয়নি (ADMIN_PASSWORD_HASH)।")
        ip = client_ip(request, settings)
        wait = max(login_per_ip.retry_after(ip), login_global.retry_after("all"))
        if wait:
            raise HTTPException(
                429, f"অনেকবার ভুল চেষ্টা হয়েছে। {wait // 60 + 1} মিনিট পরে চেষ্টা করুন।",
                headers={"Retry-After": str(wait)},
            )
        user_ok = hmac.compare_digest(payload.username.encode(), settings.admin_username.encode())
        password_ok = verify_password(payload.password, settings.admin_password_hash)
        if not (user_ok and password_ok):
            login_per_ip.hit(ip)
            login_global.hit("all")
            raise HTTPException(401, "ইউজারনেম বা পাসওয়ার্ড ভুল।")
        token = sessions.create(settings.admin_username, settings.admin_password_hash)
        response.set_cookie(
            SESSION_COOKIE, token, max_age=sessions.ttl, path="/",
            httponly=True, secure=settings.production, samesite="strict",
        )
        return {"ok": True}

    @app.post("/api/admin/logout", dependencies=[Depends(require_same_origin)])
    def logout(request: Request, response: Response):
        sessions.revoke(request.cookies.get(SESSION_COOKIE, ""))
        response.delete_cookie(SESSION_COOKIE, path="/")
        return {"ok": True}

    # -- admin API (every route below needs a valid session) --------------------

    admin = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])

    def district_or_404(district_id: str) -> str:
        if district_id not in districts:
            raise HTTPException(404, "Unknown district")
        return district_id

    @admin.get("/summary")
    def summary():
        return analytics.summary()

    @admin.get("/series")
    def series(granularity: Literal["daily", "weekly", "monthly", "yearly"] = Query(default="daily")):
        return {"granularity": granularity, "series": analytics.series(granularity)}

    @admin.get("/range")
    def date_range(start: dt.date = Query(), end: dt.date = Query()):
        try:
            return analytics.date_range(start, end)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @admin.get("/settings")
    def read_settings():
        return prayer.get_settings()

    @admin.put("/settings", dependencies=[Depends(require_same_origin)])
    def write_settings(payload: SettingsIn):
        if payload.ramadan.end < payload.ramadan.start or (payload.ramadan.end - payload.ramadan.start).days > 30:
            raise HTTPException(422, "রমজানের শুরু ও শেষ তারিখ ঠিক নেই।")
        data = payload.model_dump(mode="json")
        data["hijri_anchors"].sort(key=lambda a: a["date"])
        prayer.save_settings(data)
        return data

    @admin.get("/verify")
    def verify(
        year: int = Query(ge=2020, le=2100),
        month: int = Query(ge=1, le=12),
        district: str = Query(default="dhaka"),
    ):
        return prayer.verify_month(district_or_404(district), year, month)

    @admin.get("/overrides")
    def overrides():
        return {"overrides": prayer.list_overrides()}

    @admin.post("/overrides/preview", dependencies=[Depends(require_same_origin)])
    def preview_overrides(payload: ImportIn):
        return prayer.preview_import(payload.csv, district_or_404(payload.district))

    @admin.post("/overrides", dependencies=[Depends(require_same_origin)])
    def save_overrides(payload: ImportIn):
        return prayer.save_import(payload.csv, district_or_404(payload.district), payload.source)

    @admin.delete("/overrides", dependencies=[Depends(require_same_origin)])
    def delete_overrides(district: str = Query(), start: dt.date = Query(), end: dt.date = Query()):
        return {"deleted": prayer.delete_overrides(district_or_404(district), start, end)}

    app.include_router(admin)

    # -- pages and static files --------------------------------------------------

    @app.get("/admin")
    @app.get("/admin/")
    def admin_home():
        return RedirectResponse("/admin/dashboard.html", status_code=303)

    @app.get("/admin/{filename}")
    def admin_file(filename: str, request: Request):
        if filename == "dashboard.html":
            if not current_admin(request):
                return RedirectResponse("/admin/login.html", status_code=303)
        elif filename not in ADMIN_ASSETS:
            raise HTTPException(404, "Not found")
        return FileResponse(ADMIN_DIR / filename)

    def index_page() -> str:
        html = (FRONTEND_DIR / "index.html").read_text(encoding="utf-8")
        if settings.site_url:
            tags = (
                f'<link rel="canonical" href="{settings.site_url}/">\n'
                f'<meta property="og:url" content="{settings.site_url}/">\n</head>'
            )
            html = html.replace("</head>", tags, 1)
        return html

    cached_index = index_page() if settings.production else ""  # re-read while developing

    @app.get("/")
    def index():
        return HTMLResponse(cached_index or index_page(), headers={"Cache-Control": "no-cache"})

    @app.get("/robots.txt")
    def robots():
        lines = ["User-agent: *", "Disallow: /admin", "Disallow: /api/"]
        if settings.site_url:
            lines.append(f"Sitemap: {settings.site_url}/sitemap.xml")
        return PlainTextResponse("\n".join(lines) + "\n")

    @app.get("/sitemap.xml")
    def sitemap():
        if not settings.site_url:
            raise HTTPException(404, "Set SITE_URL to publish a sitemap")
        xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            f"<url><loc>{settings.site_url}/</loc><changefreq>daily</changefreq></url></urlset>"
        )
        return Response(content=xml, media_type="application/xml")

    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
    return app
