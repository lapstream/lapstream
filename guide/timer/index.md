# Choosing how the races are timed

Every lap time starts with something at the start/finish line noticing a drone fly past. This page
explains the ways Lapstream can get those times, helps you choose one, and shows how to switch it on.
The pages after it cover each timer in turn.

If you only want to try Lapstream out, you don't need any of this yet. The
[virtual LapRF](#choose-a-timer) flies made-up pilots with no hardware at all, and
[Your first practice event](../tutorial/) uses it.

## Race control, or another timing system {#who-runs-the-race}

Click **Timing** in the top bar. If nothing has been chosen yet, the page asks how the races are timed.
If you have no event yet, it asks you to [make one](../event/events#new) first.

![The Timing page asking "How are the races timed?", with two choices: Race control, and Another timing system](/images/how-timed.png)

The question is really about who runs the race:

- **Race control** is Lapstream's own timing. Your timer plugs into the computer or its network, and
  Lapstream does the rest: it tunes the timer to each pilot's channel, sounds the start, counts the laps,
  and ends the race. You run the whole event from one program, and you can correct a missed lap by
  looking at the signal the timer recorded.
- **Another timing system** is for when you already run your races in other software and want to keep doing
  so. That software starts and stops the races and counts the laps. Lapstream follows along, and uses what it
  is sent for the format, the results and the graphics on your stream.

You choose one or the other, because two programs running the same race would soon disagree about it.
If you are starting from scratch, choose **Race control**. If you already have a timing system you are happy
with, read [Using another timing system](./other-system) to see whether it can send its races to Lapstream.

## Choosing a timer {#choose-a-timer}

When you choose **Race control**, the next step asks which timer is on the start/finish line. Timers you have used before
are at the top, under [**Your timers**](#your-timers).

![The Timing page's choice of timers: LapRF 8-Way, RotorHazard's receivers, FPVGate, NaeTime and the Virtual LapRF](/images/choose-a-timer.png)

All of these timers work in the same way. Each pilot's video transmitter sends on a channel of its own, and
the timer listens to those channels. As a drone flies past, its signal gets stronger, reaches a peak, and fades
again. The timer works out when it was closest, and that is the time the pilot crossed the line.

| | LapRF 8-Way | RotorHazard | FPVGate | NaeTime | Virtual LapRF |
|---|---|---|---|---|---|
| **What it is** | A finished timer, made by ImmersionRC | An open design, run by a Raspberry Pi | An open design that you build from two small boards | An open design on one circuit board | A practice timer inside Lapstream |
| **Pilots in a race** | Up to 8 | One for each receiver fitted, up to 8 | Up to 8, with the ESP32-C5 receiver | Up to 8 | Up to 8 |
| **How it listens** | Eight receivers, one for each pilot | A receiver for each pilot | One receiver, which switches quickly between the pilots' channels | Up to eight receivers | It makes up the laps |
| **How it connects** | Network cable | Network cable or Wi-Fi | USB, network cable or Wi-Fi, depending on the board | Network cable | Nothing to connect |
| **What it needs first** | Nothing | RotorHazard 4.4.0 or later, and [Lapstream's plugin](./rotorhazard#install) | Firmware 1.9.1 or later | Firmware from 9 December 2026 or later | Nothing |
| **How far we've tested it** | Raced indoors, on version 1 | Not tried on a real timer yet, only on simulated receivers | One drone, walked and flown past it | Not tried on a real timer yet | Used in the tutorial |

Whichever you use, hold a practice session with your own drones before you rely on it at an event.

When you know which timer you have, follow its page:

- [Connecting a LapRF 8-Way](./laprf)
- [Connecting a RotorHazard timer](./rotorhazard)
- [Connecting an FPVGate](./fpvgate)
- [Connecting a NaeTime timer](./naetime)

The virtual LapRF needs no more setting up: click it, then click **Start**.

## Starting and stopping {#start-and-stop}

Once a timer is chosen, the Timing page shows it on the left, with its settings beside it and **Start** at the top right. Click
**Start**, and Lapstream connects to the timer and gets the event's next race ready.

![The Timing page with race control running. The LapRF is listed on the left, saying "Working", and there is a Stop button](/images/laprf-running.png)

The words under its name tell you how the timer is doing. **Working**, with a green dot, means that Lapstream is
hearing from it. Its settings have a row for each of its [timer slots](../reference/glossary#timer-slot),
one for each pilot it can follow. The same green light is in the race bar at the top of every page, so you can keep
an eye on the timer from wherever you are. Click it there for more detail, such as when each timer was last seen and
how many passes it has counted this race. If the light turns amber or red, see
[what to do during a race](../race-day/running-a-race#timer-quiet).

Three things are worth knowing:

- **Lapstream waits for you to start the timing.** If you close Lapstream or restart the computer, come back to this page
  and click **Start** again.
- **Stop it between races, not during one.** If you click **Stop** while a race is being flown, no sounds are played,
  and nobody sees the laps. If you did it by accident, click **Start** again with the same timer, and
  [the race is picked up](../race-day/when-something-goes-wrong#restart) where it was. With an FPVGate, be quick:
  [it stops timing after 15 seconds](./fpvgate#fifteen-seconds) without Lapstream. With a NaeTime timer,
  [any laps flown in between are lost](./naetime#connection-lost).
- **You can't change timers while it's running.** **Replace timer** and **Remove timer** stay greyed out until you click
  **Stop**.

## Each event has its own timers {#each-event}

Lapstream remembers which timers each event uses, and the choice between race control and
another timing system. So you can use the club's LapRF at one event and a borrowed FPVGate at the next, and each
one is set up as you left it when you go back.

The timers' levels are kept in a [profile](./levels#profiles), which several events can share.

A new event starts with no timers. If you are using the same ones as last time, you don't need to set them up
again. On the page that asks how the races are timed, look for **Or use the timers from another event**, choose
the event, and click **Use these timers**. This brings the timers, and the event uses the same profile. It doesn't bring the
[backgrounds](./levels#measure), so measure them again at the new venue. This choice only appears once another event has a real timer.

You can also [copy the whole event](../event/events#duplicate), and its timers come with it in the same way.

## Naming your timers {#your-timers}

The first time you use a timer, Lapstream asks for its address and adds it to **Your timers**, a list it keeps for all your
events. After that, you choose the timer by its name, and you don't need to type its address again.

Give it a name you'll recognise, such as "Club LapRF". If you don't, Lapstream calls it something like **LapRF 1**. An
FPVGate has an ID of its own, so [that becomes its name](./fpvgate#more-than-one) when it first connects.

To change a timer's name or address, click **Timing**, choose the timer in the list on the left, and type in **The timer's name** or
**The timer's address**. You can change the name at any time, even during a race. To change the address, click **Stop** first. The timer
keeps its settings either way.

To delete a timer you no longer have, click the bin beside it in **Your timers**. A timer without a bin is still used at one of your events, so
make that event active and remove it there first. The virtual LapRF isn't in the list, because it has no address.

## Changing to a different timer {#change-timer}

Click **Stop**, then **Replace timer**. Choose one of **Your timers**, or add a new one. If you go back to a timer you used
before, its settings come back with it.

## Adding timers round the course {#split-timers}

If you have more than one timer, you can put the others part of the way round the lap. These are split timers, and
they divide each lap into sectors. The overlays then show each pilot's time in every sector as well as their lap times.

Put your best timer on the start/finish line. Lap times, positions and results all come from that one, so a split
timer that misses a drone, or stops working, never changes a result. It only leaves a gap in the sector times. The
timers can be of different types.

1. Click **Stop**, then **Add timer**, under the list of timers.
2. Choose one of **Your timers**, or add a new one with its name and address.
3. If the list isn't in the order the drones pass the timers, click a timer and use **Move earlier** and **Move later**.
4. Click **Start all timers**, and set each timer's [levels](./levels).

![The Timing page with two timers, a LapRF on the start/finish line and an FPVGate at Split 1, and Add timer under them](/images/split-timers.png)

If you have drawn the [track map](../event/track#timing-points), the page also shows its timing points in the order the
drones pass them. To put a timer at an empty timing point, click that point. A timer added with **Add timer**
goes to the first empty one, and **Move earlier** and **Move later** move it to another. A timing point can stay empty,
so you can draw more than you have timers for. If you have more split timers than timing points, the page tells you which
timer has none. Its sector times still count, but the dots on the map aren't corrected there.

To stop just one split timer, to change its battery, say, click it in the list and then **Stop this timer**. You can do this
at any time, even during a race. It stays stopped until you click **Start this timer**. While a split timer is stopped or
quiet, the dots on the track map run on to the next timer that is working.

### How exact are sector times? {#sector-accuracy}

A lap time comes from one timer, but a sector time is worked out from two, each with its own clock. Lapstream keeps the
clocks together, and a sector time should be right to about a hundredth of a second either way. It can be further out if a
timer is on Wi-Fi, so connect split timers by cable where you can. Lap times aren't affected.

If a split timer misses a pass, you can [put it back](../race-day/fixing-laps#splits).

## Next {#next}

Once your timer is connected, [set its levels](./levels). This decides how close a drone has to be before it counts
as a pass, and it makes more difference to your lap times than anything else on the page.
