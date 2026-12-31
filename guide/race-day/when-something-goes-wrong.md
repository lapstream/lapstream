# When something goes wrong

This page is for the bigger problems on a race day. Find what has happened, and go straight to it:

| What has happened | Go to |
|---|---|
| Lapstream closed, or the computer restarted | [Lapstream stopped](#restart) |
| The overlays on the stream are stuck, or a page shows an old race | [A page or an overlay is stuck](#stuck) |
| The timer is dead, and you can't get it back | [The timer won't come back](#timer-gone) |
| A race that has been recorded needs to be flown again | [Flying a race again](#fly-again) |
| The wrong pilots flew, or a test flight was counted | [A race counted in the wrong place](#wrong-place) |
| The computer itself has failed | [Moving to another computer](#new-computer) |
| Lapstream says your event data is damaged | [If your event data is damaged](#damaged) |
| The Dashboard says there is a newer version | [Updating Lapstream](#update) |
| A new version of Lapstream doesn't work for you | [Going back to the version you had](#go-back) |

For smaller things, such as a false start, a crash or the timer's light turning red, see [Running a race](./running-a-race#problems). To
put a lap right, see [Fixing laps](./fixing-laps).

## Lapstream stopped {#restart}

It might have been closed by accident, or the computer might have lost power or restarted to install an update.

**You keep** every race that was finalised, with its results, and everything you had set up: the event, the pilots, the format and the
timer's settings.

**You also keep** the race you were in the middle of. When you start the timing again, Lapstream picks that race up where it can:

| When Lapstream stopped | What you will find |
|---|---|
| The race was ready to start, or counting down | It is ready to start again |
| The race was being flown, and still has time left | It is still being flown, with its laps so far |
| The race was being flown, and its time has run out since | It has ended, and is waiting for you to click **Finalise** |
| The race had ended, but you hadn't finalised it | It is still waiting for you to click **Finalise** |

Whether you also keep the laps flown while Lapstream was closed depends on the timer:

- **A LapRF** goes on timing by itself. When Lapstream comes back, it asks the timer for the passes it missed, and they appear within a few seconds.
- **A RotorHazard timer** goes on timing by itself too, and sends the passes Lapstream missed.
- **An FPVGate** goes on timing for only 15 seconds without Lapstream. Any laps flown after that are lost.
- **A NaeTime timer** sends each pass only once, so any laps flown while Lapstream was closed are lost.
- **A timer that was switched off** has lost everything from that time.

If any passes can't be recovered, Lapstream tells you that laps may be missing.

### If Lapstream restarts itself {#restarts-itself}

If the part of Lapstream that does the timing stops working, the Lapstream window starts it again within a few seconds, and the timing carries on. You don't
need to do anything. The window tells you that it happened, and when. No sounds are played while it is down, so listen for the end of the race.

If it keeps stopping, the window says so and stops trying. Follow the steps below.

### If you have to open it again {#open-again}

1. Open Lapstream and click **Start** in its window. If the window is still open but nothing responds, close it first.
2. Give your open pages and the overlays in OBS a few seconds to reconnect. They do this by themselves, on every computer, tablet and phone. While a
   page is cut off, it says **Server link lost** at the top.
3. If one of them doesn't come back, [reload it](#stuck).
4. On the **Timing** page, click **Start**, with the same timer as before. A race can only be picked up on the timer it was flown on.
5. Wait for the timer's light to turn green.
6. Make sure the race bar says **Sound on**, then click **Test** to check that you can hear it.
7. Look at the race bar. It shows the race you were in the middle of. If you weren't in one, it shows the first race that has no result.

If that race is still being flown, let it finish. If the pilots have already landed, click **End Race**.

Then check its laps before you click **Finalise**. If too much is missing, click **Re-run** and fly it again. If you have the lap times from
somewhere else, for example a photo of the screen, you can [type them in](#by-hand) instead.

### If only the browser closed {#browser-closed}

Nothing is lost, and the race carries on. Lapstream runs in its own window, and the browser only shows it. Open the dashboard again with the link in
the Lapstream window.

The sound plays from one browser tab, so if that was the tab you closed, turn the sound on again in the race bar. Until you do, nobody will hear the
warning or the end of the race.

## A page or an overlay is stuck {#stuck}

An overlay on the stream has stopped moving, or the race bar shows a race that finished some time ago. That page has probably lost its connection to
Lapstream, because Lapstream was restarted or the network dropped.

It reconnects by itself, usually within a few seconds of Lapstream or the network coming back. Until then it goes on showing the last thing it was sent,
and an admin page says **Server link lost** at the top. If it is still stuck after half a minute, reload it:

- **For a page in a browser,** press **F5**, or use the browser's reload button.
- **For an overlay in OBS,** click its browser source, then **Refresh** in the bar under the preview. An overlay that shows nothing at all, because OBS was
  opened before Lapstream, needs this too.

If a page won't load at all, check that the Lapstream window is still open on the main computer, and that both computers are on the same network.

If a page loads but says that an admin can't sign in from this device, see [Being an admin on another device](../event/network#admin-elsewhere).

## The timer won't come back {#timer-gone}

First, deal with the race you were in. [The timer's light turns amber or red](./running-a-race#timer-quiet) explains how to stop it, and how to tell whether
its laps can be saved.

::: warning Finalise before you change to another timer
If the last race has ended and you want to keep its laps, click **Finalise** first. A race that hasn't been finalised can only be picked up on the timer it
was flown on, so with another timer, Lapstream gets that race ready to be flown again.
:::

Then go through the checks for your timer: [LapRF](../timer/laprf#not-connecting), [RotorHazard](../timer/rotorhazard#not-connecting), [FPVGate](../timer/fpvgate#not-connecting) or
[NaeTime](../timer/naetime#not-connecting). If
it still doesn't answer, you have two choices.

### Use another timer {#another-timer}

1. On the **Timing** page, click **Stop**.
2. Click **Replace timer**. Choose the new timer under **Your timers**, or add it with its name and address.
3. Put the new timer where the old one was, and click **Start**.
4. Measure its backgrounds and check its levels, as in [Setting the timer's levels](../timer/levels). Don't copy the old timer's numbers across,
   because no two timers read a signal in quite the same way.

The next race is ready, just as it was, and the results so far aren't affected.

### Carry on without a timer {#by-hand}

You can time the races with stopwatches and type the results into Lapstream. The standings, the finals and the running order all work from typed results
in the same way.

You need one person with a stopwatch for each pilot. Any phone has one, with a lap button. When to start it depends on the race:

- **In a race that is won by finishing first,** such as a final, start it on the start signal. The first lap then includes the flight
  from the start line.
- **In qualifying,** where the best laps count, start it when the pilot first passes the start/finish line.

Give the start signal yourself, because Lapstream won't sound the tone.

After each race:

1. On the **Race control** page, click the race in the strip along the top.
2. Click **Enter results by hand** in the panel on the right.
3. Type each pilot's lap times in seconds, with a space between them.
4. If you know that a pilot flew a lap but not how long it took, type **x** for it.
5. Tick **DNS** for anyone who didn't start.
6. Click **Save typed-in race**.

![The sheet for typing in a race: a row for each pilot with their lap times. One lap is an x, and the last pilot is ticked as DNS](/images/enter-results.png){width=530}

The next race in the strip is then the one to fly. If the timer comes back later, click **Start** on the Timing page, and Lapstream carries on from the first race
after the ones you typed in.

## Flying a race again {#fly-again}

**If you haven't finalised the race,** click **End Race** if it is still going, and then **Re-run**. Click each one twice.

**If you have finalised it,** take its result out first:

1. On the **Race control** page, click the race in the strip.
2. In the panel on the right, click **Take out**. The result stops counting, and the race can be flown again.
3. If it was the last race you ran, Lapstream gets it ready straight away. If other races have been flown since, it is marked **Skipped**. Click **Run
   this next**.

![A race's panel on the Race control page: its winner, that it counts, and the Move, Take out, Not a race and Enter results by hand buttons](/images/race-actions.png){width=530}

When you finalise the new race, its result counts. The running order then carries on from where it was.

The old result isn't deleted. It is listed in the same panel under **Races that count nowhere**, and you can put it back if you change your mind.

## A race counted in the wrong place {#wrong-place}

### The wrong pilots flew {#wrong-pilots}

Heat 1 was ready to race, but heat 2's pilots went to the start line. Lapstream can't tell. It knows pilots only by their channels, so it gave heat 2's laps
to the heat 1 pilots who use the same ones.

**The simplest answer is to fly it again.** Click **Re-run** if you haven't finalised the race. If you have, see [Flying a race again](#fly-again). Then fly both
heats with the right pilots.

If there isn't time, you can keep the laps by typing them into the right race:

1. If you haven't finalised the race, do it now, so that its laps are kept.
2. On the **Race control** page, open the race and click **Table** above the lanes. Write down the lap times, and the channel each belongs to. A photo of the screen
   will do.
3. Click **Not a race** in the panel on the right. Heat 1 is then ready to be flown, by the right pilots this time.
4. When heat 2 comes up, don't fly it. Click it in the strip, click **Enter results by hand**, and give each pilot the times from their own channel.

The table shows the first pass, **HS**, apart from lap 1. If the race is won by finishing first, add the two together for the first lap.

### A test flight was counted as a race {#test-flight}

Somebody flew a few laps to try the timer, and it was finalised as the first race of the day.

On the **Race control** page, click the race in the strip, then click **Not a race** in the panel on the right. It no longer counts for anything, and the real race
is ready to be flown.

### A result went to the wrong race {#move}

This can happen when [another timing system](../timer/other-system) runs the races. Lapstream works out which race it is seeing from the pilots in it, and now
and then it gets that wrong, for example when the same pilots fly twice in a row.

1. On the **Race control** page, click the race in the strip, then click **Move…** in the panel on the right.
2. Choose the race it should have been. The likeliest are at the top.
3. Look at what would change, then click **Put here**.

If every race since then is out by the same amount, for example because you started a round late, turn on **Bring the races after it too** before you
click **Put here**. **Undo**, in the same panel, puts everything back.

### The race that is ready is the wrong one {#wrong-next}

- **To fly another race from the same session,** click it in the strip, then **Run this next**.
- **If it is from the wrong session,** such as another round of qualifying when the finals should start, click the right session's name in the strip, then
  **Set active**.

## Reporting a problem {#report}

If Lapstream did something wrong, please tell us, even if you found a way round it. Reports go on GitHub, where Lapstream is developed. You need a free GitHub account and the internet, so it can wait until you are
home.

1. Click your name at the top of the page, then **Report a problem**.
2. Lapstream shows its log, a record of what it has been doing. Read through it, and delete anything you would rather not share.
3. Click **Copy the log**.
4. Click **Open the form**. Say what happened, and paste the log into the box for it.

::: warning Anyone can read a report
Lapstream leaves out of the log what it knows to be private, such as passwords, but check it yourself too. Don't put pilots' real names in what you write, and look at what is in a picture before you add it.
:::

**If Lapstream won't open,** [fill in the form](https://github.com/lapstream/lapstream/issues/new?template=bug.yml) without it. To find the log, open File Explorer, type `%APPDATA%\lapstream-electron` in the address bar and press
**Enter**. On Linux, [open this folder](#linux-folder) instead. It is the file called **lapstream.log**. Nothing has been left out of this one, so copy only the last few lines, and check them for names and for an admin set-up code.

## Updating Lapstream {#update}

When there is a newer version, the **Dashboard** says so at the top, with a link to its download. **About**, in the menu under your name, says so too.
Lapstream checks with GitHub, where its releases are kept, at most once a day. It sends nothing about you or your event, and with no internet it
just doesn't check. To hide the message until the version after that one, click the cross.

Lapstream never updates itself. To update it, close Lapstream, download the new installer and run it. On Linux, download the new AppImage and open that one from now on. Your events and settings are kept.
Update between events rather than on race day, so that you have time to try it first.

## Going back to the version you had {#go-back}

The first time a new version of Lapstream starts, it upgrades your event data, and older versions can't read it after that. Just before it does,
it saves a copy, so you can go back if you need to.

::: warning What you have done since isn't in the copy
The copy is from the moment you upgraded. Anything you have done since, such as races flown or pilots added, isn't in it.
:::

1. Close Lapstream.
2. Open File Explorer, type `%APPDATA%\lapstream-electron` in the address bar, and press **Enter**. On Linux, [open this folder](#linux-folder) instead.
3. Make a copy of the whole **data** folder somewhere else, so that you keep what you have done since the upgrade.
4. Open the **data** folder. Delete **db.sqlite**, and delete **db.sqlite-wal** and **db.sqlite-shm** if they are there.
5. Open the **before-upgrade** folder. Each folder in it is named with the date and time of an upgrade. Open the one you want to go back to.
6. Copy the files in it into the **data** folder. If you are asked, replace the files that are there.
7. Install the version of Lapstream that you had before, open it, and click **Start**.

If Lapstream can't upgrade your event data, it says why when you click **Start**. It leaves the data as it was, so you can install the version you
had before and carry on without following these steps.

## If your event data is damaged {#damaged}

It is rare, but a failing disk or a power cut can damage the file your events are in. When you click **Start**, the Lapstream window then says that your event
data is damaged, and shows you which folder it is in.

1. Close Lapstream.
2. Open File Explorer, type `%APPDATA%\lapstream-electron` in the address bar, and press **Enter**. On Linux, [open this folder](#linux-folder) instead.
3. Rename the **data** folder to **data damaged**. Keep it, as someone may be able to get your events back from it.
4. If you have [a copy of the data folder](#new-computer), put it here and make sure it is called **data**. If you don't, Lapstream makes a new folder with no events in it.
5. Open Lapstream and click **Start**.

## Moving to another computer {#new-computer}

Everything Lapstream knows is in one folder. If you have a copy of it, another computer can take over.

**Make a copy before the event,** and again whenever there is a long break, such as lunch or the end of the first day:

1. Close Lapstream, so that nothing changes while you copy.
2. Open File Explorer, type `%APPDATA%\lapstream-electron` in the address bar, and press **Enter**. On Linux, [open this folder](#linux-folder) instead.
3. Copy the whole **data** folder to a USB stick.

**To carry on with another computer:**

1. Install the same version of Lapstream on it. Open it, click **Start**, then close it again, so that it makes its own folder.
2. Open the same folder as before, and replace the **data** folder there with your copy.
3. Open Lapstream, click **Start**, and sign in with the same password as before.
4. Start the timing on the **Timing** page, and check the timer's light, the sound and the next race, as you would after [a restart](#restart).

Two things will be different, because the new computer has an address of its own:

- **The overlays.** If OBS is on a different computer, open [the overlays' page](../broadcast/#second-computer) at its new address, and copy each overlay's address again from there.
- **The timer.** If you gave the old computer a fixed address to reach the timer, give the new one the same address. See the page for your timer.

You can avoid the most common problems before you start. Plug the computer into the mains, turn off sleep in its power settings, and pause Windows updates
until the event is over.

## Finding Lapstream's folder on Linux {#linux-folder}

On Linux, Lapstream keeps your events, settings and log in `~/.config/lapstream-electron`. Folders whose names begin with a dot are hidden, so the
quickest way there is to type the address:

1. Open your file manager and press **Ctrl+L**.
2. Type `~/.config/lapstream-electron` and press **Enter**.
