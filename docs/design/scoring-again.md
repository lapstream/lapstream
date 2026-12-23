# Scoring a flown race again

**Not built yet.** The numbered parts are in the order they are to be built.

A race keeps the rules it was flown with (`race.rules` in its log): the laps, time limit, time to finish a
lap and minimum lap. Changing one of them on the event, a ranking group or a bracket is for the races still to
run. When the setting was wrong, the races already flown may be wrong too, and today each lap has to be put right
by hand. Scoring a race again takes the rules its group has now.

The case it is designed for: the minimum lap is 10 seconds in qualifying and a fast pilot laps in 9.5, so
every other pass is thrown away. It is noticed in round 3, when it has already happened in rounds 1 and 2 and
moved the pilots who qualify at the top.

## 1. Noticing it

Nothing says a pass was left out for the minimum lap. The `long-lap` check may catch the two laps that became one,
but not once most of the field is affected, as the usual lap has then doubled too.

A new check, `left-out-lap` ([`race-control.md`](race-control.md), "The checks"): a pass that was `too-soon` but
looks like a lap. A drone lingering by the timer gives passes too soon as well, and those are what the minimum
lap is for, so the check compares the time since the pilot's last counted pass with the race's usual lap: at least half of
it, as `short-lap` has it. The usual lap for this one is worked out with the left-out passes put back, so
that a field of doubled laps can't hide the fault. To be tried against recorded races before it is settled.

It is worded with both figures: "Pilot's pass at 0:41 was left out: 9.5 seconds after the last one, and the minimum
lap is 10."

## 2. Finding the other races

Saving a new value for one of the four rules, wherever it is set, saves it for the races still to run, as now. If
races have been flown under another value, the server then works out what scoring them again would do, and a
dialog lists the ones that would change:

- each with what changes for each pilot, such as laps gained or lost, and a tick box, ticked;
- the group's places that would move, from and to;
- how many more were flown with the old value and wouldn't change;
- **Score these again** and **Leave them as they are**.

It opens only when a race would change.

- **Never on its own.** Results may already have been announced, so a flown race changes only when the race
  director says so.
- **All four rules are taken,** not only the one just changed, so a race is always on one set of its group's rules.
- **The channels and the countdown aren't scored by,** so changing those asks nothing.

## 3. Coming back to it

A race left as it was, which would come out differently under its group's rules now, says so in its side panel on
Race control, with a button to the same list.

## What scoring again keeps

- **The race director's changes** stand: they are decisions over the timer's crossings, which scoring never alters.
- **A result typed in** still overrides the race.
- **It is a change like any other,** a line in the race's log with who made it, holding the rules taken, so Undo takes
  it back and the race's **Changes** list shows it.

## What can be recovered

| Change | What the log has |
|---|---|
| Minimum lap, either way | Every pass, counted or not |
| Fewer laps, or less time | Every pass |
| More laps, or more time | Passes made after the race closed, up to Finalise. The timer goes on reporting until then, but the pilots may have stopped flying |

A race ended with End Race still ends there, whatever the rules. More laps or more time can also count a pass made on the
way in to land, which is another reason to show the changes first.

## Line-ups that follow

A ranking that moves carries on into the draws below it as after any late correction: a line-up that isn't locked
follows, and a locked one is flagged for the race director to choose **Use the new line-up** or **Keep this one**
([`format-graph.md`](format-graph.md), "Rules").

## 4. Locking a session's results

Pilots are given time to question their qualifying results, as the guide advises. When it is up, nothing should
move them, and today nothing stops that: locking a line-up holds the pilots in a final, not the results behind it.

**Lock results**, on a session once it has no race left to run, refuses anything that would change its rankings until
**Unlock results**:

- a change to a race's laps, a result typed in, and scoring it again;
- counting, moving or taking out one of its races;
- the scoring settings of its groups.

Each lock and unlock is kept with who did it and when.

- **By hand, not after a set time,** so a question still being looked at isn't cut off.
- **"Lock", not "finalise" or "final":** Finalise records one race, which can still be corrected, and a final is a race.
  Locked already means kept as it is.
- **Apart from locking line-ups.** One holds results, the other who flies in a race.
- **It is a step towards results being declared final,** which judging and the commentary wait for (`TODO.md`, "A race's
  result is never declared final").

**Open: whether the Lock line-ups button is still needed then.** It can only be used once a line-up's pilots are settled, and
what it guards against is mostly a late correction above, which locked results refuse. What would be left is
holding the other pilots' channels when one withdraws. A line-up would still lock as its first race starts.
