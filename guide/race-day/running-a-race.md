# Running a race

This page follows one race from start to finish: getting the pilots ready, starting it, watching it, and recording the
result. It then covers the things that don't go to plan, such as a false start.

It is for races that Lapstream times itself, using [race control](../timer/#who-runs-the-race). If other software runs your
races, start and stop them there.

## Before the first race {#before-the-first-race}

Do these once, when you set up at the venue:

1. **Start the timing.** On the **Timing** page, click **Start**. It waits for you to do this each time you open Lapstream.
2. **Turn the sound on.** Click **Sound off** in the race bar, so that it changes to **Sound on**, then click **Test**. You should
   hear a beep and the words "Sound check". The start tone comes from this browser tab, so connect the computer to a
   speaker that the pilots can hear.
3. **Check the session.** Races count towards the session marked **Active**. If the wrong one is active, open **Race control**,
   click the right session's name in the strip of races, and click **Set active**. Sessions that [take turns](../reference/format#taking-turns) are
   active together.

The sound plays from one tab only, so that two tabs don't echo each other. If you turn it on in another tab, it moves there. If
the button turns amber, no tab has the sound on, and the start would be silent.

## The race bar {#race-bar}

The race bar is under the menu on every page. You can run a whole event from it, wherever you are in Lapstream. When a race is ready to
go, it looks like this:

![The race bar with a race ready: Staged, the race's name, its countdown, the timer's light, the sound button, and Start the race](/images/race-bar-staged.png)

It shows:

- **what the race is doing**, and its clock
- **the race's name.** R2 H3 is round 2, heat 3
- **the countdown** the race will use, with a link to change it
- **the timer**, with a green light while Lapstream is hearing from it. With more than one, it says how many are working
- **the sound button**
- **the buttons you can use now.** They change as the race goes on.

**Staged** means that the race is ready: the timer is tuned to these pilots' channels, and is waiting for you to start. You don't have to choose
the race. Lapstream takes the next one in the running order each time you finish one.

## 1. Get the pilots ready {#get-ready}

Pilots will ask which channel they are on. The race you are about to run is on the **Race control** page, with a lane for each
pilot and their channel at the left of it. **Next race**, in the panel on the right, lists who flies after them, so those pilots can get
ready too. Most pilots keep the same channel all day, but some have to change for the finals, so tell them before they go to the start line.
See [which channel each pilot flies on](../event/choosing-a-format#channels).

![The Next race list: R1 Sparky, R3 Halo, R6 Drift, R8 Comet](/images/next-race.png){width=560}

Wait until everyone is on the start line with their video on. At a small indoor event Lapstream can check this for you, and name anyone it
can't see. See [Checking pilots before the start](../timer/levels#before-each-race).

### If a pilot needs another channel {#change-channel}

Perhaps their video is poor on the channel they were given, or their goggles can't use it. You can change it before the race starts:

1. On the **Race control** page, find the pilot's lane, and click their channel, such as **R2**, beside their name.
2. Under **Channel**, choose another. The menu says which channels are free, and who has the others.

![The menu at Vortex's channel, R2. Under Channel, R1 and R3 to R5 say who they would swap with, and R6 to R8 are free. Under Timer slot, 2 is ticked, and 6, 7 and 8 are spare](/images/change-channel.png){width=560}

If you choose a channel that another pilot has, the two pilots swap. Tell both of them, because the timer listens on the new channels
straight away.

They stay on those channels for the rest of the races this group of pilots flies together. To change a race that is further ahead, click
it in the strip, then click the channel beside the pilot's name there.

## 2. Start it {#start}

Click **Start the race**, or press the space bar. The space bar works on any page, unless you are typing in a box.

There are two kinds of countdown:

- **Random delay** says "Starting on the tone in less than five", then sounds the tone between 1 and 5 seconds later. Nobody can
  guess the moment, so nobody can time their take-off to it.
- **Beep, beep, beeeep** is two short beeps, a second apart, and then the tone.

New events use the random delay. To change it for every race, go to the [Events page](../event/events#details). To change it only for the races
you are running now, click the link beside the countdown in the race bar, which opens the [Format page](../reference/format#group-race-control) at the
right place. Click **Edit** there to change it.

The race clock starts at the tone. Nothing that the timer sees before the tone counts.

## 3. Watch it {#watch}

Open **Race control** to follow the race. Each pilot has a lane, and time runs from left to right.

![Four pilots' lanes during a race. Each has a signal that peaks at every pass, with a flag on each pass and the lap times between them](/images/race-lanes.png)

In each lane:

- **The blue line** is the signal from the pilot's video transmitter. It peaks each time they pass the timer.
- **The flags** mark the passes that counted. **HS** is the holeshot, their first pass after the start. **L1** is the end of their first
  lap, **L2** the end of their second, and so on. When there isn't room for a flag's name, it is left blank.
- **The numbers underneath** are the lap times.
- **The dashed line** is the threshold, which the signal has to reach for a pass to count.
- **The red line** is now.
- **P1, P2** and so on are the pilots' positions on track. In qualifying, where a pilot's best laps are what count, the pilot in front on
  track may not be the one with the best result.

To look at part of the race more closely, hold **Ctrl** and scroll with the mouse wheel over the lanes. The strip above them, **Whole race**, shows
the race from start to finish, and the blue box in it is the part you are looking at. Drag the box to move along. Click **Fit** to see the
whole race again, or **Follow live** to go back to the latest laps.

The panel on the right lists the pilots in their order **on track**, with their laps and times, and keeps it up to date. Once you have finalised
the race, open it again and the panel shows its **results** instead. In qualifying the two can differ, because the pilot who flew the most laps
may not have flown the best ones. The panel's **Checks** point out any lap that looks wrong, and the race bar shows how many there
are. You can put a lap right during the race, but there's no hurry, because you can do it just as well when the race is over. See
[Fixing laps](./fixing-laps).

## 4. Let it finish {#finish}

Most races end by themselves. How they do it depends on the race:

- **A race with a time limit,** such as qualifying, sounds a tone when the time is up. Each pilot then finishes the lap they are on, and their next
  pass is their last. They have 30 seconds to do it, unless you change that on the Format page, and a warning sounds 10 seconds before the end. If a pilot
  doesn't make it round in time, their unfinished lap doesn't count, and they keep the laps they had flown.
- **A race to a number of laps,** such as a final, calls out each pilot as they finish, and ends when the last one does.
- **A race with neither,** such as a practice session, carries on until you end it.

While a race is being flown, the race bar has one button for it.

![The race bar during a race: Racing, the clock, and the End Race button](/images/race-bar-racing.png)

To end a race yourself, click **End Race**, then click it again within 3 seconds. The second click is there so that a stray one can't stop a
race. You will often want to do this. For example, if the last pilot still flying has crashed and taken off their goggles, there is nothing to wait for.

Ending a race is final: any pass after that moment doesn't count, so make sure that everyone has really finished.

## 5. Check it, then record it {#finalise}

When the race is over, the race bar offers two buttons.

![The race bar after a race: Ended, with the Re-run and Finalise buttons](/images/race-bar-ended.png)

Nothing has been recorded yet, so this is the time to look at the checks and put any laps right. Then click **Finalise**. Lapstream records the
result, updates the standings, and gets the next race ready.

**Finalise** stays grey for the first few seconds, because a timer can report a pass a moment after it happened. If the timer's light was amber
or red at the end of the race, see [the timer's light turns amber or red](#timer-quiet) before you finalise.

If you find a mistake later, you can still correct it. See [After the race has been finalised](./fixing-laps#after-finalising).

## When something doesn't go to plan {#problems}

These are the everyday problems. If Lapstream has stopped, the timer is dead, or a race counted in the wrong place, see
[When something goes wrong](./when-something-goes-wrong).

### Someone takes off too early {#false-start}

Click **End Race** twice, then **Re-run** twice. The same race is ready to start again, and nothing from the false start counts.

This works before the tone as well as after it. Or you can let the race go on, if the pilot flies back to give up their advantage.

### The race has to stop for safety {#abort}

Do exactly the same: **End Race**, and then **Re-run** when it is safe to fly. Every lap flown before the restart is ignored.

### A pilot doesn't start {#did-not-start}

You don't need to do anything. A pilot who never passes the timer is shown as **DNS**, which means "did not start".

In a race to a number of laps, Lapstream will still be waiting for them after everyone else has finished. Click **End Race** when the others are done.

If they haven't come to the event at all, [take them out of their races](../event/pilots-and-teams#no-show).

### A pilot crashes {#crash}

There is nothing to do here either. They keep the laps they had flown. In a race to a number of laps, a pilot who doesn't reach the end is shown as
**DNF**, "did not finish".

### A pilot's laps aren't being counted {#not-counting}

Look at the pilot's lane.

- **If the signal peaks, but stays below the dashed line,** the threshold is too high for them. Click the icon with the sliders in their lane, then **−** until the new line
  is below the peaks, and click **Send**. It applies from that moment, and is kept as their
  [custom threshold](../timer/levels#custom) for later races. Add the laps that were missed when the race is over.
- **If there is no signal at all,** their video transmitter is probably off, or on another channel. Ask them to check that it is on the channel
  shown in their lane.
- **If the same lane has given trouble for other pilots too,** the fault may be in that part of the timer. You can
  [move the pilot to a spare timer slot](../timer/levels#in-use), but only before a race starts. If this race is already under way, end it, click
  **Re-run**, move them, and start again.

### The timer's light turns amber or red {#timer-quiet}

**Amber means keep racing.** Lapstream hasn't heard from the timer for a second or more. It may only be a brief break in the connection. If
the silence goes on, Lapstream connects to the timer again by itself. Once the light is green, Lapstream asks the timer for any passes it missed. A NaeTime timer can't
send them again, so on one, laps flown during the break are lost.

**Red means stop the race.** The timer has been silent for 15 seconds, and Lapstream couldn't get it back. It has probably lost its power or its
connection, or it has stopped working, and someone will need to go and look at it. If it has no power, or has stopped working, laps are being
lost for as long as the race goes on.

1. Click **End Race** twice, and tell the pilots to land. Don't click **Re-run** or **Finalise** yet.
2. Check that the timer's cable or Wi-Fi is connected, and that it has power. If both are fine, switch it off and on again. Leave that until
   last, because switching the timer off makes it forget any passes it hasn't sent.
3. Wait for the light to turn green. If it doesn't, see the page for your timer: [LapRF](../timer/laprf#not-connecting),
   [RotorHazard](../timer/rotorhazard#not-connecting), [FPVGate](../timer/fpvgate#not-connecting) or [NaeTime](../timer/naetime#not-connecting).
4. Look at the laps. If only the connection was lost, a LapRF or a RotorHazard timer kept counting, and the laps it held will appear within a few
   seconds. An FPVGate stops counting after 15 seconds, so any laps flown after that are lost. With a NaeTime timer, every lap flown while the connection
   was down is lost.
5. If every pilot had finished and their laps are all there, click **Finalise**. If not, click **Re-run** twice and fly the race again.

To check whether any laps were lost, wait until the light is green, then click it. If passes are missing, it says how many under the timer's name. If it doesn't mention any, the timer has sent every pass it counted. If the timer stopped
timing for part of the race, it says that too, because passes from that time can't be recovered. That happens when a timer has been switched off, and
when an [FPVGate](../timer/fpvgate#fifteen-seconds) has been out of contact for more than 15 seconds,
or a [NaeTime timer](../timer/naetime#connection-lost) for any time at all.

**If you use [split timers](../timer/#split-timers),** the race bar says how many timers are working, such as "3 timers working". The colour of the light is only about the
timer on the start/finish line. When a split timer goes quiet, a note such as "Split 2 quiet" appears beside the light. Keep racing, because lap times and results aren't affected. Only
some sector times will be missing. The split timer carries on by itself if it comes back. Click the light to see how every timer is doing, and what to do about one that isn't working.

**If this happens as a race ends,** Lapstream helps you not to finalise too soon. **Finalise** stays grey for up to 15 seconds, while the timer may
still have laps to send. If some may still be missing after that, **Finalise** asks you to click it a second time. You can go ahead without them,
but laps that arrive after you finalise aren't added to the race.

If the light is red before a race, don't start until it is green.

### The bar says "Nothing staged" {#nothing-staged}

Lapstream has no race to run, and the message beside it says why.

The usual reason is that every race in the active session has been run. If there are more races in another session, the bar has a button for
it, such as **Set Finals active**, or **Set Pro and Sport Finals active** if they take turns. Click it when you are ready to go on, and the first race there is staged. Lapstream never changes the
session for you.

### You want to run a different race next {#another-race}

On the **Race control** page, click the race in the strip, then **Run this next** in the panel on the right. The running order carries on from where it was
afterwards. The [Race control page reference](../reference/race-control#run-this-next) has more about changing the order.
