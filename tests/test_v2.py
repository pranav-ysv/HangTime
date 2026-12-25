"""Tests for the second round: 'do less' habits, editing goals, the current cliffhanger,
insights, Mac-wide settings (pause, break rules, privacy lists) and their web routes."""
import json
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from cliffhanger import analysis, config, habits, privacy, store
from cliffhanger.logger import Logger
from tests.test_accounts import free_port, web, web_away

STEP = config.SAMPLE_EVERY_S


def fresh_db():
    return store.connect(Path(tempfile.mkdtemp()) / "t.db")


class Reset(unittest.TestCase):
    def tearDown(self):
        con = fresh_db()
        config.apply_settings(con)        # back to the defaults for every other test
        con.close()


class Habits(Reset):
    def test_less_habit_counts_days_under_the_limit(self):
        h = {"match_kind": "site", "match_value": "youtube.com", "min_minutes": 30, "direction": "less",
             "start_hour": None, "end_hour": None}
        t0 = 1_800_000_000
        self.assertTrue(habits.day_result(h, web(t0, 10 * 60, "youtube.com"))["done"])
        self.assertFalse(habits.day_result(h, web(t0, 40 * 60, "youtube.com"))["done"])

    def test_update_changes_the_goal(self):
        con = fresh_db()
        hid = store.add_habit(con, 1, "Calc", "site", "canvas.ncssm.edu", 20)
        store.update_habit(con, 1, hid, "Calc", "site", "canvas.ncssm.edu", 10, direction="less")
        h = store.habits(con, 1)[0]
        self.assertEqual((h["min_minutes"], h["direction"]), (10, "less"))
        with self.assertRaises(ValueError):
            store.update_habit(con, 1, hid, "Calc", "site", "x.com", 10, direction="sideways")
        store.update_habit(con, 2, hid, "Hijack", "site", "x.com", 1)      # someone else's habit: no change
        self.assertEqual(store.habits(con, 1)[0]["name"], "Calc")

    def test_tip_suggests_something(self):
        st = {"days_tracked": 6, "days_done": 0, "consistency": 0.0, "timing_spread_min": None,
              "usual_start_min": None, "current_run": 0}
        tip = analysis.habit_tip({"min_minutes": 20, "direction": "more"}, st)
        self.assertIn("10 min", tip)


class Cliffhangers(Reset):
    def test_current_until_done(self):
        con = fresh_db()
        cid = store.add_cliffhanger(con, "Start 3b", "Safari", None, user_id=1)
        self.assertEqual(store.current_cliffhanger(con, 1)["id"], cid)
        self.assertIsNone(store.current_cliffhanger(con, 2))
        store.finish_cliffhanger(con, 1, cid)
        self.assertIsNone(store.current_cliffhanger(con, 1))

    def test_old_notes_are_not_current(self):
        con = fresh_db()
        store.add_cliffhanger(con, "Old", "Safari", None, user_id=1, ts=time.time() - 2 * 86400)
        self.assertIsNone(store.current_cliffhanger(con, 1))


class Insights(Reset):
    def overview_with(self, samples, cliffs=(), labels=None):
        a = analysis.analyze(samples, list(cliffs), labels)
        o = {"breaks": a["breaks"], "summary": a["summary"], "by_label": {"unlabelled": 0},
             "totals": {"active_s": 3600, "breaks": len(a["breaks"]), "cliffhangers": sum(1 for b in a["breaks"] if b["cliffhanger"]),
                        "median_settle_s": analysis._median([b["settle_s"] for b in a["breaks"]]),
                        "median_switches": 1, "longest_block_s": 1800, "back_on_task_pct": None}}
        return o

    def test_first_stop_after_breaks_is_flagged(self):
        t, s = 1_800_000_000, []
        for _ in range(3):                         # work, step away, come back to YouTube, then work
            s += web(t, 600, "docs.google.com"); t += 600
            s += web_away(t, 300, "docs.google.com"); t += 300
            s += web(t, 120, "youtube.com"); t += 120
            s += web(t, 400, "docs.google.com"); t += 400
        o = self.overview_with(s, labels={("site", "youtube.com"): "distraction"})
        self.assertTrue(all(b["first_after"] == "youtube.com" for b in o["breaks"]))
        ids = [i["id"] for i in analysis.insights(o, habits=[{"id": 1}])]
        self.assertIn("first-stop", ids)
        self.assertIn("cliff-try", ids)
        first = [i for i in analysis.insights(o, habits=[]) if i["id"] == "first-stop"][0]
        self.assertEqual(first["action"]["do"], "habit-less")

    def test_something_is_always_said(self):
        o = {"breaks": [], "summary": analysis.summarize([]), "by_label": {},
             "totals": {"active_s": 0, "breaks": 0, "cliffhangers": 0, "median_settle_s": None,
                        "median_switches": None, "longest_block_s": 0, "back_on_task_pct": None}}
        self.assertTrue(analysis.insights(o, habits=[{"id": 1}]))


class Settings(Reset):
    def test_save_validates_and_applies(self):
        con = fresh_db()
        config.save_settings(con, {"SETTLE_S": 120, "SITE_BLOCKLIST": ["Bank.com"], "TITLE_BLOCKLIST_APPS": ["Notes"]})
        self.assertEqual(config.SETTLE_S, 120)
        self.assertIn("bank.com", config.SITE_BLOCKLIST)
        self.assertIsNone(privacy.clean_site("Safari", "Bank", "bank.com"))
        self.assertIn("1Password", config.TITLE_BLOCKLIST_APPS)          # the built-in list always stays
        self.assertIsNone(privacy.clean_title("Notes", "Diary"))
        with self.assertRaises(ValueError):
            config.save_settings(con, {"SETTLE_S": 5})
        with self.assertRaises(ValueError):
            config.save_settings(con, {"DB_PATH": "/etc"})

    def test_pause_stops_recording(self):
        con = fresh_db()
        config.save_settings(con, {"PAUSED_UNTIL": time.time() + 600})
        lg = Logger(con)
        self.assertIsNone(lg.tick())
        self.assertEqual(con.execute("SELECT COUNT(*) FROM samples").fetchone()[0], 0)


class WebV2(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = Path(tempfile.mkdtemp())
        config.DATA_DIR, config.DB_PATH = d, d / "web2.db"
        config.DASHBOARD_PORT = free_port()
        from cliffhanger.dashboard.server import start_in_thread
        start_in_thread()
        time.sleep(0.3)
        cls.base = f"http://127.0.0.1:{config.DASHBOARD_PORT}"

    @classmethod
    def tearDownClass(cls):
        con = fresh_db()
        config.apply_settings(con)
        con.close()

    def call(self, path, data=None, cookie=None):
        req = urllib.request.Request(self.base + path, data=None if data is None else json.dumps(data).encode())
        if cookie:
            req.add_header("Cookie", cookie)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read() or b"null"), r.headers.get("Set-Cookie")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}"), None

    def test_new_routes(self):
        _, _, setc = self.call("/api/auth/signup", {"name": "P", "email": "q@x.com", "password": "longpassword",
                                                    "is_13_or_older": True})
        c = setc.split(";")[0]
        self.assertEqual(self.call("/api/home", cookie=c)[1]["habits"], 0)
        self.assertTrue(self.call("/api/insights?days=7", cookie=c)[1])
        self.assertIsNone(self.call("/api/cliffhanger/current", cookie=c)[1])
        cid = self.call("/api/cliffhanger", {"note": "Start 3b"}, c)[1]["id"]
        self.assertEqual(self.call("/api/cliffhanger/current", cookie=c)[1]["note"], "Start 3b")
        self.call("/api/cliffhanger/done", {"id": cid}, c)
        self.assertIsNone(self.call("/api/cliffhanger/current", cookie=c)[1])
        self.assertEqual(self.call("/api/prefs", cookie=c)[1]["onboarded"], "")
        self.assertEqual(self.call("/api/prefs", {"onboarded": "1"}, c)[0], 200)
        self.assertEqual(self.call("/api/prefs", cookie=c)[1]["onboarded"], "1")
        self.assertEqual(self.call("/api/prefs", {"is_admin": "1"}, c)[0], 400)
        self.assertEqual(self.call("/api/settings", {"NUDGE_EVERY_S": 0}, c)[1]["NUDGE_EVERY_S"], 0)
        self.assertEqual(self.call("/api/settings", {"AWAY_AFTER_IDLE_S": 1}, c)[0], 400)
        hid = self.call("/api/habits", {"name": "Less YT", "match_kind": "site", "match_value": "youtube.com",
                                        "min_minutes": 30, "direction": "less"}, c)[1]["id"]
        self.assertEqual(self.call("/api/habits/update", {"id": hid, "name": "Less YT", "match_kind": "site",
                                                          "match_value": "youtube.com", "min_minutes": 20,
                                                          "direction": "less"}, c)[0], 200)
        h = self.call("/api/habits", cookie=c)[1][0]
        self.assertEqual((h["min_minutes"], h["direction"]), (20, "less"))
        self.assertIn("tip", h)
        self.assertIsNone(self.call("/api/survey", cookie=c)[1]["answers"])
        r = self.call("/api/survey", {"uses": ["coding"], "pulls": ["youtube"], "hopes": ["habits"]}, c)[1]
        self.assertIn("youtube.com", r["summary"]["distraction"])
        self.assertEqual(self.call("/api/survey", cookie=c)[1]["answers"]["uses"], ["coding"])


if __name__ == "__main__":
    unittest.main()


class AutoLabel(Reset):
    def test_answers_sort_seen_apps_and_hand_labels_win(self):
        from cliffhanger import autolabel
        con = fresh_db()
        t = time.time() - 600
        for i, (app, site) in enumerate([("Safari", "m.youtube.com"), ("Visual Studio Code", None), ("Safari", "canvas.ncssm.edu"),
                                         ("Roblox", None)]):
            con.execute("INSERT INTO samples (ts, app, site, user_id) VALUES (?,?,?,1)", (t + i * 5, app, site))
        con.commit()
        store.set_label(con, 1, "app", "Visual Studio Code", "distraction")         # set by hand first
        autolabel.save_answers(con, 1, {"uses": ["school", "coding"], "pulls": ["youtube"], "hopes": ["bogus"]})
        lab = store.labels(con, 1)
        self.assertEqual(lab[("site", "m.youtube.com")], "distraction")
        self.assertEqual(lab[("site", "canvas.ncssm.edu")], "work")
        self.assertEqual(lab[("app", "Visual Studio Code")], "distraction")        # his choice wins
        self.assertNotIn(("app", "Roblox"), lab)                                   # games not picked: left alone
        self.assertEqual(autolabel.get_answers(con, 1)["hopes"], [])               # unknown answers dropped
        autolabel.save_answers(con, 1, {"uses": [], "pulls": [], "hopes": []})      # answering again re-sorts
        self.assertNotIn(("site", "m.youtube.com"), store.labels(con, 1))
        self.assertIn(("app", "Visual Studio Code"), store.labels(con, 1))

    def test_tips_follow_what_he_wants_to_see(self):
        items = [{"id": "labels"}, {"id": "habit"}, {"id": "cliff-try"}]
        self.assertEqual([i["id"] for i in analysis.order_by_hopes(items, ["habits"])], ["habit", "labels", "cliff-try"])


class Profile(unittest.TestCase):
    PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
           b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")

    def test_photo_must_be_a_real_image(self):
        con = fresh_db()
        con.execute("INSERT INTO users (id, name, email, pw_hash, created_ts) VALUES (1, 'P', 'p@x.com', 'x', 0)")
        store.set_avatar(con, 1, self.PNG)
        self.assertEqual(store.get_avatar(con, 1), (self.PNG, "image/png"))
        for bad in (b"<svg onload=alert(1)>", b"GIF89a....", b"\x89PNG\r\n\x1a\n" + b"0" * 2_000_000):
            with self.assertRaises(ValueError):
                store.set_avatar(con, 1, bad)
        store.clear_avatar(con, 1)
        self.assertEqual(store.get_avatar(con, 1), (None, None))
        store.rename_user(con, 1, "  Pranav Y  ")
        self.assertEqual(con.execute("SELECT name FROM users WHERE id = 1").fetchone()[0], "Pranav Y")
        with self.assertRaises(ValueError):
            store.rename_user(con, 1, "   ")

    def test_photo_routes(self):
        import base64
        w = WebV2(); WebV2.setUpClass()
        _, _, setc = w.call("/api/auth/signup", {"name": "P", "email": "photo@x.com", "password": "longpassword",
                                                 "is_13_or_older": True})
        c = setc.split(";")[0]
        self.assertFalse(w.call("/api/me", cookie=c)[1]["has_avatar"])
        url = "data:image/png;base64," + base64.b64encode(self.PNG).decode()
        self.assertEqual(w.call("/api/me/avatar", {"data_url": url}, c)[0], 200)
        self.assertTrue(w.call("/api/me", cookie=c)[1]["has_avatar"])
        req = urllib.request.Request(w.base + "/api/me/avatar", headers={"Cookie": c})
        with urllib.request.urlopen(req) as r:
            self.assertEqual((r.headers["Content-Type"], r.read()), ("image/png", self.PNG))
        self.assertEqual(w.call("/api/me/avatar", {"data_url": "data:image/svg+xml;base64,PHN2Zz4="}, c)[0], 400)
        self.assertEqual(w.call("/api/me", {"name": "Pranav"}, c)[0], 200)
        self.assertEqual(w.call("/api/me", cookie=c)[1]["name"], "Pranav")
