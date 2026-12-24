"""HangTime's own window: start page, server fallback, and the app bundle builder."""
import os
import plistlib
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path

from cliffhanger import config, window

REPO = Path(__file__).resolve().parents[1]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class StartPage(unittest.TestCase):
    def test_pages(self):
        self.assertEqual(window.start_url(["app"]), window.URL)
        self.assertEqual(window.start_url(["app", "habits"]), window.URL + "#habits")
        self.assertEqual(window.start_url(["app", "-psn_0_1234"]), window.URL)       # macOS launch argument
        self.assertEqual(window.start_url(["app", "javascript:alert(1)"]), window.URL)


class ServerFallback(unittest.TestCase):
    def test_starts_dashboard_when_none_is_running(self):
        d = Path(tempfile.mkdtemp())
        old = (config.DATA_DIR, config.DB_PATH, config.DASHBOARD_PORT, window.URL)
        try:
            config.DATA_DIR, config.DB_PATH = d, d / "w.db"
            config.DASHBOARD_PORT = free_port()
            window.URL = f"http://127.0.0.1:{config.DASHBOARD_PORT}/"
            self.assertFalse(window.server_up())
            self.assertTrue(window.ensure_server())        # this process started it
            self.assertTrue(window.server_up())
            self.assertFalse(window.ensure_server())       # already running: leaves it alone
        finally:
            config.DATA_DIR, config.DB_PATH, config.DASHBOARD_PORT, window.URL = old


class AppBundle(unittest.TestCase):
    def test_build(self):
        tmp = Path(tempfile.mkdtemp())
        frame = tmp / "Python.framework/Versions/3.13"
        interp = frame / "Resources/Python.app/Contents/MacOS/Python"
        interp.parent.mkdir(parents=True)
        interp.write_text("fake interpreter")
        repo = tmp / "repo"
        (repo / ".venv").mkdir(parents=True)
        (repo / ".venv/pyvenv.cfg").write_text(f"home = {frame}/bin\nversion = 3.13.1\n")
        (repo / "cliffhanger/assets").mkdir(parents=True)
        (repo / "cliffhanger/assets/HangTime.icns").write_bytes((REPO / "cliffhanger/assets/HangTime.icns").read_bytes())
        apps = tmp / "Applications"
        env = dict(os.environ, HT_REPO=str(repo), HT_APPS=str(apps))
        r = subprocess.run(["bash", str(REPO / "tools/build_app.sh")], env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

        app = apps / "HangTime.app/Contents"
        info = plistlib.loads((app / "Info.plist").read_bytes())
        self.assertEqual(info["CFBundleName"], "HangTime")
        self.assertEqual(info["CFBundleExecutable"], "HangTime")
        self.assertEqual(info["CFBundleIdentifier"], "com.pranav-ysv.hangtime")
        self.assertTrue((app / "Resources/HangTime.icns").exists())
        self.assertEqual((app / "MacOS/HangTime-python").read_text(), "fake interpreter")
        launcher = (app / "MacOS/HangTime").read_text()
        self.assertIn(f'PYTHONHOME="{frame}"', launcher)
        self.assertIn(f"{repo}/.venv/lib/python3.13/site-packages", launcher)
        self.assertIn("-m cliffhanger.window", launcher)
        self.assertTrue(os.access(app / "MacOS/HangTime", os.X_OK))

    def test_no_venv_no_app(self):
        tmp = Path(tempfile.mkdtemp())
        env = dict(os.environ, HT_REPO=str(tmp), HT_APPS=str(tmp / "Applications"))
        r = subprocess.run(["bash", str(REPO / "tools/build_app.sh")], env=env, capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse((tmp / "Applications/HangTime.app").exists())


class OwnWindowName(unittest.TestCase):
    def test_logged_as_hangtime(self):
        from cliffhanger import sensors
        old = sensors._run
        try:
            sensors._run = lambda cmd: "HangTime-python\ncom.pranav-ysv.hangtime\nHangTime\n"
            self.assertEqual(sensors.frontmost_window(), ("HangTime", "com.pranav-ysv.hangtime", "HangTime"))
            sensors._run = lambda cmd: "Safari\ncom.apple.Safari\nHome\n"
            self.assertEqual(sensors.frontmost_window()[0], "Safari")
        finally:
            sensors._run = old


if __name__ == "__main__":
    unittest.main()
