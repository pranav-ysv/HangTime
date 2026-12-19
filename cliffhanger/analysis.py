"""
Puts the pieces together for a time window: blocks, breaks, which breaks had a
cliffhanger, and the resumption lag after each one.
"""
import statistics

from . import config, store
from .resume import resumption_lag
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
        if c and c.get("app"):
            b["lag_s"] = resumption_lag(b, samples, c["app"], c["title"])
        else:
            b["lag_s"] = resumption_lag(b, samples)
        b["resumed"] = b["lag_s"] is not None
    blocks = find_blocks(samples, breaks)
    return {"blocks": blocks, "breaks": breaks, "summary": summarize(breaks)}


def summarize(breaks):
    def stats(group):
        lags = [b["lag_s"] for b in group if b["lag_s"] is not None]
        return {
            "breaks": len(group),
            "resumed": len(lags),
            "median_lag_s": statistics.median(lags) if lags else None,
        }
    cued = [b for b in breaks if b["cliffhanger"]]
    uncued = [b for b in breaks if not b["cliffhanger"]]
    return {"with_cliffhanger": stats(cued), "without_cliffhanger": stats(uncued)}


def analyze_window(con, t0, t1):
    pad = config.RESUME_WINDOW_S
    samples = store.samples_between(con, t0, t1 + pad)
    return analyze(samples, store.cliffhangers_between(con, t0 - config.CLIFFHANGER_ATTACH_S, t1))
