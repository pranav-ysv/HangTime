"""
The menu-bar app: the part used during the day.

  Take a break...   asks for the next step (the cliffhanger), saves it with what is on screen
  On return         shows the cliffhanger; if the screen sat on one page the whole time, asks
                    "were you away, or still here?" so reading or watching isn't counted as a break
  Weekly check-in   a Sunday-evening reminder to rate how automatic each habit feels
  Open dashboard    the local dashboard, where accounts, habits and labels live
  Pause logging     stops recording until resumed

The logger runs inside this app on a timer, and the dashboard server in a background thread.
"""
import datetime as dt
import subprocess
import threading
import time
import webbrowser
from pathlib import Path

import rumps

from . import config, store
from .dashboard.server import start_in_thread
from .logger import Logger

ICON = Path(__file__).parent / "assets" / "menubar.png"
URL = f"http://{config.DASHBOARD_HOST}:{config.DASHBOARD_PORT}/"
APP = Path.home() / "Applications" / "HangTime.app"     # built by tools/build_app.sh


def open_window(page=""):
    """Open HangTime's own window (the app), or the browser if the app hasn't been built."""
    if APP.exists():
        subprocess.Popen(["open", "-a", str(APP)] + (["--args", page] if page else []))
    else:
        webbrowser.open(URL + (f"#{page}" if page else ""))


def _q(s):
    return s.replace("\\", "\\\\").replace('"', '\\"')


def notify(title, message):
    """Uses AppleScript, which works without packaging the app."""
    subprocess.Popen(["osascript", "-e", f'display notification "{_q(message)}" with title "{_q(title)}"'])


def ask_async(question, buttons, default, timeout_s, on_answer):
    """A dialog that doesn't freeze the logger: it runs in its own thread and calls on_answer(button or None)."""
    def run():
        btns = "{" + ", ".join(f'"{_q(b)}"' for b in buttons) + "}"
        script = (f'display dialog "{_q(question)}" with title "HangTime" buttons {btns} '
                  f'default button "{_q(default)}" giving up after {timeout_s}')
        try:
            out = subprocess.run(["osascript", "-e", script], capture_output=True, text=True,
                                 timeout=timeout_s + 10).stdout
        except (OSError, subprocess.TimeoutExpired):
            out = ""
        answer = None
        if "button returned:" in out and "gave up:true" not in out:
            answer = out.split("button returned:")[1].split(",")[0].strip()
        on_answer(answer)
    threading.Thread(target=run, daemon=True).start()


class HangTimeApp(rumps.App):
    def __init__(self):
        icon = str(ICON) if ICON.exists() else None
        super().__init__("HangTime", title=None if icon else "HT", icon=icon, template=True, quit_button="Quit")
        self.logger = Logger()
        self.account_item = rumps.MenuItem("")
        self.pause_item = rumps.MenuItem("Pause logging", callback=self.toggle_pause)
        self.menu = [
            self.account_item,
            None,
            rumps.MenuItem("Take a break...", callback=self.take_break),
            None,
            rumps.MenuItem("Open dashboard", callback=self.open_dashboard),
            rumps.MenuItem("Habits", callback=lambda _: open_window("habits")),
            self.pause_item,
        ]
        self.showing = None          # cliffhanger currently shown after a return
        self.last_nudge = 0.0
        self.ticks = 0
        start_in_thread()
        self.refresh_account()
        rumps.Timer(self.tick, config.SAMPLE_EVERY_S).start()

    # -- helpers ---------------------------------------------------------------
    def refresh_account(self):
        uid = store.active_user(self.logger.con)
        row = self.logger.con.execute("SELECT name FROM users WHERE id = ?", (uid,)).fetchone() if uid else None
        self.account_item.title = f"Tracking {row['name']}" if row else "Sign in on dashboard"

    def set_title(self, text):
        self.title = text if text else (None if self.icon else "HT")

    # -- timer ---------------------------------------------------------------
    def tick(self, _):
        self.ticks += 1
        if self.ticks % 12 == 1:                 # about once a minute
            config.apply_settings(self.logger.con)    # pick up changes made in Settings
            self.refresh_account()
            self.maybe_weekly_recap()
        event = self.logger.tick()
        if event == "returned":
            self.on_return()
        elif self.showing and self.logger.last and self.logger.last.get("app") == self.showing.get("app"):
            self.set_title(None)                 # back in the task: clear the reminder
            self.showing = None

    def on_return(self):
        con, uid = self.logger.con, store.active_user(self.logger.con)
        brk = self.logger.presence.last_break or {}
        c = store.pending_cliffhanger(con, uid)
        if c:
            store.mark_returned(con, c["id"], self.logger.last["ts"])
            if config.SHOW_ON_RETURN:
                notify("Where you left off", c["note"])
                self.set_title("\u21a9 " + c["note"][:28])
                self.showing = c
            return
        # Same page on screen for the whole "break", Mac never slept: maybe he was reading or watching.
        long_ok = brk and (brk["end"] - brk["start"]) <= config.ASK_HERE_MAX_BREAK_S
        if brk and not brk["slept"] and long_ok:
            mins = round((brk["end"] - brk["start"]) / 60)
            last = self.logger.last or {}
            def answered(button):
                if button is None:
                    return
                own = store.connect()             # a separate connection for this thread
                try:
                    store.add_break_answer(own, brk["start"], brk["end"],
                                           "here" if button == "Still here" else "away",
                                           last.get("app"), last.get("site"), uid)
                finally:
                    own.close()
                if button == "I was away":
                    self.nudge()
            ask_async(f"Idle {mins} min. Were you away?",
                      ["Still here", "I was away"], "I was away", 120, answered)
        else:
            self.nudge()

    def nudge(self):
        """A gentle reminder to leave a cliffhanger next time, at most every few hours."""
        if config.NUDGE_EVERY_S and time.time() - self.last_nudge > config.NUDGE_EVERY_S:
            self.last_nudge = time.time()
            notify("Welcome back", "Leave a cliffhanger next time.")

    def maybe_weekly_recap(self):
        now = dt.datetime.now()
        week = now.strftime("%G-W%V")
        if config.RECAP_WEEKDAY >= 0 and now.weekday() == config.RECAP_WEEKDAY and now.hour >= config.RECAP_HOUR \
                and store.get_setting(self.logger.con, "recap_sent") != week and store.active_user(self.logger.con):
            store.set_setting(self.logger.con, "recap_sent", week)
            notify("Weekly check-in", "How automatic do your habits feel? One minute, on the Habits page.")

    # -- menu actions ------------------------------------------------------------
    def take_break(self, _):
        last = self.logger.last or {}
        win = rumps.Window(
            title="Leave a cliffhanger",
            message="Your next step?",
            default_text="", ok="Save & go", cancel="Cancel", dimensions=(320, 60),
        )
        resp = win.run()
        if resp.clicked and resp.text.strip():
            store.add_cliffhanger(self.logger.con, resp.text.strip(), last.get("app"), last.get("title"),
                                  site=last.get("site"), user_id=store.active_user(self.logger.con))
            self.set_title("\u23f8")

    def open_dashboard(self, _):
        open_window()

    def toggle_pause(self, sender):
        self.logger.paused = not self.logger.paused
        sender.title = "Resume logging" if self.logger.paused else "Pause logging"
        self.set_title("off" if self.logger.paused else None)


def run():
    HangTimeApp().run()
