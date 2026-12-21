"""
The background logger. Every few seconds it records one sample and watches for
two moments: when he steps away, and when he comes back.

Presence tells the menu-bar app those two moments live, so it can show his
cliffhanger the instant he returns.
"""
import time

from . import config, privacy, sensors, store


class Presence:
    """Live away/back detector using the same rules as sessions.find_breaks."""

    def __init__(self):
        self.away = False
        self.away_since = None
        self.last_ts = None
        self.slept = False        # did the Mac sleep (or the logger stop) during this break?
        self.last_break = None    # {start, end, slept} of the break that just ended

    def update(self, ts, idle_s):
        """Returns 'left', 'returned', or None."""
        idle_s = idle_s or 0
        event = None
        # Coming back after the Mac slept counts as a return.
        if self.last_ts is not None and ts - self.last_ts > config.GAP_MEANS_AWAY_S:
            self.slept = True
            if not self.away:
                self.away, self.away_since = True, self.last_ts
        self.last_ts = ts

        if idle_s >= config.AWAY_AFTER_IDLE_S and not self.away:
            self.away, self.away_since = True, ts - idle_s
            event = "left"
        elif idle_s < config.AWAY_AFTER_IDLE_S and self.away:
            end = ts - idle_s
            away_for = end - self.away_since
            if away_for >= config.MIN_BREAK_S:
                event = "returned"
                self.last_break = {"start": self.away_since, "end": end, "slept": self.slept}
            self.away, self.away_since, self.slept = False, None, False
        return event


class Logger:
    def __init__(self, con=None):
        self.con = con or store.connect()
        self.presence = Presence()
        self.paused = False
        self.last = None          # last sample, for the menu bar to read

    def tick(self):
        """Take one sample. Returns the presence event ('left' / 'returned' / None)."""
        if self.paused or time.time() < (config.PAUSED_UNTIL or 0):    # paused from the menu or Settings
            return None
        ts = time.time()
        app, bundle, raw_title = sensors.frontmost_window()
        idle = sensors.idle_seconds()
        title = privacy.clean_title(app, raw_title)
        site = privacy.clean_site(app, raw_title, sensors.current_site(bundle))
        sample = dict(ts=ts, app=app, bundle=bundle, title=title, idle_s=idle,
                      net_id=sensors.network_id(), on_ac=sensors.on_ac_power(), site=site)
        sample["user_id"] = store.active_user(self.con)   # the account signed in on this Mac
        store.add_sample(self.con, **sample)
        self.last = sample
        return self.presence.update(ts, idle)


def run_headless():
    """Log without the menu bar (useful for testing in Terminal). Ctrl-C to stop."""
    lg = Logger()
    print(f"Logging every {config.SAMPLE_EVERY_S}s to {config.DB_PATH}  (Ctrl-C to stop)")
    while True:
        event = lg.tick()
        s = lg.last
        print(f"{time.strftime('%H:%M:%S')}  idle {s['idle_s'] or 0:5.0f}s  {s['app']}  {s['site'] or ''}  |  {s['title']}"
              + (f"   <- {event}" if event else ""))
        time.sleep(config.SAMPLE_EVERY_S)
