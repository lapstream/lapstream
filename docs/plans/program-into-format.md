# Program folds into Format: the plan

How to build [`../ideas/program-into-format.md`](../ideas/program-into-format.md), step by step.
That doc keeps the reasons for each decision and its terms (slot, race, typed-in race, counting
race, leftover, marker, run); this one says what each step changes, in which order, and how it is
checked. Once every step is built, the decisions move into `design/` and both docs go.

The steps are the ideas doc's "Suggested order", with what a race is called moved in before step 2.
Each lands as the commits listed under it, and each commit leaves the app working.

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
already finished could have its laps written onto a race made by Add race. A race set up by hand
with no result yet is still landed on, as before, and becomes a timed race (`source = 'feed'`), or
the readers above would pass over a race that flew.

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
  `PUT /api/heats/:id`, stays until step 5. Three test files make their races with `POST
  /api/heats` and switch to the store's own functions first (step 5 lists them); the tests of the
  route itself, in `http.sessionsHeats.test.js`, go in a commit of their own listing each.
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
  - A table `check_dismissals (eventId, code, subject, state, dismissedAt)` (migration 80), keyed
    by the first three. `subject` is the slot the check is about. `state` is what the check depends on: for most,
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
  and after migration 79: no slower (about 1.5 ms for `v_slot_results`, 17 ms for the event's
  standings), so the counting race needs no column of its own.
- **The maintainer's database** holds no case the fixture lacks, as the fixture is one of its
  events. The others add 42 races in slots with no versions, copied across as they are, and no
  typed-in races. The migration itself still runs on a copy before it lands.

## Before step 2: what a race is called

Its own commit, as the ideas doc's "What a race is called" has it, landing before step 2, which
needs `heats.label` to hold only the timing system's label.

- **The server names every race** (`raceNames.js`), in three forms: `name` on its own, for
  pages; `fullName`, for commentary; and `nameInRound`, beside the round on a graphic:
  - a feed race with a label: the label; the voice says "/" as "of" ("Heat 3 of 6");
  - a race control race, a typed-in race, or a feed race whose label hasn't come yet: its slot's
    names, "R1 H3", "Round 1, Heat 3 of 6" and "Heat 3". Decided while building it: a group run
    more than once is named in full with its race ("A Final, race 2"), a bracket race with its
    stage after its title ("Race 5, winners round 2"), and graphics keep the line-up's own name
    beside the round ("Round 2 · A Final");
  - a leftover with no label: its start time, "the 15:42 race"; with none, "Race" and its id.

  Each slot in the running order carries its full name and its name in its round beside
  `name`.
- **`heats.label` holds only the label the timing system sent**, null when it sent none:
  `createFeedRun`'s " (run N)" and `baseLabelFromRace`'s stand-ins (the class name, "Heat N") go,
  and race control writes none, as its race is named by its slot. Migration 81 strips " (run N)"
  from the labels already stored and clears race control's; an older stand-in can't be told from
  a real label and stays.
- **Every reader uses the name sent**, pages the short form and commentary the full one:
  commentary's result, up-next and correction lines (`moments.js`, `corrections.js` through
  `heatOrders`); the race recap (`getLastRaceRecap`); the race bar (`RaceBar.jsx`); Judging's
  decision panel; Race control's side panel and its link to the race before (`race-control.jsx`);
  Format's race panel; the unassigned check; and the race recap, leaderboard, team standings
  and next heat overlays, through `nameInRound`. None reads `heats.label` itself.
- **Tests**: the commentary tests that assert a race's name, `e2e/heatNaming.spec.js`, and the
  golden images of the overlays that show one, looked at rather than updated blindly.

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
- **Labels are compared as `heats.label` holds them**, the timing system's own since what a race
  is called (above), with no " (run N)" or stand-in of ours to spoil the comparison.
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
- **Live as at the finish**: `liveRaceSlot`, which `liveScoring` and `getBoardInputs` use, calls
  it through `slotForFeedRace`, so a bracket race flown while qualifying is active is scored live by the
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

Built ([`../design/race-control.md`](../design/race-control.md), "The strip of races"). The
server parts land first, each its own commit with its tests; the page then builds on them. One
departure in 4b from the ideas doc's mock-up: Move…'s list has the server's ranking only, without
a second order by running order.

### 4a. The server

- **A race is fitted once, at its first finish.** Today `crossReference.js` works out the slot at
  every finish the feed sends, so a race taken out by hand, or marked Not a race, would be fitted
  again when the feed amends it. Fitting is skipped for a race that had finished before.
- **Take out**: `DELETE /api/heats/:id/slot`. The race becomes a leftover with its corrections.
- **Move…**: `GET /api/heats/:id/places` gives the slots that can take a race, ranked (below), each
  with its line-up and its evidence. For an open session that isn't stopped, they include the round
  after the last one listed, and the race's own round when that is further, from the order reaching
  it (`orderReaching`, step 3), so a race can go to a round not listed yet; once it is there, that
  round is listed and the next move can reach the round after. `PUT /api/heats/:id/slot` `{ slotKey, bringAfter, preview }`
  puts it there. With `bringAfter`, the timed races in the slots after it in its session move the
  same number of places in the running order, each slot's races together; typed-in races stay. A
  moved race joins whatever its slot holds, keeping its pick unless the slot has its own. With
  `preview`, nothing changes and the answer lists what would: the races moving, each slot whose
  counting race changes or doesn't, the next race before and after, and the picks dropped. Refused,
  with the reason, when a race would move past the end of a session of fixed rounds. Undo: the
  answer carries the placements before, and `PUT /api/events/:eventId/format/placements` puts them
  back, picks and marker with them (a race's `seq` moves with it). Replaces `PUT` and `DELETE
  /api/events/:eventId/format/slots/:slotKey`.
- **One ranking for Move…'s list and the best guesses** (its first three), in `formats.js`, as the
  ideas doc's "The mock-up" has it: pilots in common, exact first; what the slot holds; a typed-in
  race in it that agrees (the same finishing order, laps, and each pilot's time within 0.1 s);
  nearness in the running order. Each slot's evidence is worked out on the server, including which
  times it took as the same, so the page applies no tolerance of its own.
- **Not a race**: a `heats.notARace` column (migration 82), and `POST` and `DELETE
  /api/heats/:id/not-a-race`, refused for the race being flown. It takes the race out of its slot.
  Readers that score races or learn from them read the slot views, which it has left, so they need
  nothing. Readers that list races from `heats` skip it: `getLastFinishedHeatId` and
  `laterRaceStarted` (`history.js`), by the same test that skips typed-in races there (step 1a), a
  flown race being one neither typed in nor marked Not a race, written once; `listUnslottedRaces`;
  and Judging's queue, for flags raised on it.
- **Leftovers**: `listUnslottedRaces` drops its session filter. The format view lists them, each
  with its time and winner.
- **Repeat items**: `runningOrder` returns them in a list of their own, `repeats`, each with the
  slot it follows and what repeats (a final run until someone has won twice, or an open session),
  so nothing that walks the slots changes. One goes when its group is decided or its session
  stopped.
- **Marks**: each slot in the format view carries the codes of the checks about it, for chips and
  the strip.

### 4b. The page

- **The page works under any timing source.** Today it needs race control running:
  `useRaceControl.js` opens race control's stream, and reads a past race from its race log. A new
  shell holds the strip, the race under it, and the side panel. The race is one of three views:
  - a race our timing ran, live or past: today's timeline and table (`Race` in
    `race-control.jsx`);
  - any other race, a feed's or a typed-in one: the results table and editor from
    `HeatResultsPanel.jsx`, read from `/api/heats/:id/results`; the live race under a feed from the
    overlays' WebSocket (`useRaceData`), as the race bar reads it;
  - a slot still to run: its line-up, or what it waits on.
- **The strip** (`raceControl/RaceStrip.jsx`) reads the running order from the format view
  (`useFormatView`), which carries each slot's state and reloads while the page is open: grouped
  by session, a mark at each round, one item per slot, repeat items, the current session's name
  pinned at the left, Jump to now, and Previous, Next and the arrow keys. "Now" is the race the
  race bar names. Format's chips end with the repeat items too.
- **The side panel holds the slot**: its races with Counts and Count this, Correct, Enter results
  by hand, Move…, Take out, Not a race, its checks with Dismiss, the counting race's short
  finishing order, and its changes. For a line-up that races more than once, every run of it in
  order with its winner and the other races in each slot.
- **Leftovers** have a panel in the side column while there are any. A leftover's side panel shows
  its best guesses with their evidence, Match with Undo, Move… and Not a race; a folded "Not races"
  list under it, with Undo.
- **Move…** opens over the page: the ranked slots, a search by race or pilot, each slot's line-up
  with the pilots in common picked out, "Bring the races after it too", the preview of what the
  move changes, and Put here.
- **Race control shows in the nav under a feed** too: `HeaderBar.jsx` hides it for a feed source
  today.
- **e2e**: the strip and side panel under race control and under a feed (`npm run test:e2e`), Move…
  with its preview and Undo, and a leftover matched; the race control specs run unchanged.

## Step 5: sessions edited only on Format, then Program removed

Built, but for Moira 2025 and Abu Dhabi 2025, which are the maintainer's to do (TODO.md).
Departures from the list below:

- **Program's row warnings became checks.** "Check laps" and "N penalties to enter" had no other
  place at a glance, and the ideas doc has them become marks on the chips, which this plan left
  out. They are two checks on the race's slot, `check-laps` and `penalties-to-enter`
  ([`../design/slot-races.md`](../design/slot-races.md), "Checks on a slot's races"), which the
  chip's mark, the slot panel and Format's checks show.
- **`http.sessionsHeats.test.js` stays.** Most of its tests guard ingest and scoring, using the
  routes only to set up; those switched to the store, and only the tests of the routes went.
- **`PenaltyChecklist.jsx` stays.** Its job is not in the side panel: it lists a race's penalties
  under the race's results, which Race control shows for a race that ran.
- **`GET /api/heats/:id` and `GET /api/sessions/:id` went too**, read by nothing once Program had
  gone. `createHeat` stays, as the tests and fixtures make their races with it.
- **The trial** found three things, fixed before Program went: the slot panel said race control's
  race joins its slot as it finishes, where it joins once finalised; it offered Enter results by
  hand for the race being run; and a race's results changed on the page reached its slot's blocks
  only at the format view's next reload.

- **First, tried in the app**, in place of two more mock-ups: editing a past race's results on
  Race control, under our own timing and under a feed, and a 50-lap race on the made-up LapRF.
  Anything that doesn't work well is fixed before Program goes.
- **Race type** moves to Format's session settings: `raceType` joins the session's own fields in
  `setSessionOwnFields` (`formatService.js`), beside its name and place, and
  `format/SessionSettings.jsx` gets the choice. Its readers (`judgingService.js`,
  `normalizedStore.js`, `raceIngest.js`) read the session row as now.
- **Moira 2025 and Abu Dhabi 2025** given formats or deleted, whichever is less work; they are in
  the maintainer's database, not the repo.
- **`session.programName` becomes `session.sessionName`**, its own commit with no change in
  behaviour: `databaseState.js`, `normalizedStore.js`, the six overlays that read it
  (`FormChartWidget`, `GapGraphWidget`, `HeatLineupWidget`, `NextHeatLineupWidget`,
  `PaceSpreadWidget`, `SessionTitleWidget`), `e2e/heatNaming.spec.js` and `normalized-schema.md`.
  The golden images don't change, as the name shown doesn't.
- **Program removed**, by the ideas doc's list "What removing Program touches", with what the
  audit added:
  - The routes only Program calls, more than that list names: `GET`, `POST` `/api/sessions` and
    `PUT`, `DELETE` `/api/sessions/:id`; `GET /api/heats`, `PUT` and `DELETE /api/heats/:id`, and
    `POST /api/heats/:id/pilots` (`POST /api/heats` went in step 1c). `POST
    /api/sessions/:id/activate` stays for Format, and `GET /api/heats/:id/results` for Judging.
    None is in `access.js`, being admin only by default; each goes from `logins.md` and
    `openapi.yaml`.
  - Their store functions that nothing else calls, found with `knip` once the routes are gone.
  - The page, `frontend/components/program/`, `PenaltyChecklist.jsx` (its job is in Race control's
    side panel from step 4), and the links and text naming Program.
  - The docs and the guide's pages, as listed there.
- **Tests**: `http.sessionsHeats.test.js` tests the removed routes and goes, with Program's test in
  `e2e/navigation.spec.js`, as a commit of their own listing each test. Five others use the routes
  to set up their data and switch to the store's own functions first, a commit with no change in
  what they test: `http.formatFinish.test.js` (8 calls), `http.events.test.js`, and, for `POST
  /api/heats` in step 1c, `http.heatResults.test.js`, `lastRaceRecap.test.js` and
  `lastRaceRecapLapsDown.test.js`.

## Step 6: Format's views

Built ([`../design/race-control.md`](../design/race-control.md), "Running the event"). Departures
from the list below:

- **The race where a line-up's change is settled is the server's.** The `conflict` check was about
  the group alone, so nothing said which race to mark. The check and the line-up's `conflict` now
  carry its `slot` (`lineupChangeSlot`): the line-up's first slot still to run, else, with every
  race run, its last, where only Keep this one is offered.
- **Preview's line-ups are read-only**, picks and locking included, so the picking tests in
  `e2e/formatLineups.spec.js` open the draw's panel (`/format/preview?node=draw`).
- **/format opens on the canvas** when no view is remembered, as it comes first.
- **Format's race panel links to Race control** for a race that could be moved up, in place of
  Run this next.
- **The session on Race control isn't in the address**: it is a panel over the race open, closed
  by Close or by choosing a race.

- **Canvas first; Sessions renamed Preview**: `/format/sessions` becomes `/format/preview` in
  `format.jsx` (its layout key and the address), `e2e/formatLineups.spec.js` and the guide's
  `reference/format.md`. Preview only shows: sessions, rounds and chips in running order, a race's
  line-up, and the dry run.
- **Running controls go to Race control's side panel**: Run this next and Put it back in order on
  a race still to run (`onPin`, `onUnpin` in `format.jsx` today); on a session opened from its name
  in the strip, Set active, Stop after this round, Stop now and Carry on (`onActivate`, `onStop`,
  `onResume`). The routes are today's; only where they are called from moves. Preview and the
  canvas's session panel say which session is active and where one stopped, as text.
- **A locked line-up whose arriving pilots changed** is settled on Race control: Use the new
  line-up and Keep this one (`onKeep`, `onUseNew` in the draw panel today, through today's routes)
  move to the side panel of the race still to run that uses it, which gets a check mark in the
  strip. The canvas's draw panel and Preview say "Changed since it was locked" as text, and Format's
  check links to Race control. The rest of line-up work stays in the draw panel.
- **AGENTS.md's rule** on Format and Race control gets its "and runs it".
- **e2e**: the running controls and the line-up decision on Race control; Preview showing without
  controls.

## Checks for every step

`npm run test:all` on scratch copies of the database and settings; `npm run test:e2e --` the specs
for the pages touched; `eslint .`, `knip` and `jscpd`; for steps 2 and 3, the ingest replay diff.
The tests that assert a replaced behaviour (one race per slot, typed-in results on slots,
`isRerunOfSameRound`) are rewritten to the new rule in the same commit, which lists them.
