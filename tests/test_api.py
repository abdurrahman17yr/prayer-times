"""End-to-end tests of the web server: public API, analytics filtering and admin security.

A real server is started on a free local port and called with the standard library,
so no extra test packages are needed. The prayer-time API is replaced by a stub.
"""
import json
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import pytest
import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend.auth import hash_password  # noqa: E402
from backend.config import Settings  # noqa: E402
from backend.main import create_app  # noqa: E402

PASSWORD = "correct horse battery staple"
BROWSER = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)


def upstream_down(district, year, month):
    raise OSError("no network in tests")


class Client:
    def __init__(self, base):
        self.base = base
        self.cookie = ""

    def request(self, path, method="GET", body=None, headers=None, origin=True):
        send = {"User-Agent": BROWSER, **(headers or {})}
        if origin:
            send.setdefault("Origin", self.base)
        if self.cookie:
            send["Cookie"] = self.cookie
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            send["Content-Type"] = "application/json"
        request = urllib.request.Request(self.base + path, data=data, headers=send, method=method)
        try:
            response = OPENER.open(request, timeout=10)
        except urllib.error.HTTPError as error:
            response = error
        raw = response.read()
        headers = {key.lower(): value for key, value in response.headers.items()}
        if headers.get("content-type", "").startswith("application/json"):
            raw = json.loads(raw)
        return response.status if hasattr(response, "status") else response.code, headers, raw

    def login(self, password=PASSWORD):
        status, headers, body = self.request("/api/admin/login", "POST", {"username": "admin", "password": password})
        if status == 200:
            self.cookie = headers["set-cookie"].split(";")[0]
        return status, headers, body


def serve(tmp_path, **overrides):
    """Start the real app on a free port, yield a client for it, then shut it down."""
    settings = Settings(
        secret_key="test-secret-key-0123456789-abcdefghijklmnop",
        admin_password_hash=hash_password(PASSWORD),
        sqlite_path=str(tmp_path / "api.db"),
        **overrides,
    )
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    app = create_app(settings, fetcher=upstream_down)
    instance = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=instance.run, daemon=True)
    thread.start()
    deadline = time.time() + 10
    while not instance.started:
        assert time.time() < deadline, "server did not start"
        time.sleep(0.02)
    yield Client(f"http://127.0.0.1:{port}")
    instance.should_exit = True
    thread.join(timeout=10)


@pytest.fixture
def server(tmp_path):
    yield from serve(tmp_path)


@pytest.fixture
def proxied_server(tmp_path):
    yield from serve(tmp_path, client_ip_header="cf-connecting-ip", trusted_proxy_hops=1)


def test_public_pages_and_security_headers(server):
    status, headers, body = server.request("/")
    assert status == 200 and b"<html" in body
    assert "script-src 'self'" in headers["content-security-policy"]
    assert headers["x-frame-options"] == "DENY" and headers["x-content-type-options"] == "nosniff"
    assert server.request("/api/health")[2] == {"ok": True}
    assert abs(server.request("/api/time")[2]["epoch_ms"] / 1000 - time.time()) < 5
    assert server.request("/js/app.js")[0] == 200
    assert b"Disallow: /admin" in server.request("/robots.txt")[2]
    assert server.request("/sitemap.xml")[0] == 404  # needs SITE_URL


def test_calendar_falls_back_to_calculation_when_the_api_is_down(server):
    status, headers, body = server.request("/api/calendar?district=sylhet&year=2027&month=2")
    assert status == 200
    assert body["source"] == "calculated" and len(body["days"]) == 28
    assert headers["cache-control"] == "no-cache"
    assert server.request("/api/calendar?district=atlantis&year=2027&month=2")[0] == 404
    assert server.request("/api/calendar?district=dhaka&year=2027&month=13")[0] == 422


def test_project_files_are_not_downloadable(server):
    for path in ("/backend/main.py", "/.env", "/admin/main.py", "/admin/%2e%2e%2fbackend%2fmain.py", "/%2e%2e/backend/main.py"):
        status, _, body = server.request(path)
        assert status == 404, path
        assert b"create_app" not in (body if isinstance(body, bytes) else b""), path


def test_visits_are_counted_once_and_bots_are_ignored(server):
    visitor = str(uuid.uuid4())
    payload = {"visitor_id": visitor, "kind": "pageview"}
    collect = "/api/analytics/collect"
    assert server.request(collect, "POST", payload)[0] == 204
    assert server.request(collect, "POST", payload)[0] == 204
    ignored = str(uuid.uuid4())
    for extra in ({"User-Agent": "Googlebot/2.1 (+http://www.google.com/bot.html) crawler"}, {"DNT": "1"},
                  {"Sec-GPC": "1"}, {"Origin": "https://elsewhere.example"}):
        assert server.request(collect, "POST", {"visitor_id": ignored}, headers=extra)[0] == 204
    assert server.request(collect, "POST", {"visitor_id": ignored}, origin=False)[0] == 204
    assert server.request(collect, "POST", {"visitor_id": "not-a-uuid"})[0] == 422

    assert server.login()[0] == 200
    summary = server.request("/api/admin/summary")[2]
    assert summary["periods"]["total"]["visitors"] == 1
    assert summary["periods"]["total"]["page_views"] == 2
    assert summary["online"] == 1


def test_admin_requires_a_valid_session(server):
    for path in ("/api/admin/summary", "/api/admin/series", "/api/admin/settings", "/api/admin/overrides"):
        assert server.request(path)[0] == 401, path
    status, headers, _ = server.request("/admin/dashboard.html")
    assert status == 303 and headers["location"] == "/admin/login.html"

    assert server.login("wrong password entirely")[0] == 401
    status, headers, _ = server.login()
    cookie = headers["set-cookie"].lower()
    assert status == 200 and "httponly" in cookie and "samesite=strict" in cookie
    assert server.request("/admin/dashboard.html")[0] == 200
    assert server.request("/api/admin/series?granularity=weekly")[0] == 200
    assert server.request("/api/admin/range?start=2027-02-01&end=2027-01-01")[0] == 422

    assert server.request("/api/admin/logout", "POST")[0] == 200
    assert server.request("/api/admin/summary")[0] == 401  # the old cookie is dead


def test_cross_site_requests_are_refused(server):
    foreign = {"Origin": "https://elsewhere.example"}
    credentials = {"username": "admin", "password": PASSWORD}
    assert server.request("/api/admin/login", "POST", credentials, headers=foreign)[0] == 403
    server.login()
    query = "district=dhaka&start=2027-02-09&end=2027-02-09"
    assert server.request(f"/api/admin/overrides?{query}", "DELETE", headers=foreign)[0] == 403


def test_repeated_wrong_passwords_are_locked_out(server):
    for _ in range(5):
        assert server.login("guess")[0] == 401
    status, headers, _ = server.login()  # even the right password must wait now
    assert status == 429 and int(headers["retry-after"]) > 0


def test_behind_a_proxy_each_visitor_has_its_own_lockout(proxied_server):
    def attempt(address, password):
        headers = {"CF-Connecting-IP": address, "X-Forwarded-For": f"{address}, 172.64.0.1, 10.0.0.1"}
        body = {"username": "admin", "password": password}
        return proxied_server.request("/api/admin/login", "POST", body, headers=headers)[0]

    for _ in range(5):
        assert attempt("203.0.113.9", "guess") == 401
    assert attempt("203.0.113.9", PASSWORD) == 429  # the guesser is locked out
    assert attempt("198.51.100.7", PASSWORD) == 200  # someone else is not


def test_settings_and_imported_timetables_reach_the_public_calendar(server):
    server.login()
    settings = server.request("/api/admin/settings")[2]
    bad = {**settings, "offsets": {**settings["offsets"], "fajr": 99}}
    assert server.request("/api/admin/settings", "PUT", bad)[0] == 422
    settings["offsets"]["isha"] = 4
    assert server.request("/api/admin/settings", "PUT", settings)[0] == 200
    assert server.request("/api/settings")[2]["offsets"]["isha"] == 4

    upload = {"csv": "date,fajr\n2027-01-05,5:25", "district": "dhaka", "source": "test"}
    preview = server.request("/api/admin/overrides/preview", "POST", upload)[2]
    assert preview["total"] == 1 and not preview["errors"]
    assert server.request("/api/admin/overrides", "POST", upload)[2]["saved"] == 1
    day = server.request("/api/calendar?district=dhaka&year=2027&month=1")[2]["days"][4]
    assert day["times"]["fajr"] == "05:25" and "fajr" in day["verified"]
    removed = server.request("/api/admin/overrides?district=dhaka&start=2027-01-05&end=2027-01-05", "DELETE")[2]
    assert removed == {"deleted": 1}
