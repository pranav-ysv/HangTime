# Cliffhanger

A personal habit tracker for macOS that watches instead of asking. It learns Pranav's
work habits from what his Mac is doing, measures how fast he gets back into a task
after a break, and tests whether leaving a "cliffhanger" (stopping mid-step, with a
note on the next step) makes that faster.

Status: **skeleton** (logger, breaks, cliffhangers, plain dashboard). The look and the
habit/automaticity model come next. See `docs/DESIGN.md`.

## Run it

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

## Privacy

- Everything stays in `data/cliffhanger.db` on this Mac. Nothing is sent anywhere.
- Window titles from password managers and private browsing windows are never stored
  (`cliffhanger/config.py`, `TITLE_BLOCKLIST_*`).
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

Built with AI coding tools (Claude) from Pranav's idea and direction.
