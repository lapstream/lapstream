# FPVGate

FPVGate ([github.com/LouisHitchcock/FPVGate](https://github.com/LouisHitchcock/FPVGate)) is a
home-built lap timer: an ESP32-S3 with an RX5808 receiver, or an ESP32-C5 receiver timing up to
eight pilots at about 1000 readings a second each. It detects a crossing when a channel's signal
rises above an enter level and falls back below an exit level, and times it at the peak. Its
developer approached the project. Its driver is built, and checked on one timer; what is left to do is in
[`TODO.md`](../../TODO.md), "FPVGate".

## How a computer reaches it

From its own Networking page (`docs/NETWORKING.md` at 1.9.1-rc.1): on
USB the timer is a network adapter (RNDIS) and a serial port, and the timing API runs over the
network adapter, the timer at 192.168.7.1 and the computer at 192.168.7.2, on Windows and Linux
only (macOS dropped RNDIS). On its own Wi-Fi hotspot it is at 192.168.4.1; joining the venue's
Wi-Fi it gets an address from the router; on Ethernet (the Waveshare S3-ETH board only) the
router's address or a fixed one set on the timer. A USB cable or a hotspot reaches one timer;
several at once need them on one network, each with its own address and a unique gate name,
which discovery and the `hello` report so clients can tell them apart. For race control, wired
is recommended, the start/finish line's timer at least: one on USB per computer, within about
5 m, and several on Ethernet, recommended as the Waveshare ESP32-S3-ETH build, which takes the
C5 receiver, with Waveshare's PoE module for one cable each. A small computer passing a
USB-connected timer onto Ethernet, such as an OpenWrt travel router, is an alternative, set up
rather than written, and untried. Wi-Fi may serve some, but it shares 2.4 GHz with the control
links, headsets and more, and the timers' small antennas reach only so far.

## Direct or delegated

Like RotorHazard it is both timing hardware and race software, so it could serve either path, one
per event:

- **Direct timing: the interface exists, now meant for us.** Firmware 1.9.0 served a timer-level
  interface over HTTP for its RotorHazard plugin only (`custom_plugins/fpvgate/interface.py`).
  1.9.1, a release candidate (`v1.9.1-rc.1`) when the driver was written, adds a second,
  versioned API meant for clients like ours by name: a WebSocket (`ws://<timer>/api/v1/ws`),
  matching server-sent events, and UDP discovery, documented at `docs/FPVGATE_API_V1.md` in the
  FPVGate repository. The driver (`server/services/fpvgate/driver.js`, `createFpvgateDriver`)
  targets this one, not `/api/rh/*`, as does the capture tool that records a timer for study
  (`server/bin/fpvgateCapture.js`,
  [`../timing-hardware-testing.md`](../timing-hardware-testing.md)): a `hello` on connecting
  (the timer's id, boot id and schema version), `pass` events (sequence number, timer slot,
  frequency, device time in µs, peak), `rssi` (every timer slot's level, subscribed at a rate we
  choose), `POST /api/v1/slots` to tune a timer slot (frequency, or `enter`/`exit` levels, or
  both), and a ping every few seconds that doubles as the clock reading and keeps a 15-second
  timing lease alive. Written from the API's own doc, and checked on a timer for its messages and
  setup writes, with what that showed at the top of `driver.js`; a drone has been walked and
  flown past it ([`../timing-hardware-testing.md`](../timing-hardware-testing.md)).
- **Delegated timing: later.** The device also manages races: pilots, groups, formats, seeding,
  heats, race history and lap corrections on the signal graph. What it documents for other
  software is webhooks for race start, stop and laps, and exports; moving on to the next heat on
  the device is still alpha. Worth an adapter only for an event run on FPVGate's own race
  management that wants our overlays.
- **At our own events, direct.** Two race managers, its heats and formats and ours, would disagree.
  Its RotorHazard plugin can mirror start and stop to the device's own race, so its lap calls and
  lights keep working; we could do the same with race control in charge.

What its API settles: the clock counts from the timer's boot and is read-only, so a ping's round trip gives the
offset; a pass carries its frequency and a number (`seq`), and `{"op":"replay","since":N}` asks for the ones after
it, from the last 64. A pass arrives whether or not the timer's own race is running, so the driver never starts one.
How a threshold maps onto the timer's two levels is in [`../design/timing-paths.md`](../design/timing-paths.md).

**No virtual FPVGate is planned.** Trying race control with no hardware is the virtual LapRF's job, for any timer, and
a second virtual timer would only clutter the timer picker. The driver's own network code is tested against a
stand-in timer (`server/tests/fpvgateDriver.test.js`).

## Open question

To decide when race control is run on it: whether a race's passes can be found again after the
race, from its recorded signal at other levels. That was set aside for the LapRF, whose signal
reaches us only 20 times a second, coarser than the timer's own detection
([`../design/timing-paths.md`](../design/timing-paths.md), "Crossings, not raw signal
strength"). FPVGate also offers a sampled stream, up to 100 readings a second of every timer
slot, of which it keeps the last 256 (about 2.6 seconds), which may be fine enough.
