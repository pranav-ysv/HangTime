"""
Every tunable number in the app lives here, so it can be changed in one place
and so each choice can be explained.

The values are first guesses. Several come from research (noted next to them);
the rest should be adjusted once there is real data from Pranav's own Mac.
"""
from pathlib import Path

# ---- Where data is kept --------------------------------------------------
# Inside the project folder, so it is easy to find. It is git-ignored and never leaves the Mac.
PROJECT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_DIR / "data"
DB_PATH = DATA_DIR / "cliffhanger.db"

# ---- Sampling --------------------------------------------------------------
SAMPLE_EVERY_S = 5            # how often the logger looks at the screen

# ---- What counts as "away" -----------------------------------------------
# No keyboard/mouse input for this long means he has stepped away.
AWAY_AFTER_IDLE_S = 120
# A hole in the log longer than this (lid closed, Mac asleep) also counts as away.
GAP_MEANS_AWAY_S = 30
# Breaks shorter than this are treated as pauses inside one work block.
MIN_BREAK_S = 120

# ---- Resumption lag -------------------------------------------------------
# Resumption lag = seconds from coming back to the Mac until he is back in the
# task he left (Altmann & Trafton's measure). If he does not get back to it
# within this window, the break is recorded as "did not resume".
RESUME_WINDOW_S = 15 * 60
# How similar two window titles must be (0-1, word overlap) to count as the same task.
TITLE_MATCH_THRESHOLD = 0.5

# ---- Refocus (the better measure of getting back in) ----------------------
# He has "settled" once he stays on one task (same site, or same document) this long
# without switching away. 3 minutes is a first guess, worth tuning on real data.
SETTLE_S = 180
# Switching is counted over this window after he returns. More switches = more
# hunting around before getting back to work.
SWITCH_WINDOW_S = 5 * 60

# ---- "Were you away, or still here?" ----------------------------------------
# After a break with no cliffhanger, if the Mac stayed awake on the same page the whole
# time, ask whether he was really away (reading or watching looks like a break).
# Breaks longer than this are assumed to be real.
ASK_HERE_MAX_BREAK_S = 30 * 60
# Remind him to leave a cliffhanger at most this often.
NUDGE_EVERY_S = 3 * 60 * 60

# ---- Weekly recap ---------------------------------------------------------------
RECAP_WEEKDAY = 6     # Sunday (Monday = 0)
RECAP_HOUR = 19       # from 7 pm

# ---- Cliffhangers ---------------------------------------------------------
# A cliffhanger written this long before a break starts still belongs to that break.
CLIFFHANGER_ATTACH_S = 10 * 60

# ---- Privacy ----------------------------------------------------------------
# For these apps only the app name is stored, never the window title.
BASE_TITLE_BLOCKLIST_APPS = {
    "1Password", "Bitwarden", "Keychain Access", "Passwords", "System Settings",
}
TITLE_BLOCKLIST_APPS = set(BASE_TITLE_BLOCKLIST_APPS)
# Windows whose title contains any of these are stored with the title removed.
TITLE_BLOCKLIST_WORDS = ["Private Browsing", "Incognito", "InPrivate"]
# Websites never to record, even as a bare domain. Add any here.
SITE_BLOCKLIST = set()

# ---- Dashboard ----------------------------------------------------------------
DASHBOARD_HOST = "127.0.0.1"   # only reachable from this Mac
DASHBOARD_PORT = 8765

# ---- More settings the user can change in Settings --------------------------------
SHOW_ON_RETURN = True          # show the cliffhanger (notification + menu bar) when he comes back
PAUSED_UNTIL = 0.0             # recording paused until this unix time (0 = not paused)

# Settings the dashboard may change. Each is (type, allowed range or choices).
# Saved in the settings table as "cfg:<NAME>" and applied by apply_settings().
EDITABLE = {
    "AWAY_AFTER_IDLE_S": (int, (60, 600)),
    "SETTLE_S": (int, (60, 600)),
    "NUDGE_EVERY_S": (int, (0, 24 * 3600)),        # 0 = never remind
    "RECAP_WEEKDAY": (int, (-1, 6)),               # -1 = no weekly recap notification
    "SHOW_ON_RETURN": (bool, None),
    "PAUSED_UNTIL": (float, (0, 4e9)),
    "SITE_BLOCKLIST": (list, None),
    "TITLE_BLOCKLIST_APPS": (list, None),
}
DEFAULTS = {k: (sorted(v) if isinstance(v, set) else v)
            for k, v in globals().items() if k in EDITABLE}


def _coerce(name, value):
    kind, rng = EDITABLE[name]
    if kind is bool:
        return value in (True, "true", "True", "1", 1)
    if kind is list:
        items = value if isinstance(value, list) else []
        return sorted({str(x).strip().lower() if name == "SITE_BLOCKLIST" else str(x).strip()
                       for x in items if str(x).strip()})[:200]
    v = kind(value)
    lo, hi = rng
    if not lo <= v <= hi:
        raise ValueError(f"{name} must be between {lo} and {hi}")
    return v


def current_settings():
    return {k: (sorted(globals()[k]) if isinstance(globals()[k], set) else globals()[k]) for k in EDITABLE}


def apply_settings(con):
    """Load the saved settings into this module, so every part of the app sees them."""
    import json
    rows = dict(con.execute("SELECT key, value FROM settings WHERE key LIKE 'cfg:%'").fetchall())
    g = globals()
    for name in EDITABLE:
        raw = rows.get("cfg:" + name)
        try:
            val = _coerce(name, json.loads(raw)) if raw is not None else DEFAULTS[name]
        except (ValueError, TypeError):
            val = DEFAULTS[name]
        if name == "SITE_BLOCKLIST":
            val = set(val)
        elif name == "TITLE_BLOCKLIST_APPS":
            val = set(BASE_TITLE_BLOCKLIST_APPS) | set(val)
        g[name] = val


def save_settings(con, changes):
    """Validate and save {NAME: value}; unknown names are refused."""
    import json
    for name, value in changes.items():
        if name not in EDITABLE:
            raise ValueError(f"unknown setting {name}")
        v = _coerce(name, value)
        if name == "TITLE_BLOCKLIST_APPS":
            v = [x for x in v if x not in BASE_TITLE_BLOCKLIST_APPS]
        con.execute("INSERT INTO settings (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value", ("cfg:" + name, json.dumps(v)))
    con.commit()
    apply_settings(con)
