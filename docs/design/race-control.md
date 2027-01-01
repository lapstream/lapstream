# Race control

Direct timing's race director's system: it runs a race on our own timing hardware and turns the
timer's crossings into laps: running a race, its rules, race control as a source that runs the
active session's races, the race director's changes and their screen. What the timer hands it, and
the race log it keeps, are in [`race-log.md`](race-log.md); the situations its rules answer are
in [`race-situations.md`](race-situations.md).

**Who it is for**: the race director, nearly always on a laptop, with an external
monitor about half the time, and never a touchscreen. So race control has a page of its own for
that monitor, and a race bar on every admin page to keep its controls to hand.

## Running a race

`createRaceControl` (`server/services/timing/raceControl.js`) takes the race director's commands
and the driver's lines, and sends out the timer's commands, the sounds to play and the race's
status. It takes all its time from the clock it is given, so a race played back fast runs its
timers too.

| State | Means | Commands that apply |
|---|---|---|
| `idle` | No race staged. | Stage |
| `staged` | The race is set up: the timer has the line-up's channels and thresholds, and every other timer slot out of use. | Start, or Stage another in its place |
| `armed` | The countdown is running. | End Race (a false start) |
| `racing` | The tone has sounded. | End Race |
| `ended` | Ended by End Race, the window closing, or every pilot having finished. Nothing is recorded yet. | Re-run, Finalise |

- **Start** plays one of two countdowns, set per race: "beep, beep, beeeeep", a second apart with
  the long beep the tone; or "starting on the tone in less than five" and the tone 1 to 5 seconds
  after it, at random. The announcement is taken to last 3 seconds until something says it.
- **During the race** it plays a tone at the time limit, a warning 10 seconds before the window
  closes, and the end as the window closes. With a window of 0 only the end plays. "Pilot X, done"
  plays as each pilot finishes, and "all pilots finished" once every pilot has, which ends the
  race.
- **End Race** plays the end. Pressed during the countdown, there is no tone, and the race can
  only be run again.
- **Re-run** goes back to staged for the race director to start again. Everything from the attempt
  ended stays in the log, but none of it counts, as it all comes before the new tone. A pilot moved
  to a spare timer slot stays on it ("Moving a pilot to a spare timer slot", below).
- **Finalise** hands the race over as a `finalised` message, closes its log and goes back to idle.
  It is refused for 3 seconds after the race ended, as the timer can report a passing up to 2.5
  seconds after it happened, and longer when the timer was silent at the end
  (`timing/lateLaps.js`): a passing arriving after Finalise is lost to its race, though the
  timer held it all along (a cable out).
  - **Silent,** it waits until the timer is heard again and 3 seconds more, for the passings asked
    for again, or until 15 seconds of silence, when the pill turns red.
  - **Passings known to be missing** are waited for as they are asked for, 15 seconds at most:
    a LapRF is set up again on connecting, which takes about 4, before it is asked.
  - **Then `lapsMayBeMissing` says so,** and the race bar asks for a second click. It never refuses
    for good: a dead timer can't stop the event, and the choice is the race director's.
  - **A timer that wasn't timing for any of the race** (`stoppedTiming`) counts as laps missing too,
    as what crossed it then was never recorded and can't be asked for: it was switched off, or it is
    an FPVGate that heard nothing from us for 15 seconds, which stops its timing
    ([`race-log.md`](race-log.md), "What race control sends the timer").
- **A command that doesn't apply** is refused with the reason, as an error.
- **The sounds are messages,** `{ kind: "sound", sound }`: `beep`, `starting-on-the-tone`,
  `tone`, `time`, `warning`, `end`, `done` (with `pilotId`) and `all-finished`. They come out of
  the race director's computer's own audio: its speakers at home, and a Bluetooth
  speaker or a line-out to a PA at events, played by the admin tab with the sound on ("The race
  bar"). The delay between race control's clock and the sound coming out isn't corrected for, a
  known limitation: in a heads-up race every lap 1 reads long by it, a couple of
  hundred milliseconds on a Bluetooth speaker, the same for every pilot.

## The rules

`scoreRace` (`server/services/timing/scoreRace.js`) decides which crossings count. It has no side
effects: race control runs it on every crossing and every change, and re-scoring a race later is
the same call with other rules.

What goes in:

| Input | What it is |
|---|---|
| `crossings` | The timer's, `{ id, timerSlot, crossedAtMs }`. Race control gives each its id. |
| `seats` | Who is on which timer slot, `{ pilotId, timerSlot }`, the same for the whole of an attempt. |
| `rules` | `{ laps, timeLimitMs, windowMs, minLapMs }`. A race may have a number of laps, a time limit, or both. |
| `toneAtMs` | The start tone. |
| `endedAtMs` | When the race director pressed End Race, if they have. |
| `decisions` | The race director's: crossings stopped from counting or made to count (`stopped`, `counted`, by id), and laps timed by hand (`handLaps`, `{ id, pilotId, atMs, how }`). |

What comes out: each pilot's counted passes of the line and when they finished, every crossing's
status, and `endsAtMs`, when the race ends (End Race or the window closing, whichever is first).

The rules come from the race's group in the format (`formatEngine/raceRules.js`), beside its
scoring window, as a group's races share their rules: the race
distance, and race control's own settings: `channelsMhz`, the channels its pilots can be given;
`timeLimitSeconds`, `windowSeconds` ("time to finish a lap" on the Format page), `minLapSeconds`
and `countdown`. A bracket's races take the bracket's.

The channels, minimum lap and countdown are usually the same all day, so they are set once, on the
event, and a group or bracket holds null for each until it is given its own (`resolveRaceRules`
works out what applies). The time limit and window stay with the group, as they go with how it is
scored. A new event has a 3-second minimum lap, the random countdown and no channels of its own,
which gives each group the standard set for its most seats (Raceband 1, 3, 6 and 8 for
four or fewer, IMD6 for five or six, the whole of Raceband for more): one set for every race would
put four pilots closer together than they need be. A new group has no time limit and a 30-second
window. The
presets' qualifying groups have a 2-minute time limit: scored on consecutive laps, they
have no race distance, so without one their races ran until End Race. Only the Practice preset's
still do, as its description says. A group with more seats than channels is one of the format's
checks. They are used only when our
own timing runs the race. On the Events and Format pages the channels are a toggle each, Raceband with
IMD6's F2 and F4, kept in frequency order.
Which channel each pilot flies on is worked out in one place (`formatEngine/channels.js`, by the rule
in [`channels.md`](channels.md)), and the format's view gives it with every seat; while race control is the timing source the Format page shows it before
each pilot in a line-up, so a pilot's channel can be found without opening the group's settings.
Under another timing system it isn't shown, as that system gives out its own channels.

The rules, from the race situations ([`race-situations.md`](race-situations.md)):

- **Nothing counts before the tone, or from the race's end.** The window closes at the tone plus
  the time limit plus the window. Crossings are judged by when they happened, not when the timer
  reported them, which can be up to 2.5 seconds later.
- **A pilot's first crossing is their first pass.** The minimum lap doesn't apply to it, as a
  start block can be just short of the line.
- **A crossing within the minimum lap of the pilot's last counted pass doesn't count.**
- **A pilot has finished** once they have flown the race's laps (the laps plus one passes, as the
  first crossing is one), or with their first pass at or after the time limit, which is their last.
  Nothing after it counts.
- **A pass the race director set counts** (a crossing made to count, or a lap timed by hand),
  whatever the minimum lap or the pilot's finish says. It holds the minimum lap on both sides: a
  crossing just before it doesn't count either, so moving a lap later can't let a double crossing
  behind it count in its place.
- **The first pass is a pass like the others.** Whether it is timed from the tone (a common start)
  or starts the pilot's own clock (each from their first crossing) is the start type's business,
  when the race is handed over.
- **A pilot who never crosses the line has no passes.** They never finish, so a race to a number
  of laps with a non-starter ends only at End Race or when the window closes.

The statuses a crossing can have:

| Status | Means |
|---|---|
| `counted` | One of the pilot's passes. |
| `before-start` | Before the tone, including everything from an attempt that was run again. |
| `after-end` | At or after End Race, or after the window closed. |
| `stopped` | The race director stopped it counting. |
| `too-soon` | Within the minimum lap of a counted pass, or just before one the race director set. |
| `after-finish` | The pilot had already finished. |
| `no-pilot` | Nobody was on that timer slot. |
| `unplaced` | Not yet on our clock (the driver hadn't read the timer's), so it can't be judged. |

`server/tests/raceSituations.test.js` plays each situation as a made-up race through the LapRF
reader and checks the result the situation expects.

## As a source

`createRaceControlSource` (`server/services/timing/raceControlSource.js`) is the source called
`race-control` (`services/adapterManager.js`), "Race control (our own timing)" on the Timing page's
source list. Its buttons are in the race bar (below), on admin routes: `GET /api/race-control`
and `POST /api/race-control/commands` with `{ kind }` ([`../openapi.yaml`](../openapi.yaml)).
The Timing page has no Pause for it, as Stop already keeps the race it is in the middle of ("Picking
a race back up", below), and a settings save that changes nothing about the source leaves it running (`adapterManager.apply`).

- **Staging** takes the active session's next race in the running order
  (`raceStore.getRaceToStage`). Seat n is on the nth timer slot in use (the timer's setup, below:
  one set aside is skipped), on the channel its pilot is given ([`channels.md`](channels.md)), and every timer slot without a
  seat is taken out of use: a LapRF comes up with all eight on Raceband, and one left on a
  pilot's channel would time them too. The timer slots in use without a seat, an empty seat's
  among them, are the race's spares (`race.spares`), for a pilot to be moved to. Each timer slot starts the
  race at its default threshold from the timer's setup (800 until set), or its pilot's custom one ("Custom thresholds", below). With no race to stage, or
  a line-up it can't stage (a pilot with no channel, or no timer slot in use for it), the race bar
  says why and the last race stays up; Stage the next race tries again. With the active session's races
  run and the next race in another session, the bar names it with a button that sets it active
  (`noRaceToStage.js`): race control never changes the active session itself. Sessions that take turns are active together, so it goes from
  one to the other unasked, and the bar names them as one ("Pro and Sport Qualifying"). That isn't a fault, so
  the source shows as idle, not as an error. A race staged can't be
  replaced by one that can't be staged.
- **A change on the Format page, to the event or to its sessions reaches a race staged and not
  yet run**: every save through those routes asks race control (`databaseChanged`). A race the
  running order no longer runs next (its session stopped, another made active, a race moved up)
  comes down, its log ending on an `idle` state line (`unstage`, not a race director's command),
  and the next is staged in its place, or the race bar says why none can be (a stopped session's
  race used to stay up, ready to start). A race still next is staged again if it would
  now be staged differently (its rules, countdown, line-up, channels or pads check), with a log of
  its own, and left alone otherwise. When only its pilots' channels differ, it stays as it is and just
  those pilots are tuned (`rechannel`, [`channels.md`](channels.md)). A time limit set after
  staging had left the race running without one, with no way to stage it again. With nothing
  staged because nothing could be, a change that makes a race next (the next session set active)
  stages it. A race staged again after Re-run is the same race and keeps what it was staged with,
  except a channel given by hand since, and the timers' levels ("Custom thresholds", below).
- **A timer slot out of use is parked, not switched off**. The LapRF driver tunes it
  to 5945 MHz, off Raceband (`PARKED_MHZ`), and leaves it on. There is no setting for it. Why:
  - *The timer slot itself doesn't matter.* Its crossings go to no pilot (scored `no-pilot`), and
    the Race control page has a lane only for each seat, so its signal and crossings never show.
  - *What matters is the timer slots above it.* A V1 hands its eight circuits to the timer slots
    switched on, in order. Switch one off and every timer slot above it moves down a circuit, and
    reads the background of the one below. That held in all 13 setups block A tried
    ([`timers/laprf.md`](../timers/laprf.md), "What blocks A and B showed"). A parked timer slot keeps
    its circuit, so nothing moves.
  - *When it makes a difference.* A smaller race leaves the top timer slots unused, and switching
    those off moves nothing seated. But a seat keeps its number when its pilot is missing
    (`raceStore/formats.js`), so an empty seat 3 leaves timer slot 3 unused under seated 4, 5 and 6.
    Switched off, those three would read through other circuits from their measured backgrounds.
  - *The main case: a faulty timer slot* (rare): one that reads wrongly for pilot after pilot,
    marked not in use on the Timing page, or its pilot moved to a spare. If the fault
    travels with the circuit, as the background does, switching that timer slot off would hand the
    faulty circuit to the next timer slot up, and so to another pilot. Parked,
    it stays on the faulty timer slot, with nobody on it.
  - *No setting,* as switching off is never better: a parked timer slot is ignored just as one
    switched off would be.
- **Moving a pilot to a spare timer slot**, off one that reads wrongly
  for pilot after pilot. Two ways:
  - *For the rest of the day,* untick its In use on the Timing page's timer setup, and seats skip it. A
    setup that leaves the staged race a seat with no timer slot in use is refused,
    keeping the old; between races it is taken, and the race bar says why the next race can't be
    staged.
  - *For this race,* the menu at the pilot's channel on the Race control page offers the race's
    spares, while the race is staged. Picking one is a command, `{ kind: "seat", pilotId,
    timerSlot }`, onto any timer slot in use with nobody on it: the one a pilot was moved off is a
    spare again, so choosing it moves them back.
  - *Only before the start.* Moving re-tunes the timer, and with drones flying that costs the pilot
    whatever they fly meanwhile. A race whose timer slot fails is stopped, the pilot moved, and
    the race run again. So a pilot is on one timer slot for the whole of an attempt, and whose a
    crossing is needs only its timer slot. (It could once be done mid-race, with the crossings
    shared out by when each move was made or undone, and the way to do it was hard to find, as it
    showed only while racing.)
  - *A move is kept until the race director changes it:* through a re-run, and when the race is staged
    again because its settings or the timer's setup changed (`seating.keptSeats`), unless the timer
    slot moved to has gone from use. The next race is staged on the timer slots in use as ever.
  - *Who is on which timer slot* is worked out in one place, `timing/seating.js`, which scoring, race
    control and the page read. Each move is another `seat` line in the race's log.
  - *The timer:* the spare gets the pilot's channel and its own default threshold, or their custom one worked out from it, and the timer slot left is taken out of use (parked, so a faulty circuit stays
    where it is). The others aren't touched.
- **The race's heat row** is made at its first tone (`raceStore.startControlledRun`), numbered by
  the slot's round and its place in the round, as a feed's are; a re-run is the same row, started
  again. Before the tone a staged race can still be replaced, so it has no row.
- **Every change of race control's status** is handed to the race ingest as a resolved race
  (`timing/resolvedRace.js`): recorded while it runs, and published. An ended race shows as
  finished, with its laps and order as they ended; Finalise records its result, fills its slot
  and puts it on the results board, then the next race is staged.
- **The timer is the Timing page's choice for the event**, the first of its race control timers
  (`raceControlTimers`, `timing/timers.js`), on the start/finish line; those after it are the split
  timers (below): a LapRF 8-Way at its
  `address`, or the virtual LapRF ([`race-log.md`](race-log.md), "The virtual LapRF") on a local
  port, both behind the real LapRF driver, so trying race control without a timer runs the
  driver's own code; or a RotorHazard, FPVGate or NaeTime timer at its `address`, each behind its own
  driver. Race control can't be started with no timer, or on a real one without its address. Race control's own
  tests run the virtual LapRF in process instead (`virtualInProcess`), on their manual clock.
  The timer picker says "Not tried on a timer yet" on RotorHazard's receivers and NaeTime.
- **The timer's setup** (`timing/timerSetup.js`), on the Timing page in the selected timer's
  settings, beside the list of timers (`frontend/components/timing/TimerSetupPanel.jsx`):
  each timer slot in use or not, its default threshold, and its background with
  when it was measured; each receiver's gain (blank leaves the timer's own), a LapRF having a
  receiver for each timer slot, so its table shows each row's gain beside it, and FPVGate one for
  them all; and what is set for the whole timer, FPVGate's `exit` percentage
  ([`timing-paths.md`](timing-paths.md)). At least one timer slot has to be in use. Each type of
  timer's setup has its own shape (`LAPRF_SHAPE`, `FPVGATE_SHAPE` and so on): how many timer slots and
  receivers, and each field's range and starting value, which the server lists with each timer
  for the page to draw.
  - *Kept per timer,* under its key (`timerKey` in
    `services/settings.js`): "virtual", or its id in the list of your timers, "timer 3"
    ([`timing-page.md`](timing-page.md), 26), so each of the event's timers has its own, whatever its name or address. Its
    levels are in the event's profile, and its timer slots in use and backgrounds with the event
    (`raceControlTimerSetups`; [`timing-page.md`](timing-page.md), 32). The virtual LapRF starts knowing its own backgrounds;
    a LapRF's and an FPVGate's are unknown until measured.
  - *Its own routes* (`PUT /api/race-control/timer`, `POST
    /api/race-control/timer/backgrounds`, each naming the timer by its `key`), not the settings save, which restarts the source in
    the middle of its race. They need race control running, as that is when the timer is connected.
    `GET /api/race-control/timers` lists every timer with its setup as saved, so the panel shows
    it, read only, while race control is stopped.
  - *A save* sends each changed gain to the timer at once (the driver's `setGain`), and a changed
    `exit` percentage (`setExitBelow`), and is kept. Changing the event's profile does the same for every timer at
    once (`useSavedSetups`). A race staged and not yet
    run is staged again, so it starts at what was saved; the timer's setup otherwise reaches a
    race only at its staging or its Re-run. A race staged again after Re-run is the same race, as a new heat would leave the first
    attempt's behind, so it isn't staged anew but put on the levels there are now (`retune`), then and at each save until it starts.
    Its line-up and timer slots stay. It used to keep the levels of its first staging: a default lowered because laps were
    missed wasn't used in the re-run, and nothing said so.
  - *Measure backgrounds* reads every timer slot for 5 seconds and keeps each one's middle reading.
    Over a minute with every transmitter off, a 5-second average strayed at most 5 from the
    minute's on a LapRF, whose gain doesn't move a background, so nothing needs measuring again after a gain
    change (block 2d). An FPVGate's gain does, so the Timing page asks for it ([`timing-page.md`](timing-page.md), 39). A reading more than its type's rise above its timer slot's middle one is a
    transmitter rising or carried past, and the measurement is refused naming the timer slots: 100
    on a LapRF, whose quiet readings strayed at most 37; 20 on FPVGate, whose rose at most 4,
    provisional until a drone has been measured on one. One left on steadily can't be told from a
    background, which is why the panel says to switch them all off. Fewer than 25 readings means
    the timer wasn't sending, and is refused too; from one timer slot alone, its receiver isn't
    there or isn't answering, and it has no background.
  - *Measured with every timer slot on,* tuned or parked, so each background is its circuit's and
    holds for any line-up (timer slots are parked, not switched off, above).
  - *Refused while a race is counting down or racing:* its timer slots are timing pilots, and gain
    changes only between races.
  - *Thresholds take the type's range,* the default and a pilot's custom one alike
    (`timerSetup.levelsOf`): whole numbers from 100 to 3000 on a LapRF, and FPVGate's `enter`
    from 1 to 255.
  - *A timer that can set its own levels* (NaeTime, `levelsSetBy`) sets them unless the Timing page says
    otherwise. Then race control sends it no thresholds, a pilot's custom one included, and refuses the race director's, and the ones the
    timer says it has now (`thresholds` lines, [`race-log.md`](race-log.md)) are drawn in the lanes, and kept
    in the log, in their place. Who sets them can't change until a race flown is finalised, as it would
    be run again with the levels it was staged with.
  - *Each type's levels go with each race staged on it* (`levels`, `timerSetup.levelsOf`), for
    the Race control page's lanes: the threshold's range and the steps its control moves in (50
    on a LapRF, 2 on FPVGate), whether a threshold is a height above the timer slot's background
    (a LapRF's) or a level of its own (FPVGate's `enter`), whether the timer sets its own
    (`automatic`), the lanes' signal scale (700 to 2900;
    FPVGate's whole 0 to 255), and how far over its background a peak stands for the magnet to
    take it (120; 24). The race log keeps them, so a race read back is drawn on its own timer's.
    FPVGate's are provisional, as its setup's numbers are.
- **Split timers** ([`split-timing.md`](split-timing.md)) are the event's timers after the first, in
  course order, each of any type. `timing/splitTimers.js` runs them beside the race, and nothing in it
  can refuse, hold up or change one:
  - *Each is run as the start/finish timer is,* by the same two modules: `courseTimer.js` (its driver,
    health and setup) and `timerTuning.js` (what a race has it tuned to). So each keeps its own setup,
    levels and way of matching clocks.
  - *Each race staged says who is on which of its timer slots* (`race.splits`), seat n on the nth in use,
    and which of the track map's timing points each stands at (`timing/timingPoints.js`), so a map changed
    before the start stages it again. A race picked back up keeps the split timers it was staged on; ones added since join in from the next.
  - *Which crossing counts* (`timing/scoreSplits.js`): one on each lap at each split. It is the race director's,
    if they set one ("The race director's changes"), and otherwise the pilot's first crossing of that timer after
    the split before, inside the lap. The others say why they don't.
  - *The sectors* (`timing/lapSectors.js`): with n split timers a lap has n + 1. A split missed leaves the
    sectors either side of it with no time. In a heads-up race lap 1's first sector runs from the tone,
    as the lap does, but a split counts only once the pilot has crossed the line. Until a split timer has timed
    somebody in a lap, the race has no sectors at all.
  - *Stopped by itself* (`PUT /api/race-control/timers/stopped`, `raceControlStoppedTimers`), a split
    timer is let go of, so another program can use it. Started again, mid-race too, it is tuned to the
    race there is, at the thresholds it had. Its setup can't be changed while it is stopped.
  - *On the race bar,* `splits` gives each one's health, whether it is stopped, how many passings it has
    given and the pilots with no timer slot there, for the timer's pill (below).
  - *When one was silent* during a race (`silences`, `timing/splitGaps.js`) is worked out from its lines in the
    race's log, live and read back alike.
- **The virtual LapRF** shares race control's clock, moved with real time. It times the
  made-up pilots (`timing/madeUpPilots.js`), whom the source moves as a race director's screens
  and sounds move real ones: each race staged brings them onto its channels, and each tone sends
  them flying. So that the timeline has something to show and fix:
  - each channel of the race staged has a made-up pilot, whose transmitter comes on 1 to 6
    seconds later (one pilot in six, 12 to 30 seconds) and shows on the pads until the start;
  - at the tone every pilot whose transmitter is on flies the race's laps and one more, at least
    six laps, as a made-up race
    ([`race-log.md`](race-log.md), "Made-up races"); a pilot not on yet misses the start;
  - each timer slot sees the transmitters on the channel it is tuned to, so a spare timer slot tuned
    to a pilot's channel mid-race times them from then;
  - half the races have a trouble on one of the first three laps: a bleed onto another
    timer slot, a crossing missed over the top of the gate, or a double;
  - each bump is judged at its top by its timer slot's threshold then, so a threshold sent
    mid-race counts from that moment, as on a LapRF;
  - about one race in ten its network drops for 4 to 10 seconds, some time in the race's first
    minute and a half, so the race bar's timer pill can be seen going amber and
    back: nothing arrives meanwhile, the status records sent then are lost, and the passings it
    judged come once it's back. The drop is drawn from a random stream of its own, so the races
    flown are the same with drops or without.
- **Each timer slot's background,** its level with nothing on, comes from the timer's setup (null
  where it isn't known), not the timer object: it is our measurement, not something the timer
  knows. It goes in each line-up entry, so the race log keeps it, and the page
  draws each threshold above it and the magnet takes peaks against it. Each entry also keeps the
  receiver's gain (null for the timer's own), as a pass's peak depends on it, for working out
  thresholds from a race's log later.
- **The timer's health** (`timing/timerHealth.js`) is worked out from every line the timer sends:
  live while records arrive, slow after a second without one, quiet after fifteen. It goes to the
  race bar when the level changes, not with every record.
- **Whether each pilot is seen on their channel** while a race is staged or counting down
  (`timing/padWatch.js`): their timer slot's median over the last second stands far enough above
  its background, by the timer's own scale (`seenAbove` in `timing/timerSetup.js`). A LapRF's 200
  is a guess (the made-up pads stand 480 above); FPVGate's 6 is from a test timer, whose drones
  stood 9 or more above at 2 and 5 metres, and too little to be sure of at 10
  ([`timing-hardware-testing.md`](../timing-hardware-testing.md), stage 3). It is looked at with each
  batch of signal and published when it changes. It is **an opt-in on the event's setup, off by
  default** (`events.checkPads`, on the Timing page), read when each race is
  staged, so a race staged before the switch changed keeps the answer it was staged with. With it
  off the race bar says nothing of who is seen. Why: the LapRF's patch antennas point upwards and
  are highly directional, to narrow its detection window, so it barely sees the pads
  ([`timers/laprf.md`](../timers/laprf.md), blocks 2d, A and B):
  - outdoors, pads 20 to 30 metres away barely register and can't easily be told from the
    background; 10 metres indoors gave only 12 to 40 above;
  - at a whoop event's 2 metres a drone stands 220 to 720 above its background, which an event
    can use, but one drone's bleed onto another timer slot is as big as another drone's weakest
    rise, so the check is a help there, not proof.
- **A heartbeat** goes to every client once a second while a race is staged, as a timing
  feed's poll does, so the header doesn't call a race waiting for its start stale. With nothing
  staged there is none: the status says why.
- **Race logs** go in the `race-logs` folder beside the database ([`race-log.md`](race-log.md)).
- **Sounds** go on the race bar's `sounds` (`timing/raceSounds.js`): the latest twelve, each with
  an id no other sound has, even after a restart, and a spoken one with its words: "Starting on
  the tone in less than five", "<pilot> done" by the pilot's say-it-as spelling, else their
  callsign, and "All pilots finished".

`server/tests/raceControlSource.test.js` runs races end to end on a real database,
`raceControlTimerSetup.test.js` the timer's setup through the source, `timerSetup.test.js` its
checks and measuring, and `http.raceControl.test.js` the routes. `e2e/timing.spec.js` covers
the setup panel.

## Picking a race back up

Race control runs in the server, so a crash of the server, a power cut or **Stop** on the Timing page
stops it in the middle of a race. Started again, it picks the race up from its race log. Nobody is
asked whether to: **End Race** and **Re-run** already cover a race not worth carrying on with.

| When it stopped | What it is picked up as |
|---|---|
| Staged, or counting down | Staged, ready to start. A first attempt is staged afresh, as nothing was flown |
| Racing, with time left | Racing, with the passings the timer held filled in |
| Racing, its window closed since | Ended when the window closed |
| Ended, not finalised | Ended, waiting for Finalise |

- **Which race** (`timing/unfinishedRace.js`): the active event's latest race whose tone has sounded
  and which isn't finalised, found by its heat row. Not one run on another timer (the log's race line
  has `timer`), as that timer's passings and thresholds mean nothing to this one; and not one its
  session no longer runs next, since a result typed in or a race moved up is the user's choice. The
  next race is staged instead, and the other stays among the races that fill no slot.
- **What it was** is read back by `raceFromLog.lastAttemptOf`, and race control's `resume` carries on
  from it: the same log, attempt, tone, crossings, changes and thresholds, the timer tuned to where
  the pilots are, moves included, and the time limit's sounds still to come. A sound missed is
  not played late.
- **What the timer did meanwhile** is asked of the timer. The driver reads its own lines in the log
  again (`recall`, [`race-log.md`](race-log.md)), so it knows the timer's clock and the last passing's
  number, and finds the ones missed the way it does after a dropped connection. A timer switched off
  meanwhile is known by its clock or its numbers, as ever. The timer's health reads the log too, so
  the time down is a silence like any other: Finalise waits for the timer to come back, and says when
  laps may be missing.
- **The timing starts by itself only after a crash.** The app starts its server again when it stops by
  itself (`electron/main.js`, up to three times in a minute), with `APP_RESTARTED` set, and the
  source is then as the user left it (`settings.settingsAtStart`). Opened by the user, Lapstream
  waits for Start, as the timer may not even be there.
- **The virtual LapRF goes with the server,** so its race always reads as one whose timer was off. Its
  pilots are put back on their channels and fly on.

`server/tests/raceRecovery.test.js` stops race control in each of these states, and once with a
timer that went on timing. On real timers ([`timing-hardware-testing.md`](../timing-hardware-testing.md),
stage 5), a crash cost under a second and no passes on either, so race control doesn't get a process
of its own, which would have been there to time through one.

## The race bar

One row under the header on every admin page, staying in view as the page scrolls
(`frontend/components/RaceBar.jsx`, from the admin layout, so every page has it).

- **What it reads:** `raceControl` in the live feed, which the source sets on every change of
  race control's status and of the timer's health: `{ state, attempt, toneAtMs, ended,
  finaliseFromMs, lapsMayBeMissing, heatId, race, checks, allSeen, timer, splits, problem, nextSession }`. `race` is `{ slotKey, label,
  roundNumber, rulesNode: { id, title }, countdown, seats }`; `checks` the checks waiting, not
  marked fine (`{ key, level, kind, pilotId }`); `allSeen` whether every pilot is seen on their
  channel before the start (null when that can't be told, and at an event that doesn't check the
  pads); `timer` the key its setup is kept under (`key`), its name, its health (`level`,
  `lastHeardAtMs`, `connected`, `failure`, `firmware`, `switchedOnAtMs` from its clock,
  `clockDrift` as `{ ms, overMs }` once read for a minute, `missing`
  (the passings missed that haven't come since),
  `setupProblems`: each timer slot the timer didn't take or answer a change from, cleared when it
  answers one, `quietTimerSlots`: each with no receiver answering), whether it stopped timing for any of the race (`stoppedTiming`), and the passings since the race was staged; `sounds` its latest
  sounds, `{ id, sound, pilotId, say, atMs }` ("As a source"); `problem` says why nothing is
  staged, and `nextSession` (`{ id, name }`, or null) is the session to set active for the next race. The feed sends it to sign-ins only (`services/feedView.js`): the
  overlays never get it.
- **What it shows:** the state and the clock, which runs from the tone and stops where the race
  ended; the race's group (the node its rules are set on) and name; while staged, the countdown
  and a link to where it is set (`/format?node=<id>` opens that node on the Format page).
- **A note when something needs a look:** before the start, who isn't
  seen on their channel ("KPV not seen on R1", or how many pilots), or that every pilot is; before or
  during the race, whose timer slot isn't answering, over anything else; once
  racing, how many checks are waiting, red when one is bad. For an admin it opens the Race
  control page on the first check (`/race-control?check=<key>`).
- **The timer's pill** (`frontend/components/TimerPill.jsx`): its name and "working", green, or
  "nothing for 3 s", amber after a second and red after fifteen. **Amber means keep racing, red
  means end the race.** Red waits until the driver has tried connecting again (after 10 seconds'
  silence) and that try has had its 5 seconds, so it is seen only when the timer isn't coming
  back by itself. Nothing says from here whether its passings are being held (a cable out) or
  lost (no power, or hung), so the rule is the same for all three. Its colour is the start/finish timer's
  alone. A split timer quiet for 15 seconds is an amber note beside it, "Split 2 quiet". With split timers it says how many
  timers are working ("3 timers working", "2 of 3 timers working"), as one timer's name didn't suggest that a click shows them
  all; and "Start/finish line nothing for 3 s" when that one is silent.
- **A click on the pill or the note opens the panel** (`frontend/components/TimersPanel.jsx`), which answers one
  question: are the timers working, and if not, what to do. Every timer has the same row, in the order the lap
  meets them: its status as a coloured pill (Working, Slow, Quiet, Stopped), when it was last seen, how long
  it has been on, and its passes this race. A quiet timer's uptime is a dash, as whether it is still on can't be told.
  - *Only a timer with something wrong says more,* under its row: what to do about the silence; why it
    isn't connected, in the driver's words; a timer slot that didn't take or answer the setup sent it this
    race (`timing/timerHealth.js`); passes missing; that it was off for part of the race; the pilots a split timer has no
    timer slot for.
  - *For an admin the row opens the timer's settings* on the Timing page, naming the timer by the key its
    setup is kept under (`/timing?timer=virtual`), which selects its row.
  - *Its firmware and how its clock has drifted* are in those settings, as they matter only for looking into a fault. The drift
    shows once read for a minute, as less is mostly the network's jitter.
  - Rejected: a table of each timer slot's pilot, channel, background and threshold. It was the start/finish
    timer's only, took most of the panel, and is on the Race control and Timing pages, where it can be changed.
- **Its buttons,** for an admin only, are only those that apply now (`frontend/lib/raceBar.js`):
  Stage the next race when nothing is staged, Start, End Race while armed or racing, then Re-run
  and Finalise. End Race and Re-run act on a second click within 3 seconds. Finalise is greyed
  until `finaliseFromMs`, saying so beside it when it is the timer it waits for, and needs a
  second click too when laps may be missing. A refused button shows the server's reason in the bar. Space starts the
  race from any page, except while typing in a field.
- **The sound** (`hooks/useRaceSound.js`, `lib/raceSounds.js`), for an admin: one tab plays race
  control's sounds, the one the race director turned the sound on in, as two would echo. Turning it on in another tab moves it there: the tabs of one browser agree over a
  BroadcastChannel, and a tab keeps its choice in its sessionStorage, as the bar mounts again on
  every page. The switch reads "Sound on", "Sound in another tab" or "Sound off", amber while a
  race is staged or counting down with the sound on nowhere, as the start would be silent. Beside
  it while the sound is on, Test plays a beep and says "Sound check", to check the speaker and the
  voice before racing. A tab
  plays each sound once, as it arrives, and none it saw before the sound was on, nor one that
  reaches it over 2 seconds late, as after a lost connection: a late start tone would start the
  pilots late. The spoken ones
  are the browser's own voice (British English where it has one), which works offline; the
  beeps, the tone and the time, warning and end tones are made in the page. A
  browser lets a page make sound only once someone has used it, so after a reload the next click
  or key, such as Space starting the race, wakes it.
- **With a timing feed as the source** (race frames, the mock), the bar shows the feed's race: its
  state, its clock from `session.startTime` (held once the race stops, as the feed has no finish
  time), its class and label, and no buttons, so the bar reads the same at every event.

`e2e/raceBar.spec.js` checks it at 1280 × 720 and 1920 × 1080.

## The Race control page

`/race-control`: the strip of the event's races ("The strip of races", below), and under it the
race it has lit beside a side panel. For a race race control runs or ran, that is the race
timeline ("The race timeline", below): one lane per pilot on one time axis. The race bar is its
header. It is in the nav for admins under any timing source: under a feed, the other system
runs the race, and the page lists the races and places them.

- **What it shows,** the race race control is running, live, or one it ran
  (`/race-control?heat=<id>`), opened from the strip, from a check about it or from the link to
  the race just finalised, as Finalise moves the page on to the next. A race race control ran
  (`ranOnRaceControl`) opens as its timeline; one from another timing system, as its results.
- **Each lane** has the pilot's channel, place and name, where they are in the race, and an icon for their
  threshold; then their timer slot's signal, the threshold as a dashed line, each pass that counts
  as a flag (HS, L1...; a hand-timed one purple and starred) with the lap times between, each
  detection that doesn't as a ring, and now as a red line. Lanes stay in seat order, so nothing
  moves mid-race; each pilot's place is a badge. Every lane
  has the same signal scale, the race's timer's (its `levels`), so the heights compare.
- **A pilot's place on this page is their position on track** in every race: most laps, then
  whoever crossed the line first, as the overlays' badge has it (`resolvedRace.js`,
  `inRaceOrder`). It is not the result, which is the slot's ranking and, in a qualifying race,
  can differ: the slot's "won by" says who ranked first. The table's column is headed **Track**,
  and it and the badge say so on hover (`ON_TRACK_TITLE`, `lib/raceLanes.js`).
  The side panel's list is headed **On track** too, until the race is finalised. Then it is
  **Results**, in the order and with the figures of the race's result as it counts (`ranked`,
  `finishedRaces.js`), so it agrees with the standings and the recap. A finalised race in no slot
  isn't ranked, so it stays On track.
- **A pilot's channel and timer slot are changed in one menu** (`components/SeatMenu.jsx`), opened from
  the channel in their label while the race is staged. It offers their group's channels, each free or whose
  it is ([`channels.md`](channels.md), "Changing one by hand"), and the race's spare timer slots (above,
  "Moving a pilot to a spare timer slot"), and says what each is and how long a change lasts.
  - *One menu, not a drop-down each:* side by side in the label, "R2" and "TS 2" were mixed up, had no
    room to say what they were, and took the name's.
  - *It opens beside the button,* moved up only as far as keeps it on the screen, so the race bar
    stays in view.
  - *It keeps its keys from the page,* where Space starts the race from any other button, and opens on
    the channel in use, so a stray Space only closes it.
  - *A race still to run* has the same menu without the timer slots, which it is given at its staging.
- **A pilot's timer slot shows in their lane only once they have been moved,** in amber ("TS 3", the
  glossary's short form, named in full on hover with the one they were moved from: `movedFrom` on each
  seat, from the server).
- **The holeshot is apart from lap 1** everywhere on the page, in every race: HS
  is the time from the tone to the holeshot, and each lap runs from the crossing before it, so
  the timeline, the table and the side panel agree and show what happened (`lapMs` in
  `lib/raceLanes.js`). The results and the overlays count a heads-up race's lap 1 from the tone,
  the holeshot included, as timing systems do and as audiences are used to; so do the place, laps,
  time and best lap the page shows from the results.
- **Lanes shrink to fit the screen, then scroll:** from 134 pixels down to 80 (the flags, a
  shorter signal, the lap times), and past that the lanes scroll. At 1280 × 720,
  five pilots fit.
- **The view** follows the race live: a minute from the tone, growing to two and a half
  minutes, then the newest two and a half. Fit, zoom (Ctrl + scroll), moving along (Shift +
  scroll, or the whole-race strip above the lanes) stop it following; Fit follows again. Plain
  scrolling is left to the page and the lanes, and the zoom buttons' tooltips name the keys. The
  strip's box is dragged from where it is held, and a press outside it brings its middle there. Before
  the tone it shows the last 15 seconds, as the pilots power up on the pads, and nothing moves it.
- **Selecting** a flag or a ring shows it in the side panel: when it was, its lap time, and how
  it was timed (the timer's peak, or how a hand lap was placed), or why a detection doesn't
  count. Esc clears it.
- **Changing laps** (`lib/raceEdits.js`, `useRaceEdits.js`), once the tone has sounded on a live
  race, or on one read back once finalised. Each is one change to race control (below), so one
  undo takes it back:
  - **dragging a flag** between its neighbours moves the lap: onto a detection it counts that
    one instead, keeping the timer's time; anywhere else it is timed by hand. A readout beside it
    says which;
  - **the magnet** (N, on to start with) pulls a lap dragged or placed to the nearest detection
    the rules left out (too soon, after the finish, or stopped), else to the top of a clear peak
    in the signal, standing the race's `peakAbove` over its background (timed by hand, `peak`),
    within 10 pixels or 0.4 seconds. Off, a lap goes exactly where it is put;
  - **a double-click** in a lane, or **Add a lap** (A) then a click, places a lap there, as the
    magnet says;
  - **Delete** takes the selected lap away: its crossing stops counting, or its hand lap goes.
    A detection left out can be counted from the side panel;
  - **the arrows** nudge the selected lap 0.05 seconds, timed by hand. A run of nudges is sent as
    one change once the arrows have been left for 0.7 seconds, or at once when another lap is
    changed. Deleting or moving that lap drops a nudge not sent yet, and so does Undo, before it
    takes back any change;
  - **Ctrl+Z**, or Undo, takes back the last change still in force.

  Hand-timed laps are to the hundredth of a second. The side panel lists the changes with who
  made them; a lap taken away and put back in one change reads as a lap moved. Each undo names
  what it took back, and the change the next Undo takes back is marked "← Undo", as Ctrl+Z shows
  nothing first. Hovering over an Undo button says what it will do, such as "Undo: stopped KPV's
  crossing at 0:12.40 counting" or "End the move of KPV to timer slot 3".
- **The table** (`RaceTable.jsx`, `lib/raceTable.js`) is the other layout, picked
  above the race (Timeline | Table) and sharing the timeline's selection and side panel. It has
  a row per pilot in seat order, as the lanes are, with their place (Track), laps, time and best lap,
  then a column per crossing, the holeshot's (HS) first; no Gap column, as a gap means nothing in
  a lap_only race. A race to a number of laps has a
  column for each lap; any other race has one empty column past the longest row, for a missed
  last crossing. The cells show lap times, the holeshot apart from lap 1 as on the timeline, or
  race times.
  - **What the cells mark:** the lap the results name the pilot's best (`bestLap`) is green, a
    lap with either end timed by hand is purple and starred, and a detection that didn't count
    is a ring in the cell of the lap it came during. In a heads-up race the best lap counts lap
    1 from the tone, so lap 1's cell can be faster than Best; the line above the table says so.
  - **Typing a time** into a cell moves that crossing, timed by hand (`typed`). Enter, F2 or a
    double-click opens the cell, and a digit does too, replacing its time as in a
    spreadsheet. A lap time counts from the crossing before (the holeshot's from the tone), so
    the next lap takes up the difference; a race time counts from the tone. An empty cell takes
    the next crossing, and Ins puts a new lap before the selected one. A time out of order is
    refused, with where it has to go. Tab saves and moves right.
  - **The arrows** move the cursor; Del and Ctrl+Z work as on the timeline. **Show on the
    timeline** opens the timeline on the selected lap.

  `e2e/raceControlTable.spec.js` checks it at 1280 × 720 and 1920 × 1080.
- **Each pilot's threshold** is behind the icon in their lane ("Custom thresholds", below). A LapRF's dashed line is drawn above
  the timer slot's background, from the timer's setup (above, "As a source"), so it is right
  before the tone too; with none known it isn't drawn. FPVGate's `enter` is drawn at its own
  level. With no background known the magnet takes no peaks, on either. A timer setting its own levels has
  "auto" beside the icon and nothing to change, and its line steps as the timer moves it.
- **The side panel:** the selection, the checks (below), the pilots in order (place,
  laps, time, best lap; on track or in the result, as above), the next race with each pilot's
  channel, the race director's changes with who made them,
  and the keys. The next race is there for the pilots who come to ask their channel: it is the running order worked out again as though this race were filled
  (`raceStore.getRaceAfter`), so it follows a pin or a skip as the real order will; after a
  pinned race, a detour, that is the race after the last race the order went on from. Only a race
  to a number of laps has DNFs. In a race with a time limit alone, a pilot still on a lap when
  the window closes is timed to their last lap, as "The clock runs out mid-lap" says
  ([`race-situations.md`](race-situations.md)), and so is everyone in a race with neither.
- **Drawing speed,** measured at 1280 × 720 with eight pilots 50 minutes into a race
  (`e2e/raceControlSpeed.spec.js`): following it live while the signal comes in at 15
  times real time, 60 frames a second, none more than 33 ms apart, and no task over 50 ms;
  zooming in from the whole 50 minutes, 55 to 76 ms a step at the widest, then nothing over
  50 ms; moving along, nothing over 50 ms. The test fails past 200 ms (250 for zooming). With two split
  timers as well, following it takes about 60% more of the processor and stays as smooth in the built app. The
  development build is much slower at it, so judge that on a build.

What it is fed (`timing/racePage.js` builds one shape, live or from a log):

- **`GET /api/race-control/stream`,** Server-Sent Events, admin only: `race` with the race now
  and on every change, and `signal` five times a second (`{ readings: [[atMs, level on timer slot
  1, ... 8]], splits: [{ split, readings }] }`, the start/finish timer's and each split timer's). The page's own stream, so the overlays' feed never carries the signal. It ends
  when race control stops; the page asks again every 3 seconds.
- **The race:** race control's status (its crossings with their peaks, the score, the changes,
  each timer slot's thresholds), the race as staged (its rules, start type, countdown, group and
  seats), each pilot's result from the resolved race the race ingest records, and the race last
  finalised. A result has the pilot's place, laps, time, best lap and which lap that was
  (`bestLap`, the first if tied). Each seat has its timer slot's `background`. Then the race's
  `checks` (below), `customThresholds` (each pilot's default and custom threshold on each timer, and the range a custom one takes),
  `allSeen` before the start, and `splitGaps`, where a pilot has no time at a split.
- **`GET /api/race-control/races/:heatId/signal`:** the signal of a race's last attempt from 15
  seconds before its tone, read from its log, for a race read back or a page opened mid-race.

## The strip of races

The event's races over the race on the page, choosing which one it is, as tabs do. Built from the format view (`useFormatView`, reloaded every five seconds), so it works
under any timing source; `lib/raceStrip.js` holds its rules, `raceControl/RaceStrip.jsx` the strip.

- **One item per slot of the running order**, a set width, in the chip's look for its state, with
  the chip's mark for a check about it (`format/SlotChip.jsx`, shared with Format), grouped by
  session with a mark and label at each round; a group that repeats ends in its repeat item, a
  chip's size with a dotted edge, which opens nothing and gives its text on hover. Sessions taking turns are one group, as
  they are on Format's Preview (`lib/raceRows.js`), and a race named by whose it is has a wider chip. The session's name stays pinned at the strip's left edge while its races scroll,
  and opens the session in the side panel ("Running the event", below). The race moved up to run
  next has the chip's pin, and a stopped session's races are struck through, as won't run.
- **Now** is the race the race bar names: race control's race while one is staged, live; else
  the race on a feed (`session.slotKey` and `session.heatDbId` on the feed), live until it
  finishes and then as recorded; else the race the running order says is next. With nothing in
  the address the page opens on it, and **Jump to now** comes back to it.
- **The address picks the race**: `?slot=<key>` a slot and the race counting in it,
  `?heat=<id>` a race, lighting the slot that holds it. Now's own slot or race shows as now, live.
- **Previous and Next** step through the slots; so do the left and right arrow keys while focus is
  in the strip, as in tabs, since the timeline and the table take the arrow keys for the race. The
  strip stays mounted as the race under it changes (`PageGrid`), so it keeps its scroll and focus.
- **Under the strip**, one of four views: race control's race, live or past, in the timeline and
  table; the race on a feed while it runs, each pilot by position on track
  (`derived.positionByPilot`'s `trackPosition`, not the place the feed sends, which may be that
  system's ranking), with laps, last and best lap from the live feed (`LiveFeedRace`), as that
  system sends laps, not signal; any other race, a feed's
  recorded or a typed-in one, as its results, with editing them and their history
  (`HeatResultsPanel`, from `GET /api/heats/:id/results`, whose `heat.ranOnRaceControl` picks the
  timeline instead), ranked by its slot's rules, or for a race in no slot "In no slot, so not
  ranked", with no Pos and no scored figure, its pilots by callsign; and a slot still to run,
  what it waits on and its line-up.
- **The side panel holds the slot** (`raceControl/SlotPanel.jsx`), among race control's own
  blocks for its race: the slot's races, the counting one first, each opening its own results,
  with Counts or Count this; Move…, Take out and Not a race for the race open, the last refused
  while it runs; Enter results by hand once the line-up is seated, for a slot that will run; the
  checks about it, with Dismiss and Count it as; the counting race's short finishing order while
  another of its races is open; and, for a line-up that races more than once (a final's runs, a
  heat's rounds), every run in order with its winner and how many other races it holds. These
  are the only place a slot's races are changed: Format's race panel says how many ran and links
  here. A slot still to run also has Run this next, or Put it back in order ("Running the event",
  below).
- **The races in no slot** are in the side column while there are any, whatever race is open
  (`raceControl/RaceInNoSlot.jsx`, `RacesInNoSlot`): the leftovers, each by when it ran (none has
  a winner: a race in no slot has no ranking), opening it, so none hides at either end of a long
  strip, which stays one item per slot;
  then, folded, those marked Not a race, each with Undo, which leaves it a leftover
  ([`slot-races.md`](slot-races.md)).
- **A race in no slot**, opened by `?heat=`, lights nothing in the strip. A leftover's block says
  when it ran, and shows its best guesses, the first three of its places, so they
  never disagree with Move…: each with its line-up, its nearness to where the race flew, and
  beside a typed-in race in it, the two place by place with the server's `samePilot`,
  `sameLaps` and `sameTime`, so the page marks no difference the server's tolerance accepted.
  **Match** moves it there and keeps the Undo in the Moved block, as Put here does; Move… and Not
  a race follow. A race marked Not a race has Undo.
- **Move…** (`raceControl/MoveRace.jsx`) opens a dialog over the page: the race's places as the
  server ranks them (`GET /api/heats/:id/places`), each with its line-up and the race's pilots
  in it picked out, a search by race or pilot, Bring the races after it too (off for a race in no
  slot, which has none after it), the server's preview of the move chosen in words
  (`lib/raceMoves.js`), and Put here. The page then opens the race where it went, and a Moved
  block in the side panel, before the slot's, has Undo (`PUT /api/events/:id/format/placements`) until it is
  used or closed: a toast would be gone before the race director had checked the move. The list
  has the server's ranking only.

Considered and set aside:

- **A view on Format listing the races that ran.** It would put what ran on the page that says what is meant to
  run, and leave a race our timing ran with two detailed views.
- **Laying the strip out by the clock.** Races still to run have no time, and the breaks between sessions would
  spend width saying nothing.
- **The winner under each race's code.** The code was enough.
- **Dragging a race or a round to another slot.** A handle looks like it moves the slot, when it moves the race
  recorded in it, and explanatory text doesn't fix a control that looks like it does something else.

## Running the event

The event is run here, beside its races: Format says what is meant to run and only shows how
it stands ([`format-graph.md`](format-graph.md)). The routes are the format's; only where they
are called from moved (`runActions` in `format/slotActions.js`).

- **A session**, opened from its name in the strip (`raceControl/SessionBlock.jsx`), takes the
  slot's place in the side panel: Active, or Set active (`POST /api/sessions/:id/activate`);
  Stop after this round and Stop now on a session of open rounds, or Carry on once it has
  stopped (`POST` and `DELETE /api/events/:id/format/frames/:frame/stop`), with where it stopped;
  and Lock results or Unlock results (`.../frames/:frame/lock`,
  [`scoring-again.md`](scoring-again.md), "Locking a session's results"), which puts a lock by its
  name in the strip and takes away what would change its races.
  On a session that takes turns, Set active sets them all, and a line says whether stopping it leaves others going. One with no
  races left isn't marked Active, since the others may still be racing.
  It closes with Close, and when the address picks another race. Local to the page, not in the
  address: it is a panel over whatever race is open.
- **Run this next** on a slot still to run (ready or skipped) whose pilots are known, in an
  active session, or the words that say only those can be; **Put it back in order** on the race
  moved up (`PUT` and `DELETE /api/events/:id/format/next`). The strip pins its chip.
- **A locked line-up whose arriving pilots changed** is settled at the race still to run that
  uses it: the line-up's first slot not yet run, else, with every race run, its last
  (`lineupChangeSlot` in `formatEngine/checks.js`). The `conflict` check carries that `slot`,
  which marks its chip, and so does the line-up's `conflict` in the view. Under the check in the
  slot's panel: who is now in and out, then Use the new line-up, while no race has run with it,
  and Keep this one (`POST .../nodes/:group/lineups/:index/use-new` and `.../keep`). Format's
  check opens that race here, and the draw's panel and Preview say "Changed since it was locked"
  with a link to it.

## The race timeline

The design for seeing and correcting a race's laps, used both during the race and
after it, which the Race control page is built from. A clickable mock-up came first, with the table layout,
thresholds in the lanes and the race bar. It fits what a timer sends: signal strength for each
timer slot, up to 20 times a second on the LapRF and 50 on FPVGate, and detections, each with the
timer's exact peak time and height.

```
            0:00      0:10      0:20      0:30      0:40
            |---------|---------|---------|---------|-------
============================================================
R1          Start   HS            L1  x             L2*
Pilot 1     |      .|            .|   .             |
            |- - - -|- - - - - - -|- - - - - - - - threshold
            |     . |.          . |. . .           .|
            |....   |  ........   |     ..........  |
              8.03       14.12          17.96*
============================================================
R6          Start       HS                L1
Pilot 6     |          .|                .|
            |- - - - - -|- - - - - - - - -|- - - - threshold
            |       . . |.        .     . |.
            |......     |  ......   ...   |  .....
                12.05          17.94
```

- **One lane per channel**, so the signal lines never overlap, all on **one time axis**. A bump
  that another channel causes then sits directly under that pilot's flag, as R1's does in R6's
  lane above (the bleed found with the LapRF, `timers/laprf.md`).
- **Each lane draws its threshold**, so it shows why a bump did or didn't count. The same view
  helps set thresholds above other channels' bleed.
- **Change a threshold from its pilot's lane**. A new value previews on the lane until
  the race director sends it to the timer. Sent before the start, it covers the whole race; sent
  during the race, it applies from that moment, as the crossings already past were detected at
  the old value, and the line steps there. It is kept for the pilot ("Custom thresholds", next).
- **The timer's status is a pill in the race bar**, on every admin page: green while records arrive, amber after
  1 second without one, red after 15. A click shows the last record, the clock, the passings, and
  each slot's background and threshold. Gain, the timer's address and the rest of its setup are on
  the Timing page, so race control has no timer screen of its own.
- **Every detection is a peak; the ones race control counted carry a flag**: Start, the holeshot,
  then each lap. A detection race control didn't count (`x`: a double crossing, too soon after
  the last lap) stays a peak with no flag. Lap times sit in the segments between the flags.
- **Drag a flag** to move a lap. Moving a flag changes the lap on each side of it, as dragging a
  cut does in a video editor. Snapping, switched on and off with a magnet button as in a video
  editor, decides where it lands. With the magnet on, a flag dropped near a
  detection takes the timer's exact time, and one dropped near the top of a clear peak in the
  signal goes to the top. With it off, the flag goes exactly where it is dropped. Any lap not
  timed by the timer is marked as hand-timed (`*`), and keeps how it was timed (the top of the
  signal, placed by hand, or typed in) for review.
- **Delete a flag** to stop that detection counting. The detection itself is never deleted: its
  peak stays, greyed, and the race log is unchanged, so the race can still be re-scored.
- **Place a lap where nothing was detected.** A race director needs this. A pilot can sneak
  through the very top edge of a large gate, where the signal never reaches the threshold; once
  a pilot's video transmitter died just before the finish line and they flew through it blind.
- **Zoom as a video editor does.** The timeline opens fitted to the whole race; Ctrl and the
  scroll wheel zoom, dragging pans, and an overview strip shows where you are, so a 50-minute
  endurance race isn't squashed. During a race it follows the newest 2 to 3 minutes.
- **Flags arrive a little after their bump,** as the timer reports a detection once the signal
  has fallen again: 0.05 to 2.5 seconds later at walking pace, less at racing speed.
- **A table of the same race**: a row per pilot and a column per crossing, like a
  spreadsheet, showing lap times or race times. It is a second layout of the same race, not a
  separate screen: selecting a lap in either one selects it in both, and the side panel is the
  same. Typing a time into a cell moves that crossing, Insert adds a lap before it, and Delete
  stops it counting. A detection that didn't count shows in the lap it came during. The table
  suits checking every lap at a glance, and typing in a time read off a video replay.
- **Direct timing only.** Another timing system sends laps, not signal strength, so its
  races keep today's typed-in corrections.
- **Split timers share the lanes** ([`split-timing.md`](split-timing.md), 5), one timer worked on at a time.
  `lib/raceTimers.js` gives each timer lanes of the same shape, so dragging, snapping, nudging, the
  thresholds and undo are one set of code for all of them. A split's flag stays inside its lap, between the
  splits before and after it. The table has the laps alone.

The race director's changes are stored as decisions over the timer's crossings (count this, don't count that, a lap placed by hand), kept through re-scoring. Race control's own rules keep running over those decisions, and treat a lap the race
director set as fixed. The mock-up showed why: moving a lap later let a double crossing just
behind it start counting, until a set lap held the minimum lap on both sides. A hand-timed lap
counts in results and on the overlays as any lap does, bests included, and only the Race control
page marks it: the race director has the final say, with no hidden rule between
their decision and the results.

## Custom thresholds

A pilot whose weak video transmitter loses them laps needs a lower threshold wherever they are seated, and one given laps they
didn't fly needs a higher one. Each threshold the race director sends is kept for its pilot, so it is set once.

- **It belongs to a pilot in a profile** ([`timing-page.md`](timing-page.md), "Profiles") **and applies on every timer,**
  whichever one it was sent on (the `custom_thresholds` table, `server/services/raceStore/customThresholds.js`). A badly placed timer gives
  everyone trouble, and is put right by its default thresholds. A profile separates a pilot's whoop from their outdoor drone, but not two
  whoops, so a custom threshold will sometimes be wrong for the drone being flown. It is one click to turn off.
  - *It replaced a change that lasted one race.* Having to make it again was meant as a reminder that the drone needs fixing.
    The dot on the icon is the reminder now, without the work.
  - *The threshold only, never the gain.* An FPVGate has one gain for all its pilots.
- **It is kept as a part of the default's height above the background** (`ofDefault`, `services/timing/customThresholds.js`), as each type of
  timer has a scale of its own. 0.8, or 20% below, is 640 on a LapRF set to 800, whose threshold is already a height, and 87 on an FPVGate set to 100 with
  a background of 34. A part of the FPVGate's `enter` itself would be wrong: 70% off 100 is below its background.
  - *Never rounded,* so the number sent is the number used next time.
  - *When the default changes, it moves too.* Moved to a spare, a pilot has theirs worked out from the spare's default.
  - *With no background measured, the usual one for that type of timer stands in* (`usualBackground`), so a custom threshold always works. The Timing
    page says it is less exact there. FPVGate's, 34, is measured; RotorHazard's, 40, and NaeTime's, 5000, are guesses.
  - *Refused where the default isn't above the background,* as there is no height to take a part of.
- **The lowest is half the default's height:** 400 on a LapRF set to 800. Any lower, and it would count other pilots' passes: in the one LapRF test flown, another
  channel rose 346 above the background ([`../timers/laprf.md`](../timers/laprf.md)). With one test to go on, this may need to change. The highest is the
  timer's own.
- **The `threshold` command** (`{ pilotId, value }`, with `split` for a split timer's number) saves it and puts it on every timer from that moment, a race being
  flown included. Sending the default's own number removes it. Once the race has ended it is saved only, for the next race or a re-run.
  A re-run takes the default thresholds, backgrounds and profile there are now as well ("The timer's setup", above), logged as a `levels` line.
  The log has the race's custom thresholds as staged and a `custom-threshold` line for each change ([`race-log.md`](race-log.md)). A
  race picked back up goes on with the ones there are now.
- **It can be turned off and on,** keeping its number, for a pilot who borrows a good drone. Off lasts until someone turns it on or sends
  that pilot a new one.
- **The lane has one small icon for it,** at the end of the status line, as a name may need its own line's room. A dot marks a custom threshold in use, and hovering over it gives the
  number. It is the same for any number of pilots and in every state of the race.
  - *The panel it opens* (`frontend/components/raceControl/ThresholdMenu.jsx`) has −, the number, +, a slider for smaller steps, Send, and Reset, which turns the custom
    threshold off. Restore, with its number, then takes Reset's place. Its first line says which threshold the pilot is on.
  - *It opens clear of the pilot's own lane,* where the new threshold is drawn against their peaks before it is sent, across the whole
    lane however it is zoomed, in a colour of its own until it is sent. Drawn only from now on, where it would apply, it was out of sight on a zoomed lane and nowhere near the
    peaks it is judged by. Closing the panel, or opening another pilot's, forgets a change not sent.
  - *− and + stop on the default* on the way past. From 640 in steps of 50 they would go from 790 to 840, and never reach 800.
  - *While a custom threshold is on,* the default is a fainter line of dots in the lane.
  - *Once the race has ended,* it also says what the race was flown at, from the start tone on, and that a change is for the next race. A
    race read back says only that.
  - Rejected: − and + in the lane, and labels such as "Custom (default 800)", which compete with the pilot's name, as did a column each for the
    default and custom numbers.
- **It follows the pilot, not the timer slot.** Lapstream can't tell a weak drone from a bad timer slot, so lowering the threshold for a bad timer slot gives its pilot a custom
  one they don't need, which the dot shows in their next race.

## The checks

What needs the race director's look (`server/services/timing/raceChecks.js`, from the
design), worked out with the race on every change, live or read back, and worded on the
page (`frontend/lib/raceChecks.js`). Each has a `key`, a `level` (`bad` or `warn`), a `kind` and
the pilot, worst first and then in time order:

| Kind | When | Level |
|---|---|---|
| `not-answering` | Until the race is over, a pilot's timer slot with no receiver answering while the timer itself does, so their laps are being lost (`slot-quiet`, [`race-log.md`](race-log.md)). Listed instead of `not-seen`. A live race only | bad |
| `not-seen` | Before the tone, a pilot's timer slot not standing clear of its background ("As a source") | warn |
| `short-lap` | A lap under half the race's usual lap: a false crossing has probably split it | bad |
| `long-lap` | A lap over 1.6 times the usual lap: a crossing has probably been missed | warn |
| `left-out-lap` | A pass the minimum lap left out, at least half the usual lap from the pilot's counted passes either side: the minimum lap is probably too long ([`scoring-again.md`](scoring-again.md), "Noticing it") | bad |
| `split-quiet` | A split timer that went quiet during the race, 15 seconds or more without a word, once for each timer however often (`quiet`, each time). It has the `split`, and no pilot. One stopped by itself isn't quiet | warn |
| `no-finish` | Once the race is over, a pilot who didn't fly a race's laps, with their last counted pass. A race with a time limit alone has none: its window closing on a lap leaves the pilot the laps they flew | warn |

- **A lap runs from the crossing before it,** the holeshot apart, as the race director's screens
  show it. The usual lap is the median of every lap in the race, once there are four, with the laps the
  minimum lap left out put back.
- **Marked fine:** a lap that is genuinely slow, after a crash, is looked at and marked fine:
  a `fine` change with the check's key, so it is logged with who did it and can
  be undone. A check marked fine stays listed, with a tick and who marked it, but flags its lap
  no more and isn't counted on the race bar. Its key names the lap's end, so moving that end
  makes a new check.
- **On the page** the side panel lists them, each going to its lap, or the pass left out, on a click (selected, and the
  timeline shown it); for a pilot who didn't finish, to the empty cell after their last lap. The
  timeline colours a flagged lap's time, and the table tints its cell, amber or red by level.
- **The start/finish timer going quiet isn't a check:** the pill says it, in the same bar.
- **A missed split isn't one either,** as a crash or a missed gate leaves the same gap. Where the split's timer
  was working, it is a note under the pilot's name on the timeline, "no S2 on lap 3" (`splitGaps`,
  `timing/splitGaps.js`), as is a pilot with no timer slot there, "no times at S1".
- **`not-seen` and `not-answering` can't be marked fine,** and go by themselves once put right.

`server/tests/raceChecks.test.js` checks the rules, and `e2e/raceControlChecks.spec.js` the page.

## The race director's changes

The timer's crossings never change. The race director's changes are decisions on top of them
(`server/services/timing/raceChanges.js`), so nothing is lost and re-scoring a race keeps them.
A result typed in on the race's slot still overrides everything, for when a race
goes badly wrong or wasn't timed.

**The race director's decision stands as made**. A lap timed by hand counts as
any lap does, for best laps and qualifying places too, and only the Race control page marks it.
Nothing between the race director and the results second-guesses a change: a hidden rule would
make results that don't move as the race director expects, and is hard to debug.

| Op | What it does |
|---|---|
| `{ op: "stop", crossingId }` | The crossing stops counting. Refused if it was stopped already: a lap moved from two screens at once would become two laps. |
| `{ op: "count", crossingId }` | The crossing counts, whatever the minimum lap or the pilot's finish says. |
| `{ op: "add-lap", pilotId, atMs, how }` | A lap timed by hand: at the top of the signal (`peak`), where it was put (`hand`) or typed in (`typed`). It is given an id, `h1`, `h2`..., never used twice in a race. It has to fall between the tone and the end of the race. |
| `{ op: "remove-lap", handLapId }` | A lap timed by hand taken away. |
| `{ op: "fine", check }` | One of the race's checks, by its key, looked at and found right ("The checks", above). Nothing about the scoring changes. |
| `{ op: "rules", rules }` | The race scored by these rules from now on, its group's when it was made. Not one the changes route takes: it comes from scoring the race again ([`scoring-again.md`](scoring-again.md)), after the race. |

- **A split timer's crossings are changed the same way.** The first four take a `split` too, and its crossings have
  ids of their own. A lap timed by hand is then a crossing of that split timed by hand, for a pilot with a timer slot
  on it. Such a change alters sector times and nothing else. A lap has one crossing at each split, so placing
  another there on the page takes the first one's place, as one change.
- **A change is one or more ops made together,** as moving a lap stops one crossing and counts
  another, or stops it and adds a hand lap. **Undo** takes back the latest change still in force,
  all of it.
- **Each change and each undo is a line in the race log,** with who made it (the name signed in)
  and when. A change belongs to its attempt: a re-run starts with none.
- **During the race and after End Race,** a change goes to race control, which scores the race
  again at once.
- **After Finalise,** a change is added to the race's log, which the heat row names
  (`heats.raceLog`), and the race is read back from the log (`timing/raceFromLog.js`), scored
  again and its result recorded again (`timing/finishedRaces.js`). Race control need not be
  running. The race stays in the slot it is in by then, or in none.
- **The routes,** admin only: `GET /api/race-control/races/:heatId` (the race, live or from its
  log, with its score and changes) and `POST /api/race-control/races/:heatId/changes` with
  `{ ops }` or `{ undo: true }`.

A change after the race uses the rules in its log, or those it was last scored again with. Scoring it with its group's rules
as they are now is offered when a save changes them, and from then on in the race's side panel
([`scoring-again.md`](scoring-again.md)).
