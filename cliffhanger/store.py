"""
The local database (SQLite, one file in data/). Nothing here touches the network.

Tables
  samples      one row every few seconds: what was on screen, idle time, place
  cliffhangers notes he leaves before a break, and when he came back
  places       his names for each network ("dorm", "home")
  checkins     weekly 4-question automaticity check-in (used in phase 2)
"""
import sqlite3
import time

from . import config

SCHEMA = """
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
    ts           REAL NOT NULL,     -- when he wrote it
    note         TEXT NOT NULL,     -- the next step, in his words
    app          TEXT,              -- what he was in when he wrote it
    title        TEXT,
    returned_ts  REAL,              -- when he came back (filled in later)
    shown        INTEGER DEFAULT 0  -- 1 once it was shown to him on return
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
    if path != ":memory:":
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")   # logger writes while dashboard reads
    con.executescript(SCHEMA)
    _migrate(con)
    return con


def _migrate(con):
    """Add columns introduced after the first version, keeping existing data."""
    cols = {r[1] for r in con.execute("PRAGMA table_info(samples)")}
    if "site" not in cols:
        con.execute("ALTER TABLE samples ADD COLUMN site TEXT")   # bare domain, e.g. docs.google.com
        con.commit()
    cols = {r[1] for r in con.execute("PRAGMA table_info(cliffhangers)")}
    if "site" not in cols:
        con.execute("ALTER TABLE cliffhangers ADD COLUMN site TEXT")
        con.commit()


def add_sample(con, ts, app, bundle, title, idle_s, net_id, on_ac, site=None):
    con.execute(
        "INSERT INTO samples (ts, app, bundle, title, idle_s, net_id, on_ac, site) VALUES (?,?,?,?,?,?,?,?)",
        (ts, app, bundle, title, idle_s, net_id, None if on_ac is None else int(on_ac), site),
    )
    con.commit()


def samples_between(con, t0, t1):
    rows = con.execute(
        "SELECT ts, app, title, site, idle_s, net_id FROM samples WHERE ts >= ? AND ts < ? ORDER BY ts",
        (t0, t1),
    ).fetchall()
    return [dict(r) for r in rows]


def add_cliffhanger(con, note, app, title, ts=None, site=None):
    cur = con.execute(
        "INSERT INTO cliffhangers (ts, note, app, title, site) VALUES (?,?,?,?,?)",
        (ts or time.time(), note, app, title, site),
    )
    con.commit()
    return cur.lastrowid


def pending_cliffhanger(con):
    row = con.execute(
        "SELECT * FROM cliffhangers WHERE returned_ts IS NULL ORDER BY ts DESC LIMIT 1"
    ).fetchone()
    return dict(row) if row else None


def mark_returned(con, cid, ts):
    con.execute("UPDATE cliffhangers SET returned_ts = ?, shown = 1 WHERE id = ?", (ts, cid))
    con.commit()


def cliffhangers_between(con, t0, t1):
    rows = con.execute(
        "SELECT * FROM cliffhangers WHERE ts >= ? AND ts < ? ORDER BY ts", (t0, t1)
    ).fetchall()
    return [dict(r) for r in rows]


def places(con):
    rows = con.execute(
        """SELECT s.net_id, p.label, COUNT(*) AS n, MIN(s.ts) AS first_seen, MAX(s.ts) AS last_seen
           FROM samples s LEFT JOIN places p ON p.net_id = s.net_id
           GROUP BY s.net_id ORDER BY n DESC"""
    ).fetchall()
    return [dict(r) for r in rows]


def label_place(con, net_id, label):
    con.execute(
        "INSERT INTO places (net_id, label) VALUES (?, ?) ON CONFLICT(net_id) DO UPDATE SET label = excluded.label",
        (net_id, label),
    )
    con.commit()
