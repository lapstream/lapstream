# Connecting a timer to Lapstream

For people who build lap-timing hardware or race software for drone racing and want it to work
with Lapstream. It covers the two ways in, what Lapstream needs from your timer, and what to
send. Nothing here asks you to change your timer to suit Lapstream. The section on what makes a
timer easy to drive is what bringing up the LapRF taught.

## Two ways in

Lapstream takes a race in one of two ways, named for who runs it
([`design/timing-paths.md`](design/timing-paths.md)):

| You've built | The way in | Who writes the code | Works today |
|---|---|---|---|
| Race software that runs its own races: heats, lap rules, results | **Race frames.** Your system writes each race as a small JSON object to a file or a URL, and Lapstream reads it. Your race director runs the race; Lapstream follows it for formats, overlays and results. | You: a small bridge, or a few lines in your own software | Yes |
| Timing hardware that reports passes | **A driver.** Lapstream's race control runs the race, and your device reports the passes. | Lapstream, from your protocol's documentation, or you, as a pull request | For the LapRF and FPVGate; for RotorHazard and NaeTime, not yet tried on a real timer; others to come |

A system that is both, such as RotorHazard or FPVGate, can offer both. Each event picks one, as
two race managers running the same race would disagree.

## Race frames: for race software

Write the whole race so far as one JSON object each time it changes, and Lapstream reads it:

- **From a file** your system rewrites. Lapstream reads it every second by default. Write each
  frame to a temporary file and rename it over the old one, so a read never meets half a frame.
- **From a URL** that answers a plain `GET` with the frame. Lapstream asks every second by
  default (every 200 ms at the most often), and gives up on a request still unanswered after
  five of those.

On the Timing page, choose "Race frames from a file" or "Race frames from a URL" and give the
path or address. A frame Lapstream can't read is refused, and the Timing page says why.

A heads-up race under way, Afterburn two laps in and Bandit one:

```json
{
  "source": { "kind": "my-timer" },
  "race": {
    "ref": { "round": 2, "heat": 1 },
    "label": "Round 2 Heat 1",
    "className": "Open",
    "state": "racing",
    "startedAtMs": 1795437000000
  },
  "entrants": [
    {
      "ref": "17",
      "callsign": "Afterburn",
      "number": 17,
      "frequencyMhz": 5658,
      "position": 1,
      "scoredLaps": 2,
      "totalSeconds": 64.512,
      "laps": [
        { "number": 1, "seconds": 33.204 },
        { "number": 2, "seconds": 31.308 },
        { "number": 3, "seconds": null, "counts": false }
      ]
    },
    {
      "ref": "42",
      "callsign": "Bandit",
      "number": 42,
      "frequencyMhz": 5769,
      "position": 2,
      "scoredLaps": 1,
      "totalSeconds": 35.871,
      "laps": [
        { "number": 1, "seconds": 35.871 },
        { "number": 2, "seconds": null, "counts": false }
      ]
    }
  ]
}
```

What a frame has to get right:

- **Durations are in seconds, instants in ms since 1970,** and each field's name says which. An
  instant is on the wall clock, so the computer writing frames must keep the same time as the
  Lapstream laptop, or be that laptop.
- **Laps are numbered from 1, and a lap's time is how long it took.** If your system has a lap 0
  (a holeshot): where every pilot starts on the tone, the run from the grid is part of lap 1;
  where each pilot starts at their own first crossing, send that crossing as the pilot's
  `startedAtMs`.
- **The last lap may be the one in progress,** with `seconds` null and `counts` false.
- **Leave out a list you don't have, or send null, but never send it empty.** An empty `laps`
  says the pilot has none, and Lapstream clears the laps it saved for them.
- **`race.state` drives recording:** `idle`, `staging`, `arming`, `racing` or `finished`. The race
  starts each time it goes to `racing`, so after a false start or a restart, send `racing` again.
  `finished` records the result.
- **Entrants are matched to Lapstream's pilots by `callsign`,** then by an alias someone has
  settled on the Roster's Aliases tab. An entrant who matches nobody is shown but not recorded until then.
- **`race.ref` holds your round and heat numbers,** which tell one race from the next, and
  `entrants[].ref` your id for the pilot. Lapstream's own ids never appear in a frame.
- **`race` null says your system is on no race,** between heats, say.
- **Keep the frame's bytes the same until the race changes.** Lapstream compares each read with
  the last to tell a new frame from no change. A "written at" time in the frame would make every
  read a new frame, and a finished race would be recorded again each time.

`source.kind` names your system. The full field list, with what each field is for, is in
[`normalized-schema.md`](normalized-schema.md), "Sources and the race frame".

**Trying it.** Click "Try the demo" on the Dashboard, then on the Timing page switch the source
to your file or URL. The example's callsigns are two of the demo's pilots, so they match. Frames
saved one per line, as NDJSON, play back through "Replay a recorded event".

## A driver: for timing hardware

With a driver, Lapstream's **race control** runs the race. It stages each race from the event's
running order, tunes a timer slot to each pilot's channel, sounds the start, and scores laps from
your device's passes by its own rules: the holeshot, the minimum lap time, the finish. It keeps
every pass and signal reading in a race log, so a lap can be corrected and the race traced
afterwards. Your device needs no idea of pilots, heats or laps; it reports what its timer slots saw.

### What Lapstream needs

| | What | What Lapstream does with it |
|---|---|---|
| **Passes** (needed) | Each pass: the timer slot, its time on the device's clock, and the signal's peak | Scores the laps |
| **The clock** (needed) | The device's clock, read whenever asked | Puts each pass on Lapstream's own clock, from an offset it measures again every few seconds. It never sets your clock |
| **Timer slot setup** (needed) | Set each timer slot's frequency and detection levels, and read them back | Tunes each race's channels, and sets the level the race director chooses for the race |
| **What the device is** (needed) | Model, firmware, protocol version, number of timer slots | Shows it with the timer's health on the race bar, and tells versions apart |
| **Signal levels** (wanted) | Every timer slot's level, regularly, ideally 20 times a second | Draws the race timeline, where a missed lap is placed by hand; checks each pilot's transmitter is on before the start; measures each timer slot's background |
| **Something regular** (wanted) | The signal levels, or a heartbeat | Notices a lost connection, as a device can stop serving a client without closing the connection |

Levels stay in your device's own terms: a threshold and gain on the LapRF, enter and exit levels
on RotorHazard and FPVGate. A device that reports only signal, and detects no passes itself, can still work, with
a detector in its driver, but passes from the device are better: its own detection is tuned for it.

### What makes a timer easy to drive

Bringing up the LapRF found each of these the hard way ([`timers/laprf.md`](timers/laprf.md)). None
is required, but each one missing is more work in the driver, or a race at risk:

- **Number the passes, and let a client ask for a range again.** Over Wi-Fi a message will go
  missing; with numbers the driver sees the gap and fills it.
- **Let the clock be read, and never need it set.** Say what it counts from and in what units.
  Setting a LapRF V1's clock hung it.
- **Answer every change with the timer slot's setup as it now stands,** so the driver can check it
  took.
- **Give a way to take a timer slot out of use without disturbing the others,** such as a frequency
  off the race bands. Race control parks every timer slot with no pilot on it. On a V1, switching
  one timer slot off shifted the others' readings, so the driver parks them on 5945 MHz instead.
- **Take commands as fast as a client sends them, or say what pace you need.** A V1 takes only the
  first of several commands in one network packet, and ten sent as fast as it answered hung it.
- **Let the device's own minimum lap go to zero,** or as low as it goes. Race control applies its
  own per race, so the device's should drop nothing.
- **Make a restart plain,** with the pass numbers starting again from 1 or the clock going back.
  The driver sets the device up again on every connection and after a restart, so it needs to
  know one happened.
- **Say what a second client does.** A LapRF serves only its newest connection and never closes
  the old one, so the first client simply hears nothing more.
- **Send a pass soon after it happens.** Lapstream orders passes by their time, so a late one
  still scores right, but the live overlays show it only once it arrives. A LapRF's arrive 0.05
  to 2.5 seconds after the peak.
- **Version the protocol, report the version on connecting, and document it publicly.**
  Lapstream's drivers are written from a protocol's documentation.

### Questions to answer

The questions a new timer's bring-up asks first
([`timing-hardware-testing.md`](timing-hardware-testing.md), stage 1). Answer what you can; "not
known" is a fine answer.

**Connecting**

1. How does a client connect (TCP, HTTP, WebSocket, server-sent events, serial, UDP), on which
   port, and how is the device's address set?
2. What happens when a second client connects while one is connected?
3. If the device stops answering, what shows on it, and what brings it back?

**The clock**

4. What are its units and resolution, and what does it count from: power-on, or a time it can be
   set to?
5. How is it read, and what happens if a client sets it?
6. How far does it drift?
7. With more than one device on a course (sector timers), can their clocks be kept together?

**Passes**

8. What does a pass carry: timer slot, frequency, time, peak, anything else? Is its time the
   signal's peak, or where the signal crossed a level?
9. How long after the pass does its message arrive?
10. Are passes numbered, counting from when, and can a client ask for missed ones again?
11. Does the device drop passes itself, for a minimum lap or anything else, and can that be turned
    off?

**Signal**

12. How often does the device report every timer slot's level, by default and at the fastest, and
    in what units?

**Timer slots**

13. How many timer slots are there, and what frequencies will each take, off the race bands
    included?
14. What are the detection levels (threshold, gain, enter and exit), and their units and ranges?
15. Does the device answer each change, and can its setup be read back?
16. Can several commands go in one message, and how quickly may commands follow one another?
17. Does switching one timer slot off, or retuning it, change what the others read?

**Switched off and on**

18. What does the device forget, and what does it keep? Do its clock and its pass numbers start
    again?

**Its own race**

19. Does the device have a race of its own (start lights, lap calls, a race it records), and can a
    client start and stop it?

### What to send

Open an issue on Lapstream's repository called "Timer: " and the timer's name, with:

1. A link to the protocol's documentation, and the firmware and protocol versions it covers.
2. Your answers to the questions above.
3. If you can, a recording of what the device sends, each message with the time it arrived:
   connecting, a few passes on two timer slots, a frequency change, and the device switched off and
   on. Recordings become the driver's test data, so send only what is yours to give under the
   project's licence, with no real pilots' names in it.
4. Whether a device can be lent, or whether you can run the bring-up tests in
   [`timing-hardware-testing.md`](timing-hardware-testing.md) on yours.

### What happens then

Lapstream writes the driver, which translates your protocol into the driver interface race control
speaks ([`design/race-log.md`](design/race-log.md)). With it comes a virtual version of your
device, answering as the real one does, for the tests to run the real driver against, so a later
change that forgets one of its habits fails in the tests rather than at an event. The driver is
then brought up on a real device through the five stages of
[`timing-hardware-testing.md`](timing-hardware-testing.md), from first contact to races under race
control, and the README's status table lists the timer once they pass.

### Writing the driver yourself

Pull requests are welcome, after an issue: the driver interface is internal, and may still change.
A driver's pull request brings:

- the driver, in Node.js, in a folder of its own under `server/services/`, as the LapRF's is in
  `server/services/laprf/`, and registered in `server/services/timing/timers.js`;
- its virtual device, as `server/services/timing/virtualLaprf.js` is the LapRF's, and tests that
  run the driver against it, as `server/tests/laprfDriverConnection.test.js` does;
- the recordings it was written from;
- notes on what the device did at each bring-up stage, in `docs/ideas/`, as
  [`timers/laprf.md`](timers/laprf.md) has the LapRF's.

The project's rules are in [`AGENTS.md`](../AGENTS.md), and every commit is signed off
([`CONTRIBUTING.md`](../CONTRIBUTING.md)).

### A protocol Lapstream defines

Not built. For a timer still being designed, Lapstream could publish its driver interface as a
network protocol, so that one driver covers every timer that speaks it. Firmware in the field
would then depend on it, so it would need a version, clock sync, numbered passes sent again after
a reconnect, and a description of what the device can do. If you would build to it, say so in your
issue; whether it gets built depends on whether anyone would.

## Timers in view

| Timer | The way in | Where it stands |
|---|---|---|
| ImmersionRC LapRF 8-Way | Driver | Built, and checked indoors on a version 1. Version 2 and outdoor use are untested |
| RotorHazard | Driver, through our own plugin on the timer; its races through an adapter later | The plugin and driver are built and work on the simulated receivers of RotorHazard 4.4.0, 4.5.2 and 4.6.0-beta.1. It can be chosen on the Timing page, which says it hasn't been tried on a timer ([`timers/rotorhazard.md`](timers/rotorhazard.md)). Reading its races isn't started |
| FPVGate | Driver, from the timing API (`/api/v1`) of firmware 1.9.1; race frames later, for an event run on its own race management | Its driver is written from that API's doc ([`design/timing-paths.md`](design/timing-paths.md), the table at the end), and checked indoors on a timer for its messages, its setup writes and a drone's passes ([`timing-hardware-testing.md`](timing-hardware-testing.md)). More than one drone at once and outdoor use are untested |
| NaeTime | Driver, over the network to the timer itself, with NaeTime's own app not involved | Written from its firmware's source, and tested against a stand-in only. It can be chosen on the Timing page, which says it hasn't been tried on a timer ([`timers/naetime.md`](timers/naetime.md)) |
