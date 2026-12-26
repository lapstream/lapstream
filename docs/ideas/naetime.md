# NaeTime

A NaeTime timer under our race control (direct timing) is built and choosable on the Timing page.
**It has never been tried on a timer:** everything here is read from NaeTime's source, and the driver
has only talked to a stand-in written from the same reading. What to find out first is below, "To find
out on a timer".

NaeTime is an open timer and race program:
[github.com/Growney/NaeTime](https://github.com/Growney/NaeTime). The repository has no licence, so
nothing of it can be copied here, code or drawings. The driver is written from the messages the
firmware sends and takes, and the timer's drawing (`frontend/public/assets/timers/naetime.svg`) is our
own, from the parts' measurements in its board layout (`NaeTime Receiver/NaeTime Receiver.kicad_pcb`).

## The timer

A circuit board with up to eight RX5808 receivers, an ESP32-P4 board with a network socket, and a small
screen with four buttons. It connects by network cable only. Its firmware is `NaeTime.Node.MicroPython.Esp32/comms_board_arduino`
(C++, despite the folder's name).

| | |
|---|---|
| Connection | TCP, port 5005. One client at a time: it hangs up on any other |
| Address | 192.168.1.4 until changed, or from the network's router, both in the Network menu on its screen |
| Finding passes | On the timer, from 1000 readings a second of each timer slot, on levels it learns or levels it is set |
| A pass | Its time midway between the two sides of its peak, its height, and a count for that timer slot |
| Signal | Each timer slot's highest since the last message, 10 times a second unless asked for another rate |
| Clock | Microseconds since it was switched on, with a number that changes each time it is |
| Levels | 0 to 65535 |

NaeTime's own app isn't involved: race control does what it would. It has to be closed, as the timer
serves one client.

**Firmware from 9 December 2026 or later is needed,** the first to learn its own levels and to say what
they are. The firmware has no version number, so the driver goes by whether it answers when asked for
its detection settings.

## Automatic or manual levels

The timer can set the levels a pass starts and ends at itself, or have them set. The Timing page offers
both, **automatic** to start with, as the timer comes.

- **Automatic:** the timer follows each timer slot's background, and starts from its least pass, 5000
  above that. Once it has seen passes, a pass has to rise 65% of the way to that pilot's usual height
  to start, and reach half of it to count. The clubs' own settings for all of this stay as they are.
- **Manual:** each timer slot has an `enter`, with `exit` a percentage below it, as on FPVGate
  ([`../design/timing-paths.md`](../design/timing-paths.md)), and a race director can change one
  mid-race.

**Each race's staging tunes every timer slot again, on the same channel too.** Tuning is what makes the
timer forget what it learned. Without it, a weak pilot who follows a strong one on a channel would be
measured against the strong one: a peak under 65% of that height never starts, so it isn't even
reported as rejected, and the timer's own way back (learning afresh after three rejected peaks) can't
begin. A connection made again mid-race, or a race picked back up, doesn't tune a timer slot already on its channel, as
that would forget the pilots flying.

## Its limits

- **A pass is sent once.** It has no way to ask for one again, and the count is each timer slot's own,
  so laps flown while the connection is down are lost. Race control says so (`lapsed`), as it does for
  an FPVGate out of touch too long.
- **Two pilots can share a receiver.** NaeTime's app can set the timer up with fewer receivers than
  timer slots, each receiver switching between its own. Two pilots on one crossing together can't both
  be timed well. Lapstream doesn't look at how the receivers are shared.
- **It keeps what it is sent.** Channels, levels, and automatic or manual are saved on the timer a moment
  after they change, so NaeTime's app will find them as Lapstream left them. The LapRF and FPVGate
  drivers change nothing that outlasts a restart.

## To find out on a timer

The bring-up is [`../timing-hardware-testing.md`](../timing-hardware-testing.md)'s, stage by stage. What
matters most here:

1. Does it connect, and stay connected with 20 signal messages a second?
2. Its background with nothing on, on each timer slot, and how far that wanders.
3. How high a drone's passes stand, near and far, indoors and out. The manual levels to start from
   (12000, `exit` 16% below) are RotorHazard's usual 96 and 80, of the same receiver, carried over to this
   scale. They are a guess until then, as are the rises that count as a transmitter (`NAETIME_SHAPE`,
   `server/services/timing/timerSetup.js`).
4. On automatic: is the first pass of a race counted, before it has learned anything? Is a weak pilot's,
   straight after a strong one on the same channel?
5. How soon after a pass its message comes.
6. With the network cable pulled mid-race, how soon it takes a new connection.
7. How many receivers the timer has, and whether timer slots share them.
