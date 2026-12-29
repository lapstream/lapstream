# Running our own timing

Why the app times races itself, and what is still to come. How it works is in
[`../design/timing-paths.md`](../design/timing-paths.md) and
[`../design/race-control.md`](../design/race-control.md). The timers have docs of their own:
[`../timers/laprf.md`](../timers/laprf.md), [`../timers/rotorhazard.md`](../timers/rotorhazard.md),
[`../timers/fpvgate.md`](../timers/fpvgate.md) and [`../timers/naetime.md`](../timers/naetime.md).

## Why

There are two kinds of event:

- **Events someone else runs.** The organiser chooses the timing system. The app reads its races and handles
  formats, results, judging and the broadcast (**delegated timing**).
- **Events the club runs.** The app is the timing system as well, talking to the timers directly (**direct
  timing**).

The second adds to the first and doesn't replace it. It has to serve every event, so it has to come as close to
established timing software as a large event needs, not just enough for a club night.

The size is in race control, not in the number of sources. Turning raw crossings into a race is most of the work,
and after that each extra race system is an adapter and each extra timer a driver.

## Still to come

- **A trial at a club night beside another timing system,** listening to the same timer through the relay or a
  mirrored switch port, never a second connection, which would take the timer from it ([`../timers/laprf.md`](../timers/laprf.md),
  "Listening beside another timing program"), and comparing every race.
- **A check for channels that interfere with each other** in a line-up.
- **Suggested thresholds** from a race just flown ([`../timers/laprf.md`](../timers/laprf.md), "Calibration, to explore").
- **Races from RotorHazard or FPVGate as race systems** (delegated timing), when an event run on one needs it. Each
  is an adapter. RotorHazard's is researched ([`../timers/rotorhazard.md`](../timers/rotorhazard.md), "Reading its races"). Little of
  FPVGate's race data is offered to other software yet.
- **Publishing results online** ([`sharing.md`](sharing.md)).
- **What a race director may expect from other timing software** and we have no plan for: camera switching, and a
  backup computer.

## The driver interface offered as a protocol

An idea, not planned. A driver is ours to write against a device's protocol. For a timer still being built, the
driver interface could instead be published as a network protocol the server listens on, so one driver covers every
timer that speaks it. Firmware in the field would then depend on it, so it would need a version, a sign-in for the
device, clock sync, crossings numbered and sent again after a reconnect, and a description of what the device can do.
