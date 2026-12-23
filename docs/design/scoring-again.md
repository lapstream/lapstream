# Scoring a flown race again

The numbered parts are in the order they are built. All four are built.

A race keeps the rules it was flown with (`race.rules` in its log) until it is scored again: the laps, time limit, time to finish a
lap and minimum lap. Changing one of them on the event, a ranking group or a bracket is for the races still to
run. When the setting was wrong, the races already flown may be wrong too, and putting each lap right by hand is slow.
Scoring a race again takes the rules its group has now.

The case it is designed for: the minimum lap is 10 seconds in qualifying and a fast pilot laps in 9.5, so
every other pass is thrown away. It is noticed in round 3, when it has already happened in rounds 1 and 2 and
moved the pilots who qualify at the top.

## 1. Noticing it

The `long-lap` check alone may catch the two laps that became one, but not once most of the field is affected, as
the usual lap has then doubled too. So there is a check of its own, `left-out-lap`
([`race-control.md`](race-control.md), "The checks"): a pass that was `too-soon` but
looks like a lap. A drone lingering by the timer gives passes too soon as well, and those are what the minimum
lap is for, so the check asks that it be at least half the race's usual lap, as `short-lap` has it, from the pilot's
counted passes on both sides (`server/services/timing/leftOutLaps.js`).

- **The usual lap has the left-out passes put back,** for every check on a lap, so that a field of doubled laps can't
  hide the fault. One within half the minimum lap of the pass before isn't put back, or a double crossing on
  each lap would halve it.
- **Both sides, because of laps set by hand.** A pass the race director counts holds the minimum lap before it and after it
  ([`race-control.md`](race-control.md), "The rules"), so counting one of these can leave out the passes beside it.
  They are flagged in their turn, so working down the list ends with every lap counted. Scoring again (part 2) is
  the way to do it in one go.
- **The long lap it leaves isn't listed as well,** being the same fault.
- **Tried on recorded races:** a drone lingering gave passes 0.3 to 2.7 seconds after the last, with usual laps of 12 to 14
  seconds, and none is flagged. Scored with a minimum lap just over their typical lap, the laps lost are.

It is worded with both figures: "KPV: the pass at 0:43.50 was left out. It is 9.50 after the last one, and the minimum lap
is 10.00. It may be a real lap." A click goes to the pass, where **Count it as a lap** is.

## 2. Finding the other races

Saving a new value for one of the four rules, wherever it is set, saves it for the races still to run, as now. If
races have been flown under another value, the server then works out what scoring them again would do, and a
dialog lists the ones that would change:

- each with what changes for each pilot, such as laps gained or lost, and a tick box, ticked;
- the group's places that would move, from and to;
- how many more were flown with the old value and wouldn't change;
- **Score these again** and **Leave them as they are**.

It opens only when a race would change. The places are worked out again as races are ticked and unticked.

- **How it is worked out** (`server/services/timing/scoringAgain.js`): the races are scored again and the format
  evaluated in the database, and then it is all taken back (`raceStore.tryOut`), so the list can't differ from what
  scoring them does.
- **A save says which groups' rules it changed,** of those with flown races (`rulesChanged`), and the page then asks
  what that would do. The save itself doesn't wait on reading every race's log.
- **Only the race that counts in each slot,** and only races race control ran, which have a log.
- **Not a race still waiting for Finalise,** which is finalised by the rules it was flown with, as it has no result to change yet. Part 3 is
  the way to it afterwards.

- **Never on its own.** Results may already have been announced, so a flown race changes only when the race
  director says so.
- **All four rules are taken,** not only the one just changed, so a race is always on one set of its group's rules.
- **The channels and the countdown aren't scored by,** so changing those asks nothing.

## 3. Coming back to it

A race left as it was, which would come out differently under its group's rules now, says so in its side panel on
Race control, with a button to the same list (`raceControl/RaceDiffers.jsx`).

- **The list is the whole group's,** as a setting wrong for one race was wrong for the others flown with it.
- **Only a race that counts in its slot,** and has been finalised.
- **It is asked of the one race** (`GET /api/events/:id/scoring-again/:heatId`), so opening race after race doesn't read
  every log of the group while another race may be running.
- **Asked when the race is opened and after each change to it.** A setting changed in another window while it is open shows
  the next time it is opened.
- **Undoing a race scored again brings it back,** as the race is then on its old rules once more.

## What scoring again keeps

- **The race director's changes** stand: they are decisions over the timer's crossings, which scoring never alters.
- **A result typed in** still overrides the race.
- **It is a change like any other,** a line in the race's log with who made it, holding the rules taken, so Undo takes
  it back and the race's **Changes** list shows it.
- **The slot it is in,** wherever it has been moved to since it was flown, as with any change after the race.

## What can be recovered

| Change | What the log has |
|---|---|
| Minimum lap, either way | Every pass, counted or not |
| Fewer laps, or less time | Every pass |
| More laps, or more time | Passes made after the race closed, up to Finalise. The timer goes on reporting until then, but the pilots may have stopped flying |

A race ended with End Race still ends there, whatever the rules. Any other ends where its new rules end it, so a lap can be
added by hand up to there. More laps or more time can also count a pass made on the
way in to land, which is another reason to show the changes first.

## Line-ups that follow

A ranking that moves carries on into the draws below it as after any late correction: a line-up that isn't locked
follows, and a locked one is flagged for the race director to choose **Use the new line-up** or **Keep this one**
([`format-graph.md`](format-graph.md), "Rules").

## 4. Locking a session's results

Pilots are given time to question their qualifying results, as the guide advises. When it is up, nothing should
move them. Locking a line-up holds the pilots in a final, not the results behind it.

**Lock results**, on a session on Race control once it has no race left to run, refuses anything that would change its
rankings until **Unlock results**:

- a change to a race's laps, a result typed in, a penalty, and scoring it again;
- counting, moving or taking out one of its races, or running another in it;
- a setting of the format or the event that would move its results.

Each lock and unlock is kept with who did it and when (`results_locks`).

- **By hand, not after a set time,** so a question still being looked at isn't cut off.
- **"Lock", not "finalise" or "final":** Finalise records one race, which can still be corrected, and a final is a race.
  Locked already means kept as it is.
- **It took over from the Lock line-ups button.** What that button guarded against was mostly a late
  correction, which locked results refuse. Locking a session's results also locks the line-ups they fill, with their
  channels, so they can be read out straight away. A line-up filled from several sessions locks once all their results are.
- **A line-up still locks by itself** when its first race starts, and the race director can still withdraw or move a pilot by hand.
- **Unlocking leaves the line-ups locked,** as they may have been read out. A correction that changes one flags it, for the race
  director to choose, as any late correction does.
- **It is a step towards results being declared final,** which judging and the commentary wait for (`TODO.md`, "A race's
  result is never declared final").

How they are held:

- **A correction to a race is refused before it is made** (`raceStore.refuseLockedRace`), as it may write to the race's log.
- **A change to the format or the event is made, compared and taken back** if a ranking, a race's result or a race left to run in a
  locked session differs (`services/resultsLock.js`, `guarded`). A list of the settings that can move a ranking would have to be
  kept up with, and would refuse changes that move nothing: a new minimum lap for the finals is fine.
- **A race the order moved past doesn't stop a session locking,** as it only comes back by hand. It can't be run once the results
  are locked.
- **Another timing system's late changes to a locked race are left out,** and its re-run of one counts nowhere, for the race
  director to see.
- **Locked races aren't offered to score again,** whatever setting changes.
