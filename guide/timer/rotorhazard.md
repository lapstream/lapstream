# Connecting a RotorHazard timer

RotorHazard is an open-source timer, run by a Raspberry Pi, with a receiver for each pilot.[\*](#notes) Lapstream uses it as a timer only: it hears
the drones go past and says when, and Lapstream runs the race. You add a small plugin to the timer once, and nobody needs to open RotorHazard's
own pages on race day.

## What you need {#what-you-need}

- **A RotorHazard timer that already works,** on RotorHazard 4.4.0 or later. RotorHazard's
  [user guide](https://github.com/RotorHazard/RotorHazard/blob/v4.5.2/doc/User%20Guide.md) covers building one and setting it up.
- **Lapstream's plugin for RotorHazard.** It's free, and the steps are [below](#install).
- **RotorHazard's admin username and password.** You chose them the first time you opened its pages.
- **A network cable,** if the timer has a socket for one. Wi-Fi works too, but [a cable is safer](./fpvgate#wifi) for the timer on the start/finish line.

## Which versions work {#versions}

| RotorHazard | Does it work with Lapstream? |
|---|---|
| 4.3.1 or earlier | No. The plugin won't load, so update RotorHazard first |
| 4.4.0 to 4.5.2 | Yes. We tested 4.4.0 and 4.5.2, on simulated receivers |
| 4.6.0, still in beta | It should. We tested its first beta, 4.6.0-beta.1, on simulated receivers |
| Anything newer | Probably, but try it before an event |

RotorHazard's version is at the bottom of its pages. The plugin has a version of its own, and 0.1.0 or later works with this version of Lapstream.

The plugin uses a part of RotorHazard that could change in any update. If that happens, Lapstream tells you that it can't get crossings from
this version, so laps don't go missing without you knowing. Don't update RotorHazard just before an event.

## Step 1: install the plugin {#install}

You only do this once. Do it at home, because downloading the plugin needs the internet.

1. On your computer, [download the plugin](https://github.com/lapstream/lapstream-rotorhazard/archive/refs/heads/master.zip). It's a zip
   file, and you can leave it zipped.
2. Open RotorHazard's pages in a web browser, as you usually do, and go to **Settings**.
3. Open **Plugins**, and click **Upload**.
4. Choose the zip file, and click **Import Plugin**. RotorHazard says that the installation succeeded.
5. Open **System**, click **Restart**, and confirm it. Wait for RotorHazard to come back.

Open **Plugins** again to check. **Lapstream** should be in the list, marked **Loaded**.

**To update the plugin later,** follow the same steps with a new download. It replaces the old one.

::: tip If you would rather copy the files yourself
Unzip the download. Copy the folder `custom_plugins/lapstream` into the `plugins` folder of RotorHazard's data folder on the Raspberry Pi, which is
usually `~/rh-data`. Then restart RotorHazard.
:::

## Step 2: connect it {#connect}

1. Plug the timer into the same router or switch as the computer.
2. Open RotorHazard's pages in a web browser on the computer that runs Lapstream. If they open, Lapstream can reach the timer too.
3. Look at the top of the browser for the timer's address. If it says `http://192.168.1.20:5000`, the address is `192.168.1.20`.
4. Close RotorHazard's pages.

Your router may give the timer a different address another day, and Lapstream won't find it then. Many routers can reserve an address for one
device, which saves you looking it up each time.

## Step 3: tell Lapstream where it is {#address}

1. Click **Timing** in the top bar.
2. Click **Race control**, then **RotorHazard's receivers**. If the page is showing a different timer, click **Replace timer** to get to
   the choice.
3. Give the timer a name you'll recognise, or leave it as **RotorHazard timer 1**.
4. Type its address, and click **Save**.
5. Click **Start**.

![The step that asks "Where is the RotorHazard timer?", with the address 192.168.1.20 typed in](/images/rotorhazard-address.png)

Within a few seconds the timer should say **Working**, with a green dot. At your other events, choose it by its name under
[**Your timers**](./#your-timers).

RotorHazard normally uses port 5000, and Lapstream does too unless you say otherwise. If yours has been set to a different one, add it after a
colon, as in `192.168.1.20:80`.

## Step 4: set it up {#set-up}

![A RotorHazard timer's settings on the Timing page: Exit below enter for the whole timer, then a row for each of its eight timer slots with In use, Default enter and Background](/images/rotorhazard-setup.png){width=400}

1. **If the timer has fewer than eight receivers,** untick **In use** for the timer slots it doesn't have, and click **Save**.
   RotorHazard calls its receivers nodes, and node 1 is timer slot 1 in Lapstream. With four nodes, for example, untick timer slots 5 to 8.
   Otherwise a pilot could be put on a receiver that isn't there. If Lapstream says that a seat has no timer slot, your format has races with
   more pilots than the timer has receivers. [Change the format](../event/choosing-a-format) to smaller races first.
2. **[Measure the backgrounds](./levels#measure),** with every video transmitter switched off.
3. **Check the levels.** Lapstream uses its own, not the ones saved in RotorHazard. If you already have levels that work, you can
   [bring them across](./levels#rotorhazard).

## On race day {#race-day}

**Leave RotorHazard's own pages alone while you race.** Starting a race there, or changing its heat, channels or levels, would change the receivers
that Lapstream is using.

**If the network drops,** the timer keeps timing. When it is back, Lapstream asks for the passes it missed, and they appear at the times
they really happened. The timer keeps the latest 400, which is several races' worth.

**If RotorHazard restarts, or the timer loses power,** it forgets any passes it hasn't sent, and times nothing until it is back. Lapstream then sets the
receivers' channels and levels again by itself, and tells you that laps may be missing.

**If one receiver stops working,** Lapstream says which timer slot isn't answering, and which pilot is on it. You can
[move that pilot to a spare](./levels#in-use) before the next race.

::: warning Keep the timer on a network you trust
The plugin has no password of its own. Anyone on the same network could use it to change the timer's channels, so don't put the timer on a network
that spectators can join.
:::

## If nothing arrives {#not-connecting}

Click the timer's light in the race bar, at the top of the page. It says why Lapstream couldn't connect:

| What it says | What to do |
|---|---|
| Can't reach RotorHazard | Check that the timer is on, and that its pages open in a browser on this computer. If they do, compare the address there with the one on the Timing page |
| Its Lapstream plugin didn't answer | [Install the plugin](#install), or restart RotorHazard if you just have. Check that RotorHazard is 4.4.0 or later |
| The plugin is too old | [Install the latest one](#install) |
| The plugin is newer than this Lapstream can use | Update Lapstream |
| RotorHazard is still starting | Wait a minute |
| RotorHazard has found no receivers | Check its nodes on RotorHazard's own pages. They have to work there first |
| Can't get crossings from this version of RotorHazard | Look for an update to the plugin. If there isn't one, go back to the version of RotorHazard you had before |

If a pilot's timer slot isn't answering, check that the timer really has that receiver, and untick **In use** if it hasn't.

## Going back to RotorHazard {#going-back}

Lapstream never changes the setup saved in RotorHazard. To go back to your own channels and levels, click **Stop** in Lapstream, then restart
RotorHazard. You can leave the plugin installed, because it does nothing until Lapstream connects.

To remove it, open **Plugins** on RotorHazard's **Settings** page, click **Delete** under Lapstream, and restart RotorHazard.

## Notes {#notes}

\* We have run whole races on RotorHazard's own simulated receivers, but Lapstream hasn't timed a real drone with one yet. Hold a practice
session with your own drones before you use it at an event. If something goes wrong,
[tell us about it](https://github.com/lapstream/lapstream/issues).
