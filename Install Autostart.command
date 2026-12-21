#!/bin/bash
# Double-click once. After this, HangTime starts by itself at login, runs with no
# Terminal window, and restarts if it ever crashes. (Quit from the menu bar stops it
# until the next login.) To undo: double-click "Uninstall Autostart.command".
cd "$(dirname "$0")" || exit 1
DIR="$(pwd)"
LABEL="com.pranav-ysv.cliffhanger"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UIDN="$(id -u)"

# 1. Link this folder to GitHub (first time only; changes no files)
if [ ! -d .git ]; then
  echo "Linking this folder to github.com/pranav-ysv/cliffhanger..."
  if git init -q -b main && git remote add origin https://github.com/pranav-ysv/cliffhanger.git \
     && git fetch -q origin main && git reset -q origin/main && git branch -q -u origin/main main; then
    echo "  linked."
  else
    echo "  could not link to GitHub (continuing anyway)."
  fi
fi

# 2. Python environment and tests
PY="$(command -v python3.13)"
[ -z "$PY" ] && PY="/Library/Frameworks/Python.framework/Versions/3.13/bin/python3"
[ -d .venv ] || "$PY" -m venv .venv || { echo "Could not create the environment."; read -r; exit 1; }
echo "Installing requirements..."
.venv/bin/pip install -q -r requirements.txt || { echo "Install failed."; read -r; exit 1; }
echo "Running tests..."
.venv/bin/python -m unittest -q || { echo "Tests failed, so nothing was installed."; read -r; exit 1; }

echo "Building the HangTime app..."
bash tools/build_app.sh || echo "  (Couldn't build it; the dashboard still opens in the browser.)"

# 3. Stop any copy already running (for example one started from Terminal)
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null
pkill -f "m cliffhanger" 2>/dev/null
sleep 1

# 4. Register it with macOS as a login item
mkdir -p "$HOME/Library/LaunchAgents" "$DIR/data"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$DIR/.venv/bin/python</string>
    <string>-m</string>
    <string>cliffhanger</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>PYTHONUNBUFFERED</key><string>1</string>
  </dict>
  <key>StandardOutPath</key><string>$DIR/data/app.log</string>
  <key>StandardErrorPath</key><string>$DIR/data/app.log</string>
</dict>
</plist>
EOF
launchctl bootstrap "gui/$UIDN" "$PLIST" || { echo "macOS refused to start it."; read -r; exit 1; }

echo ""
echo "Done. HangTime now runs on its own: look for the HangTime icon in the menu bar."
echo "Open the HangTime app from Applications (or Cmd-Space, type HangTime). Drag it to the Dock to keep it."
echo ""
echo "macOS will now ask a few questions about 'Python' (that is HangTime):"
echo "  - 'Python wants to control System Events'  -> OK"
echo "  - 'Python wants to control Safari'         -> OK"
echo "  - If it opens Accessibility settings, turn Python ON."
echo ""
echo "You can close this window. Press Return to close."
read -r
