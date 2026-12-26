# Fixing laps

Every timer makes a mistake now and then. A drone flies over the top of the gate and its lap isn't counted, or a signal from somewhere else adds a lap that
nobody flew. This page shows how to find those laps and put them right, for races that Lapstream times itself.

You can't do any damage here. A correction changes only what **counts**. What the timer recorded is always kept, and every change can be undone.

## Finding laps that look wrong {#checks}

You don't need to read through every lap. Lapstream compares each one with the usual lap for that race, and lists any that stand out under **Checks**, on the
right of the **Race control** page.

![A check that says: Vortex, lap 2 is 1:12.30, against a usual lap of 36.40. A crossing may have been missed. Under it is a Mark as fine button](/images/missed-lap-check.png){width=560}

| What the check says | What has probably happened |
|---|---|
| A lap is **much longer** than usual | The timer missed a pass, so two laps were counted as one. Or the pilot crashed and carried on. |
| A lap is **under half** the usual lap | Something that wasn't a real pass was counted, and split one lap into two. |
| A pass **was left out** | It came sooner than the minimum lap allows, but it looks like a real lap. The minimum lap is probably too long. See [When real laps are left out](#left-out-laps). |
| A pilot **didn't finish** | They crashed, or the timer missed their last pass. |

Click a check to go straight to the lap. A check is only a suggestion, so look before you change anything. If the lap really was slow, click **Mark as fine**.
Lapstream then stops counting it as something to look at.

## Adding a missed lap {#add-a-lap}

When a pass is missed, two laps run together, and the lap time is about twice what it should be. Here is Vortex's lap from the check above. The lap time is in amber.

![Vortex's lane: a lap of 1:12.30 with a small peak in the middle of it, which stays below the dashed line and has no flag](/images/missed-lap.png)

In the middle of the long lap there is a small peak that doesn't reach the dashed line. That is the missing pass. The drone was probably high or wide of the timer,
so its signal was weaker.

To put it back:

1. Click **Add a lap** above the lanes, or press **A**.
2. Click the small peak in the pilot's lane.

![The same lane with the pass added: a purple flag marked L2 with a star, and laps of 36.60 and 35.70 on either side](/images/missed-lap-added.png)

The long lap is now two normal ones. The new flag is purple and has a star, which means that it was **timed by hand** and not by the timer. The lap counts in just the
same way as any other.

You don't have to click the exact top of the peak. **Snapping**, the button with a magnet on it, is on to begin with, and moves the flag to the top for you.

### If there is no peak to click {#no-peak}

Sometimes there's nothing to see, for example if the pilot's video transmitter failed just before the line. If you know from a video, or from someone with a stopwatch, when
they crossed, you can still add the lap:

1. Click the **Snapping** button, or press **N**, to turn it off. The flag then stays exactly where you put it.
2. Add the lap as before, at the right time.
3. Turn **Snapping** on again.

It is often easier to type the time instead. See [Using the table](#table).

If you can't tell when the pilot crossed, or whether they did, think before adding anything. A made-up time can change who goes through to the next stage.

## When real laps are left out {#left-out-laps}

The **minimum lap** stops a drone that lingers near the timer from being given extra laps. If it is longer than your fastest pilot's lap, it throws away
real laps too. With a minimum lap of 10 seconds, a pilot who laps in 9.5 loses every other one.

To put it right, lower the minimum lap. It is on the [Events page](../event/events#details), unless the ranking group or bracket has
[its own](../reference/format#group-race-control). The new setting is for the races still to run. If it would also change races that have already been
flown, Lapstream lists them, with the laps each pilot would gain or lose and the places that would move:

- **Score these again** works out the ticked races again with the new setting. Untick any that you want to leave.
- **Leave them as they are** keeps every result as it is.

Look through the list before you decide, especially if you have already announced the results. Any laps that you corrected by hand stay as you left them.
If you change your mind about a race, open it on the **Race control** page and click **Undo**.

You can also leave the races for now and come back to them. A race that would come out differently says so under **Settings changed since** when you
open it on the **Race control** page. Click **See what would change** to open the list again.

Races whose results are [locked](#questions) are left out of the list, and keep the settings they were flown with.

The same list appears when you change the time limit, the time to finish a lap or the race distance. A longer race can only gain the laps that the pilots
flew before you clicked **Finalise**.

If only one or two laps are affected, you can count them by hand instead:

1. Click the check. The pass is selected, and the panel on the right says why it wasn't counted.
2. Click **Count it as a lap**.
3. Do the same for the next one, until there are none left in the list.

The list can grow before it shrinks. The minimum lap still applies on both sides of a pass that you count, so the passes next to it may be left out in their
turn. Carry on, and every lap is counted by the end.

## Removing a lap that wasn't flown {#remove-a-lap}

A false pass splits one lap into two short ones. Here Ghost has a flag in the middle of a lap, and the time before it, in red, is far too short.

![Ghost's lane with a lap of 15.30 in red, followed by one of 22.00, where one normal lap should be](/images/false-lap.png)

1. Click the flag that shouldn't be there.
2. Press **Delete**, or click **Don't count it** in the panel on the right.

The two short laps join into one again. The timer's pass is still on the lane, as a small ring with no flag. If you removed the wrong one, click the ring, then
**Count it again**.

False passes often come from another pilot whose channel is close by. Look at the other lanes at the same moment. If somebody else has a tall peak there, that is
where it came from. If it keeps happening, [raise the threshold](../timer/levels#try-it).

## Moving a lap {#move-a-lap}

If a flag is in the wrong place, drag it to the right one. This changes the laps on both sides of it: if one gets shorter, the other gets longer by the same amount.

For a small change, click the flag and press the left or right arrow key. Each press moves it by 0.05 seconds.

A lap you move is timed by hand from then on, and gets a star. The exception is when you drop it on one of the rings. A ring is a pass that the timer
saw but that didn't count, so the lap takes the timer's own time.

## Correcting a split {#splits}

If you have [split timers](../timer/#split-timers), there is a button for each timer above the lanes. The timer you choose stands out, and the
others are faint behind it. You can also choose a timer by clicking one of its marks above a lane, such as **S1**.

![The race with Split 1 chosen: green flags marked S1, sector times under the lanes, and the other timers' signals faint behind](/images/split-lanes.png)

With a split timer chosen, everything on this page works as it does for laps. You can add a pass that the timer missed, remove one that
wasn't real, or drag a flag to the right place. The times under the lanes are then sector times.

These changes alter only the sector times. Laps, positions and results stay as they are, so you can also leave a missed split alone.
A note such as **no S2 on lap 3** beside a pilot's name says that Split 2 didn't time them on that lap.

A lap has one pass at each split timer. If you add another, it takes the place of the one that was there.

To see how a lap divides into sectors, click its flag and look at the panel on the right. If the lanes look too busy, click
**Other timers: lines**. The faint lines go, and the marks stay.

## Using the table {#table}

Click **Table**, above the lanes, to see every lap time in the race at once.

![The race as a table: a row for each pilot with their laps, time, best lap and each lap time. The lap a check picked out is amber](/images/lap-table.png)

It's a quick way to look over a whole race, and the best way to type in a time that you know exactly.

- **To change a lap's time,** click it, type the new time, and press **Enter**. You can type `36.6` or `1:12.30`. The next lap changes to make up the difference,
  because you have moved the pass between them.
- **To add a missed lap,** click the lap that is too long and press **Insert**. Type the first part of it, and what is left becomes the second.
- **To add a missed last lap,** type its time in the empty box at the end of the pilot's row.
- **To remove a lap,** click it and press **Delete**.

If your times come from a video that shows the race clock, click **Race times** first. The table then shows when each pass happened, counted from the start tone.

**Show on the timeline** takes you back to the lanes, at the lap you have selected.

## Undoing a change {#undo}

Click **Undo**, or press **Ctrl+Z**. Each press takes back one more change, starting with the latest.

The **Changes** list, on the right, shows everything that has been changed in the race and who changed it, in case a pilot asks.

## After the race has been finalised {#after-finalising}

You can correct a race at any time, even if others have been run since:

1. On the **Race control** page, click the race in the strip along the top.
2. Correct its laps, in the lanes or in the table, just as you would have at the time.

The race's result and the standings are worked out again straight away. If the new standings change who should be in a later race, that race
follows. The exception is a line-up that is [locked](../reference/glossary#locked): Lapstream then leaves it alone, shows a warning and lets you decide, as described in
[Use the new line-up and Keep this one](../reference/race-control#late-changes).

## Give pilots time to question their results {#questions}

A pilot often notices a missing lap before you do, and a mistake in qualifying can put the wrong pilots in a final. So leave
some time for questions before you settle the finals:

1. When qualifying is over, announce the results, and say when you will stop taking questions about them. For example, give
   everyone 15 minutes.
2. Put right any mistakes that pilots find. While the finals aren't [locked](../reference/glossary#locked), their line-ups follow the
   corrected standings.
3. When the time is up, open the **Race control** page, click the session's name in the strip of races, and click **Lock results**.
   You can then read out who is in each final, and which channel each pilot flies on.

Don't start the first final before the time is up, because its line-up locks as soon as the race starts.

Once the results are locked, nothing can change them: not a corrected lap, a typed result or a new setting. That way, every pilot is
treated the same. If you do need to put something right, click **Unlock results** in the same place. The finals stay locked, so if your
correction changes who should be in one, Lapstream shows a warning and lets you
[choose what to do](../reference/race-control#late-changes).

## If the race wasn't timed at all {#not-timed}

If the timer was off for the whole race, there are no lanes to correct. You can type the results in instead:

1. On the **Race control** page, click the race in the strip.
2. Click **Enter results by hand** in the panel on the right, and fill in each pilot's laps.

[Carry on without a timer](./when-something-goes-wrong#by-hand) shows how to do this for the rest of an event.

## Keyboard shortcuts {#keys}

These work on the **Race control** page, unless you are typing in a box.

| In the lanes | |
|---|---|
| **A** | Add a lap, then click where |
| **Double-click** | Add a lap there |
| **Delete** | Remove the selected lap |
| **← →** | Move the selected lap by 0.05 seconds |
| **N** | Turn snapping on or off |
| **Ctrl+Z** | Undo |
| **1**, **2**, **3**... | Choose a timer, if you have split timers. **1** is the start/finish line |
| **F** | Show the whole race |
| **Ctrl and scroll** | Zoom in or out |
| **Shift and scroll** | Move along the race |
| **Esc** | Clear the selection |

| In the table | |
|---|---|
| **Arrow keys** | Move from box to box |
| **Enter** | Change a time, then save it |
| **Tab** | Save it, and move to the next |
| **Insert** | Add a lap before this one |
| **Delete** | Remove the selected lap |
| **Ctrl+Z** | Undo |
