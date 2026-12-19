"""
Reads what the Mac is doing right now. macOS only.

Each probe calls a built-in macOS command and returns None if it fails, so one
broken probe never stops the logger.

  frontmost_window()  -> app name, bundle id, window title   (needs Accessibility permission)
  idle_seconds()      -> seconds since the last key press or mouse move
  network_id()        -> a short code for the Wi-Fi router (dorm vs home), hashed for privacy
  on_ac_power()       -> True when plugged in
"""
import hashlib
import re
import subprocess

_FRONT_SCRIPT = '''
tell application "System Events"
    set p to first application process whose frontmost is true
    set appName to name of p
    set bid to ""
    try
        set bid to bundle identifier of p
    end try
    set t to ""
    try
        set t to name of window 1 of p
    end try
end tell
return appName & linefeed & bid & linefeed & t
'''


def _run(cmd, timeout=3):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return out.stdout if out.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def frontmost_window():
    out = _run(["osascript", "-e", _FRONT_SCRIPT])
    if out is None:
        return None, None, None
    parts = out.rstrip("\n").split("\n")
    parts += [""] * (3 - len(parts))
    app, bundle, title = parts[0], parts[1], "\n".join(parts[2:])
    return app or None, bundle or None, title or None


def idle_seconds():
    out = _run(["ioreg", "-c", "IOHIDSystem"])
    if not out:
        return None
    m = re.search(r'"HIDIdleTime"\s*=\s*(\d+)', out)
    return int(m.group(1)) / 1e9 if m else None


def network_id():
    """Identify the place by its router's hardware address, without needing Location permission.
    Only a hash is stored, so the real address never reaches the database."""
    route = _run(["route", "-n", "get", "default"])
    if not route:
        return "offline"
    m = re.search(r"gateway:\s*(\S+)", route)
    if not m:
        return "offline"
    arp = _run(["arp", "-n", m.group(1)])
    mac = re.search(r"at ([0-9a-f:]{11,17})", arp or "")
    key = mac.group(1) if mac else m.group(1)
    return hashlib.sha1(key.encode()).hexdigest()[:10]


def on_ac_power():
    out = _run(["pmset", "-g", "batt"])
    if not out:
        return None
    return "AC Power" in out
