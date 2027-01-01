# Your first practice event

This tutorial takes you from an empty install to a raced heat and its results, with no timing
hardware. You will race a heat on the virtual LapRF, put right a lap the timer missed, see where the
race went in the event's format, put a graphic on a stream, and read the results. Then
[Setting up your own event](./your-own-event) does the same for an event of your own.

It takes about half an hour, much of it watching made-up pilots fly. You need a computer with
Windows or Linux,[\*](#notes) and OBS Studio if you want to try the step that puts a graphic on a stream.

::: tip The demo is safe to experiment with
The demo is an event of its own, with made-up pilots. Its races are saved to it and nowhere else,
and you can switch to another event at any time from the Events page.
:::

## Install and start Lapstream {#install}

1. Download Lapstream from the
   [releases page](https://github.com/lapstream/lapstream/releases).
   - **On Windows,** download the installer and run it. Windows SmartScreen warns about an unknown
     publisher, because the installer isn't code-signed yet: click **More info**, then
     **Run anyway**.
   - **On Linux,** download the AppImage. There is nothing to install, but you need to allow it to
     run: right-click the file, choose **Properties**, and turn on the setting under
     **Permissions** that lets it run as a program.
2. Start Lapstream. On Linux, double-click the AppImage. A small window opens. Click **Start**. If
   your firewall asks, allow
   Lapstream through, so that phones and other computers on the network can reach it later.
3. Click the link under **On this computer**. The dashboard opens in your browser.

Keep the Lapstream window open while you use the app, as it runs the server that everything else
talks to. The link under **On other devices (same network)** opens Lapstream on a phone, a tablet or
another computer, which is how judges use it.

## Set the admin password {#admin-password}

The first time the dashboard opens, it asks you to set the admin password. The admin can open
every page. Judges get passwords of their own later, which open only the judging pages.

1. Find the **Admin set-up code** in the Lapstream window. It works once, and only that window
   shows it, so nobody else on the network can set the password before you.
2. In the dashboard, type the code, your name, and a password twice, then click
   **Set password and sign in**.

The admin password normally works only on the computer that runs Lapstream. If you need an admin on another device
as well, see [Being an admin on another device](../event/network#admin-elsewhere).

If you ever forget the password, click **Reset the admin password** in the Lapstream window, and
set a new one with the code it shows.

## Try the demo {#try-the-demo}

A new install has no events yet, so the Dashboard opens on **Try the demo**: a big bar that says
what the demo sets up. Under it, **Or start your own event** is for later, when you set up an
event of your own from one of the built-in formats. For now, click **Try the demo**. The bar is
there whenever there are no events, so deleting them all on the Events page brings it back.

The demo makes an event called Demo event, with twelve made-up pilots in four teams, and a format
that runs qualifying into one final. The first round of qualifying has already been raced, so
there are results to look at, and two past races to look back over: click either one in the strip of
races on the **Race control** page to see every pilot's signal and laps. The demo also starts **race control**, Lapstream's own timing, on the
virtual LapRF: a LapRF that exists only in Lapstream, which made-up pilots fly past, so that races can run with no
hardware.

The Dashboard changes to show the race day:

- **The race bar**, under the top bar, is on every page. It shows the race that is ready to go
  (the first race of round 2, called Heat 1), the timer's state, and the buttons that run the race.
- **The cards** show how many races have run, the event's fastest lap, the best 3 consecutive
  laps, and the laps flown.
- **The day so far** shows the format's two sessions, Qualifying and Finals, with a square for
  each race: run, next, or to come.
- **Qualifying** shows the standings. Afterburn leads after the first round.
- **Up next** shows who flies the next race.

Above the cards, a row of chips shows whether each part of the event is ready. **Format** shows a
warning, which [See the race in the format](#format) explains.

## Race a heat {#race}

1. Click **Sound off** in the race bar, so that it says **Sound on**. Race control plays the
   countdown, the start tone and its calls through this browser tab, and browsers don't play sound
   until you click something on the page.
2. Click **Race control** in the top bar. This is the race director's page.
3. Give the pilots half a minute to get ready. Now and then a made-up pilot is slow to switch on
   their video transmitter, as real pilots are, and one who isn't on when the race starts misses
   it, shown as DNS (did not start).
4. Click **Start the race**, or press the space bar on any page. Race control says "starting on
   the tone in less than five", and sounds the tone a few seconds later, at random, so that
   nobody can time their take-off to it.

The page shows a lane for each pilot. On its left are the pilot's channel (R1 is Raceband 1), their
place in the race (P1 is first), their name and their laps. Across the lane runs the signal from the
pilot's video transmitter. It peaks each time they pass the timer, and the dashed line is the
threshold a peak has to reach to count as a pass. Each pass that counts gets a flag: **HS** for
the holeshot, their first pass after the tone, then **L1**, **L2** and so on for each lap, with the
lap times under the lane.

On the right, **Results** keeps the order up to date, **Next race** shows who flies after this
race, and **Checks** points out anything that looks wrong.

The demo's races have a time limit of 2 minutes. When the time is up, race control sounds a tone, and
each pilot's next pass is their last. Once every pilot has finished, or 30 seconds after the tone
for a pilot who hasn't, the race ends by itself. The race bar then says **Ended**, with **Re-run**
and **Finalise** beside it. Nothing has been recorded yet. This is the time to check the laps.

A pilot still on a lap when the 30 seconds run out keeps the laps they had flown; that last,
unfinished lap doesn't count.

To end a race early, click **End Race** in the race bar, then click it again within 3 seconds. The
second click is there so that a stray click can't end a race.

## Fix a missed lap {#fix-a-lap}

Timers miss passes. A drone that flies over the top of the gate, or wide of it, may not lift the
signal as far as the threshold, and that pilot's lap comes out about twice as long as their others.
Race control looks for laps like this. About half of the demo's races have a problem of this kind
on purpose, so that you can practise putting it right.

Look in **Checks** for one like "lap 2 is 1:12.05, against a usual lap of 35.39. A crossing may
have been missed". That lap time is amber on the pilot's lane. If there's no such check, your race
had no missed pass: read on to see how it's done, and try it on your next race.

1. Click **Table**, above the lanes. The table lists every lap time, a row for each pilot, with the
   flagged lap in amber.
2. Click the amber lap time, then click **Show on the timeline**. The lanes come back, zoomed in on
   that lap.
3. Look along the pilot's lane, in the long lap, for a small bump in the signal that stays under
   the dashed line. That is the pass the timer missed.
4. Press **A**, or click **Add a lap**, then click on the bump. The new pass goes to the top of the
   bump.

The long lap splits into two, the check disappears, and the pilot moves up the results. The new pass
is marked with a star, as timed by hand, so that anyone reviewing the race can see it didn't come
from the timer. It is also listed under **Changes**, with **Undo** beside it. A change never alters
what the timer recorded, only what counts, so any change can be undone.

If a slow lap really happened, because the pilot crashed and carried on, say, click **Mark as
fine** on the check instead.

## Finalise the race {#finalise}

Click **Finalise** in the race bar. This records the results, and race control gets the next race,
Heat 2, ready to start. Finalise waits a few seconds after a race ends before it works, because a
timer can report a pass a little after it happened.

**Re-run** is for a race that has to be flown again, after a false start or a crash at the start.
It takes the race back to the start. What was flown is kept in the race's record, but none of it
counts.

## See the race in the format {#format}

Click **Format** in the top bar. An event's format says what is meant to run: how pilots are put
into races, how the finals are filled, and how each race is scored.

The **Preview** tab shows it as a list:

- **Qualifying** is marked **Active**: it is the session races count towards now. Its rows, R1 to
  R3, are its rounds, with a square for each of its two races. Below them are the two line-ups
  the qualifying draw dealt, with each pilot's channel.
- **Finals** has only an A Final, run three times. **Finals seeding** shows who would fly it if
  qualifying ended now. Their names are in italics because they are provisional: they follow the
  qualifying standings, so the race you have just run may already have moved someone in or out.

Qualifying here runs round after round until you stop it on the Race control page: click its name
in the strip of races, then **Stop after this round** or **Stop now**. Stopping it makes the qualifying ranking final, so that the A Final's line-up is
settled.

The **Canvas** tab shows the same format as a graph. Pilots flow along the wires from left to
right: the entrants are drawn into line-ups, race in qualifying, and are seeded into the A Final,
whose places make the event result. [How a format works](../explanation/how-a-format-works)
follows pilots through a bigger format, step by step.

On the right, **Checks** runs after every change to the format. The demo's two warnings say that
the A Final runs twice in a row: its three races come one straight after another, so its pilots
get no rest between them. At a real event you would run another race in between, or give the
pilots a break. A warning doesn't stop anything. It points out something worth deciding on
purpose.

## Put an overlay into OBS {#obs}

The overlays are the graphics for the stream: timing towers, leaderboards, brackets, a track map
and more. Each one is a web page that OBS shows as a browser source, and they all update live,
from the same figures.

1. Click **Broadcast** in the top bar. The **Graphics** tab lists the scenes and the overlays, each
   with a picture of it.
2. Click **Timing Tower**. Its settings open, with the address to give OBS at the bottom.
3. Click **Copy**. To see the overlay in a browser tab first, click **Open**.
4. In OBS, click **+** under **Sources**, choose **Browser**, and give the source a name.
5. Paste the address into **URL**, set **Width** to 1920 and **Height** to 1080, and click **OK**.

Every overlay is drawn on a canvas 1920 pixels wide and 1080 high, so a browser source of another
size crops it rather than shrinking it. To make an overlay smaller, scale the source in the OBS
scene instead.

There is nothing to save. The settings are part of the address, so if you change one, copy the
address again. Start the next race and watch the tower follow it.

To use more than one overlay, or put them over live video, see [Putting overlays in OBS](/broadcast/).

## Read the results {#results}

Click **Dashboard**. The cards and the **Qualifying** standings now include your race. The
standings rank pilots on their best 3 consecutive laps, the way this format scores qualifying.

To look at one race again, open **Race control** and click the race in the strip of races along
the top: the strip has every race of the event, by session and round. The race opens below it, to
see its results or correct them. A race that wasn't timed is typed in there too: click the race in
the strip and use **Enter results by hand**.

## Next {#next}

- [Setting up your own event](./your-own-event): the same steps, for an event of your own.
- [Choosing how the races are timed](../timer/): connecting a real timer in place of the virtual one.
- [Running a race](../race-day/running-a-race) and [Fixing laps](../race-day/fixing-laps): everything you may need on the
  day.
- [The Format page](../reference/format): every setting on it, and what changing one during an
  event does.
- [Glossary](../reference/glossary): the one word the app uses for each idea.

## Notes {#notes}

\* On Linux, Lapstream has been tried only on Linux Mint. The overlays work in a browser there, but
nobody has tried them in OBS yet.
