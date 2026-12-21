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
TITLE_BLOCKLIST_APPS = {
    "1Password", "Bitwarden", "Keychain Access", "Passwords", "System Settings",
}
# Windows whose title contains any of these are stored with the title removed.
TITLE_BLOCKLIST_WORDS = ["Private Browsing", "Incognito", "InPrivate"]
# Websites never to record, even as a bare domain. Add any here.
SITE_BLOCKLIST = set()

# ---- Dashboard ----------------------------------------------------------------
DASHBOARD_HOST = "127.0.0.1"   # only reachable from this Mac
DASHBOARD_PORT = 8765
