# Connecting a LapRF 8-Way

The LapRF 8-Way is a timer made by ImmersionRC. It sits at the start/finish line, follows up to eight pilots at
once, and connects to your computer with a network cable. This page takes you from a LapRF in its box to
Lapstream hearing from it.

Lapstream has been tested with version 1 of the LapRF 8-Way, indoors. Version 2 may work, but nobody has tried it
with Lapstream yet.

## What you need {#what-you-need}

- The LapRF 8-Way and its power supply.
- A network cable long enough to reach from the timer to your computer, or to your network's router or switch.
- A network socket on the computer. If your laptop doesn't have one, a USB network adapter will do.

## 1. Plug it in {#plug-it-in}

There are two ways to connect the timer, and both work equally well once they are set up.

**Through a router or switch.** Plug the timer and the computer into the same router or switch. This is the easier
choice if you already have a network at the event, for example so that judges can use their phones.

**Straight into the computer.** Run one cable from the timer to the computer, with nothing in between. There is less to
carry and less to go wrong, but you need to give the computer a fixed address, as described in the next step.

## 2. Check the addresses {#addresses}

Everything on a network has an address, a set of four numbers such as `192.168.1.10`. Lapstream uses it to find the
timer. The LapRF shows its address on its own screen, and you can change it in the timer's menu.

The timer and the computer can only talk to each other if their addresses match in the first three numbers and differ in
the last. If the timer is `192.168.1.10`, the computer could be `192.168.1.20`.

**If you are using a router,** it gives the computer its address. Set the timer to an address that starts with the same
three numbers as your computer's, and that nothing else on the network is using.

**If the timer is plugged straight into the computer,** there is no router to give out addresses, so you set the
computer's yourself. In Windows:

1. Open **Settings**, then **Network & internet**, then **Ethernet**.
2. Find **IP assignment**, and click **Edit**.
3. Choose **Manual**, and turn on **IPv4**.
4. Under **IP address**, type an address that matches the timer's in its first three numbers, such as
   `192.168.1.20`.
5. In the box below it, type `255.255.255.0` if it is called **Subnet mask**, or `24` if it is called
   **Subnet prefix length**. They mean the same thing.
6. Leave the rest empty, and click **Save**.

::: warning If the computer is also on Wi-Fi
Many home and venue Wi-Fi networks use addresses that start with `192.168.1` as well. If the Wi-Fi and the timer both do,
the computer can't tell which of them to send to, and may not find the timer. Give the timer and the computer's
network socket different first three numbers from the Wi-Fi's, such as `192.168.50.10` and `192.168.50.20`.
:::

## 3. Tell Lapstream where it is {#address}

1. Click **Timing** in the top bar.
2. Click **Race control**, then **LapRF 8-Way**. If the page is showing a different timer, click **Replace timer** to
   get to the choice.
3. Give the timer a name you'll recognise, or leave it as **LapRF 1**.
4. Type its address, exactly as its screen shows it, and click **Save**.

![The step that asks "Where is the LapRF?", with the address 192.168.1.10 typed in](/images/laprf-address.png)

You only need to do this once for each timer. At your other events, choose it by its name under
[**Your timers**](./#your-timers).

The LapRF normally listens on port 5403, and Lapstream uses that unless you say otherwise. If yours has been set to a
different port, add it after a colon, as in `192.168.1.10:5404`.

## 4. Start it {#start}

Click **Start**. Within a few seconds the timer should say **Working**, with a green dot.

![The Timing page with the LapRF running, saying Working](/images/laprf-running.png)

The connection is working. The timer still needs to know how strong a signal counts as a pass, so go on to
[Setting the timer's levels](./levels) before you race.

## If nothing arrives {#not-connecting}

Click the timer's light in the race bar, at the top of the page. It says why Lapstream couldn't connect. Then check these,
in order:

1. **Is the timer on?** Check that its screen is lit and that the lights beside its network socket are too. If they
   aren't, try another cable.
2. **Is the address right?** Compare the one on the Timing page with the one on the timer's screen. To correct it, click
   **Stop** and change it under **The timer's address**.
3. **Is the computer on the same network?** Check that the first three numbers of the computer's address match the
   timer's.
4. **Is something else using the timer?** The LapRF talks only to the program that connected to it last. If another
   timing program is running, on this computer or any other, close it, then click **Stop** and **Start**.

::: warning Don't connect to a timer that is timing someone else's race
Because the LapRF only talks to its newest connection, clicking **Start** takes the timer away from whatever was using
it. If another program is timing a race with it, that program stops receiving laps.
:::

## During the event {#during-an-event}

**You don't need to set up the timer by hand.** Before each race, race control tunes it to the pilots' channels and sends it the
thresholds you chose in Lapstream. These replace any that were set on the timer itself.

**If the timer loses power,** it forgets those settings. That isn't a problem: when it comes back on, Lapstream
reconnects and sends them again. Any passes while it was off are lost, so the race usually has to be flown again.
Lapstream tells you when this has happened: click the timer's light to see.

**If the network cable comes out,** the timer keeps going and remembers the passes it saw. When you plug the cable back in,
Lapstream asks for the ones it missed, and they appear at the times they really happened.

In both cases the timer's light in the race bar turns amber after a second of silence, and flashes red after 15 seconds. Lapstream can't
tell which of the two has happened, so the rule is the same for both: keep racing on amber, and
[stop the race on red](../race-day/running-a-race#timer-quiet).
