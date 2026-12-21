"""
Habits the user defines, recognised automatically from what the Mac records.

A habit is a rule plus a daily goal, for example:
  "Calculus practice"   site  canvas.ncssm.edu   20 min   between 18:00 and 22:00
  "Anki review"         app   Anki               10 min   any time

For each day the app works out whether the habit happened (enough minutes matched the rule
inside the window) and when it first happened. Two early signs of automaticity come out of that:

  consistency       share of days the habit happened
  timing spread     how much the start time varies (a habit tied to a steady cue starts at a
                    steady time; Lally et al. 2010 found automaticity grows with consistent repetition
                    in the same context)

The fuller automaticity model (predicting the habit from context, Buyalskaya et al. 2023) needs
several weeks of data, so it comes later. The weekly check-in (SRBAI) is the user's own rating.
"""
import datetime as dt
import statistics

from . import config


def matches(habit, sample):
    v = habit["match_value"].strip().lower()
    if habit["match_kind"] == "site":
        site = (sample.get("site") or "").lower()
        return bool(site) and (site == v or site.endswith("." + v))
    if habit["match_kind"] == "app":
        return (sample.get("app") or "").lower() == v
    return v in (sample.get("title") or "").lower()


def in_window(habit, ts):
    sh, eh = habit.get("start_hour"), habit.get("end_hour")
    if sh is None or eh is None:
        return True
    h = dt.datetime.fromtimestamp(ts).hour
    return sh <= h < eh if sh <= eh else (h >= sh or h < eh)   # windows may cross midnight


def day_result(habit, samples):
    """samples: one day's samples, sorted. Returns minutes matched, done, first match time."""
    secs, first = 0.0, None
    for a, b in zip(samples, samples[1:] + [None]):
        if (a.get("idle_s") or 0) >= config.AWAY_AFTER_IDLE_S:
            continue
        if not (matches(habit, a) and in_window(habit, a["ts"])):
            continue
        step = min((b["ts"] - a["ts"]) if b else config.SAMPLE_EVERY_S, config.GAP_MEANS_AWAY_S)
        secs += step
        if first is None:
            first = a["ts"]
    minutes = secs / 60
    if habit.get("direction") == "less":        # a limit: the day counts if he stayed at or under it
        done = minutes <= habit["min_minutes"]
    else:
        done = minutes >= habit["min_minutes"]
    return {"minutes": round(minutes, 1), "done": done, "first_ts": first}


def minutes_of_day(ts):
    t = dt.datetime.fromtimestamp(ts)
    return t.hour * 60 + t.minute


def summarize(habit, days):
    """days: list of {date, minutes, done, first_ts} oldest first, only days since the habit was created."""
    done = [d for d in days if d["done"]]
    starts = [minutes_of_day(d["first_ts"]) for d in done if d["first_ts"]]
    spread = statistics.pstdev(starts) if len(starts) >= 3 else None
    run = 0
    for d in reversed(days):
        if d["done"]:
            run += 1
        elif d is not days[-1]:      # today not done yet doesn't break the run
            break
    return {
        "days_tracked": len(days),
        "days_done": len(done),
        "consistency": (len(done) / len(days)) if days else None,
        "timing_spread_min": round(spread) if spread is not None else None,
        "usual_start_min": round(statistics.median(starts)) if starts else None,
        "current_run": run,
    }


def srbai_score(checkin):
    """Self-Report Behavioural Automaticity Index: mean of four 1-7 items (Gardner et al. 2012)."""
    return round((checkin["q1"] + checkin["q2"] + checkin["q3"] + checkin["q4"]) / 4, 2)
