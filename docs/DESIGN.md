# HangTime: design notes

(Called Cliffhanger until December 2026. The "cliffhanger" is still the name of the
note you leave before a break.)

## The question

Can a laptop tell, without being asked, when one of my habits has become automatic,
and does stopping mid-task before a break help me get back in faster?

## Why it is not "another habit tracker"

Most habit apps count check-marks and send reminders. Research says that misses the point:

- Reminders help repetition but can get in the way of the habit becoming automatic;
  cues from routine events work better (Stawarz, Cox & Blandford, CHI 2015).
- Habit means behavior predictably triggered by context, not just frequency. A 2023
  PNAS study (Buyalskaya et al.) used machine learning to find, per person, which context
  variables predict a behavior, and traced habit formation as that predictability rising.
  Gym habits took months, handwashing weeks.
- Habits survive a move only when their cues come along (Wood, Tam & Guerrero Witt 2005),
  which matters for someone living in a dorm on weekdays and at home on weekends.
- Interrupted tasks pull people back to finish them (the Ovsiankina effect, confirmed in a
  2025 meta-analysis), and cues available before an interruption shorten the time to
  restart (Altmann & Trafton). That time is called the resumption lag.

Existing "where was I" tools (Atheno, Cuewake, Where Was I?) save a note and tabs.
None measures whether it actually helped. HangTime measures the resumption lag on
every break, so it can compare breaks with and without a cliffhanger.

## Phases

1. **Skeleton (now).** 5-second logger, breaks and work blocks, cliffhanger prompt and
   return reminder, passive resumption lag, plain dashboard.
2. **Habits.** Detect recurring behaviors from the log (e.g. "Calculus in Firefox after
   dinner, at the dorm"). Weekly 4-question automaticity check-in (the SRBAI).
3. **Automaticity model.** For each habit, a model predicts "will it happen in this hour?"
   from context (hour, weekday, place, preceding app, did it happen yesterday).
   How well it predicts, over a rolling window, is the automaticity curve.
   Compared with the weekly check-in to see if the two agree.
4. **Home mode.** When the network changes to home, show which habits usually
   break there and help attach them to new cues.
5. **Growth.** Months-long view: curves, graduated habits, resumption lag trend.
   Reminders fade as a habit's predictability rises.

## Decisions that are Pranav's to make

These shape what the app concludes, so he should decide them and be able to defend them:

- What counts as "away" (now: 2 minutes without input) and as a real break (2 minutes).
- What counts as "back in the task" (now: same app and at least half the window-title words).
- Which context signals the habit model may use.
- What predictability level counts as "automatic", and whether to trust the model or the
  check-in when they disagree.

## Honest limits

- The automaticity model needs weeks of data before it means anything.
- The logger only sees the Mac. Habits away from the laptop are invisible to it.
- Window titles are a rough stand-in for "the task".
