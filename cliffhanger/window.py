"""HangTime's own window: the dashboard in a native macOS window, with no browser.

Run by HangTime.app (built by tools/build_app.sh). The menu-bar app normally serves the
dashboard; if it isn't running, this window starts the dashboard server itself, so the
window always opens. pywebview shows the page with WebKit, the engine Safari uses.

Optional argument: a page to open, e.g. `python -m cliffhanger.window recap`.
"""
import sys
import time
import urllib.request

from . import config

URL = f"http://{config.DASHBOARD_HOST}:{config.DASHBOARD_PORT}/"
PAGES = {"overview", "habits", "breaks", "labels", "places", "recap", "settings"}


def server_up(timeout=0.5):
    try:
        with urllib.request.urlopen(URL, timeout=timeout) as r:
            return r.status == 200
    except OSError:
        return False


def ensure_server(wait_s=3.0):
    """Start the dashboard here if nothing is serving it. Returns True if this process started it."""
    if server_up():
        return False
    from .dashboard.server import start_in_thread
    start_in_thread()
    deadline = time.monotonic() + wait_s
    while time.monotonic() < deadline and not server_up(0.2):
        time.sleep(0.05)
    return True


def start_url(argv):
    """Only known page names are used; anything else (e.g. macOS's -psn_ argument) is ignored."""
    page = next((a for a in argv[1:] if a in PAGES), "")
    return URL + (f"#{page}" if page else "")


def main(argv=None):
    argv = sys.argv if argv is None else argv
    import webview  # imported here so the tests and the menu-bar app don't need it

    ensure_server()
    webview.settings["ALLOW_DOWNLOADS"] = True          # so "Export" can save a file
    webview.create_window("HangTime", start_url(argv), width=1320, height=880, min_size=(960, 640),
                          background_color="#f6f5f3", text_select=True)
    storage = config.DATA_DIR / "window"                 # keeps the sign-in between launches
    storage.mkdir(parents=True, exist_ok=True)
    webview.start(private_mode=False, storage_path=str(storage))


if __name__ == "__main__":
    main()
