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


# ---- Dashboard overview: one call returns everything the page draws ---------

def overview(con, days=1, now=None):
    """Summary for the last `days` calendar days (local time), ending today."""
    import datetime as dt
    import time as _time
    from collections import Counter

    now = now or _time.time()
    today = dt.date.fromtimestamp(now)
    breaks, blocks, per_day = [], [], []
    for i in range(days - 1, -1, -1):
        d = today - dt.timedelta(days=i)
        t0 = dt.datetime.combine(d, dt.time()).timestamp()
        t1 = t0 + 86400
        a = analyze_window(con, t0, t1)
        bs = [b for b in a["breaks"] if t0 <= b["start"] < t1]
        bl = [b for b in a["blocks"] if t0 <= b["start"] < t1]
        breaks += bs
        blocks += bl
        per_day.append({
            "date": d.isoformat(),
            "breaks": len(bs),
            "with_cliffhanger": _median([b["settle_s"] for b in bs if b["cliffhanger"]]),
            "without_cliffhanger": _median([b["settle_s"] for b in bs if not b["cliffhanger"]]),
        })

    where = Counter()
    for b in blocks:
        where.update(b.get("where") or b["apps"])
    active_s = sum(where.values())

    judged = [b for b in breaks if b["on_task"] is not None]
    outcomes = {
        "back_on_task": sum(1 for b in breaks if b["on_task"] is True),
        "something_else": sum(1 for b in breaks if b["on_task"] is False),
        "never_settled": sum(1 for b in breaks if b["settle_s"] is None),
    }
    def med_settle(pred):
        return _median([b["settle_s"] for b in breaks if pred(b)])

    return {
        "days": days,
        "breaks": breaks,
        "per_day": per_day,
        "summary": summarize(breaks),
        "outcomes": outcomes,
        "outcome_settle": {
            "back_on_task": med_settle(lambda b: b["on_task"] is True),
            "something_else": med_settle(lambda b: b["on_task"] is False),
        },
        "where": where.most_common(),
        "totals": {
            "active_s": active_s,
            "breaks": len(breaks),
            "away_s": sum(b["seconds"] for b in breaks),
            "cliffhangers": sum(1 for b in breaks if b["cliffhanger"]),
            "longest_block_s": max((b["seconds"] for b in blocks), default=0),
            "median_settle_s": _median([b["settle_s"] for b in breaks]),
            "median_switches": _median([b["switches"] for b in breaks]),
            "back_on_task_pct": (100 * sum(1 for b in judged if b["on_task"]) / len(judged)) if judged else None,
        },
    }
