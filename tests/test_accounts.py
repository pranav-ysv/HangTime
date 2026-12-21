"""Tests for accounts, habits, labels, 'away or here' answers, places, recap, export/delete and the web API."""
import datetime as dt
import json
import socket
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from cliffhanger import analysis, auth, config, habits, store
from cliffhanger.logger import Presence

STEP = config.SAMPLE_EVERY_S


_open = []


def fresh_db():
    con = store.connect(Path(tempfile.mkdtemp()) / "t.db")
    _open.append(con)
    return con


def tearDownModule():
    for con in _open:
        con.close()


def web(t0, seconds, site, app="Safari", title="page", idle=1.0):
    return [dict(ts=t0 + i * STEP, app=app, title=title, site=site, idle_s=idle, net_id="dorm")
            for i in range(int(seconds // STEP))]


def web_away(t0, seconds, site):
    return [dict(ts=t0 + i * STEP, app="Safari", title="page", site=site, idle_s=float(i * STEP), net_id="dorm")
            for i in range(int(seconds // STEP))]


def put(con, samples, uid):
    for s in samples:
        store.add_sample(con, s["ts"], s["app"], None, s["title"], s["idle_s"], s["net_id"], True, s["site"], uid)


class Accounts(unittest.TestCase):
    def test_first_account_claims_earlier_data(self):
        con = fresh_db()
        store.add_sample(con, 1, "Safari", None, "t", 0, "n", True)          # recorded before any account
        uid = auth.sign_up(con, "Pranav", "p@example.com", "longpassword", True)
        self.assertEqual(len(store.samples_between(con, 0, 10, uid)), 1)
        self.assertEqual(store.active_user(con), uid)
        uid2 = auth.sign_up(con, "Friend", "f@example.com", "longpassword", True)
        self.assertEqual(len(store.samples_between(con, 0, 10, uid2)), 0)  # second account starts empty

    def test_rules(self):
        con = fresh_db()
        with self.assertRaises(auth.AuthError):
            auth.sign_up(con, "Kid", "k@example.com", "longpassword", False)   # under 13
        with self.assertRaises(auth.AuthError):
            auth.sign_up(con, "A", "a@example.com", "short", True)
        auth.sign_up(con, "A", "a@example.com", "longpassword", True)
        with self.assertRaises(auth.AuthError):
            auth.sign_up(con, "B", "A@example.com", "longpassword", True)      # email taken (any case)
        with self.assertRaises(auth.AuthError):
            auth.sign_in(con, "a@example.com", "wrongpassword")
        self.assertTrue(auth.sign_in(con, "A@Example.com", "longpassword"))

    def test_password_never_stored_plain(self):
        con = fresh_db()
        auth.sign_up(con, "A", "a@example.com", "longpassword", True)
        stored = con.execute("SELECT pw_hash FROM users").fetchone()[0]
        self.assertNotIn("longpassword", stored)
        self.assertTrue(auth.check_password("longpassword", stored))

    def test_sessions(self):
        con = fresh_db()
        uid = auth.sign_up(con, "A", "a@example.com", "longpassword", True)
        tok = auth.new_session(con, uid)
        self.assertEqual(auth.user_for_token(con, tok)["id"], uid)
        auth.end_session(con, tok)
        self.assertIsNone(auth.user_for_token(con, tok))


class Habits(unittest.TestCase):
    def test_site_habit_done_and_window(self):
        h = dict(match_kind="site", match_value="canvas.ncssm.edu", min_minutes=10, start_hour=None, end_hour=None)
        day = web(0, 15 * 60, "canvas.ncssm.edu") + web(900, 300, "youtube.com")
        r = habits.day_result(h, day)
        self.assertTrue(r["done"])
        self.assertAlmostEqual(r["minutes"], 15, delta=0.2)
        short = habits.day_result({**h, "min_minutes": 20}, day)
        self.assertFalse(short["done"])

    def test_subdomain_and_app_and_title(self):
        s = dict(ts=0, app="Anki", title="Calculus HW 7", site=None, idle_s=1)
        self.assertTrue(habits.matches(dict(match_kind="app", match_value="anki"), s))
        self.assertTrue(habits.matches(dict(match_kind="title", match_value="calculus"), s))
        self.assertTrue(habits.matches(dict(match_kind="site", match_value="google.com"),
                                       dict(s, site="docs.google.com")))
        self.assertFalse(habits.matches(dict(match_kind="site", match_value="google.com"),
                                        dict(s, site="notgoogle.com")))

    def test_idle_time_does_not_count(self):
        h = dict(match_kind="site", match_value="canvas.ncssm.edu", min_minutes=5, start_hour=None, end_hour=None)
        r = habits.day_result(h, web_away(0, 15 * 60, "canvas.ncssm.edu"))
        self.assertLess(r["minutes"], 3)

    def test_summary(self):
        days = [{"done": True, "first_ts": dt.datetime(2026, 12, d, 19, 0).timestamp()} for d in (1, 2, 3)]
        days.append({"done": False, "first_ts": None})
        st = habits.summarize({}, days)
        self.assertEqual(st["days_done"], 3)
        self.assertEqual(st["timing_spread_min"], 0)
        self.assertEqual(st["usual_start_min"], 19 * 60)
        self.assertEqual(st["current_run"], 3)            # today not done yet doesn't break the run

    def test_srbai(self):
        self.assertEqual(habits.srbai_score({"q1": 7, "q2": 5, "q3": 6, "q4": 6}), 6.0)


class LabelsAndAnswers(unittest.TestCase):
    def test_distraction_does_not_count_as_settling(self):
        s = web(0, 600, "canvas.ncssm.edu") + web_away(600, 600, "canvas.ncssm.edu")
        s += web(1200, 400, "youtube.com") + web(1600, 400, "canvas.ncssm.edu")
        plain = analysis.analyze(s, [])["breaks"][0]
        self.assertAlmostEqual(plain["settle_s"], 0, delta=STEP)     # unlabelled: YouTube counts
        lab = {("site", "youtube.com"): "distraction"}
        b = analysis.analyze(s, [], labels=lab)["breaks"][0]
        self.assertAlmostEqual(b["settle_s"], 400, delta=2 * STEP)   # labelled: only Canvas counts
        self.assertAlmostEqual(b["distraction_s"], 400, delta=2 * STEP)
        self.assertTrue(b["on_task"])

    def test_still_here_removes_the_break(self):
        s = web(0, 600, "youtube.com") + web_away(600, 900, "youtube.com") + web(1500, 400, "youtube.com")
        self.assertEqual(len(analysis.analyze(s, [])["breaks"]), 1)
        ans = [dict(start_ts=600, end_ts=1500, answer="here")]
        self.assertEqual(len(analysis.analyze(s, [], answers=ans)["breaks"]), 0)
        ans = [dict(start_ts=600, end_ts=1500, answer="away")]
        self.assertTrue(analysis.analyze(s, [], answers=ans)["breaks"][0]["confirmed"])

    def test_presence_knows_if_mac_slept(self):
        p = Presence()
        for i in range(60):
            p.update(i * STEP, i * STEP)
        self.assertEqual(p.update(300, 0), "returned")
        self.assertFalse(p.last_break["slept"])
        p.update(400, 0)
        self.assertEqual(p.update(2000, 0), "returned")
        self.assertTrue(p.last_break["slept"])


class DataRights(unittest.TestCase):
    def test_export_and_delete_only_touch_one_account(self):
        con = fresh_db()
        a = auth.sign_up(con, "A", "a@example.com", "longpassword", True)
        b = auth.sign_up(con, "B", "b@example.com", "longpassword", True)
        put(con, web(0, 60, "x.com"), a)
        put(con, web(0, 60, "y.com"), b)
        store.add_habit(con, a, "Calc", "site", "x.com")
        exp = store.export_user(con, a)
        self.assertEqual({s["site"] for s in exp["samples"]}, {"x.com"})
        self.assertNotIn("pw_hash", json.dumps(exp))
        store.delete_user_data(con, a, delete_account=True)
        self.assertEqual(store.export_user(con, a)["samples"], [])
        self.assertIsNone(store.export_user(con, a)["account"])
        self.assertEqual(len(store.samples_between(con, 0, 100, b)), 12)


class Overviews(unittest.TestCase):
    def test_habits_places_recap_run(self):
        con = fresh_db()
        uid = auth.sign_up(con, "A", "a@example.com", "longpassword", True)
        now = dt.datetime.combine(dt.date.today(), dt.time(18)).timestamp()   # fixed time: no midnight edge
        t0 = now - 3 * 3600
        put(con, web(t0, 1800, "canvas.ncssm.edu") + web_away(t0 + 1800, 600, "canvas.ncssm.edu")
            + web(t0 + 2400, 1200, "canvas.ncssm.edu"), uid)
        con.execute("UPDATE samples SET net_id = 'abc'")
        store.label_place(con, "abc", "dorm")
        hid = store.add_habit(con, uid, "Calc", "site", "canvas.ncssm.edu", 20)
        con.execute("UPDATE habits SET created_ts = ?", (now - 86400 * 3,))
        store.add_checkin(con, uid, hid, "Calc", [6, 6, 5, 7])
        hs = analysis.habits_overview(con, uid, 7, now)
        self.assertTrue(hs[0]["days"][-1]["done"])
        self.assertEqual(hs[0]["checkins"][0]["score"], 6.0)
        pc = analysis.places_compare(con, uid, 7, now)
        self.assertEqual(pc[0]["place"], "dorm")
        self.assertEqual(pc[0]["habit_rate"], 1.0)         # only days actually spent at the place count
        r = analysis.weekly_recap(con, uid, now)
        self.assertEqual(r["best_habit"]["name"], "Calc")
        self.assertEqual(r["checkins_due"], [])


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class WebAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = Path(tempfile.mkdtemp())
        config.DATA_DIR, config.DB_PATH = d, d / "web.db"
        config.DASHBOARD_PORT = free_port()
        from cliffhanger.dashboard.server import start_in_thread
        start_in_thread()
        time.sleep(0.3)
        cls.base = f"http://127.0.0.1:{config.DASHBOARD_PORT}"

    def call(self, path, data=None, cookie=None, origin=None):
        req = urllib.request.Request(self.base + path, data=None if data is None else json.dumps(data).encode())
        if cookie:
            req.add_header("Cookie", cookie)
        if origin:
            req.add_header("Origin", origin)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read() or b"{}"), r.headers.get("Set-Cookie")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}"), None

    def test_flow(self):
        self.assertEqual(self.call("/api/overview")[0], 401)                    # signed out
        code, _, setc = self.call("/api/auth/signup", {"name": "P", "email": "p@x.com",
                                                        "password": "longpassword", "is_13_or_older": True})
        self.assertEqual(code, 200)
        self.assertIn("HttpOnly", setc)
        cookie = setc.split(";")[0]
        self.assertEqual(self.call("/api/me", cookie=cookie)[1]["name"], "P")
        self.assertEqual(self.call("/api/overview?days=7", cookie=cookie)[0], 200)
        self.assertEqual(self.call("/api/habits", {"name": "Calc", "match_kind": "site",
                                                   "match_value": "canvas.ncssm.edu", "min_minutes": 20,
                                                   "start_hour": 18, "end_hour": 22}, cookie)[0], 200)
        self.assertEqual(len(self.call("/api/habits", cookie=cookie)[1]), 1)
        self.assertEqual(self.call("/api/labels", {"kind": "site", "value": "youtube.com",
                                                   "label": "distraction"}, cookie)[0], 200)
        self.assertEqual(self.call("/api/recap", cookie=cookie)[0], 200)
        self.assertEqual(self.call("/api/places/compare", cookie=cookie)[0], 200)
        # another website can't post on his behalf
        self.assertEqual(self.call("/api/labels", {"kind": "site", "value": "a.com", "label": "work"},
                                   cookie, origin="https://evil.example")[0], 403)
        self.assertEqual(self.call("/api/delete", {"what": "account", "confirm": "wrong"}, cookie)[0], 400)
        self.assertEqual(self.call("/api/delete", {"what": "account", "confirm": "p@x.com"}, cookie)[0], 200)
        self.assertEqual(self.call("/api/me", cookie=cookie)[0], 401)


if __name__ == "__main__":
    unittest.main()
