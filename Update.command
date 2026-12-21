#!/bin/bash
# Double-click after new code arrives. Syncs this folder's Git record with GitHub
# (without touching your files), runs the tests, and restarts HangTime.
cd "$(dirname "$0")" || exit 1
LABEL="com.pranav-ysv.cliffhanger"

if [ -d .git ]; then
  git fetch -q origin main 2>/dev/null
  if [ "$(git rev-list --count origin/main..HEAD 2>/dev/null)" = "0" ]; then
    git reset -q origin/main          # moves the Git record forward; files on disk are not changed
  else
    echo "Note: this folder has commits that aren't on GitHub yet, so Git was left alone."
  fi
  echo "Files that differ from GitHub (empty means up to date):"
  git status --short
fi

echo "Running tests..."
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python -m unittest -q || { echo "Tests failed, so HangTime was not restarted."; read -r; exit 1; }

echo "Building the HangTime app..."
bash tools/build_app.sh || echo "  (Couldn't build it; the dashboard still opens in the browser.)"

if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then
  launchctl kickstart -k "gui/$(id -u)/$LABEL" && echo "Restarted. Look for the HangTime icon in the menu bar."
  echo "Open the HangTime app from Applications (or Cmd-Space, type HangTime)."
else
  echo "Autostart isn't installed: double-click 'Install Autostart.command' instead."
fi
echo "Press Return to close."
read -r
