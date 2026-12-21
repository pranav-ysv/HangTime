"""
A tiny local web server (Python standard library only) for the dashboard.
Only reachable from this Mac (127.0.0.1).

  GET  /                 the dashboard page
  GET  /api/status       how much has been logged
  GET  /api/day?date=    blocks, breaks, resumption lags for one day (default today)
  GET  /api/overview?days=1|7|30   everything the dashboard draws
  GET  /api/places       networks seen, with his labels
  POST /api/places       {"net_id": "...", "label": "dorm"}
  POST /api/cliffhanger  {"note": "..."}  leave a cliffhanger from the dashboard
"""
import datetime as dt
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from .. import analysis, config, store

PAGE = Path(__file__).with_name("index.html")


def day_bounds(date_str=None):
    day = dt.date.fromisoformat(date_str) if date_str else dt.date.today()
    start = dt.datetime.combine(day, dt.time()).timestamp()
    return start, start + 86400


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):     # keep Terminal quiet
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        con = store.connect()
        try:
            if url.path == "/":
                body = PAGE.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)
            elif url.path == "/api/status":
                n, last = con.execute("SELECT COUNT(*), MAX(ts) FROM samples").fetchone()
                self._json({"samples": n, "last_ts": last})
            elif url.path == "/api/day":
                t0, t1 = day_bounds(q.get("date", [None])[0])
                self._json(analysis.analyze_window(con, t0, t1))
            elif url.path == "/api/overview":
                days = max(1, min(int(q.get("days", ["1"])[0]), 90))
                self._json(analysis.overview(con, days))
            elif url.path == "/api/places":
                self._json(store.places(con))
            else:
                self._json({"error": "not found"}, 404)
        finally:
            con.close()

    def do_POST(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(length) or b"{}")
        con = store.connect()
        try:
            if path == "/api/places":
                store.label_place(con, data["net_id"], data["label"].strip())
                self._json({"ok": True})
            elif path == "/api/cliffhanger" and data.get("note", "").strip():
                # Context = whatever was in front just before the dashboard (skip the browser showing it).
                row = con.execute(
                    "SELECT app, title, site FROM samples WHERE ts > ? AND (site IS NULL OR site != '127.0.0.1') "
                    "ORDER BY ts DESC LIMIT 1", (__import__("time").time() - 600,)).fetchone()
                app, title, site = (row["app"], row["title"], row["site"]) if row else (None, None, None)
                store.add_cliffhanger(con, data["note"].strip()[:280], app, title, site=site)
                self._json({"ok": True})
            else:
                self._json({"error": "not found"}, 404)
        finally:
            con.close()


def serve():
    ThreadingHTTPServer((config.DASHBOARD_HOST, config.DASHBOARD_PORT), Handler).serve_forever()


def start_in_thread():
    t = threading.Thread(target=serve, daemon=True)
    t.start()
    return t
