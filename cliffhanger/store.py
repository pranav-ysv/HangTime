"""
The local database (SQLite, one file in data/). Nothing here touches the network.

Tables
  users          accounts on this Mac (password stored only as a salted hash)
  auth_sessions  sign-in tokens for the dashboard
  settings       small key/value store (e.g. which account the tracker records for)
  samples        one row every few seconds: what was on screen, idle time, place
  cliffhangers   notes left before a break, and when he came back
  break_answers  "were you away, or still here?" answers that correct false breaks
  habits         habits the user defines, with the rule that recognises them
  labels         the user's work / distraction label for an app or website
  places         names for each network ("dorm", "home"), shared on this Mac
  checkins       weekly 4-question automaticity check-in (SRBAI), per habit

Every per-person row carries user_id, so the data can later sync to a server
account-by-account without being restructured.
"""
import sqlite3
import time

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pw_hash     TEXT NOT NULL,
    created_ts  REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    created_ts  REAL NOT NULL,
    expires_ts  REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key    TEXT PRIMARY KEY,
    value  TEXT
);

CREATE TABLE IF NOT EXISTS samples (
    id      INTEGER PRIMARY KEY,
    ts      REAL NOT NULL,          -- unix time
    app     TEXT,
    bundle  TEXT,
    title   TEXT,
    idle_s  REAL,
    net_id  TEXT,
    on_ac   INTEGER
);
CREATE INDEX IF NOT EXISTS samples_ts ON samples(ts);

CREATE TABLE IF NOT EXISTS cliffhangers (
    id           INTEGER PRIMARY KEY,
    ts           REAL NOT NULL,     -- when it was written
    note         TEXT NOT NULL,     -- the next step, in the user's words
    app          TEXT,              -- what was on screen when it was written
    title        TEXT,
    returned_ts  REAL,              -- when they came back (filled in later)
    shown        INTEGER DEFAULT 0  -- 1 once it was shown on return
);

CREATE TABLE IF NOT EXISTS break_answers (
    id        INTEGER PRIMARY KEY,
    user_id   INTEGER,
    start_ts  REAL NOT NULL,        -- the break as detected
    end_ts    REAL NOT NULL,
    answer    TEXT NOT NULL,        -- 'away' or 'here'
    app       TEXT,
    site      TEXT,
    ts        REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS habits (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    name        TEXT NOT NULL,
    match_kind  TEXT NOT NULL,      -- 'site', 'app' or 'title'
    match_value TEXT NOT NULL,      -- e.g. 'canvas.ncssm.edu', 'Anki', 'calculus'
    min_minutes REAL NOT NULL DEFAULT 10,
    start_hour  INTEGER,            -- optional time window, local hours 0-24
    end_hour    INTEGER,
    created_ts  REAL NOT NULL,
    archived    INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS labels (
    user_id  INTEGER NOT NULL,
    kind     TEXT NOT NULL,         -- 'site' or 'app'
    value    TEXT NOT NULL,
    label    TEXT NOT NULL,         -- 'work', 'distraction' or 'neutral'
    PRIMARY KEY (user_id, kind, value)
);

CREATE TABLE IF NOT EXISTS places (
    net_id  TEXT PRIMARY KEY,
    label   TEXT
);

CREATE TABLE IF NOT EXISTS checkins (
    id     INTEGER PRIMARY KEY,
    ts     REAL NOT NULL,
    habit  TEXT NOT NULL,
    q1 INTEGER, q2 INTEGER, q3 INTEGER, q4 INTEGER   -- 1-7 agreement
);
"""


def connect(path=None):
    path = path or config.DB_PATH
    if str(path) != ":memory:":
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), check_same_thread=False, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")   # logger writes while dashboard reads
    con.executescript(SCHEMA)
    _migrate(con)
    return con


def _add_column(con, table, column, decl):
    cols = {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
    if column not in cols:
        con.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
        con.commit()


def _migrate(con):
    """Add columns introduced after the first version, keeping existing data."""
    _add_column(con, "samples", "site", "TEXT")            # bare domain, e.g. docs.google.com
    _add_column(con, "samples", "user_id", "INTEGER")
    _add_column(con, "cliffhangers", "site", "TEXT")
    _add_column(con, "cliffhangers", "user_id", "INTEGER")
    _add_column(con, "checkins", "user_id", "INTEGER")
    _add_column(con, "checkins", "habit_id", "INTEGER")
    _add_column(con, "cliffhangers", "done_ts", "REAL")          # he marked the next step done
    _add_column(con, "habits", "direction", "TEXT DEFAULT 'more'")   # 'more' = at least, 'less' = at most
    _add_column(con, "labels", "source", "TEXT DEFAULT 'you'")          # 'you' = set by hand, 'auto' = guessed
    _add_column(con, "users", "avatar", "BLOB")                          # profile photo, kept on this Mac only
    _add_column(con, "users", "avatar_type", "TEXT")
    con.execute("CREATE INDEX IF NOT EXISTS samples_user_ts ON samples(user_id, ts)")
    con.commit()


def _user_filter(uid):
    return ("", ()) if uid is None else (" AND user_id = ?", (uid,))


# ---- settings -----------------------------------------------------------------

def get_setting(con, key, default=None):
    row = con.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(con, key, value):
    con.execute("INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, None if value is None else str(value)))
    con.commit()


AVATAR_MAX = 1_000_000                      # bytes; the app shrinks photos to 256 px before sending
AVATAR_TYPES = {b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg", b"RIFF": "image/webp"}


def set_avatar(con, uid, data):
    """Save a profile photo after checking it really is a PNG, JPEG or WebP image."""
    if not data or len(data) > AVATAR_MAX:
        raise ValueError("Photo is too large. Try a smaller one.")
    kind = next((t for magic, t in AVATAR_TYPES.items() if data.startswith(magic)), None)
    if kind == "image/webp" and data[8:12] != b"WEBP":
        kind = None
    if not kind:
        raise ValueError("Use a PNG, JPEG or WebP photo.")
    con.execute("UPDATE users SET avatar = ?, avatar_type = ? WHERE id = ?", (data, kind, uid))
    con.commit()


def get_avatar(con, uid):
    row = con.execute("SELECT avatar, avatar_type FROM users WHERE id = ?", (uid,)).fetchone()
    return (bytes(row[0]), row[1]) if row and row[0] else (None, None)


def clear_avatar(con, uid):
    con.execute("UPDATE users SET avatar = NULL, avatar_type = NULL WHERE id = ?", (uid,))
    con.commit()


def rename_user(con, uid, name):
    name = str(name or "").strip()
    if not name or len(name) > 60:
        raise ValueError("Name must be 1 to 60 characters.")
    con.execute("UPDATE users SET name = ? WHERE id = ?", (name, uid))
    con.commit()


def get_pref(con, uid, key, default=None):
    """A per-account preference (e.g. whether the welcome tour was seen)."""
    return get_setting(con, f"u{int(uid)}:{key}", default)


def set_pref(con, uid, key, value):
    set_setting(con, f"u{int(uid)}:{key}", value)


def active_user(con):
    """The account the tracker is recording for on this Mac (the last one to sign in)."""
    v = get_setting(con, "active_user")
    return int(v) if v else None


# ---- samples ------------------------------------------------------------------

def add_sample(con, ts, app, bundle, title, idle_s, net_id, on_ac, site=None, user_id=None):
    con.execute(
        "INSERT INTO samples (ts, app, bundle, title, idle_s, net_id, on_ac, site, user_id) VALUES (?,?,?,?,?,?,?,?,?)",
        (ts, app, bundle, title, idle_s, net_id, None if on_ac is None else int(on_ac), site, user_id),
    )
    con.commit()


def samples_between(con, t0, t1, uid=None):
    f, args = _user_filter(uid)
    rows = con.execute(
        "SELECT ts, app, title, site, idle_s, net_id FROM samples WHERE ts >= ? AND ts < ?" + f + " ORDER BY ts",
        (t0, t1, *args),
    ).fetchall()
    return [dict(r) for r in rows]


def last_sample(con, uid=None, before=None):
    f, args = _user_filter(uid)
    row = con.execute("SELECT * FROM samples WHERE ts < ?" + f + " ORDER BY ts DESC LIMIT 1",
                      (before or time.time() + 1, *args)).fetchone()
    return dict(row) if row else None


# ---- cliffhangers ---------------------------------------------------------------

def add_cliffhanger(con, note, app, title, ts=None, site=None, user_id=None):
    cur = con.execute(
        "INSERT INTO cliffhangers (ts, note, app, title, site, user_id) VALUES (?,?,?,?,?,?)",
        (ts or time.time(), note, app, title, site, user_id),
    )
    con.commit()
    return cur.lastrowid


def pending_cliffhanger(con, uid=None):
    f, args = _user_filter(uid)
    row = con.execute(
        "SELECT * FROM cliffhangers WHERE returned_ts IS NULL" + f + " ORDER BY ts DESC LIMIT 1", args
    ).fetchone()
    return dict(row) if row else None


def current_cliffhanger(con, uid, within_s=12 * 3600, now=None):
    """The latest next step he hasn't marked done, if written in the last 12 hours."""
    row = con.execute(
        "SELECT * FROM cliffhangers WHERE user_id = ? AND done_ts IS NULL AND ts >= ? ORDER BY ts DESC LIMIT 1",
        (uid, (now or time.time()) - within_s)).fetchone()
    return dict(row) if row else None


def finish_cliffhanger(con, uid, cid):
    con.execute("UPDATE cliffhangers SET done_ts = ? WHERE id = ? AND user_id = ?", (time.time(), cid, uid))
    con.commit()


def mark_returned(con, cid, ts):
    con.execute("UPDATE cliffhangers SET returned_ts = ?, shown = 1 WHERE id = ?", (ts, cid))
    con.commit()


def cliffhangers_between(con, t0, t1, uid=None):
    f, args = _user_filter(uid)
    rows = con.execute(
        "SELECT * FROM cliffhangers WHERE ts >= ? AND ts < ?" + f + " ORDER BY ts", (t0, t1, *args)
    ).fetchall()
    return [dict(r) for r in rows]


# ---- "away or still here?" answers -------------------------------------------

def add_break_answer(con, start_ts, end_ts, answer, app=None, site=None, user_id=None):
    con.execute("INSERT INTO break_answers (user_id, start_ts, end_ts, answer, app, site, ts) VALUES (?,?,?,?,?,?,?)",
                (user_id, start_ts, end_ts, answer, app, site, time.time()))
    con.commit()


def break_answers_between(con, t0, t1, uid=None):
    f, args = _user_filter(uid)
    rows = con.execute("SELECT * FROM break_answers WHERE end_ts >= ? AND start_ts < ?" + f,
                       (t0, t1, *args)).fetchall()
    return [dict(r) for r in rows]


# ---- habits ---------------------------------------------------------------------

HABIT_KINDS = ("site", "app", "title")


def _check_habit(name, match_kind, match_value, direction):
    if match_kind not in HABIT_KINDS:
        raise ValueError("match_kind must be site, app or title")
    if direction not in ("more", "less"):
        raise ValueError("direction must be more or less")
    if not str(name).strip() or not str(match_value).strip():
        raise ValueError("name and target are needed")


def add_habit(con, uid, name, match_kind, match_value, min_minutes=10, start_hour=None, end_hour=None,
              direction="more"):
    _check_habit(name, match_kind, match_value, direction)
    cur = con.execute(
        "INSERT INTO habits (user_id, name, match_kind, match_value, min_minutes, start_hour, end_hour, created_ts, "
        "direction) VALUES (?,?,?,?,?,?,?,?,?)",
        (uid, name.strip(), match_kind, match_value.strip(), float(min_minutes), start_hour, end_hour, time.time(),
         direction))
    con.commit()
    return cur.lastrowid


def update_habit(con, uid, habit_id, name, match_kind, match_value, min_minutes, start_hour=None, end_hour=None,
                 direction="more"):
    """Change a habit's goal. Past days are re-scored against the new goal."""
    _check_habit(name, match_kind, match_value, direction)
    con.execute("UPDATE habits SET name = ?, match_kind = ?, match_value = ?, min_minutes = ?, start_hour = ?, "
                "end_hour = ?, direction = ? WHERE id = ? AND user_id = ?",
                (name.strip(), match_kind, match_value.strip(), float(min_minutes), start_hour, end_hour, direction,
                 habit_id, uid))
    con.commit()


def habits(con, uid, include_archived=False):
    q = "SELECT * FROM habits WHERE user_id = ?" + ("" if include_archived else " AND archived = 0") + " ORDER BY id"
    return [dict(r) for r in con.execute(q, (uid,))]


def archive_habit(con, uid, habit_id):
    con.execute("UPDATE habits SET archived = 1 WHERE id = ? AND user_id = ?", (habit_id, uid))
    con.commit()


# ---- work / distraction labels --------------------------------------------------

def set_label(con, uid, kind, value, label, source="you"):
    if label not in ("work", "distraction", "neutral"):
        raise ValueError("label must be work, distraction or neutral")
    con.execute("INSERT INTO labels (user_id, kind, value, label, source) VALUES (?,?,?,?,?) "
                "ON CONFLICT(user_id, kind, value) DO UPDATE SET label = excluded.label, source = excluded.source",
                (uid, kind, value, label, source))
    con.commit()


def label_sources(con, uid):
    return {(r["kind"], r["value"]): r["source"] for r in con.execute(
        "SELECT kind, value, source FROM labels WHERE user_id = ?", (uid,))}


def labels(con, uid):
    """{('site', 'youtube.com'): 'distraction', ...}"""
    return {(r["kind"], r["value"]): r["label"] for r in con.execute(
        "SELECT kind, value, label FROM labels WHERE user_id = ?", (uid,))}


# ---- places (shared on this Mac) --------------------------------------------------

def places(con, uid=None):
    f, args = _user_filter(uid)
    rows = con.execute(
        """SELECT s.net_id, p.label, COUNT(*) AS n, MIN(s.ts) AS first_seen, MAX(s.ts) AS last_seen
           FROM samples s LEFT JOIN places p ON p.net_id = s.net_id
           WHERE 1=1""" + f.replace("user_id", "s.user_id") + """
           GROUP BY s.net_id ORDER BY n DESC""", args
    ).fetchall()
    return [dict(r) for r in rows]


def place_labels(con):
    return {r["net_id"]: r["label"] for r in con.execute("SELECT net_id, label FROM places")}


def label_place(con, net_id, label):
    con.execute(
        "INSERT INTO places (net_id, label) VALUES (?, ?) ON CONFLICT(net_id) DO UPDATE SET label = excluded.label",
        (net_id, label),
    )
    con.commit()


# ---- weekly check-in ------------------------------------------------------------------

def add_checkin(con, uid, habit_id, habit_name, answers):
    q = [int(a) for a in answers]
    if len(q) != 4 or any(not 1 <= a <= 7 for a in q):
        raise ValueError("four answers from 1 to 7 are needed")
    con.execute("INSERT INTO checkins (ts, habit, q1, q2, q3, q4, user_id, habit_id) VALUES (?,?,?,?,?,?,?,?)",
                (time.time(), habit_name, *q, uid, habit_id))
    con.commit()


def checkins(con, uid):
    return [dict(r) for r in con.execute("SELECT * FROM checkins WHERE user_id = ? ORDER BY ts", (uid,))]


# ---- export / delete ----------------------------------------------------------------------

def export_user(con, uid):
    """Everything stored about one account, as plain data (no password hash)."""
    user = con.execute("SELECT id, name, email, created_ts FROM users WHERE id = ?", (uid,)).fetchone()
    def rows(sql):
        return [dict(r) for r in con.execute(sql, (uid,))]
    return {
        "account": dict(user) if user else None,
        "samples": rows("SELECT ts, app, title, site, idle_s, net_id, on_ac FROM samples WHERE user_id = ? ORDER BY ts"),
        "cliffhangers": rows("SELECT ts, note, app, title, site, returned_ts FROM cliffhangers WHERE user_id = ? ORDER BY ts"),
        "break_answers": rows("SELECT start_ts, end_ts, answer, app, site, ts FROM break_answers WHERE user_id = ?"),
        "habits": rows("SELECT * FROM habits WHERE user_id = ?"),
        "labels": rows("SELECT kind, value, label FROM labels WHERE user_id = ?"),
        "checkins": rows("SELECT * FROM checkins WHERE user_id = ?"),
    }


def delete_user_data(con, uid, delete_account=False):
    for table in ("samples", "cliffhangers", "break_answers", "habits", "labels", "checkins"):
        con.execute(f"DELETE FROM {table} WHERE user_id = ?", (uid,))
    if delete_account:
        con.execute("DELETE FROM auth_sessions WHERE user_id = ?", (uid,))
        con.execute("DELETE FROM users WHERE id = ?", (uid,))
        if active_user(con) == uid:
            set_setting(con, "active_user", None)
    con.commit()
    con.execute("VACUUM")   # actually remove the deleted rows from the file
