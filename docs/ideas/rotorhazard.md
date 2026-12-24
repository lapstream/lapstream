# RotorHazard

Direct timing is built and works on RotorHazard's simulated receivers, but has never been tried on
real ones ("Its receivers under our race control"). Delegated timing is research only:
`server/services/adapters/rotorhazardAdapter.js` is still the stub. The race frame this note
proposed has been built (below). Read against RotorHazard's development branch (4.5.0-beta.2 plus 79
commits), and the crossings part against 4.4.0, 4.5.2 (the latest stable release) and the
4.6.0-dev.2 development version. Check which version an event's timer runs.
The source is [github.com/RotorHazard/RotorHazard](https://github.com/RotorHazard/RotorHazard);
clone it beside this repo to follow the file references below.

RotorHazard is an open-source lap timer: a Raspberry Pi running a Python (Flask) server, with
one RF receiver ("node", or "seat") per video channel. The operator runs it from its own web
pages. It can also be a timing source for other timing software, so one event may have both.

There are two ways to use it, named for who runs the race
([`../design/timing-paths.md`](../design/timing-paths.md)). How the data travels is a separate
choice, made for each:

| | Who runs the race and decides the laps | How we connect |
|---|---|---|
| **Delegated timing** ("Reading its races") | RotorHazard; we follow | Its Socket.IO and JSON API, nothing installed |
| **Direct timing** ("Its receivers under our race control") | Our race control; RotorHazard reports crossings | A plugin on the timer |

Direct timing is suggested first: it is the one a club can adopt without running two race
programs side by side. A mix of the two, our race control starting the race while RotorHazard
decides the laps, is not offered ("Not the connector's way", below).

## Reading its races (delegated timing)

Nothing is documented as a public API. There are three ways to connect.

### 1. The HTTP JSON API

`src/server/json_endpoints.py`. Read-only, no login, `Access-Control-Allow-Origin: *`. Every
response is **HTTP 201**, not 200. The shapes have not changed since 2023 (`JSON_API = 3`).

| Route | Returns |
|---|---|
| `/api/status` | Versions; the current heat, race status, format and frequency profile |
| `/api/pilot/all`, `/api/pilot/<id>` | Pilots |
| `/api/heat/all`, `/api/heat/<id>` | Heats: name, class, seat → pilot, `locked` (a race of it is saved). One heat adds its leaderboard |
| `/api/class/all`, `/api/format/all`, `/api/profile/all` | Classes, race formats, frequency profiles |
| `/api/race/current` | The race on the timer: every seat's laps (`raw_laps`) and RotorHazard's leaderboard |
| `/api/race/all` | Each heat with the number of rounds it has run, and the event leaderboard |
| `/api/race/<heat>/<round>` | A saved race: per seat, the pilot and every lap (`lap_time_stamp`, `lap_time`, `source`, `deleted`) |

Good for setup data and for re-reading a saved race. Live data would mean polling.

### 2. Socket.IO

What RotorHazard's own pages use (python-socketio 5, which Node's `socket.io-client` v4
speaks). Connecting and listening needs no login: the admin password guards actions, not
reads (`src/server/AdminAuth.py`). A client asks for current state with `load_data`. The
messages that matter, sent from `src/server/RHUI.py`:

- `race_status`: state, heat, class, format, race length, and the start as `pi_starts_at_s`
  (the timer's monotonic clock). Sent on every change.
- `stage_ready`: staging has begun. Carries the start time ahead of the start, as
  `pi_starts_at_s` and as `server_start_epoch_ms`.
- `current_laps`: every seat's full lap list, sent again after every change. Per lap:
  `lap_number`, `lap_time_stamp`, `lap_time`, `source`, `deleted`, `late_lap`, `splits`. Per
  seat: the pilot and `finished_flag`. Also the previous race, as `last_race`.
- `leaderboard`: RotorHazard's own results for the current and the last race.
- `pass_record`: `{ node, frequency, timestamp }`, one per crossing, `timestamp` in epoch ms.
  Broadcast to every client. Other timing software and RotorHazard's own split timers consume
  this one, so
  it is the least likely to change. **Never send `cluster_message_ack`:** the first ack
  switches RotorHazard's sender into a wait-and-retry mode meant for a single primary timer
  (`src/server/util/SendAckQueue.py`).
- `get_server_time` (request with a reply): the timer's monotonic clock now. See Clocks below.

Undocumented, so they can change between versions. The UI emits have kept their shape since
early 2023.

### 3. A plugin on the timer

Python in the timer's plugins folder, written against RHAPI (`doc/RHAPI.md`). It has the
richest events: `RACE_LAP_RECORDED` carries the lap, the results and the gaps, and
`LAPS_RESAVE`, `RACE_ALTER`, `RACE_DELETE` announce edits to saved races. A plugin can also add
its own HTTP routes. The cost is installing Python code on someone else's timer and keeping it
matched to their RotorHazard version.

**Recommended for delegated timing:** Socket.IO for the live race, the JSON API for setup data
and saved races, nothing installed on the timer. Write a plugin only if something we need has
no message. Direct timing needs one (next section).

## Its receivers under our race control

Running Lapstream beside RotorHazard, each with its own race director's screen, is a hard sell
to a club. Used as a timer, RotorHazard runs on the Pi as before, but nobody opens its pages
once the plugin is set up. Race control stages, starts and stops races, and the Pi is a box of
receivers, as the LapRF is.

### The precedent: FPVTrackSide's connector

[Connector-FPVTrackSide](https://github.com/RotorHazard/Connector-FPVTrackSide), in
RotorHazard's own organisation, does this for the FPVTrackSide race program. It is a plugin
that adds Socket.IO messages through RHAPI's UI calls, and no HTTP routes. The race program
connects to the timer:

| Sent to the timer | What it does |
|---|---|
| `ts_server_info`, `ts_server_time` | The timer's name and versions; its monotonic clock, for the clock offset |
| `ts_frequency_setup` | Writes the frequencies into the current frequency set |
| `ts_race_stage` | Clears any earlier race, puts the pilots in a heat and stages it, with an optional start time |
| `ts_race_stop`, `ts_race_abort` | Stops and saves the race; or clears it and deletes its heat |
| `ts_race_marshal_update` | A lap, enter or exit correction to a saved race |
| `ts_race_marshal_waveform` | A pilot's signal history, calibration and race start, on the monotonic clock |
| `ts_set_lean_mode` | Lean mode: one heat reused, no race saved, so no marshalling or adaptive calibration on the timer |

Back from the timer come `ts_lap_data` (seat, frequency, peak signal, lap time in seconds) on
`RACE_LAP_RECORDED`, and `ts_race_marshal` when a saved race's laps are edited.

Its shape is close to our driver interface
([`../design/timing-paths.md`](../design/timing-paths.md), "The driver interface and the race
log"): frequencies, start and stop down, signal up. Lean mode matches our model, in which race
control owns the results. What comes up is the difference: RotorHazard's laps, not crossings.

### Not the connector's way: our control, its laps

With the connector, the race program starts and stops the race, but RotorHazard still decides
the laps: `ts_lap_data` is sent on `RACE_LAP_RECORDED`, after its minimum lap time, its
double-crossing filter and its format's win condition. We don't offer that mix, as a mode or
as a prototype speaking the connector's `ts_*` messages:

- The lap rules would live in two programs, a minimum lap time set on each that could
  disagree, with no one place to look when a lap goes missing.
- Race control's corrections on the timeline, and re-scoring a race later, work from every
  crossing in the race log. A crossing RotorHazard dropped never reaches it.
- It gains nothing over direct timing for a club, which still installs a plugin, and nothing
  over delegated timing for an event run on RotorHazard, which still has two race programs.

So our plugin sends crossings, and RotorHazard runs no race at all ("Where the crossings come
from", below).

### Where the crossings come from

**Decided: the plugin takes each crossing from the receivers' own callback, and no race is run on
the timer.** That leaves RotorHazard close to being only hardware.

- **The receivers find the crossings, not us.** Each one's firmware starts a pass when the signal
  reaches its enter level and ends it when the signal falls below its exit level, and times it at
  the middle of its peak (`src/node/RssiNode.cpp`). It does this whenever it is tuned, race or no
  race. Race control sets the levels and decides which crossings are laps.
- **The callback** is `pass_record_callback(node, timestamp, source, peak=...)`, on the interface
  object each seat has as `provider` (`rhapi.interface.seats`). It is called for every pass before
  any lap rule, with the time on the timer's monotonic clock. The plugin puts its own function in
  front of it, and numbers the passes so a missed one can be asked for again.
- **It isn't a documented part of RHAPI.** It is the same in 4.4.0, 4.5.2 and 4.6.0-dev.2, but may
  change. The plugin checks it at startup and says so if it can't attach, so an update to
  RotorHazard can't lose laps silently.
- **4.6.0-dev.2 sets the callback again** when a USB receiver is added or removed
  (`add_callbacks`, in `src/server/server.py`), so the plugin has to keep checking it is attached.
- **Not the documented event,** `RACE_LAP_RECORDED`. It needs a race run on the timer, and comes
  after RotorHazard has dropped some passes (above).

Channels and levels can be set with no race on:

- **The plugin sets both through the `provider`** (`set_frequency`, `set_enter_at_level`,
  `set_exit_at_level`), so the club's saved frequency sets are untouched and come back when
  RotorHazard restarts.
- **The documented way changes the club's setup:** `db.frequencyset_alter` on the current frequency
  set tunes the receivers at once but only stores the levels, which take effect when the set is
  chosen again. RHAPI 1.8, newer than 4.5.2's 1.7, adds `interface.seat_enter_at_set` and
  `seat_exit_at_set`.
- **A timer slot out of use is parked on 5945 MHz,** as a LapRF's is. RotorHazard's own way, 0 MHz,
  stops the receiver being read, so its background couldn't be measured.

### Levels, signal and health

**Decided: `exit` follows `enter`, a percentage below it,** one percentage for the whole timer, as
on FPVGate ([`../design/timing-paths.md`](../design/timing-paths.md)). RotorHazard's adaptive
calibration learns from saved races, and with no race run on the timer there are none.

**Decided: the plugin sends all the signal it has from its first version, and the timeline draws
only the plain readings to begin with.**

- The plain readings come about 10 times a second by default, where the timeline wants 20.
- Between reads, a receiver's firmware keeps the highest peak and the lowest dip not yet sent, each
  with its own time (`src/node/util/single-sendbuffer.h`). RotorHazard puts them in each seat's
  `history_values` and `history_times`, and with no race on keeps the last 60 seconds. So the top
  of a pass the timer didn't detect should survive.
- They go in the race log with the rest of the timer's raw data, so the magnet can use them later,
  on races already recorded too, with no new plugin to install. It needs a signal point to carry
  its own time: a `signal` line has only when it arrived
  ([`../design/race-log.md`](../design/race-log.md)).

**Decided: three things are watched.**

- **The Pi or the network:** the plugin's regular messages stop, and the driver says so and
  connects again, as the others do.
- **One receiver:** RotorHazard leaves a receiver's last level in place when it stops answering,
  which would draw as a flat line on a healthy channel while that pilot's laps go missing. The time
  it works out with every good reading (`lap_timestamp`) stops changing, so after 2 seconds of that
  the plugin sends no level for it, leaving a gap in the lane, and Lapstream warns, naming the timer
  slot and its pilot.
- **The callback:** the plugin checks it is still attached, attaches it again, and warns if it
  can't.

**A receiver that restarts is set up again by the plugin.** Its firmware times nothing until it is
given a channel, and reports a level of 0 until then, which is how the plugin tells one that has
restarted from one that has stopped answering. RotorHazard 4.5.2 doesn't do this at all, and
4.6.0-dev.2 only for one on USB. It also counts its passes from 0 again, which 4.5.2 would take for
another pass, so the plugin has RotorHazard read the count afresh.

### Community Plugins: installing it, and being found

Since 4.x a RotorHazard user installs a plugin from Settings → Plugins → Community Plugins, in
one click and a restart. The list is kept in
[RotorHazard/community-plugins](https://github.com/RotorHazard/community-plugins). Being listed
needs a `manifest.json` in the plugin's folder (name, author, licence, version,
`required_rhapi_version`, pip dependencies; `doc/Plugins.md`), published releases, and passing
RotorHazard's checks on them (RHFest). It also puts Lapstream in front of every RotorHazard user
who opens that list. The list already has an overlays plugin served from the timer itself,
Dutch Drone Racing's [RH-Plugin-Overlays](https://github.com/Dutch-Drone-Racing/RH-Plugin-Overlays),
so RotorHazard users want overlays.

### A plugin of our own

Modelled on the connector's shape, with a contract we version, but sending crossings. Written
from RHAPI's documentation, not by copying the connector's code. Like the flag buttons' firmware
([`../design/logins.md`](../design/logins.md), "Flag buttons"), it is code that runs on someone
else's device.

**Decided: it lives in a repository of its own,** in Lapstream's GitHub organisation, beside the
app's and the website's. Community Plugins lists only a repository with published releases, and
the plugin has to be released when RotorHazard changes, not when Lapstream does. The driver stays
in this repo with the others.

The driver on our side is one more device behind the driver interface
([`../design/race-log.md`](../design/race-log.md)).

### Tried on simulated receivers

A whole race under race control, on 4.5.2 and 4.6.0-dev.2 with four simulated receivers:

- **No crossing was lost** when the network was cut for 4 seconds mid-race. The 11 to 13 made
  meanwhile were asked for and came once it was back.
- **Crossings arrived** within a few milliseconds of happening, and the signal every 100 ms. A real
  receiver's crossing comes only once the signal has fallen below its exit level.
- **A receiver made to stop answering** was named, with its pilot, and left a gap in the lane.
  Made to restart, it was set up again within a third of a second, with no false crossing.
- **After RotorHazard was restarted,** race control's channels and levels were sent again.

The simulated receivers cross at random whatever their channel and levels, so nothing here says how
well real ones detect a drone.

### What it costs

- Python on someone else's timer, kept working across RotorHazard versions
  (`required_rhapi_version`).
- Installing from the list needs internet, so a club sets it up before going to the field.
- Two devices on the field's network, the laptop and the Pi, and the Pi's clock measured
  against ours (Clocks, below), as the connector does with `ts_server_time`.

### To try on real receivers

With [`../timing-hardware-testing.md`](../timing-hardware-testing.md):

- **What the levels start at:** each timer slot's `enter`, and the percentage `exit` sits below it.
  They are the firmware's own, 96 and 80, until then. FPVGate's came from flying past the timer.
- **Unplugging a receiver mid-race,** and plugging it in again: that it is named, that it is set up
  again, and that neither makes a false crossing. All of it is read from RotorHazard's source. One
  that restarts within 2 seconds may differ, as one read at 0 between good readings isn't noticed.
- **Whether tuning one receiver holds up the others,** as they share a connection.
- **How late a crossing arrives,** and whether the timed peaks and dips draw a true picture of a pass.

Still open: **who maintains the plugin** once it is listed.

## How its data differs from a race frame

- **Seats, not drivers.** A lap belongs to a seat and its frequency; the heat says which pilot
  sits in which seat. Pilot ids are RotorHazard's own, to be matched to ours as any entrant's
  `ref` is.
- **Each crossing has a time.** `lap_time_stamp` is ms since the race start. A race frame has lap
  durations and, per pilot, the time of their first crossing.
- **The start is known in advance.** It is announced when staging begins. A race frame states it
  only once the race is under way, and may clear it at staging.
- **Clocks.** Times are taken on the timer's monotonic clock. Its wall clock may be wrong: a Pi
  has no real-time clock, an event field often has no internet, and RotorHazard only corrects
  a clock jump of over 30 s before the first race. So don't compare `pass_record.timestamp` or
  the `epoch_ms` fields with our clock. Measure the offset with `get_server_time`, as
  RotorHazard's own pages do. The track map needs this: it assumes a fast source is
  0.2–0.8 s late ([`track-map-calculations.md`](../track-map-calculations.md)).
- **Lap 0.** In hole-shot and staggered formats the first crossing is lap 0: the run from the
  grid, not a lap. In first-lap formats the first crossing is lap 1, timed from the start
  tone. A race frame has no lap 0, and folds the run-up into lap 1 in heads-up racing
  ([`normalized-schema.md`](../normalized-schema.md), `totalRaceTimeByPilot`). The race frame
  settles it: laps are numbered from 1, so lap 0 becomes a pilot's own start or part of lap 1
  (below).
- **Laps are flagged, not removed.** `deleted` (by the operator, or by RotorHazard's own
  double-crossing filter), `late_lap` (after the win or the time limit; also deleted),
  `invalid`. `source`: 0 live, 1 manual, 2 recalculated, 3 automatic, 4 plugin.
- **Race status numbers:** ready 0, racing 1, done 2, staging 3.
- **Start behaviour is a format setting:** hole shot (common start), first lap (common start,
  no hole-shot pass) or staggered (each pilot's clock starts at their own first crossing, our
  `lap_only`).
- **It ranks races itself.** Win conditions: most progress, first to N laps, fastest lap,
  fastest consecutive, most laps, most laps with overtime. We rank by our format, so its
  results are at most a cross-check, as the feed's start check is (`scoringProblems`).
- **Splits and speeds.** Extra RotorHazard timers in split mode add split times to each lap
  (`splits`), and a speed where their distance is set (`doc/Cluster.md`). They map onto our
  sectors and speed traps.
- **Heats run in rounds.** A heat is a line-up that can be raced several times, saved as
  heat + round. Classes group heats, and bundled generators build FAI single and double
  elimination brackets (16, 32, 64) and MultiGP double elimination (16). Our identity is round
  + heat number within a session, matched to a slot in our format.
- **Edits after a race.** The operator can rewrite a saved race's laps on the Marshal page, and
  delete or restore whole races.

## Testing without hardware

- `tools/rh_win_run.bat` runs RotorHazard on Windows with simulated nodes (needs Python;
  `doc/Windows Run Script.md`). Nodes cross at random, or replay `mock_data_<n>.csv` files
  (`src/interface/MockInterface.py`).
- A Velocidrone plugin feeds simulator laps into RotorHazard, so real flying can drive the
  whole chain at a desk.

## What it means for the app's structure

When this note was written, one outside system's payload was the app's internal format: pilot
matching and race recording read its field names, its rules (flag colours, date strings) ran past
the adapter, and the mock was a second pipeline that worked out every figure itself. A
RotorHazard adapter would have had to fake that system's JSON, throwing away crossing times, or
be a third pipeline. So this note proposed a source-neutral race frame as the seam.

**The seam is built**. Every feed and the mock produce race frames, and pilot matching, recording and the figures read nothing else.
The frame is defined in [`normalized-schema.md`](../normalized-schema.md), "Sources and the race
frame". A RotorHazard adapter is one more producer, which makes RotorHazard a race system for what
[`timing-system.md`](timing-system.md) calls delegated timing; its receivers could serve our own
race control instead (direct timing). The adapter would map onto the frame like this:

- **The race:** heat and round → `race.ref`; class → `className`; the heat's name → `label`;
  race status (ready, staging, racing, done) → `state`; the start, on our clock once the offset
  is measured (Clocks, above) → `startedAtMs`.
- **Entrants:** each seat's pilot, with RotorHazard's pilot id as `ref` and the callsign as
  `callsign`; the seat's frequency → `frequencyMhz`.
- **Lap 0** goes by the frame's rule: in staggered races it is the pilot's own start
  (`startedAtMs`); with a common start the run from the grid joins lap 1, as timing systems count
  it.
- **Splits and speeds** → each lap's `sectors`, and the entrant's `speedTraps`.
- **Deleted laps** could be left out, or listed with `counts: false`. The figures don't read
  `counts` yet (a feed may keep a voided lap and only lower its count, so they can't be told
  apart), so the second needs that first.
- **Not in the frame yet:** each crossing's own time (`lap_time_stamp`) beside the lap
  durations. It arrives with the first thing that reads it.

### Companion apps, or all in Node?

Now the frame is a defined contract, where the translating runs is a deployment choice rather
than a design one. An in-process adapter hands frames to the ingest directly. A separate
program (a companion app, or a RotorHazard plugin) can write the same frames to a file or serve
them from a URL, which the race-frame sources already read
([`normalized-schema.md`](../normalized-schema.md), "The race-frame sources").

Node is the default: RotorHazard's Socket.IO and JSON API both work there. A separate program
earns its place only for a concrete reason:

- it has to run on another machine, such as code on the RotorHazard Pi
- it needs a runtime Node does not have
- it must not be able to take the main process down, as video recording did (`TODO.md`)

The cost is one more program to install, match versions with, start and watch at an event, and
one more link between the timer and the overlays.

## Open questions

- Which RotorHazard version do the events we'd support run?
- Whose heats? Our format says what is meant to run, and a RotorHazard heat would fill a slot
  as any feed's race does. RotorHazard's own classes, heats and brackets would then be the
  operator's business, not ours. Confirm that, and how heat + round maps to our identity.
- Which message, if any, tells a listener that a saved race was edited, deleted or restored?
  Trace what follows `LAPS_RESAVE` and `RACE_DELETE` in `src/server/server.py`.
- Do RotorHazard's automatic deletions (its double-crossing filter) need showing, or is
  "deleted means not counted" enough?
- How late do `pass_record` and `current_laps` arrive on real hardware?
- At an event where RotorHazard feeds other timing software, which one do we read?
