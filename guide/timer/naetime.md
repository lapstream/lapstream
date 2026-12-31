# Connecting a NaeTime timer

NaeTime is an open timer with up to eight receivers, one for each pilot.[\*](#notes) It can work out for itself how strong a signal counts
as a pass, so there is little to set up.

## What you need {#what-you-need}

- **A NaeTime timer with firmware from 9 December 2026 or later.** Lapstream can't use earlier firmware, and says so when it connects.
  [NaeTime's repository](https://github.com/Growney/NaeTime) has the firmware.
- **A network cable.** The timer has a network socket, and doesn't use Wi-Fi or USB for timing.

## Connect it {#connect}

1. **Close NaeTime's own app.** The timer talks to one program at a time, so Lapstream can't connect while the app is using it.
2. Plug the timer into the same router or switch as the computer, or straight into the computer.
3. Find the timer's address. A new one has `192.168.1.4`. If it has been changed, look in the **Network** menu on the timer's own
   screen.

The computer's own address has to match the timer's in the first three numbers and differ in the last: `192.168.1.10`, for example, with the
subnet mask `255.255.255.0`. The LapRF page shows [where to set this in Windows](./laprf#addresses).

## Tell Lapstream where it is {#address}

1. Click **Timing** in the top bar.
2. Click **Race control**, then **NaeTime**. If the page is showing a different timer, click **Replace timer** to get to the choice.
3. Give the timer a name you'll recognise, or leave it as **NaeTime timer 1**.
4. Check the address, and change it if yours is different.
5. Click **Save**, then **Start**.

Within a few seconds the timer should say **Working**, with a green dot. At your other events, choose it by its name under
[**Your timers**](./#your-timers).

## Let the timer set its levels, or set them yourself {#levels}

A timer has to decide how strong a signal means that a drone has crossed the line. A NaeTime timer can do that itself. On the
**Timing** page, **Levels** offers two choices:

- **Automatic, set by the timer** is how it starts. The timer learns each pilot's signal as they fly, and starts afresh for each
  race. The lanes on the Race control page show the level it is using, marked **auto**.
- **Manual, set here** is for when automatic misses passes, or counts too many. You set the levels, as you would on an FPVGate.
  See [Setting the timer's levels](./levels#naetime).

![A NaeTime timer's settings on the Timing page: Levels on "Automatic, set by the timer", with Exit below enter and each timer slot's Default enter greyed out](/images/naetime-setup.png){width=400}

Click **Save** after changing it. You can change it between races, once the last race has been finalised.

Whichever you choose, [measure the backgrounds](./levels#measure) at each venue.

## If the cable comes out {#connection-lost}

The timer sends each pass once. If the connection drops, Lapstream connects again by itself, but the laps flown in between are lost.
Lapstream tells you that laps may be missing when the race ends. Look at them before you finalise, and fly the
race again if too much is missing.

## If nothing arrives {#not-connecting}

Click the timer's light in the race bar, at the top of the page. It says why Lapstream couldn't connect. Then check these:

1. **Is another program using the timer?** Close NaeTime's own app on every computer.
2. **Is the address right?** Compare the one on the Timing page with the **Network** menu on the timer's screen.
3. **Is the computer on the same network?** Its address has to match the timer's in the first three numbers, and differ in the last.
4. **Is the firmware new enough?** Lapstream says so if it isn't.

## Going back to NaeTime's app {#going-back}

The timer remembers the channels it was last given, and whether its levels were automatic. If you use it with NaeTime's own app
afterwards, check those there first.

## Notes {#notes}

\* Lapstream's support for NaeTime was written from NaeTime's own source code, and Lapstream hasn't timed a real drone with one yet. Hold a
practice session with your own drones before you use it at an event. If something goes wrong,
[tell us about it](https://github.com/lapstream/lapstream/issues).
