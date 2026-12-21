"""
Turns the raw 5-second samples into the two things everything else is built on:

  breaks  stretches when he was away from the Mac (idle, or the Mac asleep)
  blocks  stretches of work between breaks, with how long each app was used

Pure functions only (no macOS calls, no database), so they can be tested with made-up data.
"""
from collections import Counter

from . import config


def _last_input(s):
    """When the last key press / mouse move happened, as seen from this sample."""
    return s["ts"] - (s["idle_s"] or 0)


def _present(s):
    return (s["idle_s"] or 0) < config.AWAY_AFTER_IDLE_S


def find_breaks(samples):
    """Return breaks as dicts: start, end, seconds, plus what was on screen just before (app, title)."""
    raw = []
    away_since = None
    prev = None
    last_present = None
    for s in samples:
        # A hole in the log: the Mac was asleep or the logger was off.
        if prev is not None and s["ts"] - prev["ts"] > config.GAP_MEANS_AWAY_S:
            start = away_since if away_since is not None else _last_input(prev)
            raw.append((start, _last_input(s) if _present(s) else None, last_present))
            away_since = None if _present(s) else start
            if _present(s):
                last_present = s
            prev = s
            continue

        if _present(s):
            if away_since is not None:
                raw.append((away_since, _last_input(s), last_present))
                away_since = None
            last_present = s
        elif away_since is None:
            away_since = _last_input(s)
        prev = s

    # Still away at the end of the data: an open break (end unknown).
    if away_since is not None:
        raw.append((away_since, None, last_present))

    # Fill in unknown ends from the next break's context, drop short ones, merge overlaps.
    breaks = []
    for start, end, ctx in raw:
        if end is None:
            continue
        if breaks and start <= breaks[-1]["end"]:
            breaks[-1]["end"] = max(breaks[-1]["end"], end)
            breaks[-1]["seconds"] = breaks[-1]["end"] - breaks[-1]["start"]
            continue
        breaks.append({
            "start": start,
            "end": end,
            "seconds": end - start,
            "app": ctx["app"] if ctx else None,
            "title": ctx["title"] if ctx else None,
            "site": ctx.get("site") if ctx else None,
        })
    return [b for b in breaks if b["seconds"] >= config.MIN_BREAK_S]


def find_blocks(samples, breaks):
    """Work blocks = the time between breaks. Each gets per-app seconds and its main place."""
    if not samples:
        return []
    edges = [samples[0]["ts"]]
    for b in breaks:
        edges += [b["start"], b["end"]]
    edges.append(samples[-1]["ts"])
    spans = [(edges[i], edges[i + 1]) for i in range(0, len(edges) - 1, 2)]

    blocks = []
    for t0, t1 in spans:
        inside = [s for s in samples if t0 <= s["ts"] <= t1 and _present(s)]
        if not inside:
            continue
        apps, places, sites, where = Counter(), Counter(), Counter(), Counter()
        for a, b in zip(inside, inside[1:] + [None]):
            step = min((b["ts"] - a["ts"]) if b else config.SAMPLE_EVERY_S, config.GAP_MEANS_AWAY_S)
            apps[a["app"] or "?"] += step
            places[a["net_id"]] += step
            if a.get("site"):
                sites[a["site"]] += step
            where[a.get("site") or a["app"] or "?"] += step   # website if in a browser, else the app
        blocks.append({
            "start": t0,
            "end": t1,
            "seconds": t1 - t0,
            "apps": dict(apps.most_common()),
            "sites": dict(sites.most_common()),
            "where": dict(where.most_common()),
            "top_app": apps.most_common(1)[0][0],
            "net_id": places.most_common(1)[0][0],
        })
    return blocks
