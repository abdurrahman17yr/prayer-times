"""Admin password hashing (scrypt) and server-side sessions."""
import base64
import hashlib
import hmac
import secrets
import time

from .database import Database

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 5  # OWASP recommended scrypt profile (16 MiB)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    # ':' separators survive .env files and shell exports (unlike '$').
    return f"scrypt:{SCRYPT_N}:{SCRYPT_R}:{SCRYPT_P}:{_b64(salt)}:{_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split(":")
        if scheme != "scrypt":
            return False
        expected = _unb64(digest)
        actual = hashlib.scrypt(
            password.encode(), salt=_unb64(salt), n=int(n), r=int(r), p=int(p), dklen=len(expected)
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


class SessionStore:
    """Random session tokens; only their SHA-256 is stored.

    Sessions are tied to the password hash, so changing the password logs everyone out.
    """

    def __init__(self, db: Database, secret_key: str, hours: int = 8, clock=time.time):
        self.db = db
        self.ttl = hours * 3600
        self._secret = secret_key.encode()
        self._clock = clock

    def _digest(self, value: str) -> str:
        return hmac.new(self._secret, value.encode(), hashlib.sha256).hexdigest()

    def create(self, username: str, password_hash: str) -> str:
        token = secrets.token_urlsafe(32)
        now = int(self._clock())

        def work(run):
            run("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
            run(
                "INSERT INTO admin_sessions (token_hash, username, pw_fingerprint, expires_at) VALUES (?, ?, ?, ?)",
                (self._digest(token), username, self._digest(password_hash), now + self.ttl),
            )

        self.db.transaction(work)
        return token

    def lookup(self, token: str, password_hash: str) -> str | None:
        if not token or not password_hash:
            return None
        rows = self.db.execute(
            "SELECT username, pw_fingerprint FROM admin_sessions WHERE token_hash = ? AND expires_at > ?",
            (self._digest(token), int(self._clock())),
        )
        if not rows or not hmac.compare_digest(rows[0][1], self._digest(password_hash)):
            return None
        return rows[0][0]

    def revoke(self, token: str) -> None:
        if token:
            self.db.execute("DELETE FROM admin_sessions WHERE token_hash = ?", (self._digest(token),))
