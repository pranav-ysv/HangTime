"""
Accounts on this Mac.

Passwords are never stored: only a salted PBKDF2-SHA256 hash (Python standard library).
Signing in gives the browser a random session token in an HttpOnly cookie.
The first account created takes over any data recorded before accounts existed.
"""
import hashlib
import hmac
import re
import secrets
import time

from . import store

ITERATIONS = 240_000
SESSION_DAYS = 30
MIN_PASSWORD = 8


class AuthError(ValueError):
    pass


def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()
    return f"pbkdf2_sha256${ITERATIONS}${salt}${digest}"


def check_password(password, stored):
    try:
        _, iters, salt, digest = stored.split("$")
        test = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iters)).hex()
        return hmac.compare_digest(test, digest)
    except (ValueError, AttributeError):
        return False


def sign_up(con, name, email, password, is_13_or_older):
    name, email = (name or "").strip(), (email or "").strip().lower()
    if not is_13_or_older:
        raise AuthError("Cliffhanger is for people 13 and older.")
    if not name:
        raise AuthError("Enter your name.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise AuthError("Enter a valid email address.")
    if len(password or "") < MIN_PASSWORD:
        raise AuthError(f"Use a password of at least {MIN_PASSWORD} characters.")
    if con.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
        raise AuthError("An account with that email already exists. Sign in instead.")
    first = con.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
    cur = con.execute("INSERT INTO users (name, email, pw_hash, created_ts) VALUES (?,?,?,?)",
                      (name, email, hash_password(password), time.time()))
    uid = cur.lastrowid
    if first:
        # Everything recorded before accounts existed belongs to the first account.
        for table in ("samples", "cliffhangers", "break_answers", "checkins"):
            con.execute(f"UPDATE {table} SET user_id = ? WHERE user_id IS NULL", (uid,))
    con.commit()
    store.set_setting(con, "active_user", uid)
    return uid


def sign_in(con, email, password):
    row = con.execute("SELECT id, pw_hash FROM users WHERE email = ?", ((email or "").strip().lower(),)).fetchone()
    if not row or not check_password(password or "", row["pw_hash"]):
        raise AuthError("That email and password don't match.")
    store.set_setting(con, "active_user", row["id"])
    return row["id"]


def new_session(con, uid):
    token = secrets.token_urlsafe(32)
    now = time.time()
    con.execute("INSERT INTO auth_sessions (token, user_id, created_ts, expires_ts) VALUES (?,?,?,?)",
                (token, uid, now, now + SESSION_DAYS * 86400))
    con.commit()
    return token


def user_for_token(con, token):
    if not token:
        return None
    row = con.execute(
        "SELECT u.id, u.name, u.email FROM auth_sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token = ? AND s.expires_ts > ?", (token, time.time())).fetchone()
    return dict(row) if row else None


def end_session(con, token):
    con.execute("DELETE FROM auth_sessions WHERE token = ?", (token,))
    con.commit()


def has_users(con):
    return con.execute("SELECT COUNT(*) FROM users").fetchone()[0] > 0
