# Race control page

The Race control page shows the event's races: the race being run, every race that has run, and those
still to run. With the app's own timing, race control runs the race from here and the race bar above.
When another timing system runs the event, that system runs the race, and this page follows it.

The [Format page](./format) says what is meant to run. This page shows what ran and what is running.

This is the detail of every part of the page. If you want to start a race or correct a lap, read [Running a
race](../race-day/running-a-race) or [Fixing laps](../race-day/fixing-laps) instead.

## The strip of races {#strip}

The strip across the top lists every race of the event in running order, grouped by session, with each
round labelled. Each race is a chip in the look of its [state](./glossary#race-states): raced, next, ready,
waiting for its pilots, and so on. Sessions that [take turns](./format#taking-turns) are one group, with their names one above the other and
their races in the order they run. A warning mark on a chip means a check is about that race. A group
that repeats ends with a dotted chip of circling arrows, standing for the races still to be added; hover
over it to read which.

- **Click a race** to open it below the strip and in the side panel.
- **The arrows** beside the strip, or the left and right arrow keys once you've clicked a race in it,
  step to the race before or after.
- **Jump to now** comes back to the race the race bar names: the race being run, or else the next to
  run. The page opens there.

## The race {#race}

What shows under the strip depends on the race:

- **A race race control runs or ran:** its timeline, one lane per pilot, or the table of its laps.
- **Another timing system's race while it runs:** each pilot's position on track, laps, last lap and
  best lap. Once it finishes, its results show instead.
- **Any other race that has run,** from another timing system or typed in: its results, lap by lap,
  ranked by its slot's rules. There is no timeline, because race control has no signal for it. **Edit results** corrects them, and the history under them brings back
  any earlier version.
- **A race still to run:** what it waits on, and who flies it, each pilot with their channel.

A pilot's place on this page, the **Track** column and the badge on a lane, is their **position on
track**: most laps, then whoever crossed the line first, as the overlays' badge shows it. It isn't the
result. In a race to a number of laps the two agree at the flag; in qualifying they can differ, as a
pilot flying more laps leads on track without having the best laps. The result is the slot's ranking:
its **won by** names who ranked first. The list in the side panel is headed **On track** while the race
runs, and **Results** once it is finalised, when it shows the result.

### Changing a pilot's channel {#changing-a-channel}

When Lapstream does the timing, you can put a pilot on another channel at any time before their race starts.
Open the race in the strip, or use the pilot's lane if the race is the one about to start, and click the channel
beside their name. The menu shows which channels are free and who has the others. If you choose one that another
pilot has, the two pilots swap.

The change is for every race that line-up still has to run, not only the one you have open, so remember to tell
the pilots. It stays until you change it again. Once the line-up's race has started, you have to wait until
that race is finalised before you can change its channels again.

For the race about to start, the same menu has the pilot's **timer slot**. That is the part of the timer that
listens to them, and changing it doesn't change their channel. See [If one timer slot gives
trouble](../timer/levels#in-use).

## A race's slot {#slot}

The side panel shows the race's place in the running order: its name, its session and where it stands.
For a line-up that races more than once, such as a final run until someone has won or a qualifying heat
every round, **Every run** lists each of its races in order, with its winner.

### Races that ran {#races-that-ran}

The app counts each finished race as the race still to run whose pilots match exactly, in any session, so
a race run out of turn, or flown before you switched session, still lands where it belongs. Qualifying's
heats come round every round with the same pilots, so the timing system's round number picks between
them. A race whose pilots match no race counts as the next one in the running order, with a check. A race
flown again straight after the first attempt, by the same pilots, joins that attempt, and the newer one
counts. When the next race has the same pilots too, as a final's runs do, the timing system's name and
numbers for the race decide: the same race flown again is a re-run, and a new race is the next one. A
race is shown live in the place it will count.

The side panel lists every race in the slot, the one that counts first and the rest newest first, each
timed or typed in, with its winner. Click one to open it. While another of them is open, **What counts**
shows the counting race's finishing order. If something went wrong, correct it here:

- **Count this** makes a race count, marked **Picked by hand**. It keeps counting even if a newer race
  joins later, until you choose another; a check tells you when one does.
- **Move…** puts the race that is open in another slot, for a race counted in the wrong place. It
  lists the slots that can take it, likeliest first: by how many of its pilots they share, then those
  holding no timed race, then one holding a typed-in race that agrees with it, then those nearest where
  it flew. Each shows its pilots, those who flew this
  race in bold, and you can search by a race's name or a pilot's. Choosing one shows what the move
  would change: the races that move, which race counts in each slot it touches, and which race is
  next. **Bring the races after it too** is for a session out by a round, such as after a late start:
  the timed races after it in its session move the same number of places, and typed-in races stay.
  **Put here** makes the move and opens the race where it went. **Undo**, in the side panel, puts
  every race back as it was, until you close it.
- **Take out** takes the race that is open out of the slot. It then counts nowhere, with its
  corrections, until it is put in a slot. If other attempts at the race are still there, the newest of
  them counts instead.
- **Not a race** is for test laps the timing recorded during setup and the like. See [A race in no
  slot](#race-in-no-slot).
- **Enter results by hand** is for a race the timing missed. It opens a blank sheet with the race's
  pilots; saving makes a typed-in race here, numbered as race control would number it. As the newest
  race it counts, unless a race is picked by hand. It's offered once the race's pilots are known, and not
  for a race that won't run. If the race was timed too, a check warns when the two finish in different
  orders.

The checks about the slot are listed under it. One whose cause can rightly stand has **Dismiss**: it
stays dismissed until the slot's races change. Two watch for re-runs. One is raised on every race flown
again, in case it was really the next race. The other is raised on a race numbered like a race that has
already run in another place, such as a re-run flown after other races; its **Count it as** button
makes it that race's re-run.

Two checks have a fix rather than Dismiss, and go once it is done. One is raised when, for some pilots,
the timing system's lap count doesn't match the laps it listed: it voided or credited a lap without
saying which, so edit the race's results to get the times right. The other is raised while a race judged
in advisory mode has penalties to enter in the timing system: tick each off under the race's results once
it's entered.

Two say where a race went. One is raised on a race that counts in a different session from the one that
was active when it flew: the session wasn't switched. The other is raised when a race skipped races still
to run, such as the first race after a late start, R2 H1 when R1 H1 was due. If the race went too far
ahead by mistake, move it to the race it really was, and the running order carries on from there.

## Running the event {#running}

The event is run from here, where its races are: which sessions are active, when open rounds end, a race
moved up to run next, locking a session's results, and a locked line-up whose pilots changed. The [Format page](./format#running)
shows which sessions are active and where one stopped, but changes neither.

A session's controls are in its own side panel: click its name in the strip, at its left edge.
**Close**, or choosing a race, goes back to the race's slot.

### Set active {#set-active}

Makes this the session that races count towards. When a race finishes in the timing system, it goes into
the active session. Setting a new one replaces the last. The active session is marked **Active**.

Sessions that [take turns](./format#taking-turns) are active together, so the button is **Set both active**, or **Set all active** for three or
more. Each race counts in its own session, and you don't change anything between turns.

### Stop after this round, Stop now and Carry on {#stopping}

Open rounds carry on until you end them, and these buttons do that. Stopping a session is what makes its
ranking final, so that the next stage can start.

- **Stop after this round** lets the round in progress finish, and no new round starts.
- **Stop now** ends the session where it is, and the other races in the round won't run. Use it when you
  run out of time. Their chips are struck through, as races that won't run.
- **Carry on** undoes either of them.

Where sessions take turns, stopping one doesn't stop the others. They carry on without it, so stop each one when it has had enough
rounds.

### Lock results and Unlock results {#lock-results}

**Lock results** stops anything from changing the results of a session. You can use it once the session has no
races left to run, so stop any open rounds first. Before you do, [give pilots time to question their
results](../race-day/fixing-laps#questions).

While the results are locked:

- you can open the session's races, but you can't correct, move or take out any of them;
- a setting that would change the results is refused, on the Format page and on the Events page;
- the line-ups that the results fill are locked too, with each pilot's channel, so you can read them out;
- the session has a padlock beside its name in the strip.

The side panel shows who locked the results and when. **Unlock results** lets you change them again. The line-ups
stay locked, so if a correction changes who should be in one, you [choose what to do](#late-changes).

### Run this next {#run-this-next}

A race still to run in an active session has **Run this next** in its side panel. It moves the race up
to run next, for example if a pilot in the next race needs more time for a repair. The race moved up
shows a pin in the strip, and **Put it back in order** in its side panel undoes it.

The running order doesn't go back for a race it has moved past. That race shows **Skipped**, and only
runs if you choose **Run this next** on it.

A race moved up is a detour. Once it has run, the order carries on from where it was, and any other race
it had moved past stays **Skipped**.

### Use the new line-up and Keep this one {#late-changes}

A late ruling can change the ranking above a [locked](./format#locked-line-ups) line-up, so the pilots who
should be in it no longer match the pilots who are. The app doesn't reshuffle anyone without asking. The
race still to run that uses the line-up gets a warning mark in the strip, and its side panel says, under
its checks, who is now in and who is now out, with two choices:

- **Use the new line-up** takes the new pilots, and leaves the line-up unlocked.
- **Keep this one** keeps the pilots as they are.

If the line-up has already raced, its pilots can't change, so only **Keep this one** works. When every
race of the line-up has run, the choice is on its last race.

## A race in no slot {#race-in-no-slot}

A race taken out of its slot, or one that fitted none, **counts nowhere**: nothing scores it until it is
put in the race it was. While any race counts nowhere, the side panel lists them under **Races that
count nowhere**, whichever race is open, each with when it ran. Click one to open it.

A race in no slot has **no ranking**: a race is its pilots and their times, and the slot it fills
gives it the rules it's ranked by. So its results list its pilots by callsign, with no place and no
best-laps figure, it isn't judged, and the race recap overlay stays on the last race in a slot. Put in
a slot, it's ranked by that slot's rules, whatever rules the slot it came from had.

Opened, it lights no race in the strip, and the side panel shows its **best guesses**: the three slots
likeliest to be the race it was, in the order Move… lists them. Each shows the evidence for it: its
pilots, those who flew this race in bold, and how far it is from where the race flew. A slot that holds
a race typed in, say during an outage, shows the two side by side, place by place, with any pilot, laps
or time that differs marked. **Match** puts the race in that slot, with **Undo** as for a move.
**Move…** puts it anywhere else, as for a race in a slot, but brings no races after it.

**Not a race** keeps a race on record but out of everything: nothing lists it, scores it or learns from
it, and Judging's queue skips it. The race being run can't be marked. The races marked Not a race are
folded away in the side panel under **Not races**. **Undo** on one makes it a race again, counting
nowhere until it is moved to its slot.
