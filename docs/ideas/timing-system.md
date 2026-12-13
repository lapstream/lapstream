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
| Surviving a crash mid-race | To build (step 5) |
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

Like RotorHazard it is both timing hardware and race software, so it could serve either path, one
per event:

- **Direct timing: the interface exists.** Since firmware 1.9 the device serves a timer-level
  interface over HTTP, which its RotorHazard plugin reads (`custom_plugins/fpvgate/interface.py`):
  `GET /api/rh/info` (each receiver's frequency and enter and exit levels, the firmware, the API
  version), `GET /api/rh/clock` (the device clock in µs), `POST /api/rh/node` (set a receiver's
  frequency or levels), and server-sent events at `/api/rh/events`: `rhPass` (receiver, device time
  in µs, peak) and `rhRssi` (every receiver's level, 20 times a second). That is the driver
  interface's up half already, so we write a driver for it, from the interface rather than the plugin's code, and don't
  need to give its developer an API.
- **Delegated timing: later.** The device also manages races: pilots, groups, formats, seeding,
  heats, race history and lap corrections on the signal graph. What it documents for other
  software is webhooks for race start, stop and laps, and exports; moving on to the next heat on
  the device is still alpha. Worth an adapter only for an event run on FPVGate's own race
  management that wants our overlays.
- **At our own events, direct.** Two race managers, its heats and formats and ours, would disagree.
  Its RotorHazard plugin can mirror start and stop to the device's own race, so its lap calls and
  lights keep working; we could do the same with race control in charge.

Questions for its developer:

- Is the `/api/rh/*` interface meant for clients other than the RotorHazard plugin, and will it
  stay stable under its API version?
- What does the `us` clock count from: the device's boot, or a time it can be set to?
- Does a pass carry its frequency, or only the receiver number?
- Are passes numbered, so one missed over Wi-Fi can be asked for again, as on the LapRF?
- Can a client start and stop the device's own race?

## How hard is it to work with every source?

With the race frame and race control built:

| Source | Path | What it takes | Size |
|---|---|---|---|
| Race frames from a file or URL, and replays | Delegated | Read and checked as frames; any system's bridge can write them | Done |
| Mock | Delegated | On the frame; a simulated timing system, no longer a second pipeline | Done |
| RotorHazard races | Delegated | An adapter; the research is done | Medium |
| FPVGate races | Delegated | An adapter; little of its race data is offered to other software yet | Unknown |
| LapRF | Direct | Built and checked on a V1; the separate process (step 5) is not | Done, but for step 5 |
| FPVGate | Direct | A driver for the interface it already has | Small |
| RotorHazard receivers | Direct | A plugin on the timer, listed in Community Plugins, and a driver for it | Small, plus publishing the plugin |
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
- **Swapping a slot** that isn't working right for a spare one, on the Timing page between races or the Race control page mid-race.
- **A pre-race check that every pilot is seen on their channel** during staging, so a transmitter
  on the wrong channel, or not switched on, shows before the start rather than after the first lap.
- **More than one timer:** sector timers anywhere on the course, their clocks synchronised, and one
  of them the start/finish line.
- **Timer health:** connected, powered, and each receiver's noise floor.

**Recording and review**

- **Keep every raw crossing and the signal strength for the whole race**, not just around each
  crossing: a lap the timer missed is placed by hand where its signal shows nothing detected.
- **Corrections, during the race and after it, on the race timeline or its table** ("The race
  timeline", below): add a missed lap, stop a false crossing counting, move a lap, while the raw
  record stays as it was.
- **Re-score a race from its raw crossings** with different settings, as the replay tool does for
  captured race frames.

**What timing software does that isn't timing**

- **Not losing a race:** the separate process, writing to disk as crossings arrive, resuming.
- **Publishing results online**, if the club wants a public results page.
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
   V1. FPVGate's driver waits for its developer's answers ("FPVGate", above). A new timer is
   brought up with [`../timing-hardware-testing.md`](../timing-hardware-testing.md).
5. **The separate process and recovery**, before any live use.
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
