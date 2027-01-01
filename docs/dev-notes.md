# Dev notes / gotchas

Non-obvious behaviour that would otherwise need re-diagnosing. Not a task list
([`TODO.md`](../TODO.md)), not setup ([`README.md`](README.md)), not the feed's contract
([`normalized-schema.md`](normalized-schema.md)).

## Working with the database and config

`data/` is **each machine's own, and not tracked**: the database and the images, recordings
and logs beside it hold real events and people. A fresh clone starts with an empty database,
made on the server's first start, and the Dashboard's "Try the demo" fills it from
`server/assets/`. To move a database to another machine (the event laptop), copy `data/`
across with the server stopped, after `npm run db:prep`. `server/config.json` is likewise
each machine's own settings; without it the server runs on the defaults.

- **Run the server tests against scratch copies**, from `server/`:
  `DB_PATH=<scratch>/db.sqlite SETTINGS_PATH=<scratch>/config.json node --test`, so they
  touch neither the database nor this machine's settings.
- **Checkpoint before copying the database**: `npm run db:prep` (checkpoints the WAL,
  switches to DELETE journal mode, runs a quick check; refuses while the DB is open). The
  server never closes the DB on exit, so recent writes can sit only in `db.sqlite-wal`, and
  a stale `-wal` beside a freshly copied `db.sqlite` reads as "database disk image is
  malformed".
- **Upgrading a database** (`server/db/upgrade.js`, `openOrStop.js`) is all or nothing: the
  migrations run as one transaction, so one that fails leaves the version before able to open it.
  The database and settings are first copied to `before-upgrade/<date and time>/` beside the
  database, development ones included, and copies are never deleted. A database from a newer
  version is refused, so switching to an older branch after a new migration needs the copy put
  back. A damaged one is refused too. The server prints why it stopped, which the launcher shows
  rather than starting it again.
  A migration covers the database only: race logs and the settings file are brought up to date as
  they are read (`raceLog.js`, `settings.js`). The one exception is the timing an old settings file
  holds, which moves to the active event at the server's start (`settingsBox.moveTimingToEvent`).
  Nor do exported saved formats go through migrations: one that changes the format graph's shape
  raises `FILE_VERSION` in `server/services/formatFile.js` and makes the same change there.
  Images aren't in the copy, so a migration that puts them somewhere else copies them and leaves the old files: migration
  109 did, from `track-layouts` and `saved-track-layouts` to `layout-images`.
- To drive admin UI that **writes**, run a second server on a scratch DB and a spare port
  (`DB_PATH=... SETTINGS_PATH=... WS_PORT=3011 node server/index.js`) rather than writing
  into the working database. Overlays read a WebSocket, so they also need a second Vite
  (`VITE_SERVER_PORT=3011 npx vite --port 3010 --strictPort`).
- **To check a page refactor**, drive the page with a Playwright script on that scratch
  server, from a fresh copy of one scratch DB each run, and record each step's API calls and
  page text. Run it twice before the change (to see the noise) and once after, and diff. A
  page that polls (Format reloads every 5 s while visible) needs `document.visibilityState`
  overridden to hidden so a reload can't land mid-step. Compare parallel GETs as a set, not
  in order, and mask the top bar's WS/Updates ages and any clock times.
- **An event with a format keeps state beside its races.** Deleting a heat deletes its slot,
  but line-up locks, a session's stop and its results' lock stay. So emptying British Championships 2026 for a
  replay leaves its line-ups locked as they raced and qualifying stopped after round 14, and
  the replayed races fill the same slots again. To start it truly fresh, delete its rows in
  `slot_races`, `lineup_locks`, `results_locks` and the sessions' `stopAfterRound` / `stopMode` too.
- No source starts on boot: `settingsAtStart()` turns `sourceEnabled` off, so a fresh server
  shows placeholder overlays until a source is started. The exception is the packaged app starting
  its server again after a crash (`APP_RESTARTED`); `npm run dev` never sets it.
- `server/nodemon.json` ignores `config.json`, otherwise every settings save restarted the
  server and (with the rule above) silently stopped the source. nodemon reads that file only
  when it starts, so restart `npm run dev` after editing it.

## Signing in

Everything but the overlays' reads needs a sign-in ([`design/logins.md`](design/logins.md)).

- **A database with no admin password asks for one.** The server prints
  `Admin set-up code: ABCD-EFGH` when it starts (the Electron launcher shows the same line),
  and the admin pages ask for it. A scratch copy of the database keeps the passwords
  it was copied with. Forgotten: `npm --prefix server run reset-admin` (`DB_PATH` picks the
  database) prints a new code, and is safe while the server runs.
- **An admin refused on another device** (`DEVICE_NOT_ALLOWED`): by default an admin can sign in only
  on the server's computer. Passwords, in the account menu there, allows other devices.
- **The level each route needs is the table in `server/routes/access.js`**; a route it
  doesn't list needs an admin. Opening a route to a lower level means a line there (and in
  the design doc's list). `http.auth.test.js` checks every line matches a real route.
- **Server tests are signed in as an admin**: `bootServer()` adds a bearer token to any
  request that brings no Authorization header or cookie of its own. `bootServer({ as:
  "judge" })` for another level, `{ as: null }` for nobody.
- **A script or curl needs a session too**: `POST /api/auth/sign-in` with `device: true`
  answers with a token to send as `Authorization: Bearer <token>`.
- **Cookies ignore the port** (RFC 6265, 8.5), so the session cookie the page gets through
  3000 also goes with its WebSocket and media requests to 3001.
- **A flag button without hardware**:
  `npm --prefix server run press -- 5695 --password <judge password>` signs in as a button on
  that channel (`--name`, `--server` too) and presses on each Enter, printing what the LED
  would show. A press needs a judged race running: the mock races the active session's running
  order, so give a test event a format (the "Qualifying into tiered finals" built-in), set `judging` on its
  qualifying group, make it active, and start the mock. Checked that way: logged,
  repeats, `NO_PILOT_ON_CHANNEL`, and `NO_RACE` 12 seconds after the checkered.

## Heat identity is round + heat number

Since migration 31 a heat is keyed by session + `roundNumber` + `heatInRound` + `runNumber`,
with a unique index. The live feed (`RoundOrderNumber` / `OrderNumber`), race control and a race
typed in all find heats by that key. Before it, matching on label text ("Heat 2/5" repeats
every round) let a live race take over heats created by hand at an event, and every
checkered flag left an empty duplicate.

- `heats.source` (`feed` / `manual`) stops the feed's one fallback (a race with no round or
  heat number, found by its label, else by its class when it was sent none) claiming a heat a
  person made. The feed never writes to a typed-in race, which is `manual`.
- When data "vanishes", look for background writers (live adapters, race control) and
  reproduce on a scratch DB before concluding it was operator error.

## The store merges — and what that hides

`normalizedStore.setState()` merges, so a key a producer never emits keeps its default
instead of failing. This has caused a whole bug class: callouts that never cleared, gaps
showing `-` forever, positions never appearing, data leaking between heats. Current-race
maps are replaced via `SNAPSHOT_PATHS`; see [`architecture.md`](architecture.md).

**Verify adapter changes through a real `normalizedStore`, not a recording stub** — a stub
cannot tell "never emitted" from "emitted as default". `runMockRace({ throughStore: true })`
in `server/tests/mockAdapter.test.js` does this.

Other techniques that found bugs reading the code did not:
- **Step ticks and print what changes.** Transitions are invisible in a snapshot; a sector
  band looked right in every frame while changing only at lap boundaries.
- **Diff a refactor against its predecessor on real fixtures**: `git show HEAD:path >
  tmp.js`, require both, compare `JSON.stringify` output. Freeze `Date.now` *before*
  requiring either, or every fixture differs by a few ms.

## raceStore methods must be exported from their module

`services/raceStore.js` builds the store by `Object.assign`-ing the return of each factory
listed in `raceStore/modules.js`. A function left out of that `return {...}` does not exist
on `raceStore`, with no error until something calls it (this silently broke the mock's
prior-heat seeding once). Test stubs hide it; `server/tests/raceStoreSurface.test.js` guards
the real surface. It builds the store from the same module list, so a new module needs
adding there only. It checks the mock's tests' stand-in store (`server/tests/mockRaceStore.js`)
method by method; extend its list of required methods when an adapter or route starts calling
something new.

## Scoring invariants

- **Best-N-consecutive refuses to span a missing lap.** Laps 6 and 8 are not consecutive if
  7 is voided or missing; summing them invents a window nobody flew, and it always wins.
  One implementation: `raceDeltas.bestConsecutive`.
- **Event benchmarks are the minimum of recorded and live**, never "standings if present,
  else this race". Standings only move when laps are written, so a fallback ignores the race
  in progress. Consequently "TO PB" can never be negative.
- **The purple "fastest of the event" tone keys off `derived.eventBest`**, never anything
  scoped to the race in progress. Sector splits follow the same rule: their `event-record`
  status is measured against `standings.bestSectors` plus the race.
- Gaps are shown as a magnitude with a leading `-`; `gap.ms` can briefly invert between
  boundaries and must never be branched on.

## No-sector feeds

An event runs sectors only if it sets out a sector timer at each intermediate, so both kinds of feed
turn up. On a no-sector feed, anything sector-only should render nothing, not an empty box
(`derived.sectorBoard.sectorCount` is 0). The one exception is the sector records card, a
graphic of its own: like the other stat cards it holds a faded placeholder until it has
records, so it can be placed in a scene before the first split. On a no-sector feed positions cannot appear until
a pilot completes a lap (`hasProgressByPilot` is `laps > 0 || hasSector`), so a heat opens
with `-` for most of lap 1. Correct, but looks like a fault.

Don't assume ~3 sectors: most events run 3-4, but one may run 9. The pilot grid's band and
the pace cards' strip give each sector its own time up to `SECTOR_PILL_LIMIT`
(`frontend/lib/overlayUtils.js`, 4: a fifth 14px pill reaches the six-pilot tile's lap
list); past it both show a chip per sector on its tone and the freshest split's time alone
(`sectorBoard.byPilot[].latestSectorIdx`). Check a sector UI change at 4 and 9.

## Two ways the data can stop, and only one is obvious

A dead WebSocket is easy to spot. The server staying connected while the **upstream feed**
has stopped is not: every overlay looks correct and is simply frozen. So "is this live?"
must key off the **age of the data** (`status.lastUpdateMs` → `status.ageMs` → `serverAge`
in `useRaceData`, which keeps counting between messages), never connection state. The
overlays' `OverlayLiveSignal` does this. A polled feed re-bases about once a second, so a healthy
feed oscillates by ~1s; thresholds under ~2s will flicker.

A page whose connection goes opens another by itself (`frontend/lib/feedLink.js`), keeping what it
last had on screen. With a cable pulled or the Wi-Fi out a WebSocket never closes, so the server
sends every connection `{ heartbeat: true }` each 5 seconds and a page gives up one silent for 15.
A heartbeat resets the link's age (`wsAge`), never the data's.

## NDJSON replay runs on a shifted clock

A capture holds absolute timestamps from the day it was recorded, but the server's `stale`
rule and the overlay marker curve measure against the server's clock now. Replayed
unshifted, every pilot ghosted grey and every marker parked just short of its next line.
Shifted per frame, each crossing keeps the delay it was recorded with, so the measured marker
trail comes out as it did on the day.
`raceFrameReplay` shifts every instant in a frame by `Date.now() - capturedAtMs`, recomputed
per frame: the race's start and each pilot's own (`shiftFrameClock` in `adapters/raceFrame.js`).
A frame field holding a new instant has to be added there, or it brings back the skew somewhere
narrower. Heats persisted from a replay therefore carry today's timestamps. A bare frame with no
logger record around it has no capture time and is not shifted.

Apart from the clock, a replay takes the live path: every race-frame source checks each frame
(`readRaceFrame`) and hands it to the ingest's `frame`. A line repeating the previous frame is an
unchanged poll, and a finish is recorded once per distinct checkered frame, before that frame is
processed. So a
replay that behaves is evidence the live feed will.

## Checking an ingest change by replaying captures

```
cd server
npm run replay:ingest -- record <dir>/before <capture.ndjson>...   # before the change
npm run replay:ingest -- record <dir>/after <capture.ndjson>...    # after it
npm run replay:ingest -- diff <dir>/before <dir>/after
npm run replay:ingest -- sources <dir>/after
```

- **`record`** runs each capture through the replay, file and URL sources, each into a fresh
  scratch database, with the real stores, and saves every broadcast and the rows ingest
  wrote. It is deterministic (a fake clock sits at each frame's capture time, and timers are
  stepped by hand), so two recordings of unchanged code are identical. Keep `<dir>` outside
  the repo; a recording runs to megabytes.
- **`diff`** lists every path that differs, with an example. A pure refactor should print
  IDENTICAL throughout; `--ignore=<regex>` masks paths changed on purpose (array indices
  fold to `[]`, as in `broadcast.msg.stats.leaderboard[].teamColor`).
- **`sources`** compares the replay with the URL path frame by frame. They take the same
  path, so it should report none differing.
- Captures are recorded race frames (NDJSON, as the replay source reads them), kept outside the
  repo; a recorded event's real races catch more than made-up ones, with their false starts,
  back-to-back finishes and recorded HTTP errors. The roster comes from the capture's
  callsigns, because ingest never invents pilots.
- The replay runs the race commentary as the server does, so a recording holds its lines
  (`commentary_lines`, and `derived.commentary` in each broadcast) and `diff` shows how a
  change altered them.

### Reading the commentary of a replay

```
npm run replay:ingest -- log <capture.ndjson>... > saturday.txt
```

`log` replays the captures one after another as one feed (the URL path), into one scratch
database, and prints the event's commentary log: capture time, the moment's kind, the line.
Unlike `record`, the heats share a database, so records, pace and standings carry from heat
to heat as they did on the day. A whole Dr Ox day takes about 15 seconds. Compare two runs
with `git diff --no-index`.

The bare "Replay" event (on `record` and `log`) gets a format drawn by hand from the captures:
one open group with a line-up for each run of frames racing one heat. A finished race in no
slot counts for nothing, so this is what lets each heat fill a slot at its checkered, as it did
at its event, and carry into the next. The time a slot was filled comes from SQLite's clock,
which the fake clock can't reach, so `diff` ignores it.

**`--db=<file>`** (on `record` and `log`) starts each run from a copy of an event's database
and replays into its active event instead of a bare "Replay" one. Without a format the log has
the race calls and results only; the boards, standings, next heat, brackets and run-downs need
the event's format. The captured heats must match that event's rounds (a heat is found by round
and heat number) and must not have run in it yet (see "An event with a format keeps state" above
for emptying one). The file and its `-wal` are copied, never opened, so the source is never
written to; copy with no server writing to it, or the copy can catch it mid-write.

```
npm run replay:ingest -- mock multigp > multigp.txt       # a built-in format, by its key
npm run replay:ingest -- mock --db=<file> > event.txt     # the active event of a copied database
```

`--heads-up=<laps>` (on `log`) scores the bare event's format on finishing order over that
many laps from a common start. Without it every race is scored as qualifying, timed from each pilot's own start, so the in-race calls never run: the Dr Ox
bracket captures (Sunday from 10:25) read as the 3-lap heads-up races they were with
`--heads-up=3`.

`--speech` (on `log` and `mock`) prints each line's spoken words instead, after what the speech
feed made of it (docs/design/speech-feed.md): `said +1.2s` (how long after it was written
the voice started it), `stale`, `superseded` or `cleared`, with a count of each at the top. The
feed runs on the replay's clock with estimated speaking times, as it would with a voice that
can't say "done": the way to tune what is said and dropped without listening.

`mock` races a whole event with the mock source, session by session, and prints its log: the
way to read the format's moments (standings, up next, run-downs, brackets) with no capture to
hand. A built-in format gets as many pilots ("Pilot 1"...) as its first draw seats. An
open-ended session stops after `--rounds=<n>` rounds (4 by default), as the operator would stop
it; then the next session is made active and the source started again. Races are 4 laps where
the format sets no distance. MultiGP takes about 40 seconds. The mock times its races as
timing systems do, qualifying from each pilot's own start and heads-up from the tone, and its
frames go through the same ingest as any race-frame source's.

Both commands wire the stores as the server does (`server/services/databaseState.js`, the
judging service, the commentary, the speech feed), so a source starting or the session changing
republishes the database's state as it would live.

Run them as above, never their inner `--log-one`, `--mock-one` or `--record-one`: those race
into the database `DB_PATH` names, and refuse to run without one, since the default is the
working `data/db.sqlite` (one run by hand once raced a mock event into it).

## Pit stops in the commentary: possible follow-ups

Not planned, and deliberately not in `TODO.md`: pit stops are rare, with only a handful of races
ever using them. Worth a look if an event with pit stops is coming up. The
rules as built are in [`design/race-commentary-log.md`](design/race-commentary-log.md), "The
moments".

- **The first stop of an event can be called off the pace** in a heads-up race, because nothing
  has yet said to expect one. The feed reports a stop well into its lap, so this can't be fully
  closed from the feed.
- **Off-pace calls when the feed catches up after a gap.** Replaying GOTF as heads-up races leaves
  two, at 12:04:13 and 13:26:33. No stop accounts for those laps; whether they were really slow
  hasn't been checked.
- **Passes, lead changes and big gaps caused by a stop** are still said, as they are true. How
  often they fire hasn't been measured.
- **The track map still greys a pilot in the pits**, by the same pace grade.

## Overlay CSS traps

- **An inline custom property beats a class rule on the same element.** Setting
  `--marker-color` inline meant `.track-bar__marker--stale` could never grey it. Pass the raw
  value as another property (`--pilot-color`) and derive the used one in the stylesheet.
- **`.overlay-widget * { font: inherit }`** has specificity (0,1,0) and ties with any
  single-class rule, silently flattening typography declared above it. It is now scoped to
  the timing tower; if a newly wrapped widget looks flat, look here first.
- Overlay bugs are geometric: a green build proves nothing. Measure computed styles and
  boxes in a browser.

## Things saved by name

Tracks, saved formats and saved looks are each a table any event can use, with names unique ignoring case. Saving
under a taken name, renaming and deleting are the same for all of them, in `raceStore/namedTable.js`. Another kind takes a
table, its routes and that. An event has a copy of a format or a look, and uses a track itself
([`design/track-page.md`](design/track-page.md), 18), so one that an event uses or has flown can't be deleted.

## Code the server and the pages share

`server/shared/` holds what both must work out the same way, such as the track's line
(`trackLine.mjs`) the ids of its timing points (`timingPoints.mjs`) and what the lights do
(`looks.mjs`). A page imports it as `@shared/…`.

- **It is an ES module that imports nothing,** as Vite serves it to the browser as it is. The server, which is
  CommonJS, loads it with `require()`; that needs Node 22.12 or later, and works only without a top-level
  `await`.
- **It is for showing an edit before it is saved,** like the line moving as a gate is dragged. Anything an
  overlay shows is still worked out by the server and sent.

## Admin pages: tokens and shared pieces

The admin is dark only, after the Race Format Editor mock-up. Overlays have their own skin
in `styles/overlays/` and none of this applies to them.

- **Colour comes from tokens, never from the Tailwind palette or hex.** The tokens are in
  `frontend/styles/tokens.css`, which `globals.css` maps into Tailwind: shadcn's set
  (`bg-card`, `text-muted-foreground`, `bg-primary`...) plus the race states (`ok`, `warn`,
  `live`, `done`, `provisional`, `fastest`), `selected` for what is open for editing (and first
  place), `silver` and `bronze` for second and third, and `faint-foreground` for the third text
  level. A colour a page needs that no token says is a
  new token, not a hex value in the page.
- **The Electron launcher shares the colours and fonts without Tailwind.** Its window
  (`electron/index.html`) has no build step, so it links `tokens.css` and the bundled fonts
  straight from `../frontend`, and its own CSS takes every colour from the tokens. The
  packaged app keeps those files at the same relative place (`electron/electron-builder.js`),
  and `npm run test:packaged` fails if one is missing. A new token reaches the launcher by
  itself; a new font weight needs a link there. It shows the network link as text, with no QR
  code: the admin has too much on it to use well on a phone, and pointing
  another laptop's camera at the screen is awkward.
- **No borders**: panels and controls are told apart by their fill, and there
  are no border colour tokens. An outline that has to show is a ring or a box-shadow, as the
  lap chips' best-window outline and a selected heat's edge are. The one border is on the
  format canvas's connection dots, where it replaces React Flow's own.
- **What can be clicked shows the pointer, without a class.** Tailwind 4 gives buttons the
  platform's arrow; `globals.css` sets the pointer on buttons, `role="button"`, `summary`,
  selects, checkboxes, radios and colour pickers (and a label holding a checkbox or radio),
  while enabled. Anything else clickable, a div or an SVG shape, takes `cursor-pointer`.
- **The overlays' stylesheet never loads on an admin page.** `src/OverlayRoutes.jsx` imports
  `styles/overlays.css`, and `App.jsx` loads that module lazily, so the overlays' element
  defaults (`styles/overlays/base.css`) cannot override the admin's Tailwind classes. They
  used to: its `* { border-width: 0 }` is why the admin draws no borders. Importing overlay CSS from an admin module would put it back in the main bundle.
- **Build from `frontend/components/ui/`:** `Button` (tones primary, plain, danger; sizes sm,
  md, lg, and icon for an icon alone), `buttonClass` for a link drawn as one, `Dialog`, `Eyebrow` for section labels, `Card`, and `inputClass` /
  `textareaClass` / `fileClass` for form controls. Primary marks the action that matters on
  a view, and the chosen one in a row of options; everything else is plain.
- **Every button has a coloured fill,** a dark shade of the primary's blue, or a dark red to
  remove something, and a fainter blue when it is off. A grey fill blends into the cards, and
  an outline round every button was tried and stood out too much. What shouldn't look like a
  button (a menu's row, a text link) isn't a `Button`. A bin, a pencil and a cross stand for
  Remove, Rename and Close in a list's rows and a panel's corner, each with a `title` and an
  `aria-label`. An action that appears once keeps its words.
- **`ExperimentalTag` marks a part still being built,** so a first-time user doesn't take its
  rough edges for the app being broken. It sits beside a title, not inside it, so the title
  keeps its own text. Today it marks judging (the Judging and Judge Panel pages, the Format
  page's Judging setting, the penalty list on Judging's setup, the Penalties overlay) and race
  recording (its card on Judging's setup). Take it off a part once it is ready to rely on at an event.
- **Call the server through `api` in `frontend/lib/api.js`** (`api.get(path)`, `post`,
  `put`, `patch`, `del`), never `fetch`. It answers with the response's `data` and throws
  the server's own message (with `code` and `status`) on a refusal, so a toast of
  `err.message` says why. `serverOrigin()` is only for media links (headshots, logos).
- **Panels sit on the page colour; inputs sit on panels.** An input's dark well
  (`bg-field`) all but disappears on the page background, so put a search box on a panel.
- **Text is 13px or larger** (`--text-xs`). Check a page with a quick script that lists
  computed font sizes under 13px rather than by eye.
- **The dark colour scheme is set on `AdminLayout`, not the page root**, so native tick
  boxes, drop-downs and scrollbars draw dark. Something portalled to `document.body` (the
  image cropper) is outside it and sets `[color-scheme:dark]` itself. It is not on the root
  because the overlays share `globals.css` and need a transparent page in OBS.

## Trying the Format page

Build a trial event on a scratch server (see "Working with the database and config") rather
than on British Championships 2026, which is fully raced and only shows finished states:
create an event, make it active, and build its format from the formats the page offers. With no
feed running, a race can still be made to happen: type its results in on its slot on Race control
(Enter results by hand, `POST /api/events/{eventId}/format/slots/{slotKey}/races`), and it counts in its
slot. Editing a counted result then shows a late change on any locked line-up downstream. To see later states without writing anything,
use the page's Dry run (`GET /api/events/{eventId}/format/dry-run`), which plays the format
forward with made-up results.

## The pilots' view is built twice

The website builds `frontend/viewer/`, which draws a shared track, with its own Astro build, from the release it is
pinned to. So nothing the viewer imports can need React, Tailwind's classes or a page's styles beyond
`styles/tokens.css`, and it can't call the server. A package it starts to import, or a folder outside `frontend/viewer`,
`frontend/components/track`, `frontend/lib` and `server/shared`, has to be added to the website too
(`scripts/guide.ts` there).

## Trying the lights without one

`server/tests/wledStandIn.js` answers as a WLED light does. This starts one and prints each message it is sent; type
the address it gives under "A light wasn't found?" on the Track page's Lights tab:

```sh
node -e 'require("./server/tests/wledStandIn").startWledStandIn({ name: "Gate 1" }).then((light) => { console.log(light.address); light.told.push = (said) => console.log(JSON.stringify(said)); })'
```

Give each a `mac` of its own to have more than one, as that is what tells lights apart. A search never finds one, as it asks
only port 80.

## Writing tests

How to meet the tests rules in `AGENTS.md` (21 to 25). The suite's own tests are the examples.

**What to test, and where**

- **A test earns its place** by guarding a behaviour a plausible change could break and no
  other test catches: not wiring, constants, or a library's own behaviour.
- **At the lowest level that can see it.** A calculation is a server unit test, since the
  server calculates; an API's contract and who may call it, an `http.*` test; how a graphic
  lays out, Playwright. A Playwright test that checks a number is in the wrong place.
- **Race edge cases** worth a thought for anything that ranks or counts: no pilots, one, a full
  grid; a tie; DNF, DNS and DQ; a lapped pilot; a missing video frequency; a result edited
  after it counted; a deleted heat; the timer dropping out mid-race.

**Writing one**

- **Name it as a sentence about behaviour**, so the failure reads as what broke: "a trailing
  pilot never shows a negative gap", not "gap test 2".
- **One behaviour, visibly**: set up, act once, check. Give `assert` a message where a bare
  diff wouldn't say what broke.
- **Check the setup before the act**, so the test can't pass on nothing:
  `raceStoreDeletes.test.js` asserts "the race has a version to lose" before deleting it.
- **Real collaborators; stubs only at the edge.** `scratchStore()` and `bootServer()`
  (`server/tests/testHarness.js`) run the real store and server on a scratch database. Stub
  only what the test machine lacks (the timer, the network, the clock): a stub hides what the
  real thing does ("The store merges", above).
- **Fixtures generated by the real code** (`buildFeedFrame`, `formatFixture.js`), not shapes
  typed out by hand, so they can't drift. Made-up names only.
- **Assert relations and outcomes**, not values we chose or how long something took. Exact
  pixels are the golden images' job alone.
- **Each test makes its own data** and leans on no earlier test in its file: run alone
  (`--test-name-pattern` for `node --test`, `-g` for Playwright), it still passes.
- **Nothing from the machine**: no tools on PATH, fixed ports, timezone or today's date. A
  test that needs hardware or a capture skips and says why (`{ skip: !CAPTURE }` in
  `raceFrameReplay.test.js`).

**Time**

- **Wait for a condition, not a duration.** A fixed pause is too long on a quiet machine and
  too short under load. In Playwright: `expect`, `expect.poll`, `settle()` for something
  moving, `page.clock` for the page's timers. On the server: `t.mock.timers` from `node:test`,
  or a service's own clock (`services/clock.js`). ESLint refuses `page.waitForTimeout` in
  `e2e/`.
- **"It doesn't happen" needs a barrier, not a pause**: do something after it that does have
  an effect, wait for that, and check nothing arrived before it. `raceBar.spec.js` sends a new
  sound after a repeated frame and checks it is the only one added; `formatCanvas.spec.js`
  follows a drop that should do nothing with one that joins.
- **Where the window is the measurement**, as when `raceControlSpeed.spec.js` counts long
  tasks, a real pause is right: disable the rule on that line and say why.
- **A mocked `Date` reaches only code that looks up `Date.now` when it runs.** `flagWindow.js`
  takes `now = Date.now` as a default, which keeps the real one; start the mock after such
  code has done its setup, as `http.judging.test.js` does, or hand it a clock.

**A bug fix**

- **Watch its test fail.** With the test written, stash the fix
  (`git stash push -- <source files>`), run the test, see it fail for the right reason, and
  restore. A test that passes without the fix guards nothing.
- **Put it with the behaviour it guards**, named for the behaviour, not the bug.

**Flaky, cut and missing tests**

- **A flaky test is a bug**, in the test or the code. Put it in `TODO.md` with its trace
  (`.playwright/`, cleared by the next run); never rerun it until it passes, or loosen it.
- **Repeat a Playwright change before committing it**:
  `npx playwright test e2e/<spec> --repeat-each=5`.
- **Removing or quarantining tests is a change of its own**, in its own commit, listing every
  test it removes and why.
- **Coverage is a map, not a target**: `node --test --experimental-test-coverage` in `server/`
  shows untested routes and branches. Read it for gaps, not for a number.

## Looking at an overlay: Playwright

```
npm run test:e2e        # writes PNGs to .screenshots/
npm run shot -- http://localhost:3000/overlay/solo/pace-spread .screenshots/x.png
```

Both need the app running; `test:e2e` starts one only if none is. A fresh clone needs
`npx playwright install chromium` once.

- **While working, run the area you touched against the dev server**:
  `npm run test:e2e -- e2e/trackBar.spec.js`, or `-g "<test name>"`. The dev build also
  reports React's development-only warnings, which fail a test.
- **Before a push, run everything against a fresh build**: `npm run test:e2e:full` (about
  6 minutes). Not before every commit: that cost more time than it caught, and the commits
  going out together are checked together. A change to something many pages share is the
  exception ([`AGENTS.md`](../AGENTS.md), "Checks"). `playwright.full.config.js` builds into
  `e2e-build/`, serves it on :3100, and reuses the API server on :3001 if one is up.
- Both run three tests at a time (`workers` in `playwright.config.js`), which is safe because
  each test has its own page and almost all feed it a fixture frame.
- **Wait for a graphic with `settle()`** (`e2e/fixtures/openOverlay.js`), not a fixed pause: it
  returns once the boxes stop moving, and gives up after the old pause on a graphic that never
  does (a race clock, the track markers).
- **Open a fixture-fed overlay with `openOnFrame()`**, which waits for the frame before the
  ready selector (`waitForFrame()`). A widget mounts on a placeholder that matches the same
  selectors (`.lineup-card`, `.pilot-tile__name-inner`), so waiting on a selector alone measures the
  placeholder whenever the frame lands late, which on the dev server under load it does.

- **The tests assert geometry, not pixels** — edges line up, rows are consecutive, nothing
  overflows the canvas — and write a PNG to look at.
- **Data comes from an intercepted WebSocket** (`page.routeWebSocket()`), built by
  `e2e/fixtures/buildFeedFrame.js` running real times through the championship format the
  server's tests build (`server/tests/formatFixture.js`) and `buildBoards`. Generated, not hand-written, so it cannot drift from what the
  server publishes, and fields like a 30-pilot grid are a parameter.
- **`reuseExistingServer` is load-bearing**: a second `npm run dev` doesn't fail quietly, it
  tears down the dev server someone is using.
- **Never spread `devices[...]` into a project** — a preset's viewport (1280x720) overrides
  the 1920x1080 canvas and the relative assertions still pass.
- **Measuring something that moves**: a CSS transition runs on real time, so a box measured
  mid-glide is in neither place. The bracket's follow view turns its glide off under
  `prefers-reduced-motion`; set that with `page.emulateMedia({ reducedMotion: "reduce" })`.
  `test.use({ reducedMotion })` was silently ignored here. Its timers (the opening shot's
  hold) run on `page.clock`: `install()` before opening, then `runFor()`.

## Code health: knip, ESLint, jscpd

```
npm install -g knip eslint jscpd   # once; deliberately global, not in package.json
knip                               # unused files, exports and dependencies; import cycles
eslint .                           # oversized/over-complex functions, unused variables
jscpd                              # copy-pasted and near-identical code
```

Run from the repo root; configs are `knip.jsonc`, `eslint.config.mjs` and `.jscpd.json`.

- **These find tidiness problems, not style.** No formatting rules; every ESLint rule is
  about function size, branching or dead code.
- **ESLint uses core rules only.** A global `eslint` cannot load plugins or the `globals`
  package from the repo's config, so there are no React rules and `no-undef` is off.
- **The size limits are prompts, not verdicts.** Complexity 15, 80 lines per function, 500
  per file. A `switch` over node types or a page component can legitimately go over; the
  question is whether it is doing one job. If it is, add it to the baseline
  (`eslint <file> --suppress-rule <rule>`) and leave the code alone. Squeezing statements
  onto one line, or splitting at an arbitrary point, to get under a limit makes it worse.
- **Existing problems are baselined; knip has none.** `eslint-suppressions.json` and
  `.jscpd-baseline.json` hold what was there when the tools arrived, so `eslint .` and
  `jscpd` fail on new problems only. knip has no baseline, so the repo is kept knip-clean.
- **Tighten a baseline after fixing; loosen it only for a reason you can state.**
  `eslint . --prune-suppressions` drops fixed problems from ESLint's. jscpd's keeps the
  fingerprints of removed clones until `jscpd --update-baseline` rewrites it from the current
  run; do that only on a run whose new clones you mean to accept, or it absorbs them. The exception: editing code that is already duplicated
  gives its clones new fingerprints, so they report as new. If every "new" clone is between
  files that already shared one, update. Never use `--suppress-all` to silence a new problem.
- **The ESLint baseline is a count per rule per file**, not a list of functions. A file
  that goes one over reports every problem it has for that rule; only one of them is new.
- **Claude Code runs the tools as hooks** (`.claude/settings.json`, scripts in
  `.claude/hooks/`): ESLint on each file it edits, and knip plus jscpd when it finishes a
  turn in which code changed. Both hand new problems back to fix. The ESLint hook ignores
  warnings; the only one is an unused `eslint-disable` comment, which a baseline cannot hold.
- **A race-store module is one big function by construction** (`module.exports = (ctx) =>
  {...}`), so its "function too long" warning is really the file's size. The functions
  inside it are measured separately.
- **knip flags exports only used in their own file.** Those are unnecessary `export`s, not
  dead code; drop the `export`, keep the function.
- **knip cannot see raceStore methods.** Each module's functions are merged onto one store
  object, so a store method nothing calls is invisible to it; search for the name instead.
