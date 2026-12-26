# Using another timing system

You may already run your races in other timing software and be happy with it. Lapstream can follow that software: it
starts the races and counts the laps as it always has, and Lapstream uses its results for your event's format, its
standings, and the graphics on your stream.

For this to work, the other software has to send its races in a form that Lapstream understands. This page helps you find
out whether yours can, and shows how to connect it.

## What changes when you use one {#what-changes}

The other system is in charge of each race, so you start, stop and correct races there. Lapstream's own race buttons, sounds and
signal view aren't used.

Lapstream still needs an event, its pilots and its format, set up in the usual way. The
[second tutorial](../tutorial/your-own-event) takes you through all three. As each race arrives, Lapstream places it in the
format, updates the standings, and works out who flies next.

## Can your system send its races? {#can-it}

Lapstream reads **race frames**. A race frame is a small piece of text that describes a race as it stands: which race
it is, who is in it, and every lap so far. The other system writes a new one each time something changes.

Few timing systems produce these on their own today, so ask whoever makes or looks after yours. A programmer can usually write a
small program that sits between the two and does the translating. The page to give them is
[Connecting a timer to Lapstream](https://github.com/lapstream/lapstream/blob/master/docs/connecting-a-timer.md), which describes
exactly what to send.

If that isn't possible, think about using Lapstream's own [race control](./#who-runs-the-race) with one of the timers it supports.

## Connecting it {#connect}

1. Click **Timing** in the top bar, then **Another timing system**. If a timer is already chosen, click **Stop**, then
   **Replace timer**, then **How are the races timed?** at the top of the page.
2. Choose how its races reach Lapstream.

![The ways another system's races can reach Lapstream: from a URL, from a file, a replay, a mock race, and RotorHazard, marked Coming later](/images/how-races-arrive.png)

**Race frames from a URL** is for a system that offers its race at a web address, on this computer or another one
on the network. Type the address into **Race frame URL**, and click **Save**.

**Race frames from a file** is for a system that writes its race to a file, on this computer or in a shared folder. Type the file's
full location into **Race frame file**. To copy it in Windows, hold Shift, right-click the file, and choose **Copy as path**.

**Refresh interval (ms)** sets how often Lapstream looks for changes, in thousandths of a second. It is 1000 to begin with, which is
once a second. A smaller number makes the graphics follow the race more closely, and gives both computers a little more to do.

Click **Start** when you are ready. Do this again each time you open Lapstream, as it waits for you.

## Checking that it works {#whats-arriving}

Start a race in the other system, and look at **What's arriving** on the Timing page.

![The What's arriving card: the last frame 1 second ago, its race, 3 of 4 pilots matched to the roster, and nothing refused](/images/whats-arriving.png)

- **Last frame** says how long ago the race last changed. If it never shows anything, check the address or the file's
  location.
- **Its race** should be the race you started.
- **Pilots** says how many of the names Lapstream recognised.
- **Refused** should say **Nothing**. If it lists something, it gives the reason. For example, a race can't be recorded if no
  event is active. A message about the race frame itself is one to pass on to whoever set up the connection.

## When a pilot isn't recognised {#pilots}

Lapstream recognises pilots by name. The name in the other system has to match the pilot's nickname in Lapstream. If a pilot is
`Vortex` in one and `VortexFPV` in the other, Lapstream shows them in the race, but **doesn't record their results** until
you tell it who they are.

1. Click **Match them on the Aliases page**, or go to **Roster** and open the **Aliases** tab.
2. Find the name, marked **Needs review**, and choose the pilot it belongs to under **Assign to Pilot**.
3. Click **Assign**. If the pilot isn't in Lapstream yet, click **Create & assign** instead.

Lapstream remembers the match, so you only do this once for each name. It's worth running a short test race with everyone in
it before the event, so that you can settle all the names in one go.

## Trying it without another system {#practice}

The last two choices are for practice and need nothing connected:

- **Mock race** makes up races for the pilots in your format, one after another. It's useful for setting up your stream graphics.
  The made-up results are saved to the active event, so use an event you have made for practice, not a real one.
- **Replay a recorded event** plays back race frames that were saved earlier, as if they were happening now.

**RotorHazard** is on the page because following the races it runs itself is planned. You can't choose that yet. If you have a RotorHazard timer
and would be happy for Lapstream to run the races, you can [use its receivers](./rotorhazard) today.

## Pausing and stopping {#pause-and-stop}

**Pause** stops Lapstream following the other system for a moment, and **Resume** carries on. **Stop** ends the connection. You need to
stop it to change the address, or to click **Change how races arrive**.
