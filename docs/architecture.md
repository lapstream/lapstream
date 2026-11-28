# Architecture

One app, three parts:

- **`server`** (port 3001) — runs the selected timing source: a race system (race frames from
  a file, a URL or a replay, or the mock), or our own race control
  on a timer. It works the normalized feed and every derived value out from the race, stores
  events/pilots/heats/laps in SQLite, and serves the HTTP API, the WebSocket feed and media. In
  production it also serves the built frontend (`server/staticServer.js`).
- **`frontend`** (port 3000) — Vite + React SPA: the admin UI (Dashboard, Events, Pilots, Teams and
  Aliases, Format, Program, Timing, Race control, Overlays, Judging) and the overlay pages OBS loads.
- **`electron`** — a launcher that starts both and shows the local and network links and
  the admin password's set-up code, in the admin's colours and fonts (`frontend/styles/tokens.css`).

Beside the app, never packaged with it: **`voice`**, a Python program that speaks the race
commentary. It reads the server's speech feed and plays each line through a text-to-speech
model on the CPU, to a sound device or a page OBS adds as a browser source
([`../voice/README.md`](../voice/README.md), [`design/speech-feed.md`](design/speech-feed.md)).

```mermaid
flowchart LR
    Source["race-frame file / URL / replay, or the mock"] -- "race frames" --> Server["server: ingest or race control + normalize + derive (3001)"]
    Timer["timer: made-up, LapRF next"] -- "driver lines" --> Server
    Server -- "WebSocket /api/feed" --> Frontend["frontend: admin UI + overlays (3000)"]
    Frontend --> OBS["OBS browser sources"]
    Server -- "speech feed /api/speech" --> Voice["voice: text to speech (separate)"]
    Voice --> OBS
    Electron["Electron shell"] --> Server
    Electron --> Frontend
```

Three contracts: the race frame between a race system and the rest of the server, and the
normalized feed between the server and the overlays, both in
[`normalized-schema.md`](normalized-schema.md); and the driver interface between a timer and our
race control, in [`design/race-log.md`](design/race-log.md). The HTTP API is in
[`openapi.yaml`](openapi.yaml).

## From a source to the feed

Each source's only job is to state its race as a race frame: another timing system writes them
(or a bridge for it does) and the race-frame sources read and check them
(`server/services/adapters/raceFrame.js`), and the mock (`adapters/mockAdapter.js`) is a simulated timing system that produces frames. Every frame
then takes one path, the frame ingest (`adapters/frameIngest.js`), in two halves:

1. **The cross-reference** (`adapters/crossReference.js`) works out what the frame means in our
   terms, as a resolved race: its entrants matched to our pilots by callsign or a settled alias
   (`raceStore/pilots.js`), the heat it is a run of (`raceStore/heats.js`), and at the checkered
   flag the slot of the format it fills (`raceStore/formats.js`).
2. **The race ingest** (`server/services/raceIngest.js`) records the resolved race, its laps and,
   at the checkered flag, its result and its slot (`raceStore/heats.js`); works out every figure
   the overlays show (`server/services/normalizeRace.js`, below); and publishes the normalized
   feed.

So a new race system (RotorHazard) is a frame producer and nothing else.

Our own race control (direct timing; [`design/timing-paths.md`](design/timing-paths.md)) sends no
frames. It staged the race itself, so it knows our pilots and the race's
slot, and hands the race ingest resolved races directly, with nothing to cross-reference. It is
the source called `race-control`, in `server/services/timing/`:

1. **A timer's driver** hands up crossings, signal and health as lines, and takes race control's
   commands: channels, thresholds, start and stop ([`design/race-log.md`](design/race-log.md)).
   The LapRF driver is `server/services/laprf/driver.js`. The Timing page chooses the timer
   (`timers.js`): a LapRF at its address, or the made-up LapRF (`madeUpLaprf.js`) on a local port
   behind the same driver, timing made-up pilots (`madeUpPilots.js`).
2. **Race control** (`raceControl.js`) runs the race it is given: the timer's setup, the
   countdown and tone, End Race, Re-run and Finalise. It turns the crossings into laps by the
   format group's rules (`scoreRace.js`), with the race director's changes on top
   (`raceChanges.js`). Every line goes into the race's race log on disk as it happens
   (`raceLog.js`).
3. **The source** (`raceControlSource.js`) stages the active session's next race from its running
   order, and hands each change to the race ingest as a resolved race (`resolvedRace.js`), which
   records it and publishes the feed as for any source; Finalise records the result and fills the
   slot. Race control's status reaches signed-in pages as the feed's
   `raceControl`, for the race bar, and the Race control page gets the race and the live signal
   over a stream of its own ([`design/race-control.md`](design/race-control.md)).

Playback (`playback.js`) plays a LapRF capture or a race log back on a clock of its own, and
made-up races (`madeUpRace.js`) give the tests races with their answers.

## Where calculations belong

All derived values — deltas, gaps, bests, rankings, aggregates — are calculated on the
**server** and published ready to display. Overlays pick fields and format them; they do not
work out new values.

- **One implementation**, so a change is made once.
- **No drift** — the same stat computed in two overlays will eventually disagree on air.
- **Cheap rollout** — a new stat on the server reaches every overlay.

Formatting is not calculation: `34123` → `34.123s`, colouring a status the server assigned,
or ordering by a server-supplied field all belong in the overlay.

Where it lives:
- `server/services/normalizeRace.js` — a resolved race as the normalized feed, for every
  source: it reads the race and calls the modules below for the figures.
- `server/services/raceDeltas.js` — race-derived figures for every source: deltas, gaps
  (`computeRaceGaps`), lap tones (`toneLaps`), roster order (`computeDisplayOrder`),
  board dressing and pace bands (`dressBoard`), sector board, lap progress.
  **Add new derived figures here, never in an adapter** — every source's race frames are
  worked out by `normalizeRace.js`, which calls it, so no two sources can diverge.
- `server/services/raceRanking.js` — the one rule a race's pilots are ranked by, for a
  finished race's results and a judged race in progress.
- `server/services/timing/scoreRace.js` — race control's rules: which of the timer's crossings
  count, and so each pilot's passes of the line, with the race director's changes on top. One
  pure function, run on every crossing and change. What needs the race director's look before and
  after the start is `timing/raceChecks.js`; the Race control page only words it.
- `server/services/judgedScoring.js` — judged mode: a race's penalties applied on top of its
  timing figures, for its results, the event's standings and the live race alike
  ([`design/judging-penalties.md`](design/judging-penalties.md)).
- `server/services/lapModel.js` — the canonical lap shape and crossing-time maths.
- `server/services/raceStore/` — persistence and each pilot's event-wide figures
  (`getStandings()`), composed into one `raceStore` object.
- `server/services/boards.js` — the boards, built from the event's format
  ([`design/format-graph.md`](design/format-graph.md)). An event without a format has none.
- `raceStore.resolveSessionFormat()` — the single place a session's ranking mode, scoring
  window and race distance are resolved ([`design/ranking-modes.md`](design/ranking-modes.md)).
- `server/services/commentary/` — the race commentary: what is worth saying between two states
  of the store (`moments.js`) and corrections to results already stated, each written as a
  sentence of the event's log from the phrase library and published as `derived.commentary`
  ([`design/race-commentary-log.md`](design/race-commentary-log.md)). It reads the figures
  above and calculates nothing new: a value a line needs goes with the rest, here, first.
  Each line is written twice, for the eye and the ear; `speechFeed.js` hands the spoken ones
  out to a voice one at a time ([`design/speech-feed.md`](design/speech-feed.md)).

## The store merges; snapshots replace

`normalizedStore.setState()` **merges** patches, so a key the figures never emit silently
keeps its old or default value instead of failing. Per-pilot maps that describe the current
race are listed in `SNAPSHOT_PATHS` and **replaced** wholesale, so data cannot leak from one
heat into the next. When adding a per-race `derived.*` map, add it to `defaultState` and
`SNAPSHOT_PATHS`, and emit it from `normalizeRace.js` on every frame.

What the database owns (the event, its judging queue, the program, the boards and the last
race) is built as patches (`server/services/databaseState.js`) and applied together:
`setState(...patches)` merges them in turn and tells listeners once (`syncDatabaseState()` in
`server/index.js`). The replay harness builds its store from the same patches. A store reset, when a
source starts or stops, starts from the same patches. So no listener sees the store empty,
or a new event beside the last one's program and boards.

Listeners hear one round of changes at a time. A change a listener makes while being told of
another is applied at once but announced when the current round ends, so no listener is
handed an older state after a newer one, and the order listeners are created in does not
matter. `setState` returns after the last round, so a caller that broadcasts afterwards sends
a state every listener has seen.

## Config and endpoints

- Settings persist to `server/config.json`, not tracked (override with `SETTINGS_PATH`; the
  packaged app keeps them beside its database); edited from the admin pages. Without the file
  the server runs on the defaults in `server/services/settings.js`. `sourceEnabled` is forced off
  on every start, so ingest never resumes unasked.
- Storage: `DB_PATH`. Media (headshots, team logos, overlay CSS, race recordings) and race
  control's race logs (`race-logs`) live in folders beside the database.
- Logins ([`design/logins.md`](design/logins.md)): every route but the overlays' reads needs a
  sign-in at a level (judge, head judge, admin). The levels per route are the table in
  `server/routes/access.js`, passwords and sessions are `server/services/auth.js`, and the
  admin pages sit behind `frontend/components/auth/SessionGate.jsx`.
- On 3001: `/api/feed`, `/api/status`, `/api/settings`, `/healthz`,
  `/media/headshot?id=`, `/media/teamLogo?id=`. Responses use a `{ data, error }` envelope.
  The Race control page's `/api/race-control/stream` is Server-Sent Events, admin only.
- Pages call the API on their own origin (`frontend/lib/api.js`). Whatever served the page
  passes `/api` through to 3001: Vite's `server.proxy` in development (target
  `VITE_SERVER_PORT`, default 3001) and `server/staticServer.js` when packaged (target
  `WS_PORT`). The API sends no CORS headers, so no other site's page can use it. Media
  (`serverOrigin()`) and the WebSocket go to 3001 directly.
