"""Tests for the pure logic, using made-up samples. Run: python -m unittest -v"""
import unittest

from cliffhanger import analysis, config
from cliffhanger.logger import Presence
from cliffhanger.resume import resumption_lag, same_task
from cliffhanger.sessions import find_blocks, find_breaks

STEP = config.SAMPLE_EVERY_S


def run(t0, seconds, app, title, idle_start=0.0, net="dorm"):
    """Samples every STEP seconds; idle grows from idle_start if idle_start >= 0 and app is None."""
    out = []
    for i in range(int(seconds // STEP)):
        ts = t0 + i * STEP
        out.append(dict(ts=ts, app=app, title=title, idle_s=idle_start + (i * STEP if idle_start else 0), net_id=net))
    return out


def away(t0, seconds, app, title):
    """He walks off: idle climbs from 0."""
    return [dict(ts=t0 + i * STEP, app=app, title=title, idle_s=float(i * STEP), net_id="dorm")
            for i in range(int(seconds // STEP))]


class Sessions(unittest.TestCase):
    def day(self):
        s = run(0, 600, "Code", "physaroad.py - Visual Studio Code")       # 10 min work
        s += away(600, 600, "Code", "physaroad.py - Visual Studio Code")   # 10 min idle
        s += run(1200, 60, "Firefox", "YouTube - Mozilla Firefox")         # distracted 1 min
        s += run(1260, 300, "Code", "physaroad.py - Visual Studio Code")   # back to task
        return s

    def test_idle_break_found(self):
        b = find_breaks(self.day())
        self.assertEqual(len(b), 1)
        self.assertAlmostEqual(b[0]["start"], 600, delta=STEP)
        self.assertAlmostEqual(b[0]["end"], 1200, delta=STEP)
        self.assertEqual(b[0]["app"], "Code")

    def test_short_pause_ignored(self):
        s = run(0, 300, "Code", "a") + away(300, 60, "Code", "a") + run(360, 300, "Code", "a")
        self.assertEqual(find_breaks(s), [])

    def test_sleep_gap_is_break(self):
        s = run(0, 300, "Code", "a") + run(1300, 300, "Code", "a")   # nothing logged for ~17 min
        b = find_breaks(s)
        self.assertEqual(len(b), 1)
        self.assertGreater(b[0]["seconds"], 900)

    def test_blocks_split_by_break(self):
        s = self.day()
        blocks = find_blocks(s, find_breaks(s))
        self.assertEqual(len(blocks), 2)
        self.assertEqual(blocks[0]["top_app"], "Code")

    def test_resumption_lag(self):
        s = self.day()
        b = find_breaks(s)[0]
        lag = resumption_lag(b, s)
        self.assertAlmostEqual(lag, 60, delta=STEP)

    def test_did_not_resume(self):
        s = run(0, 300, "Code", "a b c") + away(300, 300, "Code", "a b c") + run(600, 1200, "Firefox", "x")
        b = find_breaks(s)[0]
        self.assertIsNone(resumption_lag(b, s))


class Titles(unittest.TestCase):
    def test_browser_suffix_and_counter(self):
        self.assertTrue(same_task("Firefox", "(3) Calculus HW 7 - Mozilla Firefox",
                                  "Firefox", "Calculus HW 7 \u2014 Mozilla Firefox"))

    def test_different_doc(self):
        self.assertFalse(same_task("Code", "physaroad.py", "Code", "essay draft notes"))


class Cliffhangers(unittest.TestCase):
    def test_cued_vs_uncued(self):
        s = run(0, 600, "Code", "physaroad.py")
        s += away(600, 600, "Code", "physaroad.py")
        s += run(1200, 300, "Code", "physaroad.py")
        s += away(1500, 600, "Code", "physaroad.py")
        s += run(2100, 120, "Firefox", "YouTube")
        s += run(2220, 300, "Code", "physaroad.py")
        cliff = [dict(id=1, ts=590, note="finish dijkstra loop", app="Code", title="physaroad.py")]
        out = analysis.analyze(s, cliff)
        self.assertEqual(len(out["breaks"]), 2)
        self.assertIsNotNone(out["breaks"][0]["cliffhanger"])
        self.assertIsNone(out["breaks"][1]["cliffhanger"])
        self.assertAlmostEqual(out["summary"]["with_cliffhanger"]["median_settle_s"], 0, delta=STEP)
        self.assertAlmostEqual(out["summary"]["without_cliffhanger"]["median_settle_s"], 120, delta=STEP)
        self.assertEqual(out["summary"]["without_cliffhanger"]["median_switches"], 1)


class LivePresence(unittest.TestCase):
    def test_left_then_returned(self):
        p, events = Presence(), []
        for i in range(60):                       # 5 min of idle climbing
            events.append(p.update(i * STEP, i * STEP))
        events.append(p.update(300, 0))           # touches the trackpad
        self.assertIn("left", events)
        self.assertEqual(events[-1], "returned")

    def test_wake_from_sleep_is_return(self):
        p = Presence()
        p.update(0, 0)
        self.assertEqual(p.update(1000, 0), "returned")


def web(t0, seconds, site, title="page"):
    """Active in Safari on one website."""
    return [dict(ts=t0 + i * STEP, app="Safari", title=title, site=site, idle_s=1.0, net_id="dorm")
            for i in range(int(seconds // STEP))]


def web_away(t0, seconds, site):
    return [dict(ts=t0 + i * STEP, app="Safari", title="page", site=site, idle_s=float(i * STEP), net_id="dorm")
            for i in range(int(seconds // STEP))]


class Refocus(unittest.TestCase):
    """Yesterday's real problem: everything in Safari, so 'same app' said he was back instantly."""

    def test_hunting_around_before_settling(self):
        s = web(0, 600, "canvas.ncssm.edu")
        s += web_away(600, 600, "canvas.ncssm.edu")
        s += web(1200, 30, "youtube.com") + web(1230, 30, "gmail.com") + web(1260, 30, "youtube.com")
        s += web(1290, 400, "canvas.ncssm.edu")
        out = analysis.analyze(s, [])
        b = out["breaks"][0]
        self.assertAlmostEqual(b["lag_s"], 0, delta=STEP)          # old measure: misleadingly instant
        self.assertAlmostEqual(b["settle_s"], 90, delta=2 * STEP)  # new: 90 s of hunting first
        self.assertEqual(b["switches"], 3)
        self.assertTrue(b["on_task"])

    def test_settles_on_a_different_task(self):
        s = web(0, 600, "canvas.ncssm.edu") + web_away(600, 600, "canvas.ncssm.edu")
        s += web(1200, 400, "youtube.com")
        b = analysis.analyze(s, [])["breaks"][0]
        self.assertFalse(b["on_task"])

    def test_never_settles(self):
        s = web(0, 600, "a.com") + web_away(600, 600, "a.com")
        for i in range(30):
            s += web(1200 + i * 60, 60, "a.com" if i % 2 else "b.com")
        b = analysis.analyze(s, [])["breaks"][0]
        self.assertIsNone(b["settle_s"])
        self.assertGreater(b["switches"], 3)

    def test_cliffhanger_site_is_the_target(self):
        s = web(0, 600, "youtube.com") + web_away(600, 600, "youtube.com") + web(1200, 400, "docs.google.com")
        cliff = [dict(id=1, ts=590, note="finish intro paragraph", app="Safari", title="page", site="docs.google.com")]
        b = analysis.analyze(s, cliff)["breaks"][0]
        self.assertTrue(b["on_task"])


class Privacy(unittest.TestCase):
    def test_site_dropped_with_private_window(self):
        from cliffhanger.privacy import clean_site
        self.assertIsNone(clean_site("Safari", "Private Browsing - Safari", "example.com"))
        self.assertEqual(clean_site("Safari", "Calculus HW", "canvas.ncssm.edu"), "canvas.ncssm.edu")

    def test_old_database_gets_site_column(self):
        import sqlite3, tempfile, os
        from cliffhanger import store
        path = os.path.join(tempfile.mkdtemp(), "old.db")
        old = sqlite3.connect(path)
        old.execute("CREATE TABLE samples (id INTEGER PRIMARY KEY, ts REAL NOT NULL, app TEXT, bundle TEXT, title TEXT, idle_s REAL, net_id TEXT, on_ac INTEGER)")
        old.execute("CREATE TABLE cliffhangers (id INTEGER PRIMARY KEY, ts REAL NOT NULL, note TEXT NOT NULL, app TEXT, title TEXT, returned_ts REAL, shown INTEGER DEFAULT 0)")
        old.execute("INSERT INTO samples (ts, app) VALUES (1, 'Safari')")
        old.commit(); old.close()
        con = store.connect(path)
        store.add_sample(con, 2, "Safari", "com.apple.Safari", "t", 0, "n", True, site="x.com")
        store.add_cliffhanger(con, "next", "Safari", "t", ts=3, site="x.com")
        self.assertEqual(len(store.samples_between(con, 0, 10)), 2)


if __name__ == "__main__":
    unittest.main()
