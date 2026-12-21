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


def same_place(a, b):
    """Are two samples on the same task? In a browser the website decides; elsewhere the window title."""
    if a.get("site") or b.get("site"):
        return a.get("app") == b.get("app") and a.get("site") == b.get("site")
    return same_task(a.get("app"), a.get("title"), b.get("app"), b.get("title"))


def label_of(sample, labels):
    """'work', 'distraction', 'neutral' or None (not labelled). Websites win over the browser app."""
    if not labels:
        return None
    if sample.get("site"):
        site = sample["site"]
        for (kind, value), lab in labels.items():
            if kind == "site" and (site == value or site.endswith("." + value)):
                return lab
    return labels.get(("app", sample.get("app")))


def refocus(brk, samples, before=None, labels=None):
    """
    The measure of getting back in after a break.

    Returns a dict:
      settle_s        seconds from return until he stays on one task for SETTLE_S without switching.
                      Settling on something he labelled a distraction does not count.
                      (None = never settled within RESUME_WINDOW_S)
      switches        task switches in the first SWITCH_WINDOW_S after returning
      on_task         True if the task he settled on is the one he left (or named in his cliffhanger)
      distraction_s   seconds spent on labelled distractions before settling
    """
    ret = brk["end"]
    after = [s for s in samples if ret <= s["ts"] <= ret + config.RESUME_WINDOW_S]
    out = {"settle_s": None, "switches": 0, "on_task": None, "distraction_s": 0.0, "first_after": None}

    prev = None
    run_start, run_ref = None, None
    for s in after:
        if (s.get("idle_s") or 0) >= config.AWAY_AFTER_IDLE_S:
            run_start, run_ref, prev = None, None, None      # stepped away again
            continue
        if prev is not None and s["ts"] - prev["ts"] > config.GAP_MEANS_AWAY_S:
            run_start, run_ref = None, None
        if prev is not None and not same_place(prev, s) and s["ts"] - ret <= config.SWITCH_WINDOW_S:
            out["switches"] += 1
        if out["first_after"] is None:
            out["first_after"] = s.get("site") or s.get("app")      # the first thing he opened on return
        distracting = label_of(s, labels) == "distraction"
        if out["settle_s"] is None and distracting and prev is not None:
            out["distraction_s"] += min(s["ts"] - prev["ts"], config.GAP_MEANS_AWAY_S)
        if distracting:
            run_start, run_ref = None, None                  # a distraction never counts as settling
        elif run_ref is None or not same_place(run_ref, s):
            run_start, run_ref = s["ts"], s
        elif out["settle_s"] is None and s["ts"] - run_start >= config.SETTLE_S:
            out["settle_s"] = max(0.0, run_start - ret)
            if before:
                out["on_task"] = same_place(before, run_ref)
        prev = s
    return out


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
