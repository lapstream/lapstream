# Track map calculations

How the live track graphics (distance bar, track map) derive marker positions
from sparse timing data. **Authoritative** for timing and pace; where
[`plans/live-track-map.md`](plans/live-track-map.md) disagrees, this wins (that
doc remains the reference for SVG authoring and the sector editor).

The server side is built: `derived.paceByPilot`, `derived.positionByPilot`,
`derived.markerTrailMs` (measured from how late crossings arrive), exact gaps on a
feed's path, and
`events.estimatedLapTimeMs` (set on the Track page). The distance bar (`track-bar`, plus
`track-lanes`) is live, and so is the map (`track-map`, drawn on the Track page;
see [`overlays.md`](overlays.md)). Where the timing points placed on the map match the
timing's sectors, markers move sector by sector ("Timing points" below).

**Words**. A **gate** is an obstacle on the track, 12 to 30 of them,
and the timing knows nothing about gates. A **timing point** is a place where the timing
hardware can record a pass: the **start/finish line**, and 0 to 10 more placed on the map
anywhere round the lap, at a gate or between two. A **sector** is the stretch between two
consecutive timing points with a timer, so N of them besides the line make N+1 sectors, and a **split** is a
pilot's time through one. Nothing in the timing code is called a gate.

-------------------------------------

## Status key

Every idea below is tagged so we can tell settled decisions from open ones.

- **[CURRENT]** — agreed, this is the model we're building toward
- **[OPEN]** — needs a decision before implementation
- **[POSTPONED]** — good idea, deliberately deferred; revisit later
- **[REJECTED]** — considered and declined, with the reason recorded

Tag new questions as they come up.

-------------------------------------

## Assumptions

- 3 lap race
- All pilots start simultaneously (the whole model, and the pace ghost, depend
  on this)
- Every lap is identical in layout — in very general terms: lap 1 is generally a
  little slower due to having to take off and accelerate up to speed, lap 2 is
  the quickest, and lap 3 may be very slightly slower than lap 2 due to battery
  drain
- No sectors, for this initial thought process
- 2 pilots, for ease of explanation

-------------------------------------

## Shorthand definitions

| Marker | Meaning |
| --- | --- |
| M1 | start line |
| M2 | end of lap 1 / start of lap 2 |
| M3 | end of lap 2 / start of lap 3 |
| M4 | end of lap 3 |

-------------------------------------

## Text based representation of the horizontal track map

```
M1     M2     M3     M4
|______|______|______|
```

-------------------------------------

## The graphics  **[CURRENT]**

Two views of the same underlying data, selectable by the operator depending on
their screen layout. Neither replaces the other.

1. **Track map** — a simplified loop graphic that vaguely represents the real
   track. Answers *where is each pilot on the track right now*. One track per
   event: a single path that starts at the start/finish line and runs in the
   race's direction, worked out from the course on the Track page: a smooth curve
   through each control point and pass, straight through each gate and tunnel
   (`server/shared/trackLine.mjs`). The overlay is sent points close together along it, and draws a
   curve through those (centripetal Catmull-Rom). It may
   cross itself (a figure of eight). A marker sits at the fraction of its
   current lap along the path's length, so it moves at a steady rate between
   crossings. A timing point is stored with the pass it is at, or as the spot on the map where it
   was placed by itself, so editing the line
   leaves it at its physical place rather than sliding it round with the
   line's length. Where they match the timing's sectors, markers move by them
   ("Timing points").
2. **Horizontal distance bar** — the M1–M4 bar above. X-axis is distance through
   the race, measured in laps. Answers *who is ahead and by how much track*.

-------------------------------------

## Core mechanism

### Predict, then correct

We predict each marker's position from a predicted lap time, and correct it when
real timing data arrives. This is the same shape as client-side prediction with
server reconciliation in netcode. The interesting design work is all in the
*correction* half.

### Following the pilot, a little behind at the line  **[CURRENT]**

Built after real heats were replayed in a side-by-side trial and it was
chosen. It replaced a curve that ran straight to 85% of a deliberately slow lap
estimate, then crept toward the line, with a 90 ms ease that jumped the marker
forward when the crossing landed. A pilot slower than their estimate slowed down
on screen and then surged away from the line at up to 30× lap pace.

A marker chases **where its pilot was a moment ago**:

- **Up to the last confirmed crossing**, that position is known: the pilot at a
  steady pace between the two crossings either side (`lapStartAtMs` and
  `previousLapStartAtMs`).
- **Past it**, it is predicted from the lap prediction, `estimateMs`. A narrow net
  short of the line stops it crossing before the timing says the pilot has:

  ```
  x = time into the lap / predicted lap
  f = x                                     while x ≤ 0.95
  f = 1 − 0.05 · exp(−(x − 0.95) / 0.05)    thereafter, and never above 0.999
  position = laps completed + f
  ```

- **The trail.** "A moment ago" is the trail. It is zero for the first 40% of a
  lap, builds to the timing source's `markerTrailMs` at the line, and is paid back
  over the first 40% of the next lap (smoothstep both ways). It gives the timing
  time to report a crossing before the marker reaches the line. Lap 1 has nothing
  to pay back, so it runs with none until the trail starts to build.
- **Speed.** The marker moves at the speed of the point it chases, plus the gap to
  it over 6 seconds, never backwards, and never slower than half lap pace toward a
  position the timing has confirmed. Every correction is a change of speed, never a
  jump.

Rules that hold throughout:

- A marker **never crosses a line the timing has not confirmed**.
- **Monotonic.** A correction behind the marker holds it rather than reversing it.
  A drop of more than half a lap is a new race, and the marker starts again from it.
- **Frame-rate independent**, and an overlay reloaded mid-race opens where the
  pilot was rather than at the start.
- **Ghosted while it waits.** Once the net has slowed a marker below half pace, it
  is drawn grey, like a stale pilot or one not away yet: to a viewer, all three
  mean "not racing as far as we can tell".

It is `stepMarker` in `frontend/lib/trackMotion.js`, which the track bar, the
lanes and the track map all run through `hooks/useTrackMotion.js`.

Against the motion it replaced, on the trial's 88 heats (real lap times from BC
2026 and the 2026 Regional Finals; laps 2 and up):

| | Outside system, before | Outside system, now | Fast source, before | Fast source, now |
| --- | --- | --- | --- | --- |
| Fastest point of a typical lap | 30× lap pace | 1.6× | 29× | 1.2× |
| Slowest point of a typical lap | 43% of lap pace | 45% | 62% | 45% |
| Laps that dip below half pace | 57% | 71% | 32% | 75% |
| Behind its pilot mid-lap (median) | 1.0 s | 0.4 s | 1.0 s | 0.3 s |
| Crosses the line after the drone (median) | 2.2 s | 3.0 s | 0.8 s | 1.3 s |

Two things follow:

- **The line can be on time or smooth, not both.** The old jump is what made the
  old marker punctual at the line.
- **Slowing into the line is still there on most laps.** It is what waiting for
  the timing looks like, and with a prediction that is right on average, about half
  of pilots are later than predicted. What changed is that it ends in a gentle
  speed-up rather than a surge, and the marker is grey while it waits. Shortening
  it takes a source that reports sooner or more timing points ("Timing points").

The figures come from a replay with an assumed even pace between crossings.
The outside system's delays are drawn from the 175 crossings measured in the MultiGP DrOx
captures; the fast source's 0.2–0.8 s is an assumption.

### The trail, measured  **[CURRENT]**

The trail is how far behind its pilot a marker runs, so that
the timing has almost always reported a crossing before the marker reaches it. It is
measured from the crossings as they arrive (`services/markerTrail.js`), not set per
source:

- **How late each crossing is.** For each new crossing, the moment its frame arrived
  less the crossing's true time: the start the feed states, plus the pilot's lap and
  split times. A crossing counts once.
- **The trail** (`derived.markerTrailMs`) is the 98th percentile of the heat's delays
  so far. Until a heat has five, the previous heat's make up the measure; before
  anything at all, the source's default (an outside system's 2.0 s, the mock's 1.0 s).
- **Not measured:** crossings already on the feed when a heat is first seen (a
  backlog), anything against a start inferred from the crossings themselves (it would
  measure the inference), and a report over 10 s late (an edit, not a delay).
- **Clocks.** The measure sets the timing PC's clock (the start it states) against the
  server's, and the markers work on the same two, so any difference between them is
  absorbed. The OBS PC's clock is the other half: see "Server time".

A source that reports in tenths of a second gets a trail of tenths without anything
being set.

### Why the trail is measured  **[CURRENT]**

Every attempt to smooth the markers had ended in a longer fixed trail. The DrOx captures (36 heats, 383 crossings) showed why. The outside system's delay is not
0.7–3.0 s at random per crossing, as the fixed trail assumed. Within a heat it is a
steady amount plus up to a second of jitter: 80% of crossings land within half a second
of their heat's median, and the jitter is that system's once-a-second update. The steady
amount shifts between sessions, about 1–2 s on the Saturday and about 3 s on the Sunday,
most likely the timing PC's clock drifting from the logging PC's. Pooling the two days
made the spread look more than twice what any race sees, and a fixed trail is right for
one kind of day at most.

The delay runs from the timing hardware to the race director's timing software (local), up
to its JSON API (hosted in the US), through its once-a-second update (enforced by the
software or the API, unknown), our once-a-second request, and our own processing. Only the update
varies within a heat; our request lines up with it the same way all heat.

Replayed over the database's 89 heats with delays rebuilt from those captures (each
heat a recorded heat's steady amount, each crossing a recorded jitter), six sector
timers:

| | Stalls per lap | Behind the drone mid-lap |
| --- | --- | --- |
| Saturday-like delays, fixed 2.0 s | 1.2 | 2.2 s |
| Saturday-like delays, measured | 0.7 | 2.6 s |
| Sunday-like delays, fixed 2.0 s | 6.0 | 3.7 s |
| Sunday-like delays, fixed 3.0 s | 2.6 | 3.4 s |
| Sunday-like delays, measured | 0.7 | 4.1 s |

Lap-by-lap motion stalls 0.7–0.9 times a lap on the same delays, and 3 or 9 sector
timers follow the same pattern. The measured trail holds smoothness at that level on
either day and at any number of timing points; the cost is following the real delay.
The stalls left are pilots slower than predicted, not the delay. The splits are made up
(each sector varying 6% lap to lap) until a capture with sector timing exists.

**Through that system's API the map ran 2.5–4 s behind the drones**, and no motion can do
better without showing an order at a timing point that the timing has not confirmed,
which would mislead commentators and viewers. Part of Sunday's
extra second may be clock difference rather than delay, in which case the true lag is
shorter. Faster data is the only way past it (the LapRF item in TODO); when that has
been tried, revisit this section.

### Server time  **[CURRENT]**

The overlays run on a separate PC (OBS, always), often offline at
an event with nothing keeping its clock in step with the server's. A marker is placed by
comparing the feed's times with "now", so a clock a second out puts every marker a
second out, and can push one into a timing point before its report arrives. Every feed
message carries `sentAtMs`, the server's clock as it went. The overlay takes the largest
recent "sent minus received" as its offset (the quickest message is closest; a local
network adds milliseconds) and runs the markers and the race status card's elapsed time
on server time (`lib/serverClock.js`; `serverNow` from `useRaceData`).

### Timing points  **[CURRENT]**

Where a split has a timing point on the event's track map, markers move **sector by sector**:
each sector is a stretch of its own, corrected at every timing point, and the marker only guesses as
far as the next one. The rules above hold per sector rather than per lap.

- **Which points, on race control's timers.** Each split timer stands at one of the map's points
  ([`design/split-timing.md`](design/split-timing.md), 9), so nothing is matched by number, and a marker
  moves by them from the tone. A marker never passes a point the timing has not confirmed, so one it could
  only wait at is left out for that pilot (10): a point with no timer, a split timer with no point, one with
  no timer slot for them, and one quiet or stopped, until it has seen them again. The sectors either side
  of a point left out are predicted as one (`computeMarkerSplits`; `positionByPilot.timingPoints` is the
  points left). With none left the marker moves lap by lap.
- **Which points, on another timing system.** The server decides (`derived.sectorTiming`): timing points are in use
  when there is one fewer than the sectors timed, the start/finish line
  ending the last. A race takes the count from its own first finished lap, and until then from
  the event's earlier races, so only the event's first race starts lap by lap and
  switches once a lap is done. When the counts don't match, markers move lap by lap
  and the Dashboard's Track map line says why. They are matched to sectors in
  the order they fall along the line.
- **Where each timing point is.** The fraction of the line's length the map draws it
  at. Worked out by the server with the line, and sent as each one's `along`, so a marker reaches a timing point exactly where it is drawn. The track bar and the
  lanes use the same fractions: a position in laps is then distance round the track,
  the same on all three graphics.
- **A prediction for each sector** (`paceByPilot.sectorEstimatesMs`): the lap
  prediction split by each sector's share of the lap — the pilot's own from their
  flying laps with a time through every sector (one that only missed a split left out still counts), blended toward the field's as their lap is, else
  the field's, else the lap 1s' with the allowance taken off sector 1, else even
  shares. Shares rather than each sector's own times, so the warm-up and last-lap
  terms carry through. On lap 1 the allowance is all in sector 1, where the start is.
- **Motion.** A steady pace between confirmed crossings
  (`positionByPilot.recentCrossings`, the last four); past the last one, the sector's
  prediction, with the net short of the next timing point sized to that sector's
  predicted time. A marker never passes a timing point the timing has not confirmed.
- **The trail is steady**, the whole of the measured trail all the way round. Built up and paid back at every timing point, a few seconds apart,
  it would halve the marker's speed into each one and nearly double it out.

-------------------------------------

## Estimating lap time

### Estimator choice  **[CURRENT]**

Two figures per pilot, both in `derived.paceByPilot`:

- **`usualMs`, their usual lap**: a median of their **flying laps** (lap 2 on) at
  this event, with **recent heats counting more**. Each earlier heat of theirs
  counts 0.7 of the heat after it, so a lap's weight halves about every two heats.
  The race in progress counts as their newest heat.
- **`estimateMs`, the lap being flown**: their usual lap plus the lap 1 allowance
  on lap 1, then half their usual lap and half their last one. A last lap more
  than 1.5× their usual one had a problem in it (the same factor that ghosts a
  pilot), so the next prediction uses the usual lap alone. After lap 1, its time
  less the allowance stands in for the last lap.

Why each part, checked against BC 2026's laps:

- **Pilots warm up through a day.** Against the median of all their laps so far,
  a pilot's 3rd heat runs 14% faster, their 4th 10%, and their 7th still 4%. An
  all-laps median lags behind them; weighting recent heats follows them.
- **Half the last lap** follows a pilot through a heat: one finding their rhythm,
  or one with a damaged quad.
- **Still a median**, so a 90-second crash lap barely moves the usual lap.
- **Lap 1 carries the start**, so it is left out of the usual lap and given an
  allowance instead: how much longer lap 1 took than laps 2 and 3, as the median
  over **this session's earlier races**, 1.5 s until one has run. It depends on how
  a session starts: 1.1 s in qualifying and 3.2 s in the finals at BC 2026.

| Prediction, laps 2 and up | Typical miss | Runs slow by (median) |
| --- | --- | --- |
| All laps so far, plus 5% (the earlier estimate) | 3.6 s | 3.1 s |
| All laps so far | 2.5 s | 1.8 s |
| Recent heats count more | 1.8 s | 0.6 s |
| **Recent heats count more, half last lap** | **1.4 s** | **0.6 s** |

The race's own heat is left out of the event history (`liveHeatId`): its laps are
persisted as it runs, and counting them twice would weight it double.

Note for implementation: "this event" should mean the laps that count as
competitive flying. Whether practice and open-flying rounds feed the estimator is
a config decision, but they should be treated consistently for all pilots or the
field benchmark in the cascade is skewed.

### Cold start cascade  **[CURRENT]**

Fall through in order until there is a usual lap (`source` says which step):

1. **This pilot's flying laps this event** (`pilot`), blended with the field below
   until they have three (`blended`).
2. **The field's flying laps**: everyone else's this event (`field`). If anyone
   has flown, we know roughly what the track is worth.
3. **The lap 1s flown so far, less the allowance** (`first-laps`), for the first
   minute of an event, before anyone has flown a second lap.
4. **The race director's estimate** (`director`), entered per event: at the very
   start nobody has flown at all. Used as entered, as a usual lap.

### Blending in early data  **[CURRENT]**

With only one flying lap we shouldn't trust it fully — a pilot who flukes an 18
shouldn't immediately get an 18-second marker speed for the rest of the heat. So
blend the pilot's own figure towards the field's on a fixed schedule:

| Flying laps | Weight on pilot | Weight on field |
| --- | --- | --- |
| 1 | 50% | 50% |
| 2 | 75% | 25% |
| 3+ | 100% | — |

Three hardcoded weights rather than a shrinkage formula: trivial to reason about
when you're staring at a marker that looks wrong. The field's figure for a pilot
leaves out their own laps, or it would pull the blend toward themselves.

### Outlier rejection  **[CURRENT]**

**No separate rejection layer for the usual lap.** It is a median, which discards
crash laps by construction. The last-lap half of a prediction is not a median, so
it has its own cut: a last lap over 1.5× the usual lap is ignored.

If the usual lap is ever swapped for a mean or an exponentially weighted average,
explicit rejection has to come back: something like excluding laps above ~1.5×
the pilot's median from the *estimator* while still *displaying* them normally.

-------------------------------------

## Flow of the calculations

One heat, the first of the event, with a race director's estimate of 30 seconds
and a 2-second trail.

**Lap 1.** Nobody has flown, so every usual lap is the director's 30 s and lap 1 is
predicted at 31.5 s, with the default allowance. Markers leave the line together,
with no trail until 40% of the lap.

**P1 crosses at 20 s**, and the timing reports it at 21.7 s. Running at 31.5 s pace,
P1's marker is two-thirds of the way round. It speeds up to about 1.6× lap pace,
crosses the line at 25.7 s, and settles onto lap 2. The first lap of an event is
the biggest correction there is, because the director's estimate is a guess.

**P1's lap 2** is predicted at 18.5 s: nobody has a flying lap yet, so their usual
lap is the lap 1s flown less the allowance, and their lap 1 less the allowance
stands in for their last lap.

**P2 crosses at 40 s.** Their marker reaches the net at about 32 s, slows, turns
grey at 33 s and waits just short of the line until the timing reports the crossing
at 41.7 s. Then it carries on at lap pace, in its own colour again.

**The next heat** starts from real data: every pilot who flew has a usual lap, and
this session's lap 1 allowance has been measured.

-------------------------------------

## The record ghost  **[CURRENT]**

A ghost of the lap record for the event, shown as a moving target line — the
same idea as the world record line in Olympic swimming broadcasts. Rendered so it
doesn't get in the way of the readability of the markers for pilots actually in
the race.

Two refinements over the original sketch:

- **A pace line, not a fixed line.** A marker moving at record pace from the race
  start, so it's directly comparable to the live markers. This works precisely
  because everyone in a heat starts together — that's what makes the swimming
  version legible.
- **Reset it at every lap line.** It should track the *lap* record, not the 3-lap
  total. Otherwise a pilot who loses two seconds on lap 1 has the ghost disappear
  off the end of the bar, and it stops being useful for the rest of the race.
  Resetting per lap keeps it informative for all three laps.

-------------------------------------

## Data integrity

### Overrun, crashes and missing detections  **[CURRENT]**

Real timing hardware misses passes and double-triggers. A pilot can also simply
crash and take a minute to get airborne again. From our side these are
indistinguishable — in both cases a detection we expected does not arrive —
so one rule covers both.

**Past 1.5× the predicted lap with no detection, the server flags the pilot
`stale`**, and the marker is ghosted grey. By then it has usually been waiting in
the net, grey already; `stale` is what anything reading the feed for "we have lost
this pilot" keys on. The marker keeps its position — no snapping, no reversal —
but stops being drawn as an assertion of fact. Honest uncertainty beats a
confident dot that may be minutes stale.

A marker waiting short of the line is grey for the same reason: a coloured marker
standing still reads as a pilot who has crashed.

Worth revisiting later: also moving a ghosted marker off the racing line — a side
rail on the track map, below the axis on the bar. It stops the marker occupying a
track position we can no longer justify, and declutters the leaders. Deferred
purely on build cost; the visual state is the part that matters.

### Retroactive lap corrections  **[CURRENT]**

Race control can insert or delete a lap mid-race. This is **the only case in the
whole model where a marker may move backwards**, so it must not look like normal
motion or viewers will read it as a rendering bug.

Give it a deliberately distinct treatment — a flash, and a fast transit rather
than the usual catch-up. The correction should be
legible as a correction while it happens, not just in its end state.

### Race format  **[CURRENT]**

Bar segments come from the heat's lap count rather than being hardcoded to three,
so the M1–M4 example above is just the 3-lap case. A time-limited heat has no
fixed count: its rail starts at the scoring laps and grows a lap ahead of the
leader (`session.trackLaps`, see [`design/ranking-modes.md`](design/ranking-modes.md)).
This degrades gracefully to roughly 8–10 laps before the segments get too narrow
to read.

**Past 10 laps the bar and the lanes draw one lap.** The GOTF relays (Dec 2025)
were set to 80 laps and ran 52, and 50 segments are unreadable at any screen
size. So the server publishes `session.trackAxis`: `"race"` up to 10 laps of
`trackLaps`, `"lap"` beyond. On a one-lap axis:

- the rail runs from the line to the line, and a marker wraps back to the start
  as it begins each lap (`lib/trackMotion.js`, `lapFraction`);
- the lead lap sits beside it ("LAP 37/80", or "FINAL LAP"), from
  `derived.raceLap`: on the bar to the left of the rail, on the lanes centred
  in the lap line row;
- each pilot is labelled with their own lap, on their badge (bar) or at the end
  of their lane (lanes), because a lapped pilot can now sit ahead of the leader
  on the rail and only the number says so. The number is the timing's
  (`lapProgressByPilot.currentLap`), so it ticks over up to the marker trail
  before the marker reaches the line; the marker never crosses a line the timing
  has not confirmed.

An open heat switches once, mid-race, when its growing `trackLaps` passes 10.
The track map has no such limit: its markers go round the loop.

Building the axis as a pluggable concept up front was considered and declined:
it's the most work now for the least certain payoff, and it delays anything
shipping.

-------------------------------------

## Fidelity ceiling  **[ACCEPTED CONSTRAINT]**

Worth stating plainly: with only the start/finish line timed we sample each pilot's position
**once per 20–40 seconds**. Everything between samples is inference.

Sectors are therefore not a nice-to-have refinement — they are the only thing
that raises the actual information rate. Where an event times them, markers use
them ("Timing points"); elsewhere the ceiling should be understood when judging how
good the in-between motion can ever look.

-------------------------------------

## Deferred and declined

### A time-gap bar  **[REJECTED]**

A third graphic: the leader pinned at the front, everyone else offset by their
deficit in seconds, because on the distance bar half a lap reads the same whether
it is 10 seconds or 20. Dropped: the timing tower's gap column
already gives the seconds, and the gap graph how they changed lap by lap.

### Grouping close markers on the track bar  **[REJECTED]**

Built and tried: markers that closed up travelled as one box, their badges
side by side at the group's average position, joining and leaving with hysteresis. It
grouped far too much. On lap 1, on the pilot grid's short rail or with full names, the whole
field became one box standing where nobody was, and the bar lost the one thing it is for:
who is ahead, and by how much track. Overlapping badges keep that. Coloured marks on
the rail at each grouped pilot's own position brought the order back, but left the box doing
nothing.

Not tried, for the same reason or worse: stacking colliding badges into rows with longer
stalks (keeps positions true, but needs height the pilot grid's 162px header doesn't have);
spreading badges sideways with stalks leaning back (badges move ~50px, so gaps stop being
real); zooming on the pack (loses the whole race; an operator mode at best).

### Separating markers at a figure-of-eight crossing  **[REJECTED]**

Where the track map's path crosses itself, two pilots on different parts of the
lap can briefly sit on top of each other, and a viewer can't tell which branch a
marker is on. Drawing one branch as a bridge would fix it; not worth the effort.

### Stretching the prediction mid-lap  **[REJECTED]**

Proposed to stop the marker looking parked when a pilot badly overruns their
prediction: grow it with elapsed time, e.g. `predicted = max(predicted, e × 1.15)`,
so the marker stays in a visibly moving band instead of creeping at the line.

**It doesn't work.** Substituting that back gives `f = e / (1.15·e) = 0.87`, a
constant. The marker parks at 87% instead of at the line, which is the same
failure one notch earlier. Any formula where the prediction grows linearly in `e`
produces a fixed `f` for the same reason, so the whole family is a dead end.

The real problem was never the curve, it was pretending we still know where the
pilot is. That's handled by ghosting the marker instead.

### Biasing the estimate slow  **[REJECTED]**

The estimate used to be padded 5% slow, on the argument that a slow
estimate surges the marker forward on the crossing ("looks like a good lap") while
a fast one leaves it creeping at the line ("looks like a crash"). Measured, the
surge was the worse of the two: up to 30× lap pace on every lap. With a trail at
the line and a marker that changes speed rather than jumping, an estimate that is
wrong on purpose buys nothing, so it is now centred on the pilot's likely lap.

### Letting a marker cross an unconfirmed line early  **[REJECTED]**

Tried in the trial with up to a second's allowance past the line: about a quarter
of crossings were then shown before they happened, and on laps where the pilot
crashed, by around 15 seconds. A marker never crosses a line the timing has not
confirmed.

### A trail all the way round the lap  **[REJECTED]**

A constant trail under a second crawls into the line as often as the old curve,
runs further behind mid-lap, and reaches the line later; its only gain is no
jumps. Building the trail only toward the line keeps the marker with its pilot
mid-lap, which is where viewers see it most of the time.

### Waiting on the line  **[REJECTED]**

The rawest version: one lap at the predicted pace from the last confirmed
crossing, then stop on the line until the next is confirmed and jump to where that
puts the pilot. It reaches the line soonest (1.7 s after the drone with the outside system)
but stops on it on 71% of laps and jumps on almost all of them. The trailing
marker was preferred after replaying both.

### Polling an outside system faster  **[REJECTED]**

That system's API refreshed once a second, so polling faster saves between nothing and
three-quarters of a second depending on how our poll lines up with its refresh,
and that alignment holds for a whole session. Not worth building around. Timing one
request a second to land just after the update was replayed and saves
0.2–0.3 s: not worth the complexity either.

### Per-pilot historical data at this track  **[REJECTED]**

Not applicable to FPV racing. Every single track is unique, so there is no
"this pilot at this track, historically" to fall back on. The cascade stops at
field-average-this-event plus the race director's estimate.

### Non-linear interpolation along the track path  **[POSTPONED]**

A drone is slow through tight gates and chicanes and fast down the straights, so
interpolating linearly by time along a real track outline is visibly wrong — the
marker crawls down the straights and whips through the technical section.

Real, but moot for now: real tracks are complicated enough that a true 1:1
representation would be hard to read anyway, so the plan is a simplified graphic
that only vaguely represents the real layout. Against a simplified path there is
much less to be wrong about.

Once the system is well established, a hand-authored speed profile — a curve
mapping fraction-of-lap-time to fraction-of-path-distance, so we interpolate
along arc length non-linearly — would be a nice feature to add. Cheap to author
per track by eye, and refinable from real data later.

### Encoding lap number on the track map  **[POSTPONED]**

On the horizontal bar, a pilot on lap 3 is physically further right than one on
lap 2, so lap count is free. On a closed loop that information vanishes — a
leader about to lap a backmarker sits right on top of them.

Concentric offset rings per lap were considered and don't generalise: they'd work
for a 3-lap race but fall apart at 50-lap endurance formats.

For now we rely on the viewer to keep track of who has been lapped. **Greying out
lapped pilots is a likely interim solution** and is cheap enough to try early.

## When a marker is allowed to move  **[CURRENT]**

A pilot's marker must not move before they start their timed run. Anchoring motion to the
race start otherwise runs every marker ahead of its pilot, and a pilot who never leaves the
grid has an elapsed clock that runs all race — the prediction saturates in the net and
their marker parks on the lap 1 line, looking about to score. In one day's captures two of five heats
had such a pilot, so this is normal.

Where lap 1 starts depends on the format:
- **Qualifying (`lap_only`)**: at the pilot's own first scored crossing, the entrant's
  `startedAtMs`. Until it appears the pilot is `awaitingStart` and has covered no
  distance.
- **Heads-up**: at the common start, the race's `startedAtMs`; the run-up from the grid is
  folded into lap 1 and has no separate figure.

`derived.positionByPilot[id].startedAtMs` / `awaitingStart` carry this. Overlays hold an
`awaitingStart` marker on the start line, ghosted grey like a stale one, so the field visibly
comes alive as pilots get away. `IsDidNotStart` is not a usable signal (always false).

## Marker overlap on the track bar  **[CURRENT]**

In a tight pack (the normal case in FPV) six ~44px badges within ~160px of rail hide each
other. Badges alternate above and below the rail (`?alternate=` picks roster order, race
position or off), which never churns but only halves collisions; the rest overlap.

That is accepted: overlapping badges still show the pilots' order and
spacing where their codes can't be read, which is what the bar is for. `track-lanes` (one
rail per pilot) is the graphic for when every pilot has to be readable. Grouping close
markers was built and dropped; see "Grouping close markers on the track bar" below.

## Open questions

- Timing points' positions along the SVG path are authored by hand per track. Acceptable
  operationally, or do they need deriving from data?
- `getStandings()` is not cached, deliberately: 0.40 ms per call on the real database, 21 ms
  at 8,000 laps, and a stale cache would put a wrong record on air. Revisit only for
  endurance formats.
