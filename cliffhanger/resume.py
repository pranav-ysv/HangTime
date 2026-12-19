"""
Resumption lag: after a break, how long until he is back in the task he left?

This is the standard measure from interruption research (Altmann & Trafton). Here it is
measured passively: the task "before" is the app + window he was in (or the one he
named in his cliffhanger), and the lag ends at the first sample showing that same task again.
"""
import re

from . import config

_BROWSER_SUFFIX = re.compile(
    r"\s+[-\u2013\u2014]\s+(Mozilla Firefox|Google Chrome|Safari|Brave|Arc|Microsoft Edge|Visual Studio Code)$"
)
_COUNTER = re.compile(r"^\(\d+\)\s*")   # "(3) Inbox" -> "Inbox"


def title_words(title):
    if not title:
        return set()
    t = _BROWSER_SUFFIX.sub("", title)
    t = _COUNTER.sub("", t).lower()
    return {w for w in re.findall(r"[a-z0-9]+", t) if len(w) > 1}


def same_task(app_a, title_a, app_b, title_b):
    if not app_a or app_a != app_b:
        return False
    wa, wb = title_words(title_a), title_words(title_b)
    if not wa or not wb:
        return True                      # no titles to compare: same app is the best we have
    overlap = len(wa & wb) / len(wa | wb)
    return overlap >= config.TITLE_MATCH_THRESHOLD


def resumption_lag(brk, samples_after, target_app=None, target_title=None):
    """Seconds from return until back in the task, or None if he did not get back to it in time."""
    app = target_app or brk.get("app")
    title = target_title if target_app else brk.get("title")
    if not app:
        return None
    for s in samples_after:
        if s["ts"] < brk["end"]:
            continue
        if s["ts"] - brk["end"] > config.RESUME_WINDOW_S:
            break
        if same_task(app, title, s["app"], s["title"]):
            return max(0.0, s["ts"] - brk["end"])
    return None
