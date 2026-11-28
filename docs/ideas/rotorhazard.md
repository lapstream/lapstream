# RotorHazard

Research only, 19 Oct 2026. Nothing for RotorHazard is built:
`server/services/adapters/rotorhazardAdapter.js` is still the stub. The race frame it proposed
was built on 14 Nov (below). Read against RotorHazard's development branch (4.5.0-beta.2 plus 79
commits); the last stable release is 4.4.0, so check which version an event's timer runs.
The source is [github.com/RotorHazard/RotorHazard](https://github.com/RotorHazard/RotorHazard);
clone it beside this repo to follow the file references below.

RotorHazard is an open-source lap timer: a Raspberry Pi running a Python (Flask) server, with
one RF receiver ("node", or "seat") per video channel. The operator runs it from its own web
pages. It can also be a timing source for other timing software, so one event may have both.

## Getting data out

Nothing is documented as a public API. There are three routes.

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

### 3. A plugin of our own

Python in the timer's plugins folder, written against RHAPI (`doc/RHAPI.md`). It has the
richest events: `RACE_LAP_RECORDED` carries the lap, the results and the gaps, and
`LAPS_RESAVE`, `RACE_ALTER`, `RACE_DELETE` announce edits to saved races. A plugin can also add
its own HTTP routes. The cost is installing Python code on someone else's timer and keeping it
matched to their RotorHazard version.

**Recommended:** Socket.IO for the live race, the JSON API for setup data and saved races,
nothing installed on the timer. Write a plugin only if something we need has no message.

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

**The seam is built** (14 Nov 2026). Every feed and the mock produce race frames, and pilot matching, recording and the figures read nothing else.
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
