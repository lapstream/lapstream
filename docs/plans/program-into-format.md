# Program folds into Format: the plan

How to build [`../ideas/program-into-format.md`](../ideas/program-into-format.md), step by step.
That doc keeps the reasons for each decision and its terms (slot, race, typed-in race, counting
race, leftover, marker, run); this one says what each step changes, in which order, and how it is
checked. Once every step is built, the decisions move into `design/` and both docs go.

The steps are the ideas doc's "Suggested order". Each lands as the commits listed under it, and
each commit leaves the app working.

## Step 1: a slot's races, and typed-in results on races

Everything else stands on this. Three commits, each leaving the app working. After 1a nothing
counts differently, as every slot still holds one race; 1b lets a slot hold more, and 1c adds
typing a race in.

### 1a. Results on races (migration 79)

**The tables.**

- **`slots` becomes `slot_races`**, one row per race in a slot, its rows copied across:

  | Column | |
  |---|---|
  | `heatId` | Primary key, cascading from `heats`: a race is in one slot at most |
  | `eventId`, `slotKey` | The slot, indexed together |
  | `seq` | Set when this fill moved the marker (1b), else null |
  | `countsByHand` | 1 on the race picked by hand; a partial unique index on `(eventId, slotKey) WHERE countsByHand = 1` allows one per slot |
  | `filledAt` | When it went in |

- **`result_versions` is rebuilt keyed by `heatId`**, cascading from `heats`. `eventId` and
  `slotKey` go, and `source` loses `'scrape'` (migration 74 left it only to avoid this rebuild).
  Ids are kept, so `official_results.versionId` still points right. Its triggers bump
  `heat_versions`, as before migration 65; `slot_versions` and its triggers go.
- **The views**, so the counting rule is written once:
  - `v_current_versions`: each race's newest version. `v_official_results`: their rows, with
    the `heatId`.
  - `v_results`, `v_laps`, what a race shows: its current version's rows unless that version is
    `feed`, else its own record. No slot is involved.
  - `v_counting_races (eventId, slotKey, heatId)`: each slot's race picked by hand, else its
    newest, the highest `heatId` (a feed race's row is made when the feed first sends it, a
    typed-in race's when it is saved).
  - `v_slot_results`, `v_slot_laps`: `v_results` and `v_laps` of each counting race, with
    `eventId` and `slotKey`. Their columns don't change, so event figures read them as before.

**Moving what is there.** A JS migration, as it reads each event's current format to find a
slot's session. Every slot holds at most one race today.

- A version on a slot holding a race moves onto that race. For a typed-in race (Program's Add
  race), that makes it complete; for a timed race, the versions are its corrections.
- A slot with versions and no race gets a typed-in race: `source = 'manual'`, the session of the
  frame holding the slot's group, the session's next `heatNumber`, `finishedAt` its newest
  version's `savedAt`, and no round or race number. Working out a race's number in its round
  needs the format evaluated, and no timing record will now arrive to match it. It goes in the
  slot with a null `seq`, as a typed-in result doesn't move the order today.
- A slot key whose group the current format no longer has: its versions still move onto a race,
  made as above when there is none (with no session), and that race goes in no slot, a
  leftover.
- A `manual` race in no slot with neither results nor versions is deleted, every table naming it
  cleared by hand as migration 67 does (foreign keys are off while migrations run). One with
  results stays, given a `finishedAt` if it has none.

The British Championships fixture (`server/tests/fixtures/british-championships-2026.sqlite`, at
migration 73) covers the two main cases: 18 slots filled by a typed-in result alone become
typed-in races, and 45 versions move onto the races filling their slots. Its standings in
`formatEngineBritishChampionships.test.js` must not change. `migrations.test.js` builds a
version-78 database with every case above. Before it lands, the migration is run on a copy of the
maintainer's database, and the number of races in each case reported.

**Typed-in races weren't flown at a time we know.** Readers asking what flew last skip them
(`source = 'manual'`), each with a test. This lands in 1a, as the migration makes typed-in races
with the highest ids:

- `raceBeingFlown` (`standings.js`): otherwise a typed-in race saved during a live race is the
  newest row, finished, and the live race stops counting in the standings until it ends.
- `getLastFinishedHeatId` (`history.js`): the race recap and the boards' movement.
- `laterRaceStarted` (`history.js`): otherwise saving one makes every earlier race's result final.
- A pilot's last lap in the standings, picked by the highest race id (`standings.js`).

**The feed never writes to a typed-in race.** `resolveHeatForLive` finds a race's row by its start
time, then by session and numbers (`latestRun`). When that finds a typed-in race, it makes the
next run instead, as `startHeatRun` already does for a finished one; skipping typed-in races
instead would break the unique index on session, numbers and run. Today a feed race first seen
already finished could have its laps written onto a race made by Add race.

**The store and routes, keyed by race.**

- `official.js`: every function takes a race id in place of a slot, and `slotRef` and `raceOf` go.
  `getFeedHistory` folds into `getResultHistory`, as a race's history is its versions then its
  timing record; a typed-in race has no timing entry. `useTimingFeed` is refused for a typed-in
  race. `relinkOfficialResults` finds an event's versions through `heats`.
- `routes/slotResults.js` becomes `routes/raceResults.js`: `GET /api/heats/:id/result/copy`,
  `PUT /api/heats/:id/result`, and `POST` `.../use-feed`, `.../dns` and `.../restore`. Admin only,
  as now.
- `history.js`: `rankedResults` reads the race's own current version for its provenance.
  `getSlotResults` goes, with `loadState`'s second query (a result filling a slot alone), as every
  filled slot now has a race.
- `formats.js`: every `slots` query reads `slot_races`. `orderMark` drops its `slot_versions`
  term, as a saved result no longer fills a slot alone. `getBoardInputs` finds the movement race's
  slot through `slot_races`, not the slot's counting race, so a race in a slot that doesn't
  count is still known as slotted (`liveRaceSlotted`) and isn't added to the boards a second time.
- `standings.js`: a counted row's session is its slot's (`slotSessions`) for every row, not only
  a slot with no race, as the ideas doc's "A race's session" has it; step 3 fits races across
  sessions.
- `heats.js`: the race list's version join and the deletes go by race.
- `raceDeltas.js`: `historyByPilot` drops its fallback to the slot key for a slot with no race.
- `server/bin/replayIngest.js` records `slot_races` in place of `slots`.
- `HeatResultsPanel.jsx`: `resultPath` is the race's.

### 1b. A slot keeps every race

- **`fillSlot`** adds a race to a slot and leaves the others there. A race already in another
  slot leaves it, with its pick. `fillRaceSlot` drops its branch for a slot already filled: the
  line-up is marked raced when the slot gets its first race, as now.
- **Count this**: `PUT /api/events/:eventId/format/slots/:slotKey/counting` `{ heatId }`, refused
  for a race not in that slot. It sets `countsByHand` on that race and clears it on the slot's
  others. On any race, the newest included, it holds until another race is picked or that race
  leaves the slot, and nothing else clears it.
- **The marker.** `runningOrder` already goes on from the highest `seq`; what changes is which
  fills get one, decided in `fillRaceSlot`:
  - a timed race gets the next `seq`, unless its slot is the session's pinned slot, a detour;
  - a typed-in race (1c) gets the next `seq` when no slot after it in the running order holds a
    race.

  A pin is spent when its slot fills, as now. `raceAfter`'s pretend fill follows the same rule,
  so for a pinned race, race control's "race after" is the race after the marker.
- **The rest read it unchanged**: `liveSlotOf` follows `seq`; the format edits refused over a
  raced slot read the slots with races, which now include typed-in ones.
- **`listUnslottedRaces`** drops its clause for a race that a re-run replaced, as that race is now
  in the slot. It keeps its session filter until step 4.
- **Tests**: a re-run (today's rule, within its round) leaves both races in the slot, the newer
  counting; Count this holds against a newer race, and on the newest; a pinned race leaves the
  marker where it was. `raceControlSource.test.js`'s tests of Run this next change with it,
  listed in the commit.

### 1c. Typing a race in, and the checks with Dismiss

- **Enter results by hand**: `POST /api/events/:eventId/format/slots/:slotKey/races` with the body
  `PUT .../result` takes. In one transaction: a `manual` row in the slot's session with the round
  and race numbers race control would give that slot (as `nextInSession` works them out), the
  next free run number for them, and `finishedAt` now; its first version; and the fill, by 1b's
  marker rule. Refused for a slot whose pilots aren't known, or that won't run.
- **Program's Add race goes here**, not in step 5, as Enter results by hand replaces it (AGENTS.md
  rule 12): `POST /api/heats` and the add mode of `program/HeatForm.jsx`. The race form's edit,
  `PUT /api/heats/:id`, stays until step 5.
- **The two checks**, in `formatEngine/checks.js`, from each slot's races, which `loadState` now
  passes as `slotRaces` (per slot: each race's id, whether typed in, arrival order and finishing
  order, and the pick):
  - `newer-race`: a slot with a pick by hand and a race newer than it. "A newer race arrived for
    R1 H3. The race picked by hand still counts."
  - `typed-and-timed-differ`: a slot holding a typed-in race and a timed race whose finishing
    orders differ.
- **Dismiss**, on every check whose cause can rightly stand; a check with a fix has none. These two,
  and steps 2 and 3's `rerun`, `numbered-like`, `other-session` and `races-skipped`; not
  `different-pilots` (corrected in the line-up) or `unassigned` (placed, or Not a race).
  - A table `check_dismissals (eventId, code, subject, state, dismissedAt)`, keyed by the first
    three. `subject` is the slot the check is about. `state` is what the check depends on: for most,
    the slot's races in order and the counting one (`"412,415>415"`).
  - `computeChecks` leaves out a check whose dismissal's `state` is its subject's now, so a change
    brings it back.
  - `POST /api/events/:eventId/format/checks/dismiss` `{ code, subject }`. A check that can be
    dismissed carries its `subject`, and `ChecksPanel.jsx` shows the button.
  - The feed-gap warning's "Checked" becomes "Dismiss" (`FeedGap.jsx`).
- **The format view carries each slot's races** for the race panel: id, typed in or timed, name,
  winner, whether it counts, and whether by hand.

### Step 1 on screen

Kept small, as step 4 moves it to Race control. Format's race panel (`format/RacePanel.jsx`, where
`SlotRace` is) lists the slot's races, the counting one first and the rest newest first, each with
Counts or Count this, and "Picked by hand" on a pick. Enter results by hand opens
`HeatResultsPanel.jsx`'s `ResultsEditor` on a blank sheet with the line-up. The picker for counting
a different race, and Take it out, stay until Move… and Take out replace them in step 4. A new e2e
spec covers Count this and Enter results by hand.

### Step 1 docs

`docs/design/results-on-slots.md` rewritten as a slot's races; `normalized-schema.md`'s tables
and views; `openapi.yaml`; the guide's pages on typing results in.

### What could still surprise us in step 1

- **The speed of the slot views.** Event figures read `v_slot_results` on every feed tick, and
  `v_counting_races` adds a subquery per slot. Timed on the British Championships fixture before
  and after; if it is slower, the counting race becomes a column on `slot_races` written on every
  change, read by a plain join.
- **The maintainer's database** may hold a case the fixture doesn't, which the run on its copy
  shows before the migration lands.

## Step 2: re-runs

One commit. A feed race's slot is decided by one function, live and at the finish, so the two
agree. Today a re-run of R1 H3 flown in qualifying shows live as R2 H3, the next round's slot with
the same pilots (`matchedLiveSlot`), and joins R1 H3 only at the finish.

- **`slotForFeedRace(race, pilotIds)`** in `formats.js` replaces `slotForFinishedRace`'s branches
  and `matchedLiveSlot`'s call to `slotForRace`. `race` is a race row, or the race being flown
  with its numbers from the frame. In order:
  1. A race already in a slot keeps it, as the checkered comes again whenever the source amends a
     race.
  2. **The re-run rule**, as the ideas doc's "Re-runs" has it. The race before is the race in a
     slot with the highest id, not this one. When the pilots who flew are its slot's line-up, and
     either the running order's next slot (`order.next`, a pin included) has another line-up, or
     the timing system shows this race as the race before (the same label and the same round and
     race numbers, each compared where both have one, and at least one compared), the race joins
     that slot.
  3. Otherwise fitting, `slotForRace` (step 3; until then today's rule, in the session's frame).
- **`isRerunOfSameRound`** goes (`heats.js`; `slotForFinishedRace` is its only reader).
- **`heats.label` is the label as the timing system sent it**, null when it sent none, so two can be
  compared: the " (run N)" that `createFeedRun` adds to a re-run's label, and the class name or
  "Heat N" that `baseLabelFromRace` stands in with, go. Names shown for a race come from what a race
  is called (below), which therefore lands before this step.
- **Race control names its own slot**, live and at the finish: `getBoardInputs` and `liveScoring`
  take the resolved race's `slotKey` when there is one, in place of matching its pilots, so none of
  this applies to race control's races.
- **The `numbered-like` check**, with Dismiss, as the timing system may number races differently
  from the format: a race in a slot whose stored session, round and race numbers equal those of a
  race in another slot. "Heat 3/6 is numbered like R1 H3, which has run. Count it as a re-run of
  R1 H3?", with an action putting it in that slot (today's `PUT
  /api/events/:eventId/format/slots/:slotKey` until Move…, step 4).
- **The `rerun` check**, with Dismiss, on every re-run: a slot holding more than one timed race.
  Re-runs are one or two races in a hundred, so it costs a click or two an event, and it needs no
  idea of a final, which is only a label in the graph. It catches the next run taken as a re-run,
  which the timing system can make look exactly like one.
- **Tests**, driving the adapter into a real `normalizedStore`: an attempt and its re-run in one
  session, and across a session switch; a pilot moved into the heat before its re-run; a
  qualifying of one heat; a final's runs, numbered as a new race and as the same race; the last
  qualifying heat and the first final with the same pilots; an A final with qualifying heat 1's
  pilots under a timing system numbering each session from 1; a re-run flown after other races
  (the check); a timing record arriving straight after its race was typed in; and each of these
  showing in the same slot live as at the finish.
- **The replay**: `npm --prefix server run replay:ingest` before and after, diffed. A capture
  with no re-run should be IDENTICAL; each difference is explained in the commit.

## Step 3: the fitting rule

One commit, in `formatEngine/schedule.js` and the function above.

- **`slotForRace(order, ev, pilotIds, { roundNumber, frameId })`** searches the whole event:
  1. The slots still to run whose pilots are known (`ready`, or `next`) and whose line-up is the
     pilots who flew. Provisional line-ups are `wait`, so never searched.
  2. Several: those in the race's round, when that leaves any; then the first in the running
     order.
  3. None: the running order's next, when it is in the race's session (`frameId`), with the
     `different-pilots` check, as today; otherwise no slot, and the race is a leftover. A race
     whose pilots fit nothing doesn't go to another session's slot on no evidence.

  Today's first try, the next slot when its pilots fit, goes: it is the case where the next slot
  is the only candidate, or the first of several in the running order.
- **Live as at the finish**: `matchedLiveSlot`, `liveScoring` and `getBoardInputs` call it through
  `slotForFeedRace`, so a bracket race flown while qualifying is active is scored live by the
  bracket's rules, not qualifying's.
- **Its checks**, worked out from the slots and races after every change:
  - `other-session`, with Dismiss, as the session a race was stored under can't be changed: a
    timed race in a slot of a session other than the one it was stored under. "R5 ran while
    Qualifying was active."
  - `races-skipped`, with Dismiss, as a skip can be deliberate: slots the order moved past, after
    the race that moved the marker beyond them. "R2 H1 ran when R1 H1 was due: 6 races are now
    skipped." Its subject is that race's slot, and its state the skipped slots, so skipping more
    brings it back. It catches a late start, and a race whose pilots happen to fit a slot far
    ahead, which would otherwise leave the race really due unable to find its own slot.
- **Tests**: a bracket race flown while qualifying is active; a late start (R2 H1 first, with the
  check); a race fitting a slot far ahead, with the check, then moved back, restoring the marker;
  qualifying's repeated line-ups picked by round number; the A final's provisional line-up equal
  to heat 1's, never searched; a race with no line-up match outside the active session's frame,
  left a leftover; live and finish agreeing for each. The replay diff, as in step 2.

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

Its own change, before step 2, which needs `heats.label` to hold only the timing system's label.
The server publishes each race's and slot's name in a short and a
spoken form (feed label, else slot name, else start time; a label's "/" spoken as "of"), and every
reader in the ideas doc's list uses it instead of reading `heats.label`.

## Checks for every step

`npm run test:all` on scratch copies of the database and settings; `npm run test:e2e --` the specs
for the pages touched; `eslint .`, `knip` and `jscpd`; for steps 2 and 3, the ingest replay diff.
The tests that assert a replaced behaviour (one race per slot, typed-in results on slots,
`isRerunOfSameRound`) are rewritten to the new rule in the same commit, which lists them.
