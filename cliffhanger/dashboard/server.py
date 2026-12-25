"""
The local web server for the dashboard (Python standard library only).
Reachable only from this Mac (127.0.0.1). Every /api route except sign-up/sign-in
needs a signed-in session (HttpOnly cookie).

  GET  /                       the app (sign-in screen or dashboard)
  GET  /static/<file>          styles, script, logo
  POST /api/auth/signup        {name, email, password, is_13_or_older}
  POST /api/auth/signin        {email, password}
  POST /api/auth/signout
  GET  /api/me                 the signed-in account (or 401)
  GET  /api/status             how much has been logged
  GET  /api/overview?days=     Overview page
  GET  /api/habits             habits with day-by-day results
  POST /api/habits             {name, match_kind, match_value, min_minutes, start_hour, end_hour}
  POST /api/habits/archive     {id}
  GET  /api/labels             most-used apps/sites with their work/distraction labels
  POST /api/labels             {kind, value, label}
  GET  /api/places             networks seen, with names
  POST /api/places             {net_id, label}
  GET  /api/places/compare     home vs dorm
  GET  /api/recap              weekly recap
  POST /api/checkin            {habit_id, answers: [q1..q4]}
  POST /api/cliffhanger        {note}
  GET  /api/home               totals since the start, for the Home page
  GET  /api/insights?days=     findings in plain English, each with one thing to try
  GET  /api/cliffhanger/current  the next step he left and hasn't marked done
  POST /api/cliffhanger/done   {id}
  POST /api/habits/update      {id, name, match_kind, match_value, min_minutes, start_hour, end_hour, direction}
  GET  /api/me/avatar  POST /api/me/avatar {data_url}  POST /api/me/avatar/remove   profile photo
  POST /api/me {name}           change the account's name
  GET  /api/survey  POST /api/survey   setup answers {uses, pulls, hopes}; saving re-sorts apps automatically
  GET  /api/prefs  POST /api/prefs   per-account choices (welcome tour seen, how chatty Cliff is)
  GET  /api/settings  POST /api/settings   Mac-wide settings (break rules, reminders, privacy lists, pause)
  GET  /api/export             download everything stored for this account (JSON)
  POST /api/delete             {what: "data" | "account", confirm: "<email>"}
"""
import base64
import binascii
import json
import mimetypes
import threading
import time
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .. import analysis, auth, autolabel, config, store

mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("text/javascript", ".js")

HERE = Path(__file__).parent
PAGE = HERE / "index.html"
STATIC = HERE / "static"
COOKIE = "ch_session"
PREFS = {"onboarded": "", "cliff_mode": "normal"}     # per-account choices and their defaults
MAX_BODY = 64 * 1024
MAX_PHOTO_BODY = 1_500_000            # a profile photo, base64-encoded


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):     # keep the log quiet
        pass

    # -- plumbing -------------------------------------------------------------
    def _send(self, code, body, ctype, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code=200, extra=None):
        self._send(code, json.dumps(obj, default=str).encode(), "application/json", extra)

    def _token(self):
        c = cookies.SimpleCookie(self.headers.get("Cookie", ""))
        return c[COOKIE].value if COOKIE in c else None

    def _set_cookie(self, token, clear=False):
        age = 0 if clear else auth.SESSION_DAYS * 86400
        return {"Set-Cookie": f"{COOKIE}={'' if clear else token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}"}

    def _body(self):
        limit = MAX_PHOTO_BODY if urlparse(self.path).path == "/api/me/avatar" else MAX_BODY
        length = min(int(self.headers.get("Content-Length", 0) or 0), limit)
        try:
            return json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            return {}

    def _same_origin(self):
        """Refuse writes sent by other websites (they can't read the cookie, but could try to post)."""
        origin = self.headers.get("Origin")
        return origin in (None, f"http://{config.DASHBOARD_HOST}:{config.DASHBOARD_PORT}",
                          f"http://localhost:{config.DASHBOARD_PORT}")

    # -- GET --------------------------------------------------------------------
    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        if url.path == "/":
            return self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        if url.path.startswith("/static/"):
            f = (STATIC / url.path[len("/static/"):]).resolve()
            if STATIC.resolve() in f.parents and f.is_file():
                return self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")
            return self._json({"error": "not found"}, 404)
        if url.path == "/favicon.ico":
            return self._send(200, (STATIC / "logo.svg").read_bytes(), "image/svg+xml")

        con = store.connect()
        config.apply_settings(con)
        try:
            if url.path == "/api/setup":
                return self._json({"has_users": auth.has_users(con)})
            user = auth.user_for_token(con, self._token())
            if not user:
                return self._json({"error": "sign in"}, 401)
            uid = user["id"]
            p = url.path
            if p == "/api/me":
                self._json({**user, "tracking": store.active_user(con) == uid,
                            "has_avatar": store.get_avatar(con, uid)[0] is not None})
            elif p == "/api/me/avatar":
                data, kind = store.get_avatar(con, uid)
                if not data:
                    return self._json({"error": "no photo"}, 404)
                self._send(200, data, kind)
            elif p == "/api/status":
                n, last = con.execute("SELECT COUNT(*), MAX(ts) FROM samples WHERE user_id = ?", (uid,)).fetchone()
                self._json({"samples": n, "last_ts": last, "tracking": store.active_user(con) == uid})
            elif p == "/api/overview":
                autolabel.apply(con, uid)            # sort any newly seen apps by the setup answers
                days = max(1, min(int(q.get("days", ["1"])[0]), 90))
                self._json(analysis.overview(con, days, uid=uid))
            elif p == "/api/habits":
                self._json(analysis.habits_overview(con, uid, int(q.get("days", ["28"])[0])))
            elif p == "/api/labels":
                self._json(analysis.label_suggestions(con, uid))
            elif p == "/api/places":
                self._json(store.places(con, uid))
            elif p == "/api/places/compare":
                self._json(analysis.places_compare(con, uid))
            elif p == "/api/recap":
                self._json(analysis.weekly_recap(con, uid))
            elif p == "/api/home":
                self._json(analysis.home(con, uid))
            elif p == "/api/insights":
                days = max(1, min(int(q.get("days", ["7"])[0]), 90))
                o = analysis.overview(con, days, uid=uid)
                ins = analysis.insights(o, store.habits(con, uid), len(store.labels(con, uid)))
                hopes = (autolabel.get_answers(con, uid) or {}).get("hopes", [])
                self._json(analysis.order_by_hopes(ins, hopes))
            elif p == "/api/survey":
                a = autolabel.get_answers(con, uid)
                self._json({"answers": a, "summary": autolabel.summary(con, uid, a) if a else None})
            elif p == "/api/cliffhanger/current":
                self._json(store.current_cliffhanger(con, uid))
            elif p == "/api/prefs":
                self._json({k: store.get_pref(con, uid, k, d) for k, d in PREFS.items()})
            elif p == "/api/settings":
                self._json({**config.current_settings(), "data_dir": str(config.DATA_DIR),
                            "base_title_blocklist": sorted(config.BASE_TITLE_BLOCKLIST_APPS)})
            elif p == "/api/export":
                body = json.dumps(store.export_user(con, uid), default=str, indent=1).encode()
                name = time.strftime("cliffhanger-export-%Y-%m-%d.json")
                self._send(200, body, "application/json",
                           {"Content-Disposition": f'attachment; filename="{name}"'})
            else:
                self._json({"error": "not found"}, 404)
        finally:
            con.close()

    # -- POST ---------------------------------------------------------------------
    def do_POST(self):
        path = urlparse(self.path).path
        if not self._same_origin():
            return self._json({"error": "forbidden"}, 403)
        data = self._body()
        con = store.connect()
        config.apply_settings(con)
        try:
            if path == "/api/auth/signup":
                try:
                    uid = auth.sign_up(con, data.get("name"), data.get("email"), data.get("password"),
                                       bool(data.get("is_13_or_older")))
                except auth.AuthError as e:
                    return self._json({"error": str(e)}, 400)
                return self._json({"ok": True}, extra=self._set_cookie(auth.new_session(con, uid)))
            if path == "/api/auth/signin":
                try:
                    uid = auth.sign_in(con, data.get("email"), data.get("password"))
                except auth.AuthError as e:
                    time.sleep(0.5)          # slow down password guessing
                    return self._json({"error": str(e)}, 400)
                return self._json({"ok": True}, extra=self._set_cookie(auth.new_session(con, uid)))
            if path == "/api/auth/signout":
                auth.end_session(con, self._token())
                return self._json({"ok": True}, extra=self._set_cookie("", clear=True))

            user = auth.user_for_token(con, self._token())
            if not user:
                return self._json({"error": "sign in"}, 401)
            uid = user["id"]
            try:
                if path == "/api/habits":
                    def hour(v):
                        return None if v in (None, "") else max(0, min(24, int(v)))
                    hid = store.add_habit(con, uid, data["name"], data["match_kind"], data["match_value"],
                                          float(data.get("min_minutes") or 10),
                                          hour(data.get("start_hour")), hour(data.get("end_hour")),
                                          data.get("direction") or "more")
                    self._json({"ok": True, "id": hid})
                elif path == "/api/habits/update":
                    def hour(v):
                        return None if v in (None, "") else max(0, min(24, int(v)))
                    store.update_habit(con, uid, int(data["id"]), data["name"], data["match_kind"],
                                       data["match_value"], float(data.get("min_minutes") or 10),
                                       hour(data.get("start_hour")), hour(data.get("end_hour")),
                                       data.get("direction") or "more")
                    self._json({"ok": True})
                elif path == "/api/cliffhanger/done":
                    store.finish_cliffhanger(con, uid, int(data["id"]))
                    self._json({"ok": True})
                elif path == "/api/prefs":
                    for k, v in data.items():
                        if k not in PREFS:
                            return self._json({"error": f"unknown preference {k}"}, 400)
                        if k == "cliff_mode" and v not in ("quiet", "normal", "chatty"):
                            return self._json({"error": "cliff_mode must be quiet, normal or chatty"}, 400)
                        store.set_pref(con, uid, k, str(v)[:20])
                    self._json({"ok": True})
                elif path == "/api/settings":
                    config.save_settings(con, data)
                    self._json({"ok": True, **config.current_settings()})
                elif path == "/api/habits/archive":
                    store.archive_habit(con, uid, int(data["id"]))
                    self._json({"ok": True})
                elif path == "/api/labels":
                    store.set_label(con, uid, data["kind"], data["value"], data["label"])
                    self._json({"ok": True})
                elif path == "/api/me":
                    store.rename_user(con, uid, data.get("name"))
                    self._json({"ok": True})
                elif path == "/api/me/avatar":
                    raw = str(data.get("data_url", ""))
                    if not raw.startswith("data:image/") or ";base64," not in raw:
                        return self._json({"error": "Use a PNG, JPEG or WebP photo."}, 400)
                    try:
                        blob = base64.b64decode(raw.split(";base64,", 1)[1], validate=True)
                    except (ValueError, binascii.Error):
                        return self._json({"error": "That photo couldn't be read."}, 400)
                    store.set_avatar(con, uid, blob)
                    self._json({"ok": True})
                elif path == "/api/me/avatar/remove":
                    store.clear_avatar(con, uid)
                    self._json({"ok": True})
                elif path == "/api/survey":
                    a = autolabel.save_answers(con, uid, data)
                    self._json({"answers": a, "summary": autolabel.summary(con, uid, a)})
                elif path == "/api/places":
                    store.label_place(con, data["net_id"], str(data["label"]).strip()[:40])
                    self._json({"ok": True})
                elif path == "/api/checkin":
                    h = [x for x in store.habits(con, uid) if x["id"] == int(data["habit_id"])]
                    if not h:
                        return self._json({"error": "unknown habit"}, 400)
                    store.add_checkin(con, uid, h[0]["id"], h[0]["name"], data["answers"])
                    self._json({"ok": True})
                elif path == "/api/cliffhanger" and str(data.get("note", "")).strip():
                    # Context = what was in front just before the dashboard (skip the dashboard tab itself).
                    row = con.execute(
                        "SELECT app, title, site FROM samples WHERE user_id = ? AND ts > ? "
                        "AND (site IS NULL OR site NOT IN ('127.0.0.1', 'localhost')) ORDER BY ts DESC LIMIT 1",
                        (uid, time.time() - 600)).fetchone()
                    app, title, site = (row["app"], row["title"], row["site"]) if row else (None, None, None)
                    cid = store.add_cliffhanger(con, str(data["note"]).strip()[:280], app, title, site=site,
                                                user_id=uid)
                    self._json({"ok": True, "id": cid, "app": app, "site": site})
                elif path == "/api/delete":
                    if (data.get("confirm") or "").strip().lower() != user["email"]:
                        return self._json({"error": "Email doesn't match."}, 400)
                    whole = data.get("what") == "account"
                    store.delete_user_data(con, uid, delete_account=whole)
                    self._json({"ok": True}, extra=self._set_cookie("", clear=True) if whole else None)
                else:
                    self._json({"error": "not found"}, 404)
            except (KeyError, ValueError, TypeError) as e:
                self._json({"error": f"Bad request: {e}"}, 400)
        finally:
            con.close()


def serve():
    ThreadingHTTPServer((config.DASHBOARD_HOST, config.DASHBOARD_PORT), Handler).serve_forever()


def start_in_thread():
    t = threading.Thread(target=serve, daemon=True)
    t.start()
    return t
