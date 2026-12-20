"""
Puts the pieces together for a time window: blocks, breaks, which breaks had a
cliffhanger, and how quickly he refocused after each one.
"""
import statistics

from . import config, store
from .resume import refocus, resumption_lag
from .sessions import find_blocks, find_breaks


def attach_cliffhangers(breaks, cliffhangers):
    """A break is 'cued' if he wrote a cliffhanger shortly before it started (or during it)."""
    for b in breaks:
        b["cliffhanger"] = None
        for c in cliffhangers:
            if b["start"] - config.CLIFFHANGER_ATTACH_S <= c["ts"] <= b["end"]:
                b["cliffhanger"] = c
    return breaks


def analyze(samples, cliffhangers):
    breaks = attach_cliffhangers(find_breaks(samples), cliffhangers)
    for b in breaks:
        c = b["cliffhanger"]
        # The task he left: what he named in the cliffhanger if he wrote one, else what was on screen.
        before = (dict(app=c["app"], title=c.get("title"), site=c.get("site")) if c and c.get("app")
                  else dict(app=b["app"], title=b["title"], site=b.get("site")))
        b.update(refocus(b, samples, before))
        # Kept for reference: time until the same app/window is in front again.
        b["lag_s"] = resumption_lag(b, samples, before["app"], before["title"])
    blocks = find_blocks(samples, breaks)
    return {"blocks": blocks, "breaks": breaks, "summary": summarize(breaks)}


def _median(xs):
    xs = [x for x in xs if x is not None]
    return statistics.median(xs) if xs else None


def summarize(breaks):
    def stats(group):
        settled = [b for b in group if b["settle_s"] is not None]
        judged = [b for b in settled if b["on_task"] is not None]
        return {
            "breaks": len(group),
            "settled": len(settled),
            "median_settle_s": _median([b["settle_s"] for b in group]),
            "median_switches": _median([b["switches"] for b in group]),
            "back_on_same_task": sum(1 for b in judged if b["on_task"]),
            "judged": len(judged),
        }
    cued = [b for b in breaks if b["cliffhanger"]]
    uncued = [b for b in breaks if not b["cliffhanger"]]
    return {"with_cliffhanger": stats(cued), "without_cliffhanger": stats(uncued)}


def analyze_window(con, t0, t1):
    pad = config.RESUME_WINDOW_S
    samples = store.samples_between(con, t0, t1 + pad)
    return analyze(samples, store.cliffhangers_between(con, t0 - config.CLIFFHANGER_ATTACH_S, t1))
