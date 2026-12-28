# Running our own timing

It answers how close the
app is to being a full timing system, and the higher-level questions that raises: whether to
change direction, how to structure it, whether RotorHazard is still needed, and how hard it is to
work with every source. Our own timing is now the focus for the near future. Steps 1 to
4 of the suggested order are built: race control runs races on the club's LapRF
([`../design/race-control.md`](../design/race-control.md)), on the structure in
[`../design/timing-paths.md`](../design/timing-paths.md). This doc keeps the reasoning and what
is still to come.

It builds on two research notes and doesn't repeat them: [`laprf.md`](laprf.md) (the club's timer,
its protocol, and a capture session to run first) and [`rotorhazard.md`](rotorhazard.md) (another
timer and race system, and the source-neutral race frame proposed as the seam between sources and
the rest of the app). FPVGate, a home-built timer whose developer approached the project, has its own
section below.

## The short answer

- **It serves every event**, so it has to come as close to established timing software as a
  large event needs, publishing results online included, not just enough for a club night.
- **It isn't a change of direction; it adds a source.** Events run by someone else keep their own
  timing system, and the app stays their broadcast and results layer, reading their races as race
  frames. At events the club
  runs, the app could also be the timing system. One doesn't replace the other.
- **The first step is the same whichever way it goes:** the race frame from
  [`rotorhazard.md`](rotorhazard.md). Built: every feed and the mock hand over the same race
  frame, where one outside system's shape used to be the app's internal format, so a new source is
  an adapter rather than a shim or a third pipeline.
- **Two paths, named for who runs the race.** In **delegated timing** another race system runs it
  (RotorHazard, or any system through race frames) and we follow. In **direct timing** our own race control runs it from
  timing hardware (the LapRF, FPVGate). They meet at a race in our own terms, and everything after
  that is shared.
- **The size is in race control, not in the number of sources.** Turning raw crossings into a race
  (starts, tones, lap rules, restarts, radio setup, and not losing a race when something crashes)
  is most of the work. After that, each extra race system is an adapter and each extra timer a
  driver.

## Where the app is

| Job | Status |
|---|---|
| Formats, running order, line-ups, seeding, brackets, ranking | Built |
| Judging and penalties | Built |
| Overlays, commentary, track map | Built; the track map gets a faster source from our own timing |
| Results, history, corrections | Built; results on races, counted in slots ([`../design/slot-races.md`](../design/slot-races.md)) |
| Race control: staging, start, tones, finish, restarts | Built |
| Lap rules: holeshot, minimum lap time, double crossings, when a pilot has finished | Built |
| Radio setup: frequencies per race, gain, thresholds, calibration | Built, apart from calibration ([`laprf.md`](laprf.md), "Calibration, to explore") |
| Recording and review: raw crossings, signal-strength graph, re-scoring | Built: the race log, and the race timeline and its table during and after a race. Re-scoring a finalised race with other rules is still to build (step 6) |
| Surviving a crash mid-race | Built, and tried on a LapRF and an FPVGate (step 5) |
| Publishing results online | To build, or not needed |

## Change direction?

There are two kinds of event:

- **Events someone else runs**, such as the British Championships or the regional finals. The
  organiser chooses the timing system. The app reads it and handles formats,
  results, judging and the broadcast.
- **Events the club runs.** Here the app could be the timing system as well, talking to the club's
  LapRF timers directly.

Our own timing adds the second without taking away the first, so the direction holds: the app grows
a race director's role for the events where nobody else has one. The cost to weigh is that this is
the biggest single piece of work since the format graph, and it can't be tried for real until the
club's hardware is in hand.

## How to structure it

Agreed and built: delegated timing, where another race system runs the race
and we follow, and direct timing, where our own race control runs it from timing hardware. How
it works is in [`../design/timing-paths.md`](../design/timing-paths.md).

## The driver interface offered as a protocol

A driver is ours to write against a device's protocol; the LapRF's is
fixed. For a timer still being built, the driver interface could instead be published as a network
protocol the timing process listens on, so one driver covers every timer that speaks it. Firmware
in the field would then depend on it, so it would need a version, a sign-in for the device, clock
sync, crossings numbered and sent again after a reconnect, and a description of what the device
can do. FPVGate doesn't need it, as it has an interface of its own.

## Do we still need RotorHazard?

RotorHazard is two things: race software, and cheap do-it-yourself timer hardware (a Raspberry Pi
with a receiver per channel). Our race control overlaps the software, not the hardware.

- **For delegated timing**, reading races from an event run on RotorHazard, as `rotorhazard.md`
  plans: still useful, as any outside system's races are. Cheap now the frame exists.
- **For direct timing**, sending its receivers' crossings into our race control through a
  RotorHazard plugin: useful for a club that has RotorHazard hardware but wants our race control.

Suggested: build direct timing first. Delegated timing means running two race programs side
by side, a hard sell to a club. A plugin from RotorHazard's Community Plugins list makes the Pi a
box of receivers under our race control, and FPVTrackSide's connector already does this for
another race program (`rotorhazard.md`, "Its receivers under our race control"). The list is
also where RotorHazard's users would find Lapstream. Keep the stub adapter, the reminder of
source independence it was meant to be, until an event run on RotorHazard needs its races read.

## FPVGate

FPVGate ([github.com/LouisHitchcock/FPVGate](https://github.com/LouisHitchcock/FPVGate)) is a
home-built lap timer: an ESP32-S3 with an RX5808 receiver, or an ESP32-C5 receiver timing up to
eight pilots at about 1000 readings a second each. It detects a crossing when a channel's signal
rises above an enter level and falls back below an exit level, and times it at the peak. Its
developer approached the project. Read from its README and its RotorHazard plugin
([fpvgate-rh-plugin](https://github.com/LouisHitchcock/fpvgate-rh-plugin)); nothing
tried on a device.

**How a computer reaches it** (its own Networking page, `docs/NETWORKING.md` at 1.9.1-rc.1): on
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

The questions that were here for its developer are answered by 1.9.1's own doc, without having
to ask:

- **Is the interface meant for clients other than the RotorHazard plugin, and will it stay
  stable?** Yes: `/api/v1/*` is versioned (`schemaVersion` in the `hello`) specifically for
  outside timing clients, Lapstream named among them.
- **What does the clock count from?** The timer's boot, read-only; a ping's round trip gives the
  offset, as `createTimerClock` (`server/services/driverSync.js`) already assumed.
- **Does a pass carry its frequency?** Yes, beside its timer slot.
- **Are passes numbered, so one missed can be asked for again?** Yes: each pass has a `seq`, the
  hello and every pong carry the count so far (`latestPassSeq`), and
  `{"op":"replay","since":N}` asks for what came after it, from a ring of the last 64.
- **Can a client start and stop the device's own race?** Yes (`/api/v1/race/start` and `/stop`),
  but the driver doesn't: a pass arrives whether or not the timer's own race is running, so, as
  the LapRF driver's `start()` and `stop()`, there is nothing to do with them yet.

What it doesn't answer, left as comments in `driver.js` until a timer can settle them: the exact
shape of a subscribed event on the wire, and whether a gain change can be sent on its own. How
`setThreshold(timerSlot, value)` maps onto a timer slot's two levels is decided: it sets `enter`,
and `exit` goes with it, a percentage below
([`../design/timing-paths.md`](../design/timing-paths.md)).

To decide when race control is run on it: whether a race's passes can be found again after the
race, from its recorded signal at other levels. That was set aside for the LapRF, whose signal
reaches us only 20 times a second, coarser than the timer's own detection
([`../design/timing-paths.md`](../design/timing-paths.md), "Crossings, not raw signal
strength"). FPVGate also offers a sampled stream, up to 100 readings a second of every timer
slot, of which it keeps the last 256 (about 2.6 seconds), which may be fine enough.

## How hard is it to work with every source?

With the race frame and race control built:

| Source | Path | What it takes | Size |
|---|---|---|---|
| Race frames from a file or URL, and replays | Delegated | Read and checked as frames; any system's bridge can write them | Done |
| Mock | Delegated | On the frame; a simulated timing system, no longer a second pipeline | Done |
| RotorHazard races | Delegated | An adapter; the research is done | Medium |
| FPVGate races | Delegated | An adapter; little of its race data is offered to other software yet | Unknown |
| LapRF | Direct | Built and checked on a V1 | Done |
| RotorHazard receivers | Direct | Built, with a plugin on the timer, and run on its simulated receivers; never on a real one | A test on a timer, and listing the plugin |
| FPVGate | Direct | Built, and checked on a timer with one drone, walked and flown; no race with several pilots yet | Small left |
| Virtual LapRF and playback | Direct | A LapRF with no hardware behind it, and captures and race logs played back | Done |

The hard part was never the number of sources. It was that one outside system's shape was the
internal format: race recording read its field names in eight places in `raceStore/heats.js`, and
the mock ran its own pipeline. The race frame fixed that once. It settles some of the differences
`rotorhazard.md` lists: the holeshot becomes a pilot's own start or part of lap 1, and a producer
that can measure the timer's clock against ours converts its instants. Others wait for a source
that needs them: crossing times beside lap durations, and laps flagged rather than removed. Direct
timing needed one change to what was built, splitting the ingest
([`../design/timing-paths.md`](../design/timing-paths.md)).

## The jobs, in full

The list, with additions.

**Running the race** (built: race control)

- **The start sequence:** arm the race, then sound the start tone after a random delay. In a
  heads-up race the tone's instant is the race start, so the sound and the recorded start must
  line up; a PC's audio delay matters here.
- **Countdowns and other sounds:** the countdown, the time-up signal, a last-lap call. For
  reference, established timing software ships seven: countdown to start, start of race, end of
  race, lap crossed, lap crossed as leader, invalid lap, and joker lane crossed.
- **The finish:** a lap count or a time limit, the grace period to finish a lap in progress, and
  when the race is over.
- **The holeshot:** in a heads-up race the first crossing isn't a lap; in qualifying each pilot's
  timing starts at their own first crossing.
- **Lap rules:** the minimum lap time, and double crossings.
- **False start, abort and restart.** The question in [`program-into-format.md`](program-into-format.md)
  of telling a re-run from the next run goes away, because the race director pressed Restart.

**Radio setup**

- **Frequencies per race**, sent to the timer from the line-up's channels, with a check for
  frequency sets that interfere with each other.
- **Gain, threshold and calibration per receiver.** Established software calibrates each slot,
  and how is unconfirmed. Default thresholds live on the Timing page; every race starts at them, and the race
  director changes one for that race only, on the race timeline.
- **Moving a pilot off a timer slot** that isn't working right to a spare one: on the Timing page for
  the rest of the day, or on the Race control page for one race, before its start.
- **A pre-race check that every pilot is seen on their channel** during staging, so a transmitter
  on the wrong channel, or not switched on, shows before the start rather than after the first lap.
- **More than one timer:** sector timers anywhere on the course, their clocks synchronised, and one
  of them the start/finish line ([`../design/split-timing.md`](../design/split-timing.md)).
- **Timer health:** connected, powered, and each timer slot's noise floor.

**Recording and review**

- **Keep every raw crossing and the signal strength for the whole race**, not just around each
  crossing: a lap the timer missed is placed by hand where its signal shows nothing detected.
- **Corrections, during the race and after it, on the race timeline or its table** ("The race
  timeline", below): add a missed lap, stop a false crossing counting, move a lap, while the raw
  record stays as it was.
- **Re-score a race from its raw crossings** with different settings, as the replay tool does for
  captured race frames.

**What timing software does that isn't timing**

- **Not losing a race:** writing to disk as crossings arrive (built), and resuming.
- **Publishing results online**, if the club wants a public results page ([`sharing.md`](sharing.md)).
- **The race director's screen:** one person, under pressure, big controls and keyboard shortcuts.

**Testing without the hardware:** built in step 3, beside the mock feed and the button-press
simulator. Playback plays LapRF captures and race logs back through the driver interface, made-up
races fly pilots past a model of the LapRF taken from the captures, and the virtual LapRF runs
them live, so race control can be tried from the Timing page
([`design/race-log.md`](../design/race-log.md), "Playback" and "Made-up races").

What a race director expects from timing software: keyboard control, sounds, a spoken announcer,
camera switching, a backup computer, and passing history with both clocks.

## The race timeline

The design for seeing and correcting a race's laps, built as the Race control page:
[`../design/race-control.md`](../design/race-control.md), "The race timeline".

## Suggested order

1. **The race frame.** Done
   ([`../normalized-schema.md`](../normalized-schema.md), "Sources and the race frame").
2. **The capture sessions with a club timer** ([`laprf.md`](laprf.md)): done at
   home. Another timing program driving the timer, and a V2, wait.
3. **Race control against played-back crossings.** Done
   ([`../design/race-control.md`](../design/race-control.md),
   [`../design/race-log.md`](../design/race-log.md)).
4. **The LapRF driver** and the timer's setup on the Timing page. Done and checked on the
   V1. FPVGate's driver is checked on a real timer with one drone ("FPVGate", above). A new timer is
   brought up with [`../timing-hardware-testing.md`](../timing-hardware-testing.md).
5. **Picking a race back up after a crash.** Built
   ([`../design/race-control.md`](../design/race-control.md), "Picking a race back up") and tried on
   a LapRF and an FPVGate, which showed no need for a separate process
   ([`../design/timing-paths.md`](../design/timing-paths.md)).
6. **Review:** re-scoring a finalised race with other settings. The race timeline and its table
   after a race were built in step 3.
7. **A trial at a club night alongside another timing system**, listening to the same timer
   through the relay or a mirrored switch port, never a second connection, which would take the
   timer from it ([`laprf.md`](laprf.md), "Listening beside another timing program"), and
   comparing every race. The slot model already holds two results side by side, so the comparison
   costs little.
8. **RotorHazard's receivers for direct timing**, through a plugin on the timer
   ([`rotorhazard.md`](rotorhazard.md), "Its receivers under our race control"), tried first on
   its simulated receivers. Then RotorHazard and FPVGate races for delegated timing, when an
   event needs them.
