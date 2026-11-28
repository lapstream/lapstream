# Direct and delegated timing

How a race reaches the app, agreed on 15 Nov 2026 and built with race control. Why the
app runs its own timing at all, and what is still to come, is in
[`../ideas/timing-system.md`](../ideas/timing-system.md).

A race reaches the app in one of two ways, named for who runs it:

- **Delegated timing:** another race system runs the race (RotorHazard, FPVGate's own race
  management, or any system with a bridge writing race frames), and its race director is the
  authority. We follow it.
- **Direct timing:** our own race control runs the race from timing hardware (the LapRF, FPVGate,
  RotorHazard's receivers). The hardware only reports crossings, and race control is the
  authority.

```
DELEGATED TIMING                              DIRECT TIMING
another race system runs the race             our race control runs the race

Race frames, RotorHazard, FPVGate races      LapRF, FPVGate, RotorHazard receivers, made-up timer
          │ adapter                                     │ driver
          ▼                                             ▼
     race frame                                 driver interface
 (the race system's terms)              (crossings, signal and health up;
          │                              frequencies, thresholds, start and stop down)
          │ cross-reference:                            │
          │ pilots, race, re-runs, slot                 │ race control, keeping the race log:
          │                                             │ our line-up, slot and rules
          └────────────────► resolved race ◄────────────┘
                       (our pilots, our race and its slot)
                                    │
              record the race, work out the figures, publish the feed
```

There are three seams:

- **The race frame:** a race as a race system states it, in its own terms: its ids for the
  pilots, its numbers for the race. Defined in
  [`normalized-schema.md`](../normalized-schema.md), "Sources and the race frame". Each race
  system has an adapter that translates its data into frames.
- **The driver interface:** what timing hardware reports, and what race control sends it (below).
  Each device has a driver that translates its protocol to and from it. Defined in
  [`race-log.md`](race-log.md).
- **The resolved race:** a race in our own terms, carrying our pilot ids, our race and the slot it
  fills. Both paths end here, and recording, the figures and the feed read nothing else. Defined
  in [`normalized-schema.md`](../normalized-schema.md), "The resolved race".

**Only delegated timing cross-references.** A race system's race arrives in its own terms, so the
ingest works out what it means in ours: each entrant is matched to one of our pilots by callsign,
then by an alias someone settled by hand; the race is looked up by the system's round and heat
numbers; a green flag is read as a fresh start, a false start or a restart from whether laps have
been flown; and at the checkered flag the race's pilots are compared with the running order to
find the slot it fills. Each step is an inference. Race control makes none of them: it staged the
race from the running order, so it knows the slot, the line-up's pilots and their channels, and
whether the race director pressed Restart. Sending a race frame would turn our own data into a race
system's terms only for the ingest to guess it back, and a guess can come back wrong (a duplicate
callsign, a round-number offset) where race control knew the answer. So race control hands over a
resolved race, and the race frame stays the race systems' contract, with our ids never in it.

**The format does a different job on each path.** In delegated timing it interprets a race someone
else timed, and a check such as the start check can flag where the two disagree. In direct
timing it decides the laps (minimum lap time, holeshot, finish), so there is nothing to disagree
with. The figures read it the same way on both.

**The Timing page's source picks the path.** A race system leaves race control off; timing hardware
turns it on, and the operator picks which devices take part, such as a LapRF on the timing line
and FPVGate sector timers. Devices can only be mixed in one race at the driver interface. The one time
both paths run at once is a trial alongside another timing system: its race is the feed, ours runs in shadow, and its result is the second result on the slot.

**Where it is in the code.** The cross-reference is `adapters/crossReference.js`, and the race
ingest (`services/raceIngest.js`) records the resolved race and works out the figures for both
paths. The mock is on the delegated side, as a simulated race system handing over frames. Direct
timing has its own stand-ins: the made-up timer, a LapRF with no hardware behind it, and playback of
LapRF captures and race logs ([`race-log.md`](race-log.md), "Playback" and "Made-up races").

What follows from that:

- **Who is the authority.** "The timing feed is the authority" still holds; with our own timing the
  feed is our race control. The race director's changes, during the race and after it, are
  decisions over the timer's crossings, and a result typed in on the race's slot still overrides
  them, for a race that went badly wrong or wasn't timed.
- **The race log is the record that never changes.** Laps are worked out from the timer's
  crossings in it by race control's rules, with the race director's decisions on top, so a wrong
  call can be traced and a race can be re-scored later with a different minimum lap time. That
  re-scoring isn't built yet: a change after the race uses the rules the race was run with.
- **A race carries its slot from the start.** Race control knows which race it is running (the
  running order's next, or the one moved up). The fitting rule in
  [`../ideas/program-into-format.md`](../ideas/program-into-format.md) is only needed for
  delegated timing.
- **Frequencies come from the format.** Heats keep the same pilots and channels for a whole session,
  so race control sends the line-up's channels to the timer when a race is staged: each format
  group lists its channels, and seat n takes the nth.
- **Race control is to run in its own process** (step 5, not built; today it runs in the server).
  [`../ideas/rotorhazard.md`](../ideas/rotorhazard.md) ("Companion apps, or all in Node?") says a
  separate program needs a concrete reason, and "must not be able to take the
  main process down" is one. Video recording in the main process made it unreliable at an event in
  October; losing a race is worse. So the drivers and race control live in a small process that
  writes every crossing to disk as it arrives, keeps timing if the dashboard server restarts, and
  resumes a race after its own restart. The resolved race is what it sends the server, and the
  packaged app starts both.

### The driver interface and the race log

What a timer reports, and what race control sends it, defined in [`race-log.md`](race-log.md). A **crossing** is "receiver N saw a pass at time T,
peaking at strength S": the lowest level every timer reaches, and what race control scores from.
Up from the timer also come **signal strength** (optional; for the race timeline, the pre-race
check that every pilot is seen on their channel, and calibration) and **health**. Down to it go
each receiver's **frequency** and **threshold**, and **start and stop**. Race control writes all of
it to the **race log**, one file per race, with its own lines beside the driver's: the race's
state, the sounds, and the race director's changes.

- **Crossings, not raw signal strength.** Timers hand over data at different levels: signal
  readings only (FPVGate's C5 receiver feeding its own S3 timer, a bare RX5808), crossings (the
  LapRF, FPVGate's timer interface), or whole races (FPVGate's own race management). Making signal
  the seam would throw away the LapRF's own detection, tuned on the timer, and re-detect from a
  status stream that arrives only at an interval. A device that sends only signal gets a detector
  in its driver, and hands over crossings like any other.
- **Lines, not frames.** A race frame restates the whole race and replaces the last one; a
  crossing is a fact that is added and never changed, so the race log only ever grows, which is
  what makes re-scoring possible.
- **The driver converts clocks.** Each timer stamps crossings on its own clock. The driver
  measures the offset, and keeps measuring it as the clocks drift, and gives each crossing our
  time beside the timer's own, so each timer's clock is dealt with in one place. It reads a
  timer's clock and never sets it: setting a LapRF's hung it (15 Nov).
- **The driver reports health,** connection included. The LapRF serves only its newest
  connection and never closes the old one, and a hung one went quiet 21 seconds before the
  connection dropped (15 Nov), so a regular record that stops arriving is the sign a timer has
  gone.
- **Pilots never come from the timer.** It knows receivers and frequencies; race control knows who
  it put on which.
- **Detection levels differ per device:** threshold and gain on the LapRF, enter and exit levels on
  FPVGate. So a driver carries its device's own levels rather than a shared scale. Race control
  sets only a threshold, per race; the rest of a timer's setup is on the Timing page
  ([`race-control.md`](race-control.md), "The timer's setup").

The two devices in view already line up with it:

| Driver interface | LapRF ([`../ideas/laprf.md`](../ideas/laprf.md)) | FPVGate ([`../ideas/timing-system.md`](../ideas/timing-system.md), "FPVGate") |
|---|---|---|
| A crossing | Passing: slot, timer clock (µs, whole ms), peak height; numbered, so a missed one can be asked for again | `rhPass`: receiver, device clock (µs), peak |
| Signal strength | Status: every slot, at an interval we set, down to 50 ms | `rhRssi`: every receiver, 20 times a second |
| Clock | The time record, asked for | `/api/rh/clock`, polled for the offset |
| Frequencies and levels | RF setup: frequency, threshold and gain | `/api/rh/node`: frequency, enter and exit levels |
| What the device is | Descriptor: firmware and protocol versions | `/api/rh/info`: receivers, levels, firmware, API version |

The LapRF side was settled from the home captures (15 Nov) and checked on a V1 (22 Nov).
FPVGate's waits for its developer's answers.
