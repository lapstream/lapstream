# Program folds into Format: the plan

How to build [`../ideas/program-into-format.md`](../ideas/program-into-format.md), step by step.
That doc keeps the reasons for each decision and its terms (slot, race, typed-in race, counting
race, leftover, marker, run); this one says what each step changes, in which order, and how it is
checked. Once every step is built, the decisions move into `design/` and both docs go.

The steps are the ideas doc's "Suggested order". Each lands as the commits listed under it, and
each commit leaves the app working.

## Step 1: a slot's races, and typed-in results on races

Everything else stands on this. Nothing an event has recorded counts differently afterwards, as
every slot holds one race today; the migration test and the server tests carry the new rules.

### 1a. The tables (migration 79)

- **`slots` becomes `slot_races`**, one row per race in a slot: `heatId` (primary key, as a race
  is in one slot at most; cascades from `heats`), `eventId`, `slotKey`, `seq`, `filledAt`, and
  `countsByHand` (0 or 1, with a partial unique index on `(eventId, slotKey) WHERE countsByHand =
  1`, so a slot has one pick at most). Indexed on `(eventId, slotKey)`. The new name says what a
  row is, now that a slot has several.
- **`seq` orders only the fills that move the marker**, and is null for the rest (below, 1b). A
  moved race keeps its `seq`, so the marker follows it.
- **`result_versions` is keyed by `heatId` again**, as before migration 65: `eventId` and
  `slotKey` go, and `source` loses `'scrape'` (migration 74 left it only to avoid this rebuild).
  Saving a version bumps `heat_versions`, and `slot_versions` goes.
- **Views**, rebuilt so the counting rule is written once:
  - `v_results` and `v_laps`, what a race shows: its newest version's rows, else its own record.
    No longer built on slots.
  - `v_counting_races (eventId, slotKey, heatId)`: per slot, the race counted by hand, else the
    newest. Newest is by when the race arrived, which is its row's `id`: a feed race's row is made
    when the feed first sends it, a typed-in race's when it is saved.
  - `v_slot_results` and `v_slot_laps`: `v_results` and `v_laps` of each slot's counting race.
    Event figures keep reading these.
- **What the migration does with what is there.** Every slot holds at most one race today, so it
  counts as before.
  - Versions on a slot holding a race move onto that race: a typed-in race's (Program's Add race)
    makes it complete; a timed race's are its corrections.
  - Versions on a slot holding no race become a typed-in race: a `manual` row under the slot's
    session, with its round and race numbers, `finishedAt` its newest version's `savedAt`, put in
    the slot with a null `seq` (a typed-in result doesn't move the order today either).
  - A slot key whose group the event's current format no longer has: the race goes in no slot,
    and becomes a leftover. The migration reads the format's JSON for this; it can't evaluate it.
  - A `manual` race in no slot with no results is deleted, with every row naming it (as migration
    67 does); one with results stays, given a `finishedAt` if it has none, and becomes a leftover.
- **Checked against a copy of the real database** before it lands, reporting how many races each
  case touched; `server/tests/migrations.test.js` builds a version-78 database with each case.

### 1b. Several races to a slot

- **`fillSlot` adds a race to a slot** and leaves the others there; `fillRaceSlot` no longer
  treats a filled slot as a re-run taking over. The line-up is marked raced on the slot's first
  race, as today.
- **Count this**: `PUT /api/events/:eventId/format/slots/:slotKey/counting` `{ heatId }` sets the
  pick by hand, on any race, the newest included: it holds until another race is picked or that
  race leaves the slot, and nothing else clears it. Admin only, like the other slot routes.
- **The marker** (`formatEngine/schedule.js` reads `seq` as today). A fill gets a `seq` when it
  moves the marker: a timed race, unless it is the session's pinned slot, which is a detour; a
  typed-in race, when no slot after it in the running order holds a race. A pin is still spent
  when its slot fills.
- **`loadState`** scores each slot's counting race. Its cache key becomes slot, counting race and
  that race's `heat_versions`. The second query, for a typed-in result filling a slot alone, goes:
  that is a typed-in race now, so a slot holding any race counts as raced, and the format edits
  refused over a raced slot cover it without change.
- **Readers that assumed one race per slot**: `slotsByHeat`, `raceBeingFlown` and `raceOf` in
  `standings.js`, the `v_current_versions` join in `heats.js` (the race list's source), the
  deletes in `heats.js`, and `listUnslottedRaces`, which drops its clause about a race replaced
  by a re-run (that race is now in the slot). It keeps its session filter until step 4.

### 1c. Results typed in on races

- **The result routes move from slots to races**: `server/routes/slotResults.js` becomes
  `/api/heats/:id/result` (the copy, saving a version, back to the timing's record, not started,
  restore, history). `official.js` is keyed by race. Admin only, as now.
- **Enter results by hand**: `POST /api/events/:eventId/format/slots/:slotKey/races` with the
  results makes a typed-in race in that slot, under the slot's session with its round and race
  numbers, finished when saved. Refused for a slot whose pilots aren't known, as filling one is.
- **A late timing record joins, never overwrites.** The feed finds a race's row by session and
  numbers (`latestRun`, `heatByFeedStart` in `heats.js`); both skip typed-in races, so the
  timing's record gets its own row, and arriving straight after the typed-in race, joins its slot
  as a re-run (step 2; until then, today's rule does it within the session). Fitting never moves a
  typed-in race.
- **On a race our timing ran**, the race director's changes on the timeline stay as they are
  (`timing/raceChanges.js`), and a typed-in correction overrides them, as a typed-in result on its
  slot does today.
- **The two checks with Dismiss**, worked out after every change in `formatEngine/checks.js`,
  which `loadState` now gives each slot's races, not only its counting one:
  - "A newer race arrived for R1 H3. The race picked by hand still counts."
  - A slot holding a typed-in race and a timed race whose finishing orders differ.
- **Dismiss** is kept on the server in a table of its own, `(eventId, checkKey, slotState)`,
  where `slotState` is the slot's race ids and its counting race. The check shows unless a
  dismissal with the slot's current state exists, so it comes back when the slot changes.
  `POST /api/events/:eventId/format/checks/:key/dismiss`. The feed-gap warning's "Checked"
  becomes "Dismiss" (`format/FeedGap.jsx`).

### Step 1 on screen

Kept small, as step 4 moves it to Race control: Format's race panel (`format/RacePanel.jsx`) lists
the slot's races with Counts and Count this, and has Enter results by hand, which opens the results
editor from `HeatResultsPanel.jsx` on a new typed-in race. Program's results panel calls the race
routes. Program's Add race stays until step 5.

### Step 1 docs

`docs/design/results-on-slots.md` rewritten as the slot's races; `normalized-schema.md`'s
tables and views; `openapi.yaml`; the guide's pages on typing results in.

## Step 2: re-runs by slot, and the check on a final's re-runs

- **The re-run rule** replaces `isRerunOfSameRound` and the re-run branch of
  `slotForFinishedRace`, as the ideas doc's "Re-runs" has it: a finished feed race joins the slot
  of the race before it (the newest race in a slot, timed or typed in) when its pilots are that
  slot's line-up and either they aren't the running order's next slot's line-up, or they are and
  its round and race numbers are that race's. Anything else is fitted (`slotForRace`, step 3).
  Race control's races skip it, as race control starts a re-run on the same row.
- **"Numbered like R1 H3, which has run. Count it as a re-run of R1 H3?"**: a race in a slot whose
  round and race numbers match a race in another slot, both stored under the same session. Worked
  out from the slots and races like the other checks; its action puts the race in that slot
  (Move…'s route, step 4; until then the existing `PUT /api/events/:eventId/format/slots/:slotKey`).
- **The check on a final's re-runs**: a run of a final (a group whose line-up races more than once,
  in either running order) holding more than one timed race. A run re-flown on purpose needs no
  fix, so it has Dismiss, kept as in step 1.
- **Checked by** `npm --prefix server run replay:ingest` before and after, diffed, and server tests
  driving the adapter into a real `normalizedStore`: an attempt and its re-run in one session and
  across a session switch; a pilot moved into the heat before its re-run; a qualifying of one heat;
  a final's runs; the last qualifying heat and the first final with the same pilots; an A final
  with qualifying heat 1's pilots under a timing system numbering each session from 1; a re-run
  flown after other races (the check); and a timing record arriving straight after its race was
  typed in.

## Step 3: the fitting rule

- **`slotForRace` searches every session** for a slot still to run whose pilots are known (ready,
  or next) and whose line-up is the pilots who flew. Several: the round number picks where it tells
  them apart, else the first in the running order. None: the running order's next, with the
  pilots-differ check, as today. Today's first try, the running order's next when its pilots fit,
  goes.
- **Its checks are worked out from the slots and races** after every change, not stored at
  fitting, so each goes when its cause is fixed:
  - "R5 ran while Qualifying was active": the race's stored session isn't its slot's.
  - "R2 H1 ran when R1 H1 was due. Round 1 has no races, so the app may have started late": a round
    with no races before one that has raced.
- **Checked by** the replay diff, and server tests for a bracket race flown while qualifying was
  active, a late start, qualifying's repeated line-ups, and the A final whose provisional line-up
  equals heat 1's (never searched, as its pilots aren't known).

## Step 4: the slot's panel, on Race control

Waits on the two mock-ups still to try: editing a past race's results on Race control, and a
50-lap race. The server parts below don't, and can land first.

- **The strip**: the server publishes the running order for the whole event as the strip reads it,
  each slot with its state and its checks' marks, and **repeat items**, which `runningOrder` adds
  after a group that repeats until it is decided or stopped; Format's chips end with them too. "Now"
  is the race the race bar names. The page only renders it (`raceControl/`, a new `RaceStrip`).
- **The race under the strip**: the live race, a past race as recorded (today's `?heat=<id>`), or
  one still to run (its line-up, or what it waits on). Under a feed, the race's results table from
  `HeatResultsPanel.jsx`, corrected by typing.
- **The side panel holds the slot**: its races with Counts and Count this, Correct, Enter results
  by hand, Move…, Take out, Not a race, its checks with Dismiss, the counting race's short finishing
  order, and its changes. A final's panel lists every run in order with its winner and the other
  races in each slot.
- **Move…**: `GET /api/heats/:id/places` gives the slots that can take a race, each with its
  line-up and the pilots in common worked out on the server; `PUT /api/heats/:id/slot` `{ slotKey,
  bringAfter }` puts it there, and with `bringAfter`, each race after it the same number of places
  in the running order, each slot's races together. Replaces `PUT` and `DELETE
  /api/events/:eventId/format/slots/:slotKey`.
- **Take out**: `DELETE /api/heats/:id/slot`. The race becomes a leftover with its corrections.
- **Not a race**: a `heats.notARace` column (migration 80), `POST` and `DELETE
  /api/heats/:id/not-a-race`, refused for the race being flown. It takes the race out of its slot.
  Readers that list races skip it; checked when built: the race recap, Judging's lists, the
  lap-time prediction's lap 1 allowance.
- **Leftovers**: `listUnslottedRaces` drops its session filter and skips races marked Not a race.
  The panel lists them by time with each winner; a leftover's side panel shows its best guesses,
  their evidence from the server's matcher (including which times it took as the same, so the
  page applies no tolerance of its own), Match with Undo, Move… and Not a race. A folded "Not races"
  list under it, with Undo.
- **Marks on chips** on Format, from the same checks.
- **Race control shows in the nav under a feed** too, where it is hidden today.

## Step 5: sessions edited only on Format, then Program removed

Lands soon after step 4, so races aren't shown in two places for long.

- **Race type** moves to Format's session settings (`format/SessionSettings.jsx`, through
  `formatService.js`).
- **Moira 2025 and Abu Dhabi 2025** given formats or deleted, whichever is less work; they are in
  the maintainer's database, not the repo.
- **`session.programName` becomes `session.sessionName`**: its own rename commit, with no change
  in behaviour.
- **Program removed**, by the ideas doc's list "What removing Program touches": the page, its
  links, the routes only it calls (out of `access.js`, `logins.md` and `openapi.yaml` too), its
  helpers in `raceStore/heats.js`, and the docs. Removing the tests of the removed routes and
  Program's e2e test is a commit of its own listing each.

## Step 6: Format's views

Needs the strip from step 4.

- **Canvas first; Sessions renamed Preview**, `/format/sessions` to `/format/preview`, the guide
  and the tests with it. Preview only shows: sessions, rounds and chips in running order, a race's
  line-up, and the dry run.
- **Running controls go to Race control's side panel**: Run this next and Put it back in order on
  a race still to run; on a session opened from its name in the strip, Set active, Stop after this
  round, Stop now and Carry on. The routes are today's; only where they are called from moves.
- **A locked line-up whose arriving pilots changed** is settled on Race control (Use the new
  line-up, Keep this one, through today's routes); the canvas and Preview say "Changed since it was
  locked" as text, and Format's check links to Race control.
- **AGENTS.md's rule** on Format and Race control gets its "and runs it".

## Alongside: what a race is called

Its own change, at any point. The server publishes each race's and slot's name in a short and a
spoken form (feed label, else slot name, else start time; a label's "/" spoken as "of"), and every
reader in the ideas doc's list uses it instead of reading `heats.label`.

## Checks for every step

`npm run test:all` on scratch copies of the database and settings; `npm run test:e2e --` the specs
for the pages touched; `eslint .`, `knip` and `jscpd`; for steps 2 and 3, the ingest replay diff.
The tests that assert a replaced behaviour (one race per slot, typed-in results on slots,
`isRerunOfSameRound`) are rewritten to the new rule in the same commit, which lists them.
