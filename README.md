<img src="docs/logo-512.png" width="96" alt="HangTime logo: a ring of rope with a weight hanging from it">

# HangTime

*(Formerly Cliffhanger.)*

A personal habit tracker for macOS that watches instead of asking. It learns Pranav's
work habits from what his Mac is doing, measures how fast he gets back into a task
after a break, and tests whether leaving a "cliffhanger" (stopping mid-step, with a
note on the next step) makes that faster.

Status: **skeleton** (logger, breaks, cliffhangers, plain dashboard). The look and the
habit/automaticity model come next. See `docs/DESIGN.md`.

## Features

- **Accounts** on this Mac (sign up, sign in, 13+). Passwords are stored only as salted hashes.
  The tracker records for whoever signed in last. Every row carries a user id, so accounts can
  sync to a server later without restructuring.
- **Overview**: what happened after each break, where time went, time to refocus with vs. without
  a cliffhanger, and work vs. distraction time.
- **Habits** you define ("20 min on canvas.ncssm.edu between 6 and 10 pm"), recognised
  automatically each day, with consistency, usual start time and its spread.
- **Work & distraction** labels for apps and websites. Settling into a distraction after a
  break doesn't count as getting back to work.
- **"Away, or still here?"** When the screen sat on one page with no input and the Mac stayed
  awake, the menu bar asks. "Still here" removes the false break.
- **Weekly recap** (Sunday evening notification) with a 4-question automaticity check-in (SRBAI).
- **Places**: home vs. dorm comparison.
- **Export / delete** your data or account; **dark mode**.

## Run it

**Normal use:** double-click `Install Autostart.command` once. HangTime then starts by
itself at login (no Terminal window) and restarts if it crashes. `Uninstall Autostart.command`
undoes that. Logs go to `data/app.log`.

**Its own window:** install and update also build `~/Applications/HangTime.app` (the "h" icon).
It opens the dashboard in its own window instead of a browser tab; the menu bar's
"Open dashboard" opens it too. `tools/build_app.sh` explains how it is put together.

**By hand** (for development):

```bash
cd ~/Projects/cliffhanger
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m cliffhanger            # menu bar + logger + dashboard
```

The first run asks macOS for permission for Terminal to see window titles
(System Settings > Privacy & Security > Accessibility, and Automation > System Events).

Other modes:

```bash
python -m cliffhanger logger     # print each sample in Terminal (testing)
python -m cliffhanger dashboard  # dashboard only
python -m unittest -v            # tests
```

Dashboard: http://127.0.0.1:8765/

## What it measures after a break

- **Time to settle:** from coming back until he stays on one task (same website, or same
  document) for 3 minutes without switching.
- **Switches:** how many times he hops between tasks in the first 5 minutes back.
- **Back on that task?** whether the task he settled on is the one he left, or the one his
  cliffhanger named.

Breaks with a cliffhanger are compared with breaks without one.

## Privacy

- Everything stays in `data/cliffhanger.db` on this Mac. Nothing is sent anywhere.
- Window titles from password managers and private browsing windows are never stored
  (`cliffhanger/config.py`, `TITLE_BLOCKLIST_*`).
- In browsers only the website's domain is stored (`docs.google.com`), never the full address.
  Sites can be excluded entirely with `SITE_BLOCKLIST` in `config.py`.
- Networks are stored as a hash of the router's address, not the address itself.
- "Pause logging" in the menu bar stops recording at any time.

## Layout

```
cliffhanger/
  config.py        every tunable number, with the reason for it
  sensors.py       reads the Mac: front app/window, idle time, network, power
  privacy.py       drops titles that should never be stored
  store.py         SQLite database
  logger.py        the 5-second loop + live away/back detection
  sessions.py      samples -> work blocks and breaks
  resume.py        resumption lag (time to get back into the task)
  analysis.py      puts it together; cliffhanger vs. no cliffhanger
  menubar.py       the menu-bar app
  dashboard/       local web dashboard
tests/             tests on made-up data
docs/DESIGN.md     the science, the plan, and the decisions that are Pranav's
```
