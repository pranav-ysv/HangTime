#!/bin/bash
# Double-click once to connect this folder to github.com/pranav-ysv/cliffhanger.
# Safe to run: it changes no files, only adds the Git link.
cd "$(dirname "$0")" || exit 1

if [ -d .git ]; then
  echo "Already linked to:"; git remote -v
else
  git init -q -b main
  git remote add origin https://github.com/pranav-ysv/cliffhanger.git
  git fetch -q origin main || { echo "Could not reach GitHub."; read -r; exit 1; }
  git reset -q origin/main          # link to the GitHub history; files on disk stay as they are
  git branch -q -u origin/main main
  echo "Linked to github.com/pranav-ysv/cliffhanger"
fi
echo ""
echo "Files that differ from GitHub (empty means everything matches):"
git status --short
echo ""
echo "Press Return to close."
read -r
