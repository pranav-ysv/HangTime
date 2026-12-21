"""
Puts the pieces together for a time window: blocks, breaks, which breaks had a
cliffhanger, how quickly the user refocused after each one, their habits, and the
weekly recap. Everything here is per user.
"""
import datetime as dt
import re
import statistics
import time as _time
from collections import Counter

from . import config, habits as habitlib, store
from .resume import label_of, refocus, resumption_lag
from .sessions import find_blocks, find_breaks


def _as_sample(name):
    """'where' keys are a website if in a browser, else an app name. Domains are lower-case with dots."""
    is_site = bool(re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", name or ""))
    return {"site": name if is_site else None, "app": None if is_site else name}


def attach_cliffhangers(breaks, cliffhangers):
    """A break is 'cued' if a cliffhanger was written shortly before it started (or during it)."""
    for b in breaks:
        b["cliffhanger"] = None
        for c in cliffhangers:
            if b["start"] - config.CLIFFHANGER_ATTACH_S <= c["ts"] <= b["end"]:
                b["cliffhanger"] = c
    return breaks


def apply_answers(breaks, answers):
    """Drop breaks the user said were not breaks ('I was here', e.g. reading or watching)."""
    kept = []
    for b in breaks:
        ans = None
        for a in answers or []:
            if a["start_ts"] <= b["end"] and a["end_ts"] >= b["start"]:   # overlapping
                ans = a["answer"]
        if ans == "here":
            continue
        b["confirmed"] = ans == "away"
        kept.append(b)
    return kept


def analyze(samples, cliffhangers, labels=None, answers=None):
    breaks = apply_answers(attach_cliffhangers(find_breaks(samples), cliffhangers), answers)
    for b in breaks:
        c = b["cliffhanger"]
        # The task left: what the cliffhanger named if there is one, else what was on screen.
        before = (dict(app=c["app"], title=c.get("title"), site=c.get("site")) if c and c.get("app")
                  else dict(app=b["app"], title=b["title"], site=b.get("site")))
        b.update(refocus(b, samples, before, labels))
        b["left_label"] = label_of(before, labels)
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


def analyze_window(con, t0, t1, uid=None):
    pad = config.RESUME_WINDOW_S
    samples = store.samples_between(con, t0, t1 + pad, uid)
    return analyze(samples,
                   store.cliffhangers_between(con, t0 - config.CLIFFHANGER_ATTACH_S, t1, uid),
                   store.labels(con, uid) if uid is not None else None,
                   store.break_answers_between(con, t0, t1 + pad, uid))


def day_bounds(d):
    t0 = dt.datetime.combine(d, dt.time()).timestamp()
    return t0, t0 + 86400


def _days(days, now):
    today = dt.date.fromtimestamp(now or _time.time())
    return [today - dt.timedelta(days=i) for i in range(days - 1, -1, -1)]


# ---- Overview: one call returns everything the Overview page draws -------------

def overview(con, days=1, now=None, uid=None):
    breaks, blocks, per_day = [], [], []
    for d in _days(days, now):
        t0, t1 = day_bounds(d)
        a = analyze_window(con, t0, t1, uid)
        bs = [b for b in a["breaks"] if t0 <= b["start"] < t1]
        breaks += bs
        blocks += [b for b in a["blocks"] if t0 <= b["start"] < t1]
        per_day.append({
            "date": d.isoformat(),
            "breaks": len(bs),
            "with_cliffhanger": _median([b["settle_s"] for b in bs if b["cliffhanger"]]),
            "without_cliffhanger": _median([b["settle_s"] for b in bs if not b["cliffhanger"]]),
        })

    where = Counter()
    for b in blocks:
        where.update(b.get("where") or b["apps"])
    lab = store.labels(con, uid) if uid is not None else {}
    by_label = Counter()
    for name, secs in where.items():
        by_label[label_of(_as_sample(name), lab) or "unlabelled"] += secs

    judged = [b for b in breaks if b["on_task"] is not None]
    return {
        "days": days,
        "breaks": breaks,
        "per_day": per_day,
        "summary": summarize(breaks),
        "outcomes": {
            "back_on_task": sum(1 for b in breaks if b["on_task"] is True),
            "something_else": sum(1 for b in breaks if b["on_task"] is False),
            "never_settled": sum(1 for b in breaks if b["settle_s"] is None),
        },
        "outcome_settle": {
            "back_on_task": _median([b["settle_s"] for b in breaks if b["on_task"] is True]),
            "something_else": _median([b["settle_s"] for b in breaks if b["on_task"] is False]),
        },
        "where": where.most_common(),
        "by_label": dict(by_label),
        "totals": {
            "active_s": sum(where.values()),
            "breaks": len(breaks),
            "away_s": sum(b["seconds"] for b in breaks),
            "cliffhangers": sum(1 for b in breaks if b["cliffhanger"]),
            "longest_block_s": max((b["seconds"] for b in blocks), default=0),
            "median_settle_s": _median([b["settle_s"] for b in breaks]),
            "median_switches": _median([b["switches"] for b in breaks]),
            "median_distraction_s": _median([b["distraction_s"] for b in breaks]),
            "back_on_task_pct": (100 * sum(1 for b in judged if b["on_task"]) / len(judged)) if judged else None,
        },
    }


# ---- Habits -------------------------------------------------------------------

def habits_overview(con, uid, days=28, now=None):
    out = []
    hs = store.habits(con, uid)
    if not hs:
        return out
    daylist = _days(days, now)
    day_samples = {}
    for d in daylist:
        t0, t1 = day_bounds(d)
        day_samples[d] = store.samples_between(con, t0, t1, uid)
    checks = store.checkins(con, uid)
    for h in hs:
        created = dt.date.fromtimestamp(h["created_ts"])
        rows = []
        for d in daylist:
            r = habitlib.day_result(h, day_samples[d])
            r["date"] = d.isoformat()
            r["tracked"] = d >= created
            rows.append(r)
        tracked = [r for r in rows if r["tracked"]]
        mine = [c for c in checks if c.get("habit_id") == h["id"]]
        out.append({
            **h,
            "days": rows,
            "stats": habitlib.summarize(h, tracked),
            "checkins": [{"ts": c["ts"], "score": habitlib.srbai_score(c)} for c in mine],
        })
    return out


def label_suggestions(con, uid, days=14, now=None):
    """Most-used apps and sites over the last two weeks, with the user's current label."""
    now = now or _time.time()
    samples = store.samples_between(con, now - days * 86400, now, uid)
    use = Counter()
    for a, b in zip(samples, samples[1:] + [None]):
        if (a.get("idle_s") or 0) >= config.AWAY_AFTER_IDLE_S:
            continue
        step = min((b["ts"] - a["ts"]) if b else config.SAMPLE_EVERY_S, config.GAP_MEANS_AWAY_S)
        if a.get("site"):
            use[("site", a["site"])] += step
        elif a.get("app"):
            use[("app", a["app"])] += step
    lab = store.labels(con, uid)
    usual_distractions = {"youtube.com", "instagram.com", "tiktok.com", "reddit.com", "x.com", "twitter.com",
                          "netflix.com", "twitch.tv", "facebook.com", "discord.com"}
    return [{"kind": k, "value": v, "seconds": s, "label": lab.get((k, v)),
             "suggest": "distraction" if k == "site" and v in usual_distractions else None}
            for (k, v), s in use.most_common(40) if s >= 60]


# ---- Places: home vs dorm --------------------------------------------------------

def places_compare(con, uid, days=30, now=None):
    names = store.place_labels(con)
    hs = store.habits(con, uid)
    groups = {}
    for d in _days(days, now):
        t0, t1 = day_bounds(d)
        samples = store.samples_between(con, t0, t1, uid)
        if not samples:
            continue
        a = analyze_window(con, t0, t1, uid)
        main_net = Counter(s["net_id"] for s in samples).most_common(1)[0][0]
        place = names.get(main_net) or "Unnamed (" + (main_net or "?")[:4] + ")"
        g = groups.setdefault(place, {"place": place, "days": 0, "breaks": [], "active_s": 0.0,
                                      "habit_done": 0, "habit_total": 0})
        g["days"] += 1
        g["breaks"] += [b for b in a["breaks"] if t0 <= b["start"] < t1]
        g["active_s"] += sum(sum(b["apps"].values()) for b in a["blocks"] if t0 <= b["start"] < t1)
        for h in hs:
            if d >= dt.date.fromtimestamp(h["created_ts"]):
                g["habit_total"] += 1
                g["habit_done"] += habitlib.day_result(h, samples)["done"]
    out = []
    for g in groups.values():
        bs = g.pop("breaks")
        out.append({**g,
                    "active_per_day_s": g["active_s"] / g["days"],
                    "breaks_n": len(bs),
                    "median_settle_s": _median([b["settle_s"] for b in bs]),
                    "median_switches": _median([b["switches"] for b in bs]),
                    "habit_rate": (g["habit_done"] / g["habit_total"]) if g["habit_total"] else None})
    return sorted(out, key=lambda g: -g["days"])


# ---- Weekly recap ------------------------------------------------------------------

def weekly_recap(con, uid, now=None):
    now = now or _time.time()
    this = overview(con, 7, now, uid)
    last = overview(con, 7, now - 7 * 86400, uid)
    hs = habits_overview(con, uid, 7, now)
    best = None
    for h in hs:
        c = h["stats"]["consistency"]
        if c is not None and (best is None or c > best["stats"]["consistency"]):
            best = h
    lab = store.labels(con, uid)
    week_ago = now - 7 * 86400
    due = [{"id": h["id"], "name": h["name"]} for h in hs
           if not any(c["ts"] > week_ago for c in h["checkins"])]
    distract = [(name, s) for name, s in this["where"] if label_of(_as_sample(name), lab) == "distraction"]
    return {
        "this_week": {"totals": this["totals"], "summary": this["summary"], "per_day": this["per_day"]},
        "last_week": {"totals": last["totals"], "summary": last["summary"]},
        "best_habit": {"name": best["name"], "stats": best["stats"]} if best else None,
        "habits": [{"name": h["name"], "stats": h["stats"]} for h in hs],
        "top_distractions": distract[:3],
        "checkins_due": due,
    }
