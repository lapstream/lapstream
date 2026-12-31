# Race commentary: the log, the library and the ticker

The idea, the reasoning and the decisions are in
[`race-commentary.md`](race-commentary.md); this says what the log is and where it is in the
code. The voice that speaks the log is [`speech-feed.md`](speech-feed.md).

## Terms

- **The store** (`normalizedStore`): the server's live picture of the event, held in memory.
  It holds the race on track, the boards, the last race's recap and the next heat. It already
  exists, and every overlay and admin page reads it over the WebSocket feed. It is rebuilt
  from the database when the server starts and when a timing source starts or stops, and it
  is not a record of anything. This plan adds values to it; it does not create it.
- **The log**: the commentary lines, one row per sentence, kept with the event in the
  database (`commentary_lines`). It is a historic record. Lines are never edited, and a
  correction is a new line. Deleting the event deletes its log, as it does the event's races
  and results.
- **The recent lines** (`derived.commentary`): the latest 20 lines of the log, copied into
  the store so the ticker and the Broadcast page's Commentary panel can show them live. It is a display copy,
  replaced whole from the log each time, and it never changes the log.

## What the log is

Steps 1 to 3 of the idea's order. The server writes and keeps a log of plain sentences about
the event, the Broadcast page shows it live, and an overlay shows the latest line as a ticker. The
sentences come from a phrase library file shipped with the app.

**In:**

- The moments decided (listed under "The moments" below).
- The log stored with the event.
- An admin route that returns an event's log.
- A live log panel on the Broadcast page.
- The ticker overlay and its configurator on the Broadcast page.
- A default phrase library in English, built from the mined lines.

**Out, for later:**

- The speech feed, meaning the queue that picks one line at a time by priority and expiry
  and paces them.
- The "say it as" fields for pilots, the event name, the location and the organiser.
- A text file for outside text-to-speech tools, and the voice itself.
- Editing the library in the app, per-event overrides, and other languages.
- A chattiness setting, and checks that a value is believable before it is said.
- Moments beyond the first set: passes further down the field, close fights, personal bests.
- An open route for the log. Nothing outside the app reads it until the speech feed.

Lines carry no priority or expiry. Nothing in the first version reads them, and tuning the
speech feed is meant to change them. The speech feed works them out from each line's kind and
values when it is built, so a retune applies to old logs too.

## How it fits together

```
adapters ─► normalizedStore ─┬─► WebSocket feed ─► overlays, admin
                             │
                             └─► commentary service (subscribes to every change)
                                   1. compare previous and new state → moments
                                   2. when a result may have changed, check the
                                      heats already announced against the log
                                      → corrections
                                   3. phrase library → a sentence per moment
                                   4. write each line to the database
                                   5. put the latest lines back on the store
                                      (derived.commentary), which rides out
                                      on the same broadcast
```

A **moment** is something worth saying, found by comparing two states of the store: "the
leader changed between the last tick and this one". The detection is a pure function of two
states, so it is easy to test with fixtures. The sentence is a separate step. Detection says
what happened and with which values; the library only decides the words.

Corrections are the exception. The race they correct may no longer be in the store, so they
compare the database with what the log already said (see "Corrections").

This keeps the architecture rule. The server decides what happened and writes the sentence;
the ticker and the Broadcast page only show it.

## Server

New code goes in `server/services/commentary/`:

| File | Job |
|---|---|
| `kinds.js` | Every kind of moment, with its placeholders and their types. |
| `moments.js` | `detectMoments(prev, next)`: every moment between two states. Pure: no database, no clock. |
| `phrases.js` | Loads the library, picks a template per moment and fills its placeholders. |
| `corrections.js` | `correctionsFor(said, now)`: the corrections to results the log has stated, against the database. Pure. |
| `commentaryService.js` | Subscribes to the store, runs the detection, the correction check and the library, stores the lines, publishes the latest. |
| `phrases/en.txt` | The default library. |

### The welcome

The first time a race is staged on a calendar day (the server's clock), the log gets `welcome`.
After that, a staging at least 90 minutes after the last welcome gets `welcome-back`, "for those
that have just joined us"; 90 is a starting figure, to tune by ear. The decision is
`commentary/welcome.js`, taken from the log, so a restart doesn't repeat one.

- **Staging, not "up next".** "Up next" is written when the race before ends, so the day's first
  race would be announced the evening before.
- **Nothing is said without a staging.** A race that starts with none gets no welcome, a start
  called back is not a new staging, and the mock source never stages.
- **"This is {event}"**, as "welcome to {event}" only reads well with some names. Location and
  organiser are optional, with templates for each case.
- **The voice has to be listening.** With no voice on the stream the line is released and lost.
  A race starting drops a welcome still waiting. Both accepted.

### The moments

Each moment is `{ kind, heatId, values }`. `values` holds the placeholders raw: pilot names,
a place as a number, a time in ms. The library formats them for its language ("2nd",
"23.481 seconds"), so a kept log can be written again in another language. The kinds and
their placeholders are declared once, in `kinds.js`. A kind per wording, where the wording
differs (a result under review, a pilot well off the pace).

| Kind | When (previous → new state) | Read from |
|---|---|---|
| `welcome`, `welcome-back` | `raceFlags.state` becomes `staging`, not from `racing`: see "The welcome" | the log's last welcome, the clock, the event's words and their "say it as" |
| `race-start` | `raceFlags.state` becomes `racing` | `raceFlags`, `session` |
| `race-called-back` | `raceFlags.state` goes from `racing` back to `staging` with the same round and heat on the feed: an aborted start, so the next `race-start` is the restart | `raceFlags`, `session` |
| `lead-change` | heads-up race: who has `racePosition` 1 changes, once the pilot who had it has completed lap 1 | `derived.positionByPilot` |
| `pass` | heads-up race: a pilot moves up a place below the lead, past a pilot still flying, both past lap 1 | `positionByPilot[].trackPosition`, `completedLaps`, `stale` |
| `through-place` | the same, into the last place that goes through in a race with a cut; said instead of `pass` | the same, `derived.throughGap.places` |
| `lapped` | heads-up race: a pilot still flying goes a lap further down on the pilot first on track | `positionByPilot[].lapsDown` |
| `lap-end`, `final-lap` | heads-up race: the two in the fight for first have both crossed the line at the end of a lap; the lap before the last is `final-lap`, the last is the winner's. With the pilot behind worded by how close (`gap-neck-and-neck`, `gap-close`, `gap`, `gap-clear` parts) | `derived.battles` (position 1, its `band`), `raceLap.totalLaps` |
| `lap-end-through` | a race with a cut: the pilots either side of it have both crossed the line, on a lap before the final lap's call. Said instead of `lap-end`, which returns if the chaser is lost to the timing or either pilot has landed | `derived.throughGap` (a `gap-laps-down` part when the chaser is behind on laps) |
| `big-gap` | heads-up race: the gap between the same two pilots opens to clear, not behind a pilot the timing has lost or once the pilot ahead has finished | `derived.battles[].band` |
| `winner` | heads-up race: a pilot gets `place` 1 | `derived.finishByPilot` |
| `lap-record`, `consec-record` | the event record's time drops, and the holder is in the race on the feed | `derived.eventRecords` |
| `lap-pb`, `consec-pb`, `average-pb` | a pilot who raced earlier in the event beats their own best of it, in this race: the single lap, and in qualifying with a window of more than one lap, the figure it scores. Not when the same time is the event's record, which has its own line | `derived.pilotDelta`, `standings.totalsByPilot` |
| `sector-record` | a sector's event record falls in this race, with a time to beat | `derived.sectorRecords` |
| `speed-record`, `top-speed` | a speed trap reading beats the event's finished races, or failing that, the fastest of this race so far | `laps[].speedTraps`, `standings.totalsByPilot[].topSpeedKph` |
| `pit-stop` | the timing reports one new stop for a pilot. Several at once is the feed catching up after a gap, and is not said | `laps[].pitStops` |
| `off-pace`, `far-off-pace`, `way-off-pace` | a pilot's pace grade gets worse: off, far off, way off their usual lap. In a heads-up race, the lap's first grade and then only way off, until the race is won | the pace grades, see "New derived values" |
| `result`, `result-provisional`, `result-under-review` | a new heat in `derived.lastRace`. A race scored on its finishing order names its first three, without a winner the log has already called (`winner`), so it reads on from "wins it"; one scored on laps goes pilot by pilot, each with their score (or the laps they managed without one) and where it leaves them on the board | `lastRace.pilots` (order, scores, `totalTimeMs`, `boardPosition`, `placesGained`, `enteredBoard`), `lastRace.rankingMode`, `scoringLaps`, `resultStatus`, `judging`, `derived.underReview` |
| `bracket-through`, `bracket-drop`, `bracket-out` | a bracket race becomes done: where each pilot goes next, or where they finish | `derived.brackets`: the seats of the race just run, and the race now seating each pilot |
| `ranking-complete`, `rundown`, `rundown-out` | a ranking that seeds later races becomes complete: then a line per race it seeds, and one for who goes no further | `derived.seeding`, the seats of any bracket races it seeds, and the ranking's board for the places of pilots it seeds nowhere |
| `rundown-changed` | a complete ranking's seats change | the same |
| `seat-edge` | a new heat in `derived.lastRace`, before its ranking is complete: the first pilot outside the first final's seats, if they flew in it and are within a second of the last seat. Worded "as it stands" | `derived.seeding[].cuts` |
| `event-won`, `final-won` | the same, when the race decided a final: the one that decides an event result, with second and third from that result, or a lower final's winner alone. However many races it took, only the outcome | `lastRace.finalDecided` |
| `round-board`, `round-climbers` | the same, when the race completed a round of a group whose board is more than that race: the board's top 5, each with how the round moved them, then the 3 who climbed most from below them | `lastRace.roundEnd` |
| `round-start` | `derived.nextHeat` is in a later round than the next heat named before it: said once, before `up-next` | `nextHeat.roundNumber` |
| `up-next`, `stakes-through`, `stakes-drop`, `stakes-out` | `derived.nextHeat.slot` changes: then what a bracket race decides | `nextHeat` (`fullName`, `pilots`, `stakes`) |
| `result-stands` | a heat announced as under review has no flag waiting any more, none was upheld, and its order is what was said | the correction check, see "Corrections" |
| `result-changed` | a heat already announced now finishes in a different order. Both corrections name a winner only for a race scored on its finishing order, as the result does, and a changed result only when first place changed | the correction check |

Notes on the table:

- **With several event results, a line names the one it means,** "wins Pro" where an event with one says "wins the
  event". The same goes for where a pilot finishes (`bracket-out`, `rundown-out`, `stakes-out`). A pilot whose ranking
  leads to several results is given no place in any.
- **Qualifying has no lead changes.** In a qualifying heat pilots start when they choose,
  so being ahead on track is not winning (`docs/normalized-schema.md`,
  `derived.positionByPilot`). Qualifying gets `result` after the heat.
  The in-race calls (`lead-change`, `pass`, `lapped`, `lap-end`, `final-lap`, `big-gap`,
  `winner`) are heads-up races only, read off `session.startType`.
- **The order is first told at the end of lap 1** ("at the end of lap 1 pilot
  3 is in the lead closely followed by pilot 4"). Before it, positions change as the field
  sorts itself out off the grid, which called up to three lead changes in ten seconds; lead
  changes and passes wait until those involved have a lap behind them.
- **A gap is worded by how close it is**: neck and neck under a second, close
  under two, clear at ten or more; never "photo finish". The band is worked out on the
  server, on each battle, so a graphic can use it too.
- **Lapping is what the lap line proves**, never an estimate: a pilot a lap short is not
  lapped until the timing shows the leader has caught them. One the timing has lost is not
  called lapped, nor passed: they are already a long way off the pace.
- **No holeshot.** The feed has no timing point at the grid, so the first anyone is placed is
  the first timing point; without a sector timer early in the lap that is the end of lap 1,
  which `lap-end` already tells.
- **Off the pace works differently in the two kinds of race.** In a heads-up race it is
  called live, as a pilot falls further past their expected crossing. The last step, way
  off, is the moment their marker greys on the track graphics. In qualifying it is called
  only when a lap is completed, from that lap's time, because a qualifier may simply have
  landed after their laps and must not be called off the pace for it.
  - **Heads-up:** the grade climbs as a lap drags on. The lap's first grade is said, then
    way off if it gets there, the moment the marker greys; far off on the way is not
    (every step was three lines in ten seconds). It starts again on the next lap, and
    stops once the race is won: the pilots still out are finishing or landing, and the result
    follows.
  - **Qualifying:** every completed lap that grades off is said, even when the lap before had
    the same grade.

  - **Pit stops:** the lap a stop is reported on and the lap after, the in-lap and the out-lap,
    are never called. In the GOTF captures 34 of 46 in-laps were way off; the
    out-lap is slowed less often, but can be the slow one, and the lap before is like any other.
    The feed reports a stop well into its lap, and the app only attaches it when that lap ends,
    so a live call cannot tell a pilot in the pits from one in trouble. A heads-up race at an
    event that has shown a pit stop is therefore called from completed laps, as qualifying is.
    The first stop of an event can still be called, since nothing has said to expect one.

  The wording never says "crashed", since a missed detection looks the same.
- **Records are said when they are set, never as a reminder.** Most heats set no record,
  and "the record still stands" after each one is filler, which belongs to the speech feed
  if anywhere.
- **A personal best needs an earlier race.** In a pilot's first race every faster lap is a
  best, which is no news. `pilotDelta` counts the race in progress, so "raced earlier" is read
  as the event's figures holding more laps than this race has given them.
- **Only a new top speed is said.** The timing gives a reading per pilot per lap, too many to
  say. The first reading of a race has nothing to beat, so it is said only if it beats the event's.
- **The post-race block is one group of lines**, made when `lastRace` names a new heat:
  the result → where bracket pilots go → the final, when this race decided one → the board,
  when it ended a round → the run-down, when it completed a ranking → the next round, when
  the next race starts one → up next. At the checkered `lastRace`, `nextHeat`, the boards, the brackets and the
  seeding arrive in one update with the finished frame, as they already did from the mock;
  the polled feed's path used to send the result first, on its own. So each line has its own
  trigger, and the order is the order detection checks the kinds in.
- **The board is in the result, not lines of its own**. A qualifying result is
  read pilot by pilot, each with where the heat leaves them on the board. Standings lines of
  their own were too many (about 90 in a MultiGP event), and meaningless after a bracket race,
  whose board is that one race. At the end of a round the board is read instead: its top 5
  and the 3 biggest climbers below them, over the whole round. Not after a
  bracket race or a final's first run, whose board is that race, nor after a race that decided
  its final, where who won it says more.
- **A round is said once,** before its first race ("Moving on to round 4"), and no race line
  names it. Only a later round in the same running order counts, so a group
  that runs once (each bracket race is its own round 1) never names one, and nor does a new
  session. The feed's round is not used: a feed may number bracket races on from qualifying
  (round 13 at Dr Ox). An event without a format therefore names no rounds.
- **A completed ranking gets a run-down of the whole field**, not only the
  pilots of the heat that completed it. That is when its last heat finishes, or when its
  session is stopped. One line for each race or final the ranking feeds, naming its pilots in
  ranking order. Then a line for the pilots whose event ends there, with their final places.
  Until the ranking is complete nobody's seat is settled, so nothing is said as settled during
  qualifying; the one line about seats before then, `seat-edge`, says "as it stands". If a penalty or an import changes the seats later, `rundown-changed` says
  the seats that moved.
- **The result is stated straight away, and corrected if it changes** (it
  keeps things flowing). How it is worded depends on the race:
  - **Judging off:** stated plainly.
  - **Judging on, no flag waiting:** stated with "provisional".
  - **Judging on, a flag waiting on the head judge:** stated as pending review.

  Each wording is its own section of the phrase library (`result`, `result-provisional`,
  `result-under-review`), so changing how results are worded means editing the library, not
  the detection. Then:
  - A penalty confirmed later that changes the order gets a `result-changed` correction.
    It is found the same way in both modes, by the correction check: in judged mode once the
    penalty is decided, in advisory mode once the race director has entered it in the timing
    system and the feed brings the new order.
  - A race announced as under review whose flags all come to nothing gets `result-stands`.
  - A flag raised after the result was stated says nothing until it is decided.
  - A result becoming final is not a line of its own. `resultStatus` is still worked out and
    published for graphics, and kept in each line's values.
- **A record only counts when it gets faster.** `eventRecords` is also rebuilt from the
  database between heats and after a penalty, and a struck lap can make it slower. Neither
  is a new record.
- An event without a format has no boards and no next heat. It gets the race calls and the
  result line only, and that is correct, not a fault.

### New derived values

These answer questions that graphics may want too, so they go with the rest of the server's
figures, not inside the commentary service.

1. **Whether a result is final (`resultStatus`).** Nothing records this today. Deciding
   flags and reviewing video can take 5 to 10 minutes after a race, and appeals can come in
   after the finish. So a result is final:
   - **Judged:** when the head judge signs the race off. Signing off needs every flag on the
     race decided, and closes it to new flags and appeals.
   - **Advisory:** when the next race starts, provided every flag on it has been decided and
     every confirmed penalty is ticked as entered in the timing system. The result here is its,
     so until the race director enters a penalty the order does not show it.
   - **Judging off:** when the next race starts.

   It is worked out from the database each time `lastRace` is built, not stored in a column:
   whether a later race in the event has started, the race's flags, and the penalties'
   "entered in the timing system" ticks are all there already. Publish it on `derived.lastRace` as
   `resultStatus: provisional | final`. The recap board can later show it. The result's
   wording needs two more facts: the race's judging mode, published on `lastRace` as
   `judging`, and the pilots with a flag waiting (`derived.underReview`, which at the
   checkered covers the race just finished). Not `session.judging`: that is the race on the
   feed, which differs once the next race is on it or when a result is typed in or imported
   (found by a service test, after an earlier revision of this plan had dropped
   `lastRace.judging` as a duplicate of it).

   Every change that can move the status must republish `lastRace`, and two don't today:
   - **The next race going green.** `lastRace` is only rebuilt at a finish and when the
     database state is republished. The judging service already watches for the feed's
     race changing (`session.heatDbId`, which changes at green, when the heat's row is
     made) to refresh who is under review. That one watcher republishes `lastRace` too; no
     second watcher is added. If that needs the standings code, the watcher moves out of the
     judging service into `index.js`, since it is no longer about judging alone.
   - **A flag raised or dismissed.** The judging routes republish only the queue. Only a
     penalty goes through `republishScores`, which rebuilds `lastRace`.

   **Two related judging changes** are in TODO.md, under Judging:
   - **The head judge's sign-off**, which doesn't exist yet. A judged race cannot become final
     without it.
   - **Flags and appeals after the finish.** Today a flag is refused from 10 seconds after a
     race stops (`flagWindow.js`), so an incident too close to the line to flag in time, or
     an appeal, has no way in. The rule above can be worked out without this change, but
     until it is built nothing can arrive in the review time.
2. **Where each ranking seeds its pilots (`derived.seeding`).** Most of where a pilot goes
   next is published already. `derived.brackets` has every bracket race's seats, each with
   the pilot, whether it is still provisional, and, once the race has run, whether they went
   through, dropped or are out. Bracket moves are read from there. What is not published:
   - **Whether a ranking that seeds later races is complete**: its last slot filled, or its
     session stopped. The format engine already works this out (a group's status, `final`
     or `prov`), and it is what makes a bracket seat provisional.
   - **The races it seeds.** A bracket race by its id in `derived.brackets`, whose seats say
     who is in it. Any other race, such as an A final, with its pilots in seat order, since
     nothing publishes a final's line-up until it is the next heat. Checked: no
     board lists a final's pilots before it runs, the stacked event result included.
   - **The pilots it seeds nowhere**, whose event ends there, with their place in the
     ranking. On the seeding value itself: the published boards don't say which ranking
     they show.

   It is built with the boards (`buildBoards`), so it is in every frame and every
   `publishStandings`, and it is a snapshot path. The engine already records which ranking
   each seat comes from, so nothing walks the graph (`seeding.js`). It covers the whole event, so a seat a
   penalty changes long after the run-down is still a plain change between two states.
   Commentary states a seat only once its ranking is complete; a graphic could show the rest
   as projected. After a qualifying heat the only line about seats is `seat-edge`, as a
   projection: the next round is the same heat again (heats are fixed within a session), and
   no seat is settled until the ranking is complete.
3. **The placing for an elimination.** `nextHeat.stakes` and a bracket seat both say a
   place is `out`, but not where that leaves the pilot: "third and fourth finish 13th to
   16th". The format engine already has the answer. Each bracket carries its rule book's
   classification table (`formatEngine/brackets.js`, `places`), where everyone knocked out
   at the same stage shares a row. How a row is put in order is the group's rule, which
   follows the rule book (checked: FAI by qualifying ranking, MultiGP thirds above
   fourths, then seed). Add `finishes: { from, to }` to an `out` entry in `stakes` and to a
   seat whose outcome is `out`, both from one helper reading that table. Once the row's
   order is known, the exact place can be said instead of the range.
4. **How far off their usual pace a pilot is (the pace grades).** Graded `off`, `far` or
   `way`, from one function with one set of thresholds. The track graphics already measure
   the live case: `derived.positionByPilot.stale` is true when the time since a pilot's
   last crossing passes 1.5× their expected lap (`PACE_STALE_FACTOR`), except for a pilot
   who has finished or not started. The grade adds the steps below it.
   - **Heads-up, live:** published on `positionByPilot` beside `stale`, computed in the same
     place with the same exemptions. `way` is the stale threshold itself, so the two cannot
     drift apart. `stale` keeps its own name, because it answers a different question: have
     we lost this pilot?
   - **Qualifying:** the lap just completed, against their usual lap. Published on
     `derived.paceByPilot` as `lastLapGrade`, beside the usual lap it is measured against;
     built there from every source's race frames. Lap 1 is never graded, since its
     time includes the start.

   `off` and `far` start at 1.15× and 1.3×, to be tuned by reading replayed logs. A usual
   lap only partly the pilot's own (`paceByPilot.source` other than `pilot`) is shrunk toward
   the field, so a pilot slower than the field grades off on their first flying laps.
   Detection speaks a grade only when the source is `pilot`.
5. **`lastRace` becomes a snapshot path.** The store merges a patch into what it already
   holds, key by key, unless the path is in `SNAPSHOT_PATHS`. Today every field of
   `lastRace` is sent on every publish, so merging does no harm, but nothing makes that so.
   A field added later and left out when empty would keep the previous heat's value on the
   new heat. Its producer rebuilds it whole every time, which is the store's own rule for
   listing a path, as `nextHeat` already is.

### The phrase library

- A text file with a section per moment kind and one template per line:

  ```
  # Comments start with a hash.
  [lead-change]
  {pilot} takes the lead on lap {lap}
  {pilot} is through into first
  ```

- **One placeholder list, held in code.** Each moment kind declares the values it supplies.
  A template naming a placeholder its kind does not supply is an error when the library
  loads, not a "{pilot3}" read out on air. A test loads the shipped library against the
  declarations.
- **Picking.** At random from the kind's templates, never one of the last two used for that
  kind while that leaves a choice, so four wordings rotate rather than two.
  The random choice is seeded from the heat id and the moment's position in the log, so a
  replay of the same capture writes the same lines and replay diffs stay meaningful.
- **Lists of pilots** ("Hawk, Spark and Ziggy") are joined by the library code, since the
  joining word depends on the language. Ordinals, ranges of places and times are written the
  same way, from each placeholder's type.
- **A race is named in full, as the server names it** ([`slot-races.md`](slot-races.md), "What a
  race is called"): its `fullName`, "Round 1, Heat 3 of 6" by its slot, or a feed's label as the
  pit board shows it, "Heat 3/6", which the language says as people say it ("Heat 3 of 6"). A
  format group's title in a line, such as the final a race decided, is `text`, not a race.
- **Times are said to tenths,** which is quick to say, unless two different times in a line
  would then sound the same; then the whole line goes to as many places as tell them apart.
  The stored value stays in ms.
- **Parts.** A line that goes pilot by pilot is worded a part at a time: a placeholder of type
  `part` or `parts` holds `{ kind, values }`, worded from that kind's own section of the
  library (`[heat-pilot]`, `[board-up]`), so the language decides each pilot's words and how
  they join.
- **The fullest template wins.** Of the templates a moment's values can fill, only those with
  the most placeholders are used, so a value the moment has is never dropped at random (a
  result "Heat 2: KTo wins" when second and third were known). Variants of a line keep to the
  same placeholders; the shorter ones are for when values are missing. So there are no
  punchy lines that drop a name ("One lap to go!"): "One lap to go! Hawk leads, Spark close
  behind" tells the ticker reader more.
- **Names may repeat.** A pilot can be named in a lead change, the end of the lap, the final
  lap and the win, one after another. A pilot doing all the interesting things should be
  featured.
- **The default set** (`server/services/commentary/phrases/en.txt`) is cut down to the first
  version's moments. Lines that need data the feed doesn't have (the ones marked
  "(inferred)") are left out, as are the bracket lines that need values not yet published.
  Three to five wordings for most lines. Two rules keep them reading right:
  - **A list keeps one wording.** A part that is a pilot's whole entry in a list (a
    qualifier's result, a place on the board) has one wording, so the list reads evenly. The
    short phrases within a line (the gap behind the leader, where a heat leaves a pilot on the
    board) vary.
  - **No verb agrees with a list.** A placeholder of names or places can hold one or several,
    so it never comes before a verb that has to agree with it ("3rd and 4th will be out", which
    reads as well with one place, not "3rd and 4th are out").

### The database republish becomes one update

This changes code outside the feature, and is built first, as its own commit.

Today the database republish is four separate updates to the store: the event, the judging
queue, the program and the standings (`syncEventState`, `syncJudgingQueue`,
`syncProgramState`, `publishStandings`). When a timing source starts or stops, the store is
first wiped, and the empty state is sent to subscribers on its own (`adapterManager`'s
reset, then `onReset`). Anything listening sees the empty and half-built states in between,
and the overlays are sent one of them (after the program, before the standings).

For commentary that would be fatal. `lastRace` arrives in a later update than the event, so
it reads as a new heat, and the whole post-race block would be said again for a race that
finished long ago. Rather than have the commentary hold and resume around the sequence, the
sequence becomes one update:

- **Each of the four builds its part of the state.** The callers that need one part on its
  own (a penalty, a session renamed, a track map edited) still apply and broadcast it.
- **`syncDatabaseState` applies all four parts together** (`setState(...parts)`).
- **The reset applies the database's state in the same update** (`reset(...parts)`), so the
  empty state is never sent. `onReset` becomes `baseState`, the function that returns those
  parts, with the recorder's status, which the reset also wiped.
- **The activate route, creating or saving an event as active, and format edits** call
  `syncDatabaseState` instead of their own copies of the sequence.

The order rule in `adapterManager` stays: the database's state is in place before `start()`
spawns the adapter, whose first tick can fire synchronously and reads
`event.judgingEnabled`. This path has failed before (a recording missed its first race
at an event, and flags vanished from the judging queue the next day), so it is tested through the
real sequence.

### The store delivers changes in order

This also changes code outside the feature, and is its own commit.

The store tells its listeners about a change straight away. A listener that updates the store
while being told starts a second round of notifications inside the first, which reaches
every listener with the newer state. The first round then carries on, so the listeners after
that one are handed the older state after the newer one. Two listeners update the store this
way today, both in the judging service: the new-race watcher (who is under review) and the
relay names. The commentary service would be a third.

For commentary, an older state after a newer one reads as a change going backwards: the
under-review pilots revert, then change again. Rather than make the service the last listener
created, and rely on nobody adding one after it, the store finishes one round before it
starts the next:

- **An update made during a round changes the state at once, and its round runs when the
  current one ends.** Updates made during the same round share one further round, with the
  latest state.
- **`setState` returns only when every round has run**, so a caller that broadcasts after it
  sends a state every listener has seen. Only an update made by a listener returns before
  the others have seen it.
- **The relay names lose their guard flag** (`isApplyingRelay`), which stops the judging
  service's watcher reacting to its own update. With the rounds in order the flag would be
  cleared before that round arrives. Instead the service remembers the pilot list it
  published, which is what the watcher already compares against.

### The service

`createCommentaryService({ raceStore, normalizedStore })`, made in `server/index.js` once the
database's state has been published at boot.

- **It subscribes to the store**, keeps the previous state, and compares on every change.
  It updates its previous state *before* publishing. Its own `setState` sets off another
  change, and that comparison must find nothing.
- **It starts from the store as it is when it is created**, so its first comparison is
  against a complete state.
- **Nothing is said across a change of event.** When the two states belong to different
  events, detection returns nothing, and the next comparison starts from the new event. This
  is a rule in `moments.js`, tested like any other. A source starting or stopping needs no
  rule: once the republish is one update (above), the state before and after it describe the
  same event and the same last race.
- **Every line is written to the database**, then the latest lines are published as
  `derived.commentary: { lines: [{ id, atMs, heatId, kind, text }] }`, newest
  first, the last 20.
  - It goes in `defaultState` and `SNAPSHOT_PATHS` (see "The store merges" in
    [`../architecture.md`](../architecture.md)).
  - It is part of the database republish, so it survives a reset.
- **No broadcast of its own.** The subscriber runs inside the `setState` that caused the
  moment, and the store announces its update before that update returns, so its lines ride
  out on the broadcast that follows: an adapter's frame, `publishStandings`,
  `syncDatabaseState`.
- **A fault in it is logged and the change skipped**, never thrown into the store's other
  listeners or the ingest. Most changes have no moment and no republished `lastRace`, and
  return before touching the database.
- Lines go to the active event (`raceStore.resolveEventId()`), with `session.heatDbId` as
  the heat where there is one.
- **A result reads on from "wins it".** When the log, or a line before it in the same update,
  has the race's `winner` line for the pilot the result puts first, the result is worded
  without its winner ("Race 1: Spark second and Ziggy third"). The log decides, not the
  state: the feed can arrive in a race already won (a gap in it, a capture started late), and
  then nobody called the winner. The `winner` line keeps the pilot's id for this.
- **So does the best consecutive laps**, when its holder is the pilot "wins it" named and its
  time is the race time that line said (the same to tenths): it is worded without the time
  ("And that's the best 3 laps in a row of the event for SuPeRNoVa"), rather than saying
  "1 minute 34.2" twice running. The record keeps its holder's id too.

### Corrections

`derived.lastRace` is only ever the most recent heat to finish. A penalty decided 5 to 10
minutes after a race, once the next one has finished, changes a heat that is no longer
there. So does an official result imported hours later. Comparing two states would miss
both.

So corrections compare the database with the log. Each result line keeps in its values the
order it stated and whether flags were waiting. Whenever `derived.lastRace` is republished
(a new object in the state), the service checks every heat of the active event that has a
result line:

- **Its order differs** from the latest result line: `result-changed`, naming the heat.
- **It was announced as under review**, no flag on it is waiting any more, none was upheld,
  and its order is unchanged: `result-stands`.

Every change to a finished race's result already ends in that republish: the checkered (an
amended one too), a penalty, a flag decided (once item 1 of "New derived values" is built),
a hand edit, an import, a format change. One query finds the event's announced heats, and
it runs on those paths only, never per frame. The latest race is checked the same way, so
there is one path for all corrections, not two.

Each heat's order is read by `raceStore.heatOrders`, the ranking core of `getHeatResults`
without the heat's statistics and result history, which cost most of its time. Measured on
British Championships 2026 (61 heats): about 190 ms for the whole event, against
860 ms through `getHeatResults`. It runs a few times a race (the checkered, the next green,
each flag decided), so watch it on a long event.

### Storage

Migration 55, a new table:

```
commentary_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  eventId     INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  heatId      INTEGER REFERENCES heats(id) ON DELETE SET NULL,
  atMs        INTEGER NOT NULL,     -- server clock
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,        -- the sentence as written
  valuesJson  TEXT NOT NULL         -- the moment's values
)
```

- **The values are stored as well as the text.** That way the log can be written again with a
  better library, or another language, without replaying the event. The kept log is only
  useful for improving the commentary if it can be.
- A new raceStore module, `raceStore/commentary.js`, holds the reads and writes: add lines,
  the latest N, an event's whole log, its count, and each heat's latest line of some kinds
  (for the correction check, which names the result kinds). It is added to `raceStore/modules.js`.
- Lines are never edited or deleted, apart from when their event is deleted. A correction is
  a new line, which is the point of keeping the log.

### Route

`GET /api/events/:id/commentary`, admin: the event's whole log, oldest first, for the
Commentary panel's history. A log is a few thousand short lines at most, so it is not paged.
Being admin-only, it needs no line in `server/routes/access.js`. It goes in
[`../openapi.yaml`](../openapi.yaml). The ticker reads the feed, not a route.

## Frontend

### Broadcast page: the live log

A Commentary panel on the Broadcast page, under the overlay list. It was first on the Dashboard,
beside the current race, as live status; it moved when the Dashboard became an overview of
whether the event is ready ([`dashboard-and-navigation.md`](dashboard-and-navigation.md)),
because the commentary is something the event puts out to its audience, as the overlays are.
The panel:

- shows the lines as they arrive from the feed (the latest 20), newest first, and the
  event's whole log from the admin route when asked ("Show the whole log");
- shows the time and kind of each line, so a wrong call can be traced to its moment;
- marks provisional results and corrections.

Built basic on purpose: read only, with no filtering by kind or race and no pause
while reading back. Those wait until the panel has been used at an event.

It is built from the dark tokens and `frontend/components/ui/`, like every admin page
(see `docs/dev-notes.md`, "Admin pages: tokens and shared pieces"). There is no new nav item.

### The ticker overlay

A `commentary-ticker` overlay, shown in `docs/overlays.md`'s list and the overlay registry
(`frontend/components/overlays/registry.js`).

- It shows the newest line from `derived.commentary.lines`, swaps when a new one arrives, and
  clears after a set time with nothing new. Lines that arrive together wait their turn, each
  up long enough to read, so the result at the checkered is not replaced by "up next" in the
  same second ([`../overlays.md`](../overlays.md) has the numbers).
- How long the band stays up with nothing new, and one line or the last three, are URL
  options. They are set in a configurator in `frontend/components/overlays/configurators/`,
  built from `OverlayControls.jsx` like the others.
- It formats nothing. The text arrives ready to show.
- It follows the new-graphic process: an ASCII preview for the layout, built in the real
  overlay, screenshots for sign-off, and a commit after approval.

## Developing against real races

The log is judged by reading it, so it has to run on real races before any event:

- **`replay:ingest`** already runs a capture through the real adapters and stores
  (`docs/dev-notes.md`, "Checking an ingest change by replaying captures"). Three changes:
  - **It must create the service.** The harness builds its own adapter manager and stores
    rather than running `index.js`, so no commentary runs in a replay until it creates the
    service too, after its stores, as `index.js` does.
  - Add `commentary_lines` to its `TABLES`, so `record` saves the log and `diff` shows how a
    change altered it.
  - Add a `log` command that replays captures one after another into one database and prints
    the log as plain text, to read through. `record` gives each capture a database of its
    own, so a log made from its recordings would start every heat with no records, no pace
    and no standings.
- **The captures need a format** for the boards, standings, next heat, bracket and run-down
  moments. The replay always starts from an empty scratch database with a bare
  "Replay" event built from the capture's roster. Add a `--db=<file>` option that copies a
  real event database into the scratch folder and replays into its active event instead.
  The captured heats must match that event's rounds, since a heat is identified by round and
  heat number, and must not have run in it yet. It copies the file and never opens it.
  No database in hand matches the Dr Ox captures, and there are no captures of
  British Championships 2026, so these moments are not yet read on real races.
- **`mock`** reads them on a format's real flow with made-up timing: it races a whole event of
  a built-in format (or a copied database's event) with the mock source, session by session,
  and prints the log. The harness wires its stores as the server does
  (`services/databaseState.js`, moved out of `index.js` for it), so a session change
  republishes the program and the next heat as it would live.
- Read the log of a full Saturday and a full Sunday before calling a phase done, and fix what
  reads badly.

## Tests

- **`moments.js`**: one case per moment kind, built from state pairs. Plus the cases that
  must say nothing: two states from different events, a record rebuilt slower, a qualifier
  who has landed, a repeated checkered frame, a flag raised after the result was stated, a
  seat that is not settled.
  Plus the result's three wordings: judging off, judging on, and a flag pending. Plus off the
  pace: a heads-up grade said once per step per lap, and a qualifying grade said again on
  the next slow lap. `server/tests/liveRaceFixture.js` builds race states.
- **`phrases.js`**: the shipped library loads against the declarations, picking never
  repeats the last template, the same seed picks the same template, and list joining.
- **The database republish**: a source starting or stopping, and an event switch, each send
  subscribers exactly one change, with the database's state already in it. The adapter
  manager's `onReset` tests, written after those two failures at an event, check the old shape
  (the hook sees the wiped state). They are rewritten for the new one. The database's state
  is in place before the adapter's first tick, and pausing still resets nothing.
- **The store's rounds**: an update made by a listener reaches every listener after the
  current round, never an older state after a newer one. Updates made in one round share
  the next, and `setState` returns after the last. The relay names still show, and their
  update does not set off another.
- **The service, against a real `normalizedStore`** (AGENTS.md: the store merges, so a stub
  hides a key nobody emits): lines are stored, published, survive a reset, and its own
  `setState` doesn't loop.
  - Nothing is said across a reset, an event switch or boot. Each is driven through the real
    republish, with a last race and a completed ranking already in the database.
  - The correction check: `result-changed` for a heat that is no longer the last race,
    `result-stands` after the last flag is dismissed, and nothing when the check runs twice.
- **New derived values**: `resultStatus` through each judging mode, including turning final
  when the next race goes green and when the last flag is dismissed after that. `seeding`
  on a qualifying-to-finals fixture and a qualifying-to-bracket fixture, complete and not.
  Elimination ranges for single and double elimination, on `stakes` and on bracket seats.
  The pace grade in both kinds of race, with the live `way` true exactly when `stale` is.
- **Replay**: `--db` replays into a copied event and leaves the source file untouched.
- **Migration test** for 55, and an **HTTP test** for the route, refused without an admin
  sign-in.
- **Playwright geometry test** for the ticker (`npm run test:e2e -- <spec>`), and
  `npm run test:e2e:full` before the overlay's commit.

## Gotchas

- **The store sends a change for every `setState`**, including the small ones: a status
  heartbeat, the judging queue, the next heat. The detection must be cheap and must not
  assume a change means a new frame.
- **An amended checkered is the same heat again.** A feed that repeats the checkered frame
  unchanged is recorded once, but an amended one is recorded again and comes back as a
  changed `lastRace` for the same heat. That is a `result-changed`, not a second `result`.
- **Corrections can arrive hours later.** A result typed in long after a race is found by the
  correction check like any other. When the heat is not the latest, the `result-changed` line
  names the heat, so it does not read as news about the race on now.
- **Relays**: the feed times the team, so lines name the entrant the feed names. Lines should
  call teams or pilots depending on the context, but there is no special
  handling until a relay event is planned.
- **The unused `announcements` field** in the store is for system notices with a
  severity. It is not a home for commentary.
