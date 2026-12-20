#!/bin/bash
# Double-click to stop Cliffhanger from starting at login. Your data in data/ is kept.
LABEL="com.pranav-ysv.cliffhanger"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo "Autostart removed. Cliffhanger is stopped; your data is untouched."
echo "Press Return to close."
read -r
