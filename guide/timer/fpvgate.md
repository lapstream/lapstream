# Connecting an FPVGate

FPVGate is an open-source timer that you build yourself from two small boards.[\*](#notes) With the right receiver it can follow
up to eight pilots at once. It can connect to your computer in several ways, and most of this page is about choosing between
them.

## What you need {#what-you-need}

- **An FPVGate with the ESP32-C5 receiver.** This is the version that follows up to eight pilots. The version with an RX5808
  receiver times only one pilot, and Lapstream doesn't support it. FPVGate's
  [guide to the ESP32-C5 receiver](https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/C5_MULTI_PILOT.md) shows how to
  build one.
- **FPVGate firmware 1.9.1 or later.** Earlier versions can't talk to Lapstream. You can update a timer from a web browser with
  [FPVGate's flasher](https://fpvgate.xyz/flasher).

If you haven't built yours yet, read the next section first. The main board you choose decides which connections you can use.

## Choosing how to connect it {#choose-a-connection}

| | USB cable | Network cable | Wi-Fi |
|---|---|---|---|
| **Works with** | Most FPVGate main boards | The Waveshare ESP32-S3-ETH board only | Every FPVGate |
| **Setting up** | Plug it in | Plug it in, then look up or set its address | Join it to a network, then look up its address |
| **Longest distance** | About 5 metres | Up to 100 metres | Depends on the venue |
| **Power** | Through the same cable | Through the same cable, with Waveshare's PoE module and a PoE switch | A battery or USB supply at the timer |
| **Main risk** | The cable is short | You need the right board | The signal can drop out when the venue is busy |

**We recommend a cable for the timer on the start/finish line,** because every lap time depends on it. Here is what each choice is
like in use.

### USB cable {#usb}

This is the simplest, and the one to use while you get to know the timer. One cable carries both power and data, there is no
network to set up, and the timer always has the same address.

Its limit is distance. USB cables stop working reliably at about 5 metres, so the computer has to be near the start/finish
line. That is often fine in a small hall, and rarely outdoors. A computer can also use only one FPVGate over USB, because they
all have the same address. A few FPVGate boards can't connect this way at all, so check yours in the
[list of boards](https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/NETWORKING.md#usb-networking-rndis).

Use a cable that carries data. Some USB-C cables only charge, and the timer lights up on those but never connects.

### Network cable {#ethernet}

This is the best choice for a regular event, and the one we would build. A network cable can be as long as you are likely to
need, and other people's Wi-Fi and video don't affect it.

It works only if your FPVGate is built on the **Waveshare ESP32-S3-ETH**, which has a network socket. Add Waveshare's PoE
module and connect it to a PoE switch, and the network cable powers the timer too. You then have one cable to run and no
battery to go flat halfway through the day. PoE stands for Power over Ethernet, and the switch has to support it.

FPVGate's [guide to this board](https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/WAVESHARE_S3_ETH.md) lists the parts.

### Wi-Fi {#wifi}

Every FPVGate can use Wi-Fi, so it costs nothing extra and there is no cable for anyone to trip over. At a small, quiet venue it may be all
you need. Before you depend on it for an event, think about these:

- **It shares the air with everything else.** FPVGate uses 2.4 GHz Wi-Fi. Many radio control links use 2.4 GHz too, and so does
  much of the venue's own Wi-Fi. It may work well while you set up, then struggle when the pilots and
  spectators arrive.
- **Its range is short.** The antennas on these boards are small, and people and walls weaken the signal.
- **A dropout happens at the worst time.** The venue is busiest, and the signal at its weakest, when you are racing.

If you use it, put your router close to the timer, and try it with all your pilots switched on, not in an empty hall.

There are two ways to use Wi-Fi. The better one is to have the timer **join your network**, so the computer can stay on it as usual.
The other is for the computer to join the timer's **own hotspot**. That needs no router, but the computer then can't use Wi-Fi for
the internet or for anything else, such as judges' phones, while you race.

### If none of these fits {#another-way}

You may have an FPVGate with no network socket, and a start/finish line that is too far away for USB. One idea is a small
travel router beside the timer: the timer joins the router's Wi-Fi from a few centimetres away, and a network cable runs from the
router to your computer. We haven't tried this, so test it well before an event.

## Connecting it {#connect}

These are the steps in outline. FPVGate's own
[networking guide](https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/NETWORKING.md) covers each one in detail, and is
kept up to date with its firmware.

### By USB {#connect-usb}

1. Plug a USB-C data cable from the computer into the FPVGate's main board. If the board has two USB sockets, use the one
   connected to the ESP32-S3 itself, which is usually marked **USB**.
2. Wait a few seconds. Windows sees the timer as a network connection, with nothing to install.
3. Its address is always `192.168.7.1`.

If it doesn't appear, unplug the cable and plug it in again. After updating the firmware, take the power away completely before you
connect it.

### By network cable {#connect-ethernet}

1. Plug the timer into the same router or switch as the computer. The router gives it an address.
2. Open `http://fpvgate.local` in a web browser to reach the timer's own page. Go to **Configuration**, then **Connections**, then
   **Ethernet (Wired LAN)**, which shows its address. If the page doesn't open, look for the timer in your router's list of
   connected devices.
3. On that same page, tick **Use Static IP** and give the timer an address that nothing else uses, then click **Save
   Configuration**. Otherwise the router may give it a different address another day, and Lapstream won't find it.

You can also run the cable straight from the timer to the computer. With no router to give it an address, the timer
waits 45 seconds and then uses `192.168.8.1`. Give the computer the address `192.168.8.2` and the subnet mask `255.255.255.0`. The
LapRF page shows [where to set this in Windows](./laprf#addresses).

### By Wi-Fi {#connect-wifi}

To have the timer join your network:

1. On your computer or phone, join the timer's own hotspot. Its name starts with `FPVGate_`, and its password is `fpvgate1` until you
   change it.
2. Open `192.168.4.1` in a web browser. This is the timer's own settings page.
3. Go to **Configuration**, then **Connections**, then **Wi-Fi network**. Type your network's name and password, and click
   **Apply WiFi Settings**. The timer restarts.
4. Move your computer back to that network, and find the timer's address in the router's list of connected devices.

The address can change from day to day. Many routers can reserve one for a device, which saves you looking it up each time.

To use the hotspot instead, stop after step 1. The timer's address is then `192.168.4.1`.

## Tell Lapstream where it is {#address}

1. Click **Timing** in the top bar.
2. Click **Race control**, then **FPVGate**. If the page is showing a different timer, click **Replace timer** to get to the
   choice.
3. Give the timer a name if you like. If you leave it as it is, the timer's own ID becomes its name when it first connects.
4. The address for USB is already filled in. If you connected the timer another way, type its address instead.
5. Click **Save**, then **Start**.

![The step that asks "Where is the FPVGate?", with the USB address 192.168.7.1 filled in](/images/fpvgate-address.png)

Within a few seconds the timer should say **Working**, with a green dot. The timer still needs to know how strong
a signal counts as a pass, so go on to [Setting the timer's levels](./levels#fpvgate).

Leave the races to Lapstream from now on. FPVGate can run races from its own page too, but starting one there while race
control is using the timer means that two programs are giving it orders.

## It needs Lapstream to keep timing {#fifteen-seconds}

An FPVGate only times while a program is listening to it. If it hears nothing from Lapstream for 15 seconds, it stops counting passes until
Lapstream is back. Nobody can recover the laps flown in between, because the timer never recorded them.

A short break does no harm. When the connection comes back within 15 seconds, Lapstream asks for the passes it missed. So:

- **Don't click Stop on the Timing page while a race is being flown,** and don't close Lapstream.
- **If the timer was out of contact for longer,** Lapstream tells you that laps may be missing when the race ends. Look at the laps before you
  finalise, and fly the race again if too much is missing.

This is another reason to use a cable for the start/finish line. With Wi-Fi, a long dropout costs you laps.

## If nothing arrives {#not-connecting}

Click the timer's light in the race bar, at the top of the page. It says why Lapstream couldn't connect. Then check these, in
order:

1. **Can the computer reach it at all?** Type the timer's address into a web browser. If FPVGate's own page opens, the
   connection is fine, so check that the address on the Timing page is the same.
2. **By USB,** try another cable, in case yours only charges. Then unplug it and plug it in again.
3. **By network cable or Wi-Fi,** check that the address hasn't changed since last time. If it has, click **Stop** and type the new
   one under **The timer's address**. The timer keeps its settings.
4. **By Wi-Fi,** check that the timer hasn't switched to its own hotspot, which it does after about two minutes without your
   network, even during a race. If a network whose name starts with `FPVGate_` is in your computer's Wi-Fi list, make sure your
   own network is working, then unplug the timer and plug it in again.
5. **Is the firmware new enough?** FPVGate's own page shows its version. It needs to be 1.9.1 or later.

FPVGate's [troubleshooting page](https://github.com/LouisHitchcock/FPVGate/blob/v1.9.1-rc.3/docs/TROUBLESHOOTING.md) covers problems with the
timer itself.

## If you have more than one {#more-than-one}

You can use one on the start/finish line and others as [split timers](./#split-timers). Only one of them can be on USB, because
every FPVGate has the address `192.168.7.1` there. Put the others on Ethernet or Wi-Fi.

You can also swap between two on the same USB cable. Each FPVGate has an ID of its own, so Lapstream can tell which one is plugged
in, and keeps separate levels for each, because each one hears things a little differently.

- **To add the second one,** click **Stop**, plug it in, click **Replace timer**, and then **FPVGate** under **A new timer**.
- **To swap back,** click **Stop**, plug the first one in, click **Replace timer**, and choose it by name under **Your timers**.

### "A different timer" {#different-timer}

This means that the FPVGate plugged in isn't the one you chose. The race bar says so too, for example **The start/finish timer isn't
gate-7a3c**. Its passes are still counted, but with the other timer's levels. Between races, either plug the right one back in,
or click **Stop** and **Replace timer** and choose the one you are using.

## Notes {#notes}

\* We have tested Lapstream with an FPVGate by walking and flying one drone past it. It hasn't timed a full race with several pilots yet, so
hold a practice session with your own drones before you use it at an event.
