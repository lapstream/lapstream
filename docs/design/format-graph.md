# Format graph: race formats as a node graph

Design record: the engine, storage, API, races filling slots,
boards, and the Format page. `server/services/formatEngine/` evaluates a
graph, orders the races, runs the checks, applies structural edits and dry-runs the format;
`server/services/raceStore/formats.js` feeds it the race record and fills a slot at each
checkered; `server/services/formatService.js` serves it, with the live controls, on
`/api/events/{eventId}/format`, and `savedFormats.js` the saved formats and built-in formats, on `/api/saved-formats` and `/api/format-presets` (see
[`../openapi.yaml`](../openapi.yaml)). A session the format runs gets its next heat from the
running order, and the overlays read boards (`server/services/boards.js`). A race is ranked by
its slot's group's rules and nothing else: a race in no slot has no ranking (below, "Decided"),
and an event without a format has no boards. The Format page (`frontend/src/pages/format.jsx`, parts in
`frontend/components/format/`) builds a format from a saved or built-in one and shows it, as a canvas or as
Preview, the sessions with their races in running order; Race control runs it
([`race-control.md`](race-control.md), "Running the event"). With Edit on, the canvas and side
panel change its structure and settings; a dry run plays it forward with made-up results.
Settled after two rounds of interactive mock-up, in place of a form-based
session builder. The ranking rules in [`ranking-groups.md`](ranking-groups.md) hold underneath it,
and so does this shape (settled with the race director):

```
Event
 +- Session          its running order and live flag
     +- Ranking group    scoring settings, rounds
         +- Line-up      pilots and seats
             +- Slot     one per round; holds the race that filled it
```

- **Scoring belongs to the group,** not the session: groups in one session occasionally score
  differently, as a D final over fewer laps does ([`ranking-modes.md`](ranking-modes.md)).
- **A re-run fills the slot of the race it replaces.** The aborted race is kept for the record,
  and its laps stop counting.
- **A group is ranked from the races in its line-ups' slots,** which is what made the old running
  order's bookkeeping (the last heat, round and set-aside round) redundant.

## Why a graph

The form-based design needed a preset per format (qualifying, tiered finals, double
elimination), so every variation meant new screens. In a graph a format is data built from a
few node types. A new format is a new graph; code changes only for a new kind of node.

## Nodes

| Node | Job | Settings |
|---|---|---|
| Entrants | Where whoever is entered in the event comes in; a format has one | None: who is entered, and their disciplines and class, are the event's ([`../ideas/entrants.md`](../ideas/entrants.md)). One output per discipline |
| Draw | Deals a ranking into line-ups | Seeding: by hand, in order, snake, bracket seeding, random. For in order and random, whether line-ups fill from the top or evenly. Its line-ups are a list, or enough for everyone who arrives. One output per line-up, plus "Not in a line-up" |
| Ranking Group | Holds its line-ups, owns the rules and results | Scoring, distance, repeats (how many rounds: N, until stopped, or until someone has won N; a round is one pass of its heats), how rounds combine (points, best result, single race, wins), whether its line-ups are ranked all together or one after another (`rankByLineup`) and whether the last flies first (`lastLineupFirst`), tie break, output cuts ("top 2 / rest"), stage name, judging mode (off, advisory, judged; see [`judging-penalties.md`](judging-penalties.md)); how race control runs its races when our own timing does (a channel for each seat, time limit, time to finish a lap, minimum lap, countdown; [`race-control.md`](race-control.md)); a race can run only if needed (`runsIf`) |
| Standings | Stacks rankings into places, top tier first | Knockout places, for elimination tiers: tied, by qualifying ranking, or by race position then qualifying ranking |
| Board | A named result the overlays read | Name, e.g. `qualifying`, `event-result` |
| Node group | A reusable sub-graph built from parameters; its nodes carry `parent` and can only change through it, or by ungrouping | A bracket: FAI 16, 32 or 64 and MultiGP 16 as their rule books chart them (`formatEngine/brackets.js`), or heads-up 8 or 16; double elimination, or for FAI and heads-up single elimination with an optional small final; a grand-final reset for heads-up double elimination; laps; final as one race or first to two wins; MultiGP's Ironman clause (the top qualifier, unbeaten in the bracket, wins by winning the first final race); same-stage rule; judging mode and race control's settings, which every race of the bracket takes |
| Switch | Passes on one of two results | `a` if the race it is decided by runs, else `b`: the grand-final reset |
| Combined points | Adds up points across several rankings | Each ranking has its own points scale. Ties go to countback (more 1sts, then more 2nds...), then the better place in the latest row; pilots level on all of it share a place |
| Pooled ranking | Ranks the races of several ranking groups as one group would: their races pooled, combined by its own rule, on the scoring the groups share | Rounds combine by best round or points (with a scale); a ranking per group, which must be a ranking group's ranking. Its places are named by the first group's code. The checks flag groups scored differently, whose times don't compare. A race in a group pooled into one counts towards it, so the live board shows the pooled ranking, unless it is only for show ("Qualifying across sessions") |
| Team standings | Ranks teams from a ranking of pilots, and publishes them as a team board | Name for overlays; scoring: lowest sum of places, or points per place on a scale; how many of a team's best pilots count. A team short of that many ranks below the full teams when scored on places |
| Class filter | Splits a ranking by class, keeping its order | The classes that pass; the rest go on. A pilot's class is the event's |
| Frame | A labelled box; a session frame holds the running order and start/stop | Label, colour |
| Reroute | A point to tidy a long wire | -- |

A Ranking Group runs **the same line-ups every round**. Getting pilots to the start is the
hardest part of running an event: they wander off, take breaks, repair quads, and some find
changing video channel hard. Fixed heats keep everyone on one channel and tell them roughly
when they fly next. Line-ups change **between sessions**, where a wire carries a ranking into
the next session's Draw. Re-seeding every round inside a group (by ranking, snaked
or rotated) was built and then taken out for this reason.

Later, as they are needed: combined points across events, and team relays (below).

## Rules

- **Wires carry one thing: an ordered list of pilots.** Colour shows the route (goes through,
  drops down, knocked out); line style shows state (final, provisional, not known yet).
- **An empty line-up isn't a race.** Its slots are `not-needed` once nobody is in it and nobody can still
  arrive, so a format built for more pilots than came runs past the finals and bracket races it can't fill.
  One whose pilots may still come waits: before the ranking that feeds it has everyone, at a class filter, in a
  draw by hand with pilots to place, or before anyone is entered (`stillToCome.js`).
- **A group can hold several finals.** With `rankByLineup`, each line-up is ranked as if it were a group of its own
  and the group's ranking is one after another (`groupRanking.js`). Everything about one race follows its
  line-up: its name ("A2"), the live board, the final it decides, its own winner in a run until someone has
  won, and its heading in the event result. A line-up still waiting for pilots keeps its places. A pilot who flies in
  another line-up is ranked once, where they have a seat. A Pooled ranking ignores it, as it pools the races themselves.
  A final whose winner moves up into the next has to be a group of its own, since a group can't feed itself.
- **The running order is generated, never wired.** It comes from the dependencies plus the
  frame's order (linear, interleave, by stage). A race never runs before the races that feed it.
  An open session lists the rounds run so far and the next, and a final run until someone has won
  its runs so far and the next, so nothing is guessed ahead. Where either goes on, a repeat item
  follows its last slot ("Round repeats until the session is stopped"), in a list of its own
  (`repeats`) so nothing that walks the slots meets it, until the session is stopped or the final
  decided.
- **Line-ups are live until locked.** They follow the ranking above them while it changes,
  and lock when the results that fill them are locked ([`scoring-again.md`](scoring-again.md)) or
  their first race starts. If the pilots arriving at a locked
  line-up change, it flags the change (use the new line-up, or keep this one) instead of
  reshuffling, settled on Race control at the race still to run that uses the line-up. A
  line-up that has raced never changes, but as below.
- **Changes made by hand belong to the event** (`hand_changes`, migration 103): per-pilot "in B Final" pins and
  withdrawals for each draw, given to the engine as `state.handChanges`. So moving a pilot is no version of the format,
  going back a version undoes nobody's move, and a saved format and a dry run's made-up field have none to take out. Those to a
  line-up or a draw that goes from the format go with it, and the version's note says how many. The rule refills the other seats around them, so an edit survives a new ranking.
  A withdrawn pilot leaves by "Not in a line-up", which must be wired to a result so they are still
  placed. A draw by hand starts with everyone in "Not in a line-up", and each heat has a "Pick pilots"
  button: with it on, a click on a name moves that pilot in or back out, and it turns off when
  the heat is full. Only the picker stops at the seat count: a move from the
  pilot's own panel can still overfill a heat, which the heat then shows.
- **A draw is one line on Preview until it is opened** (`LineupsBlock.jsx`). Its heats of names got in the way of the running
  order, which is what the page is for, and a race's panel says who flies it. The line says in amber what needs doing, so
  folding hides no problem. The line-ups aren't in the side panel, as they are too wide to move pilots between there.
- **Pilots are moved on Preview, with an Undo** (`handEdits.js`). Each change keeps a step with the event, where its pilots
  were before (`hand_change_steps`), so Undo works after a reload and on another computer. It is only ever the last
  change that is undone, named by its id, so that one made on another screen meanwhile isn't undone unseen. Undoing puts
  those pilots back and no one else, so entries and rules changed since stay. It is refused where it would change a line-up
  that has raced. There is no redo and no list of steps: that would be a second history beside the format's.
- **Once a draw is under way, pilots come and go and nobody else moves** (`formatEngine/lateEntries.js`). Under way is
  one of its line-ups locked or flown. Dealing again would move everyone, so the draw's hand changes keep in `sinceDealt` who has changed
  since, the seat they had, and when they were put where they are, so that they aren't said to have missed the races before.
  - **A late pilot** had no seat. They wait in "Not in a line-up", with a check saying so, and can be put in any of its
    line-ups, one that has raced included, on a channel nobody there has. A full line-up takes them over its seats, and its
    check says so. Late is for each draw: a pilot late to qualifying is seeded into the finals as any other.
  - **One who hasn't flown** can be taken out of the event, withdrawn or moved, even out of a line-up that has raced
    without them. Their seat stays empty, and is theirs again if they turn up. One who did not start in a race hasn't
    flown, and isn't ranked for it once they are out.
  - **A line-up added since** is left out of the deal where dealing to it would move anyone (`undealt`), whether it was added
    by hand or came with going back a version.
  - **A draw from a ranking**, such as finals seeding, still moves the next pilot up when one is withdrawn, unless that would
    change a line-up that has raced. Nobody is moved into one of those: their result put them where they are.
- **A draw leads the group it fills.** A Draw that fills one group heat for heat
  (a qualifying draw and its qualifying) adds and removes that group's line-ups with its own,
  wired, and its seats carry on into every line-up one of its outputs fills alone (finals
  seeding into each final). Not the other way: an edit on the group stays on the group. So a
  fixed graph is a few edits from any field size.
- **A draw can make enough line-ups for everyone** (`enoughForAll`). It is worked out when a format is saved
  and for a dry run's field size (`fitLineups.js`), and what it makes are ordinary line-ups in the graph, as a
  bracket's settings build its races, so nothing that reads a format knows the difference. They come and
  go at the end only, since a race is filed by its line-up's number, and never one with a pilot placed in it
  or a wire to anywhere but the group it leads. The number stays once one is locked or has flown. Before a
  class filter can split its pilots it is the most who could come (`arrivals.js`): one too many is an empty
  line-up, which isn't a race, and one too few would leave a pilot without a seat. Adding or removing one by
  hand is refused, as the next save would undo it.
- **How a draw fills is separate from its seeding** (`fill`: `top` or `even`) for ranking order and random. Unset,
  ranking order fills from the top and random spreads evenly.
- **Repeats belong to the Ranking Group.** How many rounds a group runs is set on it, and it can't be
  set below a round that has raced: the ranking counts every race in a group's slots, and the running
  order only shows those up to Repeats, so the race would go on scoring out of sight.
  Rounds belong to the group, not the session, as a "first to N wins" final cannot be a
  session-wide count.
- **Checks run before anyone flies and after every change.** Every entrant reaches the final
  result exactly once, no output feeds two races, no line-up gets more pilots than seats, there
  are no loops, and nobody flies twice in a row within a session, except where a group's races
  are meant to: a final run until someone has won, and a practice (one line-up in open rounds,
  the `practice` built-in format below). A pilot who flies twice in a row across sessions taking turns is named with both
  races (`twiceAcrossTurns` in `checks.js`), and the check opens the draw. It is told a round before an open session
  lists it, and not for made-up pilots, who are entered in every discipline. A ranking group's outputs may
  overlap, so the "goes nowhere" check works by place, not by output: an output wired only to a
  board is a fault only for places no other output takes onward. That lets a board
  show the whole ranking beside outputs that split it for racing. A check about one race names
  its slot, and that slot in the view's running order carries the check's code (`checks`), for
  a mark on its chip.
- **A qualifying ranking is a wire, and only read**. The two Knockout places rules
  that use qualifying read the ranking wired into the Standings node's `qualifying` input. Naming
  a draw and reading what went into it hid the link from the canvas. The checks ignore this wire,
  since it takes nobody onward: an output wired only here still goes nowhere, and one wired here
  and into a race is no fork. The loop check does follow it, as the evaluation does. The socket
  shows only where a rule and a ticked tier would read it, or where a wire is already in it.
- **A session frame has no position of its own.** It is drawn around its members, so dragging a
  node onto one joins it (`setSession`), and an empty one can't be moved: it waits in a row below
  the saved nodes. Dragging a member out stretches the frame rather than leaving it. A node can
  sit inside a frame it isn't in, so a drop only joins a frame the pointer has come in from
  outside (`frontend/lib/formatCanvas.js`).
- **A session holds ranking groups, brackets and draws, and nothing else**. A session
  only runs races, so anything else in its box would be decoration that looked like a setting. A
  draw stays because a box around a draw and the group it feeds reads well, and its panel says that
  this is all it does.

## How it fits the system

- **Storage.** The graph is one versioned JSON document per event: nodes, wires, group rules,
  frames and layout (`format_versions`). Layout is the exception to versioning: a
  move rewrites the current version instead of adding one. New tables join it to the race record:
  `slot_races` (race <-> group, round, line-up), `lineup_locks`, which also records a late change the
  operator chose to keep, and `lineup_channels`, the channels a locked line-up's pilots were given
  ([`channels.md`](channels.md)). Heats, results, laps, corrections, pilots and teams are unchanged.
  `sessions` stays as the name, race type and live flag behind each session frame, and holds its
  stop and the race pinned to run next. Its `orderNumber` is the one order the
  sessions run in: `getFormat` hands the engine the frames sorted by it, so the order frames
  were added to the graph means nothing. An event that changed to another format has the old one's sessions too, after
  its own ([All formats](#all-formats)). The session panel moves a session through
  `updateSession` `set.place`, which renumbers the format's sessions and is not a version.
- **Sessions that take turns** are in the graph's `turns`, each `{ sessions, by }`: the frames, and whether they swap by
  `round` or by `race` (`formatEngine/turns.js`; why is in [`entrants.md`](../ideas/entrants.md#taking-turns)). They are kept
  there and not on `sessions` so that a saved format, a copied event and going back a version have them too.
  - **Only one session is marked active still,** and the ones it takes turns with are active with it (`activeSessionIds`).
    Asked for *the* active session, the store answers with the one whose turn it is, so whatever stages, records or
    shows its next race follows the turns with no operator changing anything.
  - **Each has its own place in the order,** the last of its races flown. With one place between them, a session that fell
    behind would have its rounds skipped by the other's.
  - **An open one lists as many rounds as the furthest on,** or it would have no races for the turns to come.
  - **Refused:** one that waits for another's results, as it would have nobody to fly until the other was over, and a change that would
    skip races still to run, such as ending the turns once both have raced.
- **Engine.** Runs on the server and re-evaluates on the checkered flag (`recordRaceFinish` fills a
  slot), when a race's result changes and on every graph save. It reuses the existing per-race comparator
  and adds the per-group aggregation. It publishes named boards, `nextHeat` from the running
  order, the running order itself, and node states. Overlays and admin pages only display them.
- **Live format.** A finished race is scored by its slot's group. The race in progress has no
  slot yet, so it takes its distance and scoring window from the group of the slot its checkered
  will fill, placed as the checkered places it (`slotForFeedRace`), so a race run out of turn,
  flown again or flown before its session was made active is scored as itself; race control's race, and the mock's, from the slot it carries;
  before any pilots are on the feed, from the race the running order says is next in its session.
  The live board joins it to the same group. That is read on every feed tick, so it is remembered
  until the race on the feed or the order changes. `resolveSessionFormat()` stays the
  one place a race's format is resolved; its source is the group, and a session the format
  doesn't run gets the defaults, with a warning banner on every admin page and among the
  Format page's checks. So does a race the timing system starts differently from how its
  rules score it (`session.scoringProblems`); the rules stay as the format says.
- **Admin.** A Format page replaces Running Order in the nav: the canvas first, where the format
  is built, and Preview, which only shows it. Race control is the record of what ran, its strip
  naming each race by its slot, such as "A2", and runs the event: the session's active flag and
  stop, locking its results, Run this next, and a locked line-up's change. The canvas uses React Flow
  (`@xyflow/react`, MIT).
  The page never calculates: edits go to the server, and the results come back on the feed.
- **Overlays.** A leaderboard picks a board by name in its URL (`?board=`); with no board it
  shows what's racing now: the ranking the race in progress counts towards, qualifying while
  it runs and then each final. Every board moves live, carries gaps, movement, pace groups and
  consistency, and on points shows points. The next-heat graphic can
  show "winner of W1" before the pilots are known.
- **Goes away, in the same piece of work.** The draw has gone: `draw_heats`, `draw_entries`,
  the `draw*` bookmark columns on `sessions`, `services/drawOrder.js`, `routes/draw.js` and the
  Running Order page (migration 38); its feed-gap warning moved to the format's API. So has
  the whole-event ranking: `derived.eventRanking`, the event board the live board fell back
  on (`computeEventRanking`), and the ranking inside `getStandings`, which now holds each
  pilot's event figures only; the race recap reads the board its heat counted towards. And the
  `rankingMode`, `scoringLaps` and `raceDistance` columns on `sessions` (migration 39), now
  set on group nodes; the event default scoring window stays, and a race in no slot isn't
  ranked at all ("Decided", below).

## Decided

- **One graph per event.** A day that runs two classes in one running order gets a frame per
  class.
- **Save as you go.** Every change is kept as a version, and the version history is the undo.
  The server refuses unsafe edits (changing a line-up that has raced, or making a loop).
- **Any event's format can be opened, and racing follows the active one.** The Format page takes the event from its address
  (`?event=<id>`), so a reload or a link keeps it, and without one shows the active event's. One that isn't active has a frame drawn over
  the main column, and says which event the races use. Nothing there leads to Race control, which runs only the active event,
  and no session of it is active.
- **Saved and built-in formats open on the same page** (`?saved=<id>`, `?builtin=<key>`), so there is one editor. The
  server gives them the view an event's format has (`formatViews.js`), with nothing in it that only an event has, and 12 made-up
  pilots, as a format with nobody in it shows no line-ups. The pilots take the format's classes in turn and are in teams of 3, so
  that every node has something to work on (`madeUpPilots.js`); a dry run with a field size enters the same ones. A saved format is
  edited one change at a time and has versions (`saved_format_versions`, migration 104), as an event's format does, and events built
  from it keep their own copy. A session of a saved format is only its frame, so its name and place are changed in the format, and
  make a version; its race type isn't kept. A built-in format can only be looked at, tried and copied, as it ships with the app.
- **All formats is the one list to choose from,** on a page of its own ([below](#all-formats)).
- **A saved format can be sent as a file** (`formatFile.js`), for race directors to share: JSON with the format's name, what it is
  for and its graph, which names no pilots. It is shown before it is saved, and where the name is taken the user keeps both or makes
  it the next version of theirs. A file never goes through the database's migrations, so it carries a number of its own for the
  shape of its graph, raised only when that changes. A file with a higher number is refused, and a migration that changes the shape
  has to make the same change to files with a lower one. The database's version was not used, as most migrations have nothing to do
  with formats and each would have made new files unreadable to older versions. The file comes from somebody else, so beyond what an edit is
  checked for (`validateGraph`), the server refuses numbers and race counts that would stop it, text that isn't text, and anything that fails
  to evaluate.
- **A format can be tried at two turnouts,** a smallest and a largest, side by side (`turnouts.js`). Each is a dry run to the end from
  the very start, so the line-ups counted as empty are those nobody reached, not those still waiting. A failing check is matched
  between the two by its kind and its node, as its text has numbers in it, and only what differs is listed under a turnout. It is offered
  under the checks where nobody is entered. The two numbers aren't saved, as how many pilots a format suits follows from its rules
  ([`entrants.md`](../ideas/entrants.md), "Not chosen").
- **The admin moves to the mock-up's look, dark only.** The palette goes into the existing
  shadcn tokens, which the pages barely used (now in `frontend/styles/tokens.css`). The fonts
  (Barlow, Barlow Semi Condensed, JetBrains Mono) are bundled, because venues may have no
  internet. The 13px minimum text size stays. Overlays keep their own skin. Every admin page
  is on the tokens, built from the shared pieces in `frontend/components/ui/`.
- **The tool does not manage the schedule.** There are no times, breaks or day plan. The running
  order, and the warning when a pilot flies twice in a row, stay.
- **Which race a finished race was.** The race still to run, in any session, whose line-up is
  exactly the pilots who flew, told apart by the race's round where several are; so a race run
  out of turn, or in a session that wasn't made active, lands where it belongs, with a check
  when the order skipped races or the session differs. Skipped races only come back by a pin, so
  a match never rewinds the order. A race whose pilots fit none counts as the next one when that
  is in its session, and is flagged; one with no race to fill is flagged as not counting, and
  can be put in its slot by hand. Every finished race in no slot is such a leftover, whatever
  session it was stored under, a practice the format doesn't run included; the format view lists
  them (`leftovers`), each with when it ran. A re-run joins its race's slot and counts in its place
  ([`slot-races.md`](slot-races.md), "A race from another timing system", which has the rule in
  full). A pinned race is a detour: the order goes on from where it was.
- **With no board named, a leaderboard shows what's racing now.** The event result was the
  plan, but during qualifying it is only placeholders ("A · 1st"), so existing scenes would
  have gone blank for the whole of qualifying.
- **Races outside a designed format rank nothing** (replacing "convert every event").
  There are no automatic groups: a new event has no boards until its format is built, and a
  session the format doesn't run, such as practice, has no live board. Groups made up "as
  flown" were considered and rejected. Of the events already in the database only British
  Championships 2026 is rebuilt, as its championship format with its races in their slots;
  the other three stay without one. Rebuilt, the finals seeded from its qualifying
  ranking are the finals the race director drew, pilot for pilot, with no hand changes.
- **A race in no slot has no ranking** (replacing "scored on the defaults"). A race is its
  pilots and their times; the slot it fills gives it rules, so it can be moved to a slot with
  other rules and be ranked by those. In no slot it has no place, winner or scored figure (a
  window is N laps, and N is a rule), isn't judged, so its penalties wait until it is in a slot,
  gets no result from commentary, and isn't recapped: the recap stays on the last race in a
  slot. Its results list its pilots by callsign, so the order doesn't read as a ranking. It used
  to borrow the rules of its session's next slot, which aren't its own. Position on track is
  not a ranking and still shows, from the times. A race still running whose slot can't be found
  still takes the next slot's rules live, which is open (TODO.md).
- **Knockout places follow the rule books** (replacing what had been remembered,
  which had them the other way round). FAI ranks the 3rds and 4ths of every race in a stage
  together, "according to provisional ranking after qualifying stage", and only uses race
  position where the stage is one race (Sporting Code Section 4, Volume F9, Annexes A.4, B.4
  and C.4 in the 2026 V2 edition; the same in the 2019 and 2026 editions). MultiGP puts every
  3rd above every 4th, then "higher
  seed" first (2026 Rule Book, 7.9.1). So the rules are named by what they do: tie, by
  qualifying ranking, or by race position then qualifying ranking; pilots level on everything
  there is share a place. Each organisation's bracket lays out its standings tiers as its
  rule book's classification table does.
- **Single elimination is a setting of the bracket**. FAI publishes each
  scenario (64, 32 or 16 pilots) with and without its "double elimination optional sequence"
  (Annexes A.2, B.2, C.2 against A.3, B.3, C.3), so the node group, now called Bracket, keeps
  the chart as `bracket` and says which with `doubleElimination`. Without it, a race's 3rds
  and 4ths are out. FAI's single-elimination charts are the double chart's first round, then
  the top two of each pair of races, down to two semi-finals, so they are built from the
  first round (`singleElimination` in `brackets.js`) and checked against the charts in the
  tests. `smallFinal` runs FAI's optional small final (F9U.6.5.1) for places 5-8, before the
  final; without it the semi-finals' 3rds and 4ths share places 5-8 by the knockout places rule,
  which FAI leaves unsaid. Heads-up brackets offer it too, the small final then a race for
  3rd. MultiGP's 2026 rule book has no single elimination, so its bracket doesn't offer it.
- **Moving a node isn't a version**. Tidying the canvas would otherwise fill the
  history, so a move can't be undone, and going back to a version leaves nodes where they are.
- **The canvas is view-only until Edit is switched on**, so a stray drag on race day
  can't rewire anything. The switch isn't remembered: the page always opens view-only.
- **The mock adapter follows the event**. Its race counts towards the active event's
  format as a real feed's would. It races the format itself: the next race in the
  active session's running order, with that race's line-up, recorded in a heat and counted
  in its slot at the flag, then the next race 15 seconds later. With no race to run it won't
  start.
- **Edits go one at a time** (`formatEngine/edits.js`): one small change per request, with its
  history note written there. A group's line-ups are numbered, so removing one moves the locks
  after it, and a group that has raced keeps its session.
- **The dry run** (`formatEngine/dryRun.js`) plays the format forward from where the event is,
  with a steady made-up pace per pilot from a seed, and saves nothing. Open sessions stop after a
  set number of rounds. "Finish the round" plays until the next race's `roundName` changes, as a
  bracket's stages are each round 1 of their own group, so the round number alone would play the
  whole bracket. Stages that take turns (Losers round 1, Winners round 2, Losers round 1) step one
  row at a time, as Preview shows them; that is deliberate. It uses the real entrants,
  or, given a field size, that many made-up pilots ("Pilot 1"...) in the format as a saved one would
  have it, from the start.
- **A saved format leaves the event behind** (`formatLibrary.js`): its hand
  draws (a hand draw becomes a random one) and sessions, which a frame keeps by name. It names its disciplines where it has races for
  several, and its classes where a Class filter separates them; loading it matches them to the event's, and asks about
  any that don't pair up by name (`formatMatch.js`).
  The built-in formats have the same shape and are kept as files (below).
- **A whole bracket doesn't read once streamed:** names truncate, and a 64 doesn't fit even one
  side. So the bracket overlay has a follow view, a camera over the bracket drawn large
  (`?view=follow`, [`../overlays.md`](../overlays.md)).
- **A team scores either way, as a setting**: the lowest sum of its best pilots'
  places, or points per place on a scale. Team membership is the pilot's team (`pilots.teamId`),
  read when the format is evaluated, never copied into the graph. Team standings publish
  `derived.teamBoards`.
- **Who is entered belongs to the event** (`event_entrants`, migration 100), with their disciplines and class, so going
  back a version of the format changes nobody's entry, and entering a pilot is no new version: `saveArriving`
  (`formatService.js`) rewrites the current one where its draws make line-ups for everyone. A pilot can be Open at one event
  and Sport at another. The engine is given them as `state.entered`.
- **A Combined points ranking reads places in the order its pilots arrive,** except that places a
  Standings node shared stay shared.
- **A class's name is the event's, and Class filters hold it by name,** so a new name goes into the filters of every
  version (`renameFormatClasses`): going back to one that had the old name would send its pilots out by Other classes.
- **A class filter can only split pilots it knows:** a seat still waiting for its pilot
  ("A · 1st") waits at the filter, and the count of entrants allows for it.
- **A node with many settings folds them into sections; it isn't split into two nodes.** Every setting of a
  ranking group is about the same races, and scoring decides both who wins one and how the group ranks.
  Ranking groups, draws and brackets fold; the rest are short enough to show whole. A folded section says what
  it is set to, in amber for a line-up with more pilots than seats, so folding hides no problem. Which are
  open carries over to the next node of the same kind, and a link can open one (`&section=`).
- **Each discipline can start from a format of its own** (`joinFormats.js`). The first is chosen as any event's format is,
  and the rest are started from the Entrants node's panel, which offers those with no races yet. The chosen format's nodes go
  into the one graph, below what is there, so disciplines can share a running order and a combined table. In an event with
  several, each one's nodes, boards, race codes and sessions are named after it ("Tinywhoop Finals", TA2,
  `tinywhoop-result`), as two of a name can't be told apart on a board or in the commentary. A result still called "Event
  result" when a second arrives is renamed for its own discipline; its board keeps its name, which scenes in OBS may use.
- **An event has as many results as it needs** (`graph.results`, Standings nodes ticked "Event result"), normally one for
  each class in each discipline. They are marked and not worked out from the wires, as a Standings node can also seed later
  races. The checks take each discipline on its own: everyone in it reaches one result, once
  (`resultChecks.js`).
- **What comes after an event result is a view of pilots already placed** (a class result, team
  standings, a board, combined points), so the checks don't count their outputs as pilots going
  nowhere.

## All formats

Every format is on a page of its own, All formats, at `/format/all`, one level above the event's: to find one, look at it and use it.
It was a window that opened from a button in a menu under the event's name, which was hard to find, and importing a file
was inside that. Format's menu in the navigation leads to it
([`dashboard-and-navigation.md`](dashboard-and-navigation.md)), and it goes with All tracks ([`track-page.md`](track-page.md), 10).

- **A list of names with one large picture,** and not a grid as All tracks is. A track is known by its shape, and formats look alike when
  they are small.
- **The user's own come first, by when they were last used,** then the built-in ones, then those not saved by name, which only events
  have. The search goes by the events that used them too, with their places and months.
  - *Last used is the day an event with it last finished a race,* as a track is last flown.
- **Each version of an event's format keeps what it was built from** (`savedFormatId` or `preset` on `format_versions`, migration
  108), and going back a version goes back to that too. Until an edit it counts as that format. Then it is the event's own, and says what
  it started from.
  - *An edit is what changes it,* and not a comparison of the two, as line-ups are fitted to the entrants when a format is built.
    Renaming a class, or moving nodes on the canvas, is no edit.
  - *`changedIn` is the version whose edit made it the event's own.* A duplicated event, and one built from it, keep the same number, so
    their format is listed once. Saving it by name makes it the saved one for all of them.
  - *A format with races added for a second discipline* is from two places, and has neither.
  - *The id of a deleted saved format stays* (ids aren't used again), so the events that used it are still one entry and not one each.
- **An event can start from another event's format,** saved by name or not. It takes a copy of it as it is now, without the pilots placed by
  hand or the sessions.
- **An event can change to another format until its first race,** once the user agrees to what goes: that event's format, with the races of
  every discipline it has. Everyone entered stays entered, and the old format stays in the versions. Before, the only way was a new event.
  - *A race counts for this from its start,* and so does one typed in or in no format slot, as all of them were flown for the format there is. One
    marked Not a race doesn't, so trying the timer out doesn't settle the format.
  - *Each format an event has is given sessions of its own,* even where the one before had one with the same name. An old version holds its
    sessions by their ids, so going back to it has to find them as they were, names and race types too. They stay in the
    database, where nothing lists a session that is not in the format. Two versions with no session in common are therefore two formats.
  - *What was done by hand to the line-ups goes,* and so do locks, channels given out and dismissed checks, when changing and when going
    back. The built-in formats call their nodes the same, so a pilot moved in one would turn up moved in the next.
- **An event with no format opens on it,** and so does a discipline with no races yet (`&discipline=<key>`), for which
  the formats for several disciplines are left out. What a format asks about disciplines and classes is above the button that uses it.
  - *A second discipline can have the same races as the first,* by using the event's own format for it.
- **The event it is for is in the address** (`?event=<id>`), as a format is often chosen before its event is active. That event's Format
  page leads to it with **Use another format**, and the menu in the navigation to the active event's.
- **The events that used a format are only to read.** Each was a link to that event's format, and a click meant as a look
  around had moved on to another event. An event's format is opened from the event's own page.
- **A file is looked at in the place of the format chosen,** before it is added to the user's own.
- **The Pilots box says how many races each format makes** for that many pilots, or that it has too few or no room for them
  (`raceCounts.js`). That and the time it takes are what an organiser chooses by, and only the user guide had it. The box starts at how many
  are entered, in the discipline where it is for one, or 24 with nobody entered, and the address keeps what is typed in it.
  - *Each is played to its end, as the turnouts check does,* so All formats and the Format page say the same. A bracket's last race may run only if
    needed, which depends on the made-up results, so a count made any other way could be one out.
  - *Too few is when a line-up stays empty,* and the fewest that fill them all is found by trying other numbers. *No room is when somebody never flies.*
    Where a format with races for one class leaves the rest out, it says neither, as no number of pilots would change that.
  - *One format at a time, each kept until it changes.* A count takes 5 to 100 ms for up to 64 pilots, and about a second for 256, and the timing runs
    in the same process. All of them at once would hold it up for over half a second at every change of the number, so the page asks for the
    next once it has one, starting with the format being looked at.
  - *Open sessions count 3 rounds,* and the panel says which they are. One line-up flown over and over has no number of races, and says "Any number".
- **The pictures have made-up pilots in them,** an event's too. It is the format that is being chosen, and not what came of it there.

## Built-in formats

An event's first format starts from a saved or built-in one, then is reshaped in
the editor; there is no sizing form (one way to start a format). Each built-in
format is a file in `server/services/formatEngine/presets/`, in a saved format's shape (no
pilots; each session frame names its session as `label`), listed in `presets.js` in the order
the page offers them. Their qualifying draws and tiered finals make enough line-ups for everyone, so they fit
whoever is entered; the line-ups in a file are what shows until somebody is. One group holds all the finals,
ranked one after another with the last flying first. Finals in a group each still work, for rules of their own,
but each one then takes a seeding line-up, a result tier and two wires by hand. A line-up added after "Heat 3" is "Heat 4", and one after "B Final" is "C Final".

| Key | Format | From |
|---|---|---|
| `tiered-finals` | Open qualifying on the best 3 consecutive laps, in heats of 6, into finals of 6 for everyone, three runs on points | The championship form it replaces |
| `one-final` | The same qualifying into a Finals group with only an A Final in it, so more can be added | |
| `multigp` | Open qualifying, in heats of 4, into MultiGP's 16 double elimination with Chase the Ace | 2026 Rule Book 7.9.1-7.9.3.1 |
| `fai` | Three qualifying rounds, in heats of 4, on the fastest 3 consecutive laps, into FAI's 32 double elimination | Sporting Code F9 2026 V2, F9U.6.3 option 1, Annex B.3 |
| `heads-up-knockout` | Sixteen pilots in a heads-up double elimination, seeded in entry order | |
| `tiered-finals-teams` | The tiered finals with team standings on the event result | |
| `class-split` | One qualifying, then Pro finals and Sport finals, for everyone in the class, with a result and a board for each | |
| `class-qualifying` | Pro and Sport qualifying that take turns round by round, three rounds each, then the Sport finals and the Pro finals. A board for each class's qualifying, one for both together, and one for each result | |
| `practice` | One line-up of up to 8, seat n on Raceband n, run until the session is stopped; each race runs until End Race | For testing race control, and club practice |

Things to know before running one:

- **FAI: qualifying on option 1, and three rounds.** For option 2, the average of the 3
  fastest laps from any round, set the qualifying group's "Scored on" to "Average of fastest
  laps"; that works mid-event too, and re-scores the rounds already flown (see
  [`ranking-modes.md`](ranking-modes.md)). FAI's new draw after three rounds ("the same draw
  cannot be applied to more than three qualifying rounds") needs qualifying split across
  sessions and pooled (a Pooled ranking, below), so the preset runs three rounds.
- **One final: its three runs are back to back**, and the checks warn that the A Final runs
  twice in a row. With one final there is nothing to interleave; fewer runs, or a break in
  the running order, are the operator's call.
- **Heads-up knockout: seeded in entry order**, with no qualifying to rank the field: the order of the
  event's Entrants list, which is alphabetical where they were added with "Tick all shown". To seed it
  on merit, put a qualifying in front of the bracket.
- **Class split and separate qualifying: warn until pilots have a class.** Building either splits an event that is Open into Pro and Sport. The
  checks then name the pilots still without a class, and say where nobody is in Pro; they are given theirs on the
  Events page. Anyone not Pro races in Sport.
- **Separate qualifying: the combined board decides nothing.** It is a Pooled ranking wired only into a board, so it
  is only for show (below) and each class's own qualifying fills its finals.
- **Practice: pilots take the channels in the order entered**, seat n on Raceband n; move a pilot
  on the canvas for another channel. Its entrants are the event's, as for any format: friends
  flying for fun want their own names, and where nobody's name is tracked, pilots named after the
  channels ("R1") in the pilot list stand in. Its group has a countdown of its own, the beeps, as nobody is competing.

To change one: build it in the editor, save it by name, and put the saved format's graph in
the file. `server/tests/formatPresets.test.js` builds every preset with made-up pilots and plays it
to the end, so a preset that stops fitting the graph's shape fails there.

## Qualifying across sessions (Pooled ranking)

Heats are fixed for a session, so qualifying that needs new heats part way through -- a pilot
moving heats between rounds, a day's qualifying carried on the next, FAI's new draw after three
rounds -- carries on as a second ranking group in a session of its own, and a Pooled ranking
counts both. For a pilot moving heats after round 2:

1. Stop the qualifying session after round 2.
2. Add a session. Select the qualifying draw and its group and duplicate them (Shift+D, or
   Duplicate in the node panel): the copies keep the wire between them, the same scoring and
   what feeds the draw. Rewire the copied draw to the first qualifying's ranking (by hand, or
   random), put both copies in the new session, and edit the line-ups.
3. Add a Pooled ranking with a ranking from each qualifying, and wire it where the first
   qualifying's ranking went (the finals seeding, the qualifying board).

The first qualifying's ranking then feeds both the new draw and the merge; that is no fork, as
a Pooled ranking only reads the pilots it ranks.

**A Pooled ranking can be only for show:** it goes to nothing but a board, and each group it pools has a ranking of its own
that decides something (`isForShow` in `formatEngine/evaluate.js`). Pro and Sport qualifying shown together is one. Their
races then count towards their own class's ranking, which the live board shows, and the checks don't say the pooled pilots
go nowhere. Where a pooled group's own ranking decides nothing, as when qualifying is carried on, the pooled ranking is
the qualifying, and the live board shows it.

Moving a pilot otherwise is refused once
either heat has raced; left to the timing system, the races still score but both heats are flagged
every round.

Not yet tried at an event: that the new session's races fill their slots, and that the feed's
round numbers still match (heat identity is round + heat number), TODO.md.

## Open

- **Hand changes to line-ups leave the graph** for the event, as the entrants have: agreed, not built, in
  [`../ideas/entrants.md`](../ideas/entrants.md).
- **Where a withdrawn pilot places.** The mock-up puts them below the lowest final, in ranking
  order. This needs confirming.
- **Team relays.** Entrants as teams are not designed yet.
- Still open from `ranking-groups.md`: a points scale shorter than the field, and confirming the
  tie break against another event's results.
