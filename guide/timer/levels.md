# Setting the timer's levels

A timer doesn't see drones. It hears their video signals, and it has to decide when a signal is strong enough to mean
that a drone has just crossed the line. You set where that point is. If it's set well, laps simply appear. If it isn't,
laps go missing, or pilots are given laps they never flew.

The settings Lapstream starts with are a sensible first try, and may be all you need. Every venue is different, though, so
work through the steps on this page before your first race there.

A NaeTime timer can [set its own levels](./naetime#levels), and does until you choose otherwise. If you leave it to, do
step 1 only.

## How a timer decides {#how-it-works}

This is what the timer hears on one pilot's channel. The signal is low while they are out on the course, and
rises to a peak each time they fly past.

![A drawing of one pilot's signal, with three tall peaks for passes and two small bumps between them. A threshold line that is too high misses the weakest pass, one that is too low also counts the bumps, and one between them counts all three passes](/images/threshold.svg)

The timer counts a pass when the signal rises above a line, called the **threshold**. As the drawing shows, there is a right
place for it:

- **If the threshold is too high,** a weaker pass doesn't reach it, and the lap is missed. A pass is weaker when the pilot flies
  high or wide of the timer.
- **If the threshold is too low,** other bumps in the signal reach it, and the pilot gets extra laps. These bumps can
  come from the pilot flying near the timer on another part of the course, or from another pilot whose
  channel is close to theirs.

So you are looking for a level **below the weakest real pass, and above everything else**.

The low, steady part of the signal is the **background**: what the timer hears on that channel when no drone is close.
It is never quite zero, and it differs from one venue to the next.

## Step 1: measure the backgrounds {#measure}

Start here, because the later steps depend on it.

1. Put the timer where it will be for the event. Moving it changes what it hears.
2. Switch off every video transmitter. The simplest way is to ask everyone to unplug their drones.
3. On the **Timing** page, with the timer started, click **Measure backgrounds**. It takes five seconds.

The **Background** column fills in, and the words beside the button say when it was done.

![A LapRF's settings on the Timing page: a row for each of its eight timer slots, with In use, Gain, Default threshold and Background](/images/laprf-setup.png){width=530}

If someone switches on a drone while you are measuring, Lapstream notices the signal rise, tells you, and keeps the
old figures. It can't notice a drone that was on the whole time, because that looks the same as a noisy
venue. If one timer slot's background is far above the rest, look for a drone that is still plugged in, and measure
again.

Measure again whenever you move the timer, change its gain, or set up at a new venue.

If you change an FPVGate's gain, or choose a [profile](#profiles) with a different one, Lapstream reminds you: the timer says **Measure again**
in the list until you do.

## Step 2: fly some laps {#fly}

Run a practice race with a few pilots, and ask them to fly as they would in a real one. Include some passes that
aren't perfect, because the weakest real pass is the one that matters most.

Then look at the pilots' lanes on the **Race control** page. Each lane shows the same picture as the drawing above, using
your timer's real signal. The dashed line is the threshold, and each pass that counted has a flag.

![One pilot's lane on the Race control page: the signal with three tall peaks crossing the dashed threshold line, each with a flag, and the threshold icon beside the pilot's name](/images/race-control-lane.png)

Look for these in each lane:

- **A peak below the line, with no flag, where a lap should have been.** The threshold is too high for that pass.
- **A small ring.** The timer reported something there, but it didn't count, usually because it came too soon after the
  last pass to be a real lap. One or two are nothing to worry about. If a pilot has a lot of them, the threshold may be too low.
- **A flag in the middle of a lap, on a small bump.** The threshold is too low.

To find out exactly how strong a pass was, click its flag. The panel on the right says, for example, "a peak of 2400 on
timer slot 1".

## Step 3: try a new threshold {#try-it}

You can change the threshold for one pilot, and see at once whether it helps.

1. On the **Race control** page, click the small icon with the sliders in the pilot's lane.
2. Click **−** or **+**, or drag the slider for smaller steps. A turquoise line across their lane shows where the threshold would be, so you can
   see which peaks would reach it. The timer hasn't been told yet.
3. Click **Send** to use it.

This works while a race is being flown, so you can help a pilot whose laps are being missed without stopping the race. It becomes
that pilot's [custom threshold](#custom), and is kept for their next races.

## Step 4: decide who it's for {#save-it}

**If only that pilot needed it,** leave it as it is. A weak video transmitter is the usual reason.

**If several pilots needed the same change,** the default is wrong for this venue. Type the new level on the **Timing** page, in **Default threshold** (or **Default enter** on a RotorHazard, FPVGate or NaeTime timer), and
click **Save**. Every pilot without a custom threshold has it. Then remove the custom ones you no longer need, under
**Custom thresholds** on the same page.

The next race uses the new level. So does the race you have just flown, if you click **Re-run**.

Start with the same level for every timer slot, and change one on its own only if its lane shows that it needs it. You can save
changes between races, but not while one is counting down or being flown.

## Custom thresholds {#custom}

A pilot who is hard to detect can have a threshold of their own. Lapstream keeps it, and uses it in every race they fly, on
every timer you have, whichever [timer slot](../reference/glossary#timer-slot) they are on.

A dot on the icon in a pilot's lane means they have one. Click the icon to:

- **Change it.** Choose a new number and click **Send**.
- **Go back to the default** with **Reset**, for example when they borrow a better drone. Lapstream remembers the number, and **Restore** brings it back.

![A pilot's lane on Race control, with the panel open below it: the number, Lower and Raise, a slider, Send and Reset](/images/threshold-panel.png){width=690}

If you change it when a race is over, it is used from the next one, or when you re-run that race.

The **Timing** page lists them all under **Custom thresholds**, as a percentage above or below the default, because each type of timer has its own scale.
Untick one to stop using it, or click the bin to remove it. If you change the default, they move with it.

There is a limit to how low you can go: halfway between the background and the default. Any lower, and the
pilot would be given laps when other people fly past.

A custom threshold helps you get through the event, but a weak signal is worth fixing. Ask the pilot to check their video transmitter's
power setting and its antenna.

A NaeTime timer that sets its own levels doesn't use custom thresholds.

## Different levels for different places {#profiles}

Levels that work for whoops in a small hall won't suit larger drones outdoors. A **profile** keeps one set of levels for all of your
timers, with the pilots' [custom thresholds](#custom), so you can have one for each place or type of drone and switch between them, instead of typing the numbers in again.

There is one to start with, called **Default**. If you always race in the same place, it's all you need.

To make another, open the **Timing** page:

1. Click **New profile**, at the top beside its name.
2. Type a name, such as "Sports hall", and click **Make the profile**. It starts as a copy of the one you were using, custom thresholds included, and the event uses it
   straight away.
3. Change the levels and click **Save**. The profile you copied keeps its old ones.

Next time you race there, choose it from the **Profile** list. The **Race control** page also names the profile above the pilots' lanes, so you can
see if you forgot. You can't change profile while a race is counting down or being flown.

Several events can use the same profile. If you change a level at one, it changes at the others too. The words under **Save** tell you how many
other events use it. Races you have already flown aren't affected.

Some settings belong to the event, not the profile: which [timer slots are in use](#in-use), and the
[backgrounds](#measure), because those depend on where the timer is that day. A new event starts on your oldest profile, which is Default unless you deleted it. A
[copy of an event](../event/events#duplicate) uses the same profile as the original.

To rename or delete a profile, click **Manage profiles**. You can't delete the one this event is using. If other events use the one you
delete, Lapstream asks which profile they should use instead.

## The numbers on each timer {#numbers}

Each timer measures signals on a scale of its own, so a good number for one means nothing on another.

A LapRF has one level, the threshold. RotorHazard, FPVGate and NaeTime use two. A pass begins when the signal rises above **enter**, and
ends when it falls below **exit**. Having a gap between them stops a signal that wobbles around one level from counting several times.

### LapRF 8-Way {#laprf}

**Default threshold** is how far the signal has to rise **above the background**. If the background is 900 and the threshold is 800, a pass
counts when the signal reaches 1700. It starts at 800, and can be anything from 100 to 3000.

To compare a peak with the threshold, take the background away first. A peak of 2400 over a background of 900 is a
rise of 1500, well clear of 800.

When we tested with a small indoor drone, its weakest pass rose 885 above the background, and another pilot's channel never
rose by more than 346. Your figures will differ, but they show the sort of gap to aim for the middle of.

**Gain** is how much the timer amplifies what it hears. The LapRF has a receiver for each timer slot, so each
has its own gain, from 0 to 63. Leave it empty, and the timer keeps its own setting, which is the best place to start.

### RotorHazard {#rotorhazard}

- **Default enter** is the level itself, not a rise above the background. It starts at 96, the level RotorHazard's own receivers start
  at, and can be from 2 to 254. We haven't tried a real timer yet, so fly some laps, look at how high the peaks are in the lanes, and
  set it below the weakest.
- **Exit below enter (%)** sets exit for you, as a percentage below enter. It starts at 16, so an enter of 96 has an exit of about 80.
  If one pass is sometimes counted twice, try a higher percentage.

There is no gain to set.

**If you already have levels that work in RotorHazard,** bring them across, because its scale is the same:

1. On RotorHazard's **Settings** page, open **Sensor Tuning**. It shows **EnterAt** and **ExitAt** for each node.
2. Type each node's EnterAt as the **Default enter** of the timer slot with the same number.
3. Work out **Exit below enter (%)**: take ExitAt away from EnterAt, divide by EnterAt, and multiply by 100. For an EnterAt of 100 and an
   ExitAt of 80, it's 20. Lapstream uses one percentage for the whole timer, so if your nodes differ, choose one in the middle.

RotorHazard can adjust its own levels from the races it saves. That doesn't happen under Lapstream, because no race is run on the timer.

### FPVGate {#fpvgate}

![An FPVGate's settings on the Timing page: Gain and Exit below enter for the whole timer, then a row for each timer slot with its Default enter](/images/fpvgate-setup.png){width=400}

- **Default enter** is the level itself, not a rise above the background. It starts at 100, and can be from 1 to 255. In
  our test the background was about 34, and a drone flying past reached between 153 and 191.
- **Exit below enter (%)** sets exit for you, as a percentage below enter. At 20, an enter of 100 has an exit of 80.
  If one pass is sometimes counted twice, try a higher percentage.
- **Gain** is how much the timer amplifies what it hears. FPVGate has a single receiver, so it has one gain for every pilot, from
  0 to 89. In our test 30 worked well. At 45 a drone began to show up on the next pilot's channel, and at 0 its passes
  weren't seen at all. Leave it empty, and the timer keeps the setting made on its own page.

If you change the gain, measure the backgrounds again, because they change with it.

::: tip Clearing a gain
Emptying the **Gain** box doesn't undo the last value you saved, because the timer goes on using it. To go back
to the timer's own setting, empty the box, click **Save**, then switch the timer off and on.
:::

### NaeTime {#naetime}

These settings can be changed only when **Levels** is **Manual, set here**.

- **Default enter** is the level itself, not a rise above the background. It starts at 12000, and can be from 1 to 65535. That
  starting level is a guess, because we haven't tried a real timer yet. Fly some laps, look at how high the peaks are in the lanes, and set
  it below the weakest.
- **Exit below enter (%)** sets exit for you, as on an FPVGate. It starts at 16.

There is no gain to set.

## If one timer slot gives trouble {#in-use}

Sometimes a problem stays with the timer slot, whoever is flying on it. You may see one pilot after another miss laps in the
same lane. Untick **In use** for that timer slot, and click **Save**. Pilots are then placed on the others. You need as
many timer slots in use as there are pilots in your biggest race.

You can also move one pilot for one race. Before the race starts, find their lane on the **Race control** page and click their
channel. Under **Timer slot**, choose a spare. They stay on the same channel, and their lane then shows the timer slot they
were moved to, such as **TS 7**. There is a spare only if the race has fewer pilots than the timer has
timer slots in use.

You can't move a pilot once the race has started. If a timer slot lets someone down during a race, click **End Race**, then **Re-run**, and move them
before you start again. They stay on the spare for as many times as you run that race. The next race goes back to the usual timer slots, so untick
**In use** as well if the problem is likely to come back.

## Checking pilots before the start {#before-each-race}

A pilot on the wrong channel, or whose transmitter hasn't come on, won't be timed at all. Lapstream can look out for this before each
race. On the **Timing** page, under **Before each race**, tick **Check each pilot is seen on their channel**.

The timer has to be able to hear the drones where they wait to take off, so it depends on your venue:

- **With a LapRF,** use it when the drones wait about 2 metres away, as they often do at a small indoor event. At
  5 metres it heard them in some of our tests and not in others.
- **With an FPVGate,** use it when they wait up to about 5 metres away.
- **With a RotorHazard or NaeTime timer,** we don't know yet. Try it in practice first.
- **At 10 metres or more, or outdoors,** leave it off with any timer. The signal is too faint to be sure of, so
  Lapstream would say that it can't see pilots who are ready to fly.

It needs the backgrounds to have been measured. Each event has its own setting, and it's off until you tick it.

## Keep waiting drones away from the timer {#keep-clear}

A drone that sits close to the timer with its transmitter on can be heard as one long pass. Plugging in a battery right
beside the timer can even set off a pass for several pilots at once. Ask pilots to plug in away from the
start/finish line, and leave some space between the timer and the take-off area. With an FPVGate, 2 metres was close enough to
cause this in our test, and 5 metres wasn't.
