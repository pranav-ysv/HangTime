"""
The menu-bar app: the only part he touches during the day.

  Take a break...   asks for the next step (the cliffhanger), saves it with what is on screen
  When he returns   the cliffhanger appears as a notification and in the menu bar
  Open dashboard    opens the local dashboard in the browser
  Pause logging     stops recording until resumed

The logger runs inside this app on a timer, and the dashboard server in a background thread.
Plain text only for now: the look comes later, from design input.
"""
import subprocess
import webbrowser

import rumps

from . import config, store
from .dashboard.server import start_in_thread
from .logger import Logger

IDLE_TITLE = "CH"


def notify(title, message):
    """Uses AppleScript, which works from Terminal without packaging the app."""
    safe = lambda s: s.replace("\\", "\\\\").replace('"', '\\"')
    subprocess.Popen(["osascript", "-e",
                      f'display notification "{safe(message)}" with title "{safe(title)}"'])


class CliffhangerApp(rumps.App):
    def __init__(self):
        super().__init__("Cliffhanger", title=IDLE_TITLE, quit_button="Quit")
        self.logger = Logger()
        self.pause_item = rumps.MenuItem("Pause logging", callback=self.toggle_pause)
        self.menu = [
            rumps.MenuItem("Take a break...", callback=self.take_break),
            None,
            rumps.MenuItem("Open dashboard", callback=self.open_dashboard),
            self.pause_item,
        ]
        self.showing = None    # cliffhanger currently shown after a return
        start_in_thread()
        rumps.Timer(self.tick, config.SAMPLE_EVERY_S).start()

    # -- timer ---------------------------------------------------------------
    def tick(self, _):
        event = self.logger.tick()
        if event == "returned":
            c = store.pending_cliffhanger(self.logger.con)
            if c:
                store.mark_returned(self.logger.con, c["id"], self.logger.last["ts"])
                notify("Where you left off", c["note"])
                self.title = "\u21a9 " + c["note"][:28]
                self.showing = c
        elif self.showing and self.logger.last and self.logger.last.get("app") == self.showing.get("app"):
            # Back in the task he left: clear the reminder from the menu bar.
            self.title = IDLE_TITLE
            self.showing = None

    # -- menu actions ------------------------------------------------------------
    def take_break(self, _):
        last = self.logger.last or {}
        win = rumps.Window(
            title="Leave a cliffhanger",
            message="Stop mid-step. What is the very next thing you'll do when you're back?",
            default_text="", ok="Save and go", cancel="Cancel", dimensions=(320, 60),
        )
        resp = win.run()
        if resp.clicked and resp.text.strip():
            store.add_cliffhanger(self.logger.con, resp.text.strip(), last.get("app"), last.get("title"),
                                  site=last.get("site"))
            self.title = "\u23f8"

    def open_dashboard(self, _):
        webbrowser.open(f"http://{config.DASHBOARD_HOST}:{config.DASHBOARD_PORT}/")

    def toggle_pause(self, sender):
        self.logger.paused = not self.logger.paused
        sender.title = "Resume logging" if self.logger.paused else "Pause logging"
        self.title = "off" if self.logger.paused else IDLE_TITLE


def run():
    CliffhangerApp().run()
