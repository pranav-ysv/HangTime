#!/bin/bash
# Double-click to set up (first time) and start HangTime.
# Keep this Terminal window open while it runs; close it or press Ctrl-C to stop.
cd "$(dirname "$0")" || exit 1

# If autostart is installed, it is already running: don't start a second copy.
if launchctl print "gui/$(id -u)/com.pranav-ysv.cliffhanger" >/dev/null 2>&1; then
  echo "HangTime already runs automatically (autostart is installed). Nothing to do."
  echo "Press Return to close."; read -r; exit 0
fi

PY="$(command -v python3.13)"
[ -z "$PY" ] && PY="/Library/Frameworks/Python.framework/Versions/3.13/bin/python3"

if [ ! -d .venv ]; then
  echo "First run: creating the Python environment..."
  "$PY" -m venv .venv || { echo "Could not create the environment."; read -r; exit 1; }
fi
source .venv/bin/activate
echo "Installing requirements..."
pip install -q -r requirements.txt || { echo "Install failed."; read -r; exit 1; }

echo "Running tests..."
python -m unittest -q || { echo "Tests failed."; read -r; exit 1; }

echo ""
echo "HangTime is starting. Look for the HangTime icon in the menu bar."
echo "If macOS asks whether Terminal may control System Events, click OK."
echo "Dashboard: http://127.0.0.1:8765/"
python -m cliffhanger
