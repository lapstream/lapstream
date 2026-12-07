# Program folds into Format

Ideas for review, from the maintainer noting friction between three admin pages:
Events, Program and Format. Two parts are built: results hang off the format's slot
([`../design/results-on-slots.md`](../design/results-on-slots.md)), and the navigation
([`../plans/dashboard-and-navigation.md`](../plans/dashboard-and-navigation.md)), where Program is
for now a link from the format's side column. The rest is below. The parts kept
after review become a plan.

## Why

**Sessions are edited on two pages.**

| | Program | Format |
|---|---|---|
| Add a session | Yes | Yes |
| Rename it | Yes | Yes, while editing |
| Its place in the order | Order number field | Earlier/later arrows, which set the order sessions run in |
| Set active | Yes | Yes |
| Remove it | Delete, with its races | Take it out of the format |
| Race type (individual or team relay) | Yes | No |
| Stop it; its running order | No | Yes |

**Every race appears twice.** On Format it is a chip in its session's box: a slot, a race the format
plans. On Program it is a row: a race that ran. Format's race panel already says which race fills a
chip, but that race's results are only on Program, somewhere down a long tree.

## The fold

With the slot as the unit, the Sessions view's chips already are the list of races, and Program's
remaining job, showing what didn't fit, is a check.

- **The slot's panel shows its race.** Clicking a raced chip shows in the side panel what the feed
  recorded (with any replaced runs listed underneath), any typed-in result, and which of these the
  race is scored from, with a short finishing order (position, pilot, laps, time), which fits the
  340px panel.
- **Full results open in the Races view** ([below](#a-races-view)), at that race: today's
  results panel, lap times, typing results in, the history, penalties. Its table has eight
  columns, too wide for the side panel.
- **Warnings become marks on chips.** Program's row badges (check laps, penalties to enter) become
  small marks on the chip, so a race that needs attention stands out.
- **Every session is a format session.** Every race should run under a format, even on a casual
  day; when something is hard to express in the graph, improve the graph. Sessions are then created
  and edited only on Format. Program's session form and Add session go, and race type moves into
  Format's session settings.
- **Relays don't hold this up.** The graph has no team relay yet, and relay events come about every
  two years, so Program goes without waiting for one. Race type stays a session setting, so a relay
  event still runs live: the team shown under the pilot flying, relay stints, the overlays. Until
  relays are designed, their races count nowhere: on record, viewable from the leftovers panel and
  the Races view, with no standings. The relay design is a TODO item.
- **Results are typed in from the chip.** "Enter results by hand" saves a typed-in result on the
  slot, replacing Program's Add race. It needs no round or race number, because it belongs to the
  slot.

Program's other jobs:

- **A race's details aren't edited.** The race is the feed's record and is never changed, the slot
  names the race, and fitting goes by pilots, so Program's race form has no job left. A wrong detail
  is fixed by moving the race to the right slot.
- **"Not a race" replaces Delete**, for test laps the feed recorded during setup and the like. The
  race stays on record for debugging, but leaves the checks. It can be undone.
- **Moving a race can reach any session.** Fitting already searches every session; Move… covers the
  rare race that still lands in the wrong one.
- **A race that counts nowhere** gets a panel with its finishing order, best guesses with their
  evidence, Match, and "Not a race".

Considered and set aside: a third view on Format listing every race that ran, like Program's tree.
The chips already are that list, and a hundred of them fit on one screen, which Program's tree
doesn't manage.

## A Races view

Chosen over a full-results sheet opening over the sessions, after clickable mock-ups of both.
Suggested by the strip of captures above the timing screen: a third view on Format, Races, with a
strip of the event's races across the top and the chosen race in full below it. Sessions is the
plan, Canvas the graph, Races what happened. It is not the third view set aside above: that listed
every race, where this shows one, and the strip does the navigating.

- **The strip goes by race order, not the clock.** Races still to run have no time, and the breaks
  between sessions would spend width saying nothing. It is grouped by session, with a mark at each
  round, and covers the whole event, those still to run included.
- **One item per slot**, a set width, so labels stay readable and a long event scrolls sideways. A
  slot whose race was re-run is one item; its replaced runs are listed in the race below.
- **An item shows the race's code alone** ("H3", "Run 2"). The mock-up tried the winner under it,
  and the code was enough.
- **The strip heads the main column only**, never both columns: it switches what is under it, as
  the tabs do.
- **The side column stays**, as under Sessions and Canvas: the format's header over the chosen
  race's slot (which result counts, Enter results by hand, Move…, Not a race). A mock-up without it
  put the format's header and buttons above the tabs, and the two read as different contexts
  stacked together; with it, the page reads top to bottom, and switching tabs doesn't change the
  layout.
- **Each item is coloured by a state the server assigns**: run, running or next, still to run,
  needs a look. The same states as the chips' marks.
- **Jump to now**, to the race running or due next, which the server names as it does for the race
  bar. The strip opens there. The current session's name stays pinned at the strip's left edge
  while it scrolls.
- **Left and right arrows step through the races**, for going through results one after another.
  In the mock-up this held up over long runs of results.
- **The race below gets the whole width**, so the eight-column results table needs no sheet over
  the page.

**What it gives up.** One row of items can't show line-ups or session settings the way the Sessions
view's chips do, so it adds a view rather than replacing one.

**It is not the race bar.** The race bar is the app's controls, on every page so a race can be
stopped or re-run from wherever the race director is, mid-edit on a pilot's callsign, say. The strip
only chooses what its page shows, so it sits on the page's own surface, heading the race it
switches, as tabs head what they switch, and doesn't read as a second bar for the whole app.

**Reuse.** Judging and Race control also pick a race. One strip on all three would give the app one
way of saying "this race".

## Or the strip on Race control

A later thought, looking strong but not yet decided: what the Races view shows reads as the
event's race history, which has less to do with the format than with Race control. Race control
already shows one race at a time, the one running or one it ran (`?heat=<id>`), reached from
Program's "Open on Race control" and the link after Finalise. With the strip above its race:

- **Now is the live race**, its lanes filling in. Any other race shows its lanes as recorded, with
  a way back to the live race in the side panel in place of "Back to the race being run".
- **One place shows a race.** A race on our own timing has two detailed views today, Program's
  results panel and Race control's timeline and table; this leaves one.
- **Each page answers its own question.** Format says what is meant to run (Sessions and Canvas);
  Race control what ran and what is running. A chip on Format links to its race there, and Format
  grows no Races view.
- **The race's actions** (which result counts, Move…, Not a race) sit in the side panel under the
  race's heading.
- **Under another timing system** the page has no lanes, as that system sends laps, not signal
  strength: the race below is its results table, corrected by typing. Race control is hidden from
  the nav under a feed today, so the page would need to show then, perhaps named Races.

Mock-ups of both settled two worries: the three bands stacked above a race (the strip of races,
the time axis, the whole-race overview) read clearly enough, and the page changing between a live
race, a past one and one not yet run is fine.

**First, when this is picked up again:**

- **How easy results are to edit** on a past race, among the lanes and the table, compared with
  Program's results panel today.
- **A 50-lap endurance race**: how its lanes and the side panel's results look and work at that
  length.

If this is chosen, step 3 of the order below builds the strip on Race control rather than a Races
view on Format, and step 4 still moves sessions to Format, with Program's list of races going to
Race control.

## Fitting a feed's races to slots

Decided, not built. Race control carries its slot from the start
([`../design/timing-paths.md`](../design/timing-paths.md)), so this is for races from another
timing system. Line-ups at an event are copied from that system's, so the pilots in a race should
match one of ours exactly, which makes them the strongest evidence.

1. **Pilots first.** A race goes to the slot whose line-up matches who flew, searching the races
   still to run in every session, not just the active one. Forgetting to switch the active session
   is probably the commonest real mistake; this way a bracket race flown while Qualifying is still
   active finds its own slot, with a check: "R5 ran while Qualifying was active".
2. **When several slots share that line-up**, the round number picks the round (qualifying, where
   the same heat comes round every round), or the order they ran does (the runs of a final; see
   [A final's runs](#a-finals-runs)).
3. **The running order is the expectation.** The next race should be the running order's next. When
   the evidence puts it somewhere else, it goes there, with a check saying so.
4. **When the pilots match no line-up**, for example after a substitution, the race takes the next
   slot in the running order, with the check that the pilots differ, as today.

Race names ("Heat 3/6", "Bracket (Winners) 1-1") are never used to fit: a timing system's pattern
for them can't be relied on, especially in brackets. Today the feed goes by position first, so this
is a change.

### A race in the wrong slot

**How it happens.** Say the app is started late, and the first race it sees is Round 2 Race 1. The
running order expects Round 1 Race 1. In qualifying the line-ups are the same every round, so the
pilots fit, and the race fills Round 1 Race 1 with no warning. Every race after it follows, and the
session stays a round behind for the rest of the day: the overlays name the wrong round, and the
last round still shows as to run after it has flown. The feed-gap warning doesn't catch it, because
it only notices a feed that stopped while the app was watching.

The other ways a race lands in the wrong place are caught already. A race whose pilots fit no slot
counts as the next one and raises a check that the pilots differ. A race flown out of turn finds its
own slot by its line-up.

**Prevention: the pilots, then the round number.** With the rule above, the late race's pilots match
H1 in every round, and the feed's round number picks Round 2, so it fills R2 H1. The running order
expected R1 H1, so a check says so: "R2 H1 ran when R1 H1 was due. Round 1 has no races, so the app
may have started late." Round 1 shows as skipped, for its results to be typed in. If the timing
system numbers rounds differently from the format, the same check fires on the first race, so the
offset shows at once instead of every race quietly landing a round out.

**Correction.** One race is moved from its slot's panel (Move…, below). A whole session out by a
round would take a dozen such moves while racing carries on, so moving one race should offer to move
the races after it the same way: "and the 11 races after it, one round later". A placement made by
hand is never redone by automatic matching.

### A final's runs

MultiGP's final (Chase the Ace, 7.9.2) runs the same four pilots again and again until one has won
twice; FAI's successive finals work the same way. Each run is its own slot, but nothing about the
pilots tells one run from the next, or a run from a re-run of it. Qualifying has the same pilots
every round too, but there the round number settles it. A final may have no such number.

On a feed, the only thing that separates the next run from a re-run is how the race director sets it
up in their timing system: a new race is the next run, and the same round and race number flown
again is a re-run. Either mistake changes who wins:

- **The next run taken as a re-run**, when the director flies the same race again instead of adding
  one. It replaces the run before it, so that run's win is lost and the final still shows undecided
  after someone has won twice. The replaced run is marked as replaced, so no check mentions it.
- **A re-run taken as the next run**, when the director sets the re-run up as a new race after the
  first attempt was finished. Both count, and the abandoned attempt's winner keeps a win. A re-run
  called before the race was finished never counts, so this only happens to a race stopped late.

What it needs: the final's panel lists every run in order, with each run's winner and any replaced
run, so a wrong count of wins shows at a glance; and a check whenever a run of a final replaces
another as a re-run, since a mistake there decides the event.

## The mock-up

A clickable mock-up on a made-up event, built and not kept in the repo. What its review
settled:

- **Moving a race starts from its panel.** Move… picks up the race, a bar names what is held ("the
  15:42 race (ZAP won)"), and a click on another race puts it there. The other sessions fold to
  their names meanwhile, so a long move needs no long scroll; clicking a folded session's name opens
  it, for the occasional move to another session. "Bring the races after it too" covers a late
  start.
- **Races and rounds are not dragged.** A handle on a chip or a round label looks like it moves the
  chip or the round, when it moves the race recorded in it, and explanatory text doesn't fix a
  control that looks like it does something else. Rounds can't be moved as a whole.
- **Which result counts is set on its card.** The counting card's pill says "Counts"; the others say
  "Count this". Each card links to its own full results.
- **A best guess shows its evidence**: the pilots in common, the race times place by place, and the
  two finishing orders side by side. The table must use the matcher's own tolerance for "same time",
  or it will highlight a difference the matcher accepted.
- **The shared switch component needs a ring.** Its track is the sheet's colour, so on a sheet or
  dialog the unselected option looks like plain text.
- **A right-click menu was considered and dropped.** At most it would be a shortcut built from the
  panel's actions.

## Open questions

- Apart from a final's runs, can the same line-up meet twice in a bracket, for example in double
  elimination? If so, matching by line-up needs a tie-break: the running order. Check against the
  FAI and MultiGP charts.
- A graph edit that removes a slot leaves its race counting nowhere, shown as a check. Is that
  enough, or should the edit say what it will orphan before it is made?
- **Two suggested changes to AGENTS.md:** a line at the top saying its rules are defaults with
  reasons, open to question; and the Program/format rule rewritten with its reason, or moved into
  the format design doc beside its context. If Program goes, its wording has to change anyway.

## Suggested order

1. **The check on a final's re-runs.** Small and independent, and it guards the race that decides
   the event.
2. **The fitting rule** above, with its checks.
3. **The slot's panel**: the feed's race, a typed-in result and which counts; a final's runs;
   moving a race to any session, with an offer to move those after it; the
   [Races view](#a-races-view); marks on chips; the leftovers panel with "Not a race".
4. **Sessions edited only on Format**, then Program removed. Best landed soon after step 3, so
   races aren't shown in two places for long.

## Where things are in the code

- Program: `frontend/src/pages/program.jsx` and `frontend/components/program/`. A race's results:
  `frontend/components/HeatResultsPanel.jsx`.
- Format's Sessions view and panels: `frontend/src/pages/format.jsx` and
  `frontend/components/format/` (`SessionPanel`, `SessionOverview`, `SessionSettings`, `RacePanel`,
  `ChecksPanel`).
- Slots: the `slots` table; `fillSlot`, `slotForFinishedRace`, `fillRaceSlot` and
  `listUnslottedRaces` in `server/services/raceStore/formats.js`; `slotForRace` in
  `server/services/formatEngine/schedule.js`; the counts-nowhere check in
  `server/services/formatEngine/checks.js`.
- Re-runs: `isRerunOfSameRound` in `server/services/raceStore/heats.js`. Counting a race by hand:
  `assignSlot` and `unassignSlot` in `server/services/formatService.js`, and `SlotRace` in the race
  panel. The feed-gap warning: `server/services/feedOutage.js`.
- Saved results: the `result_versions` table and the `v_current_versions`, `v_official_results`
  and `v_slot_*` views (migrations 44 and 65-67 in `server/db/db.js`);
  `server/services/raceStore/official.js`; the routes in `server/routes/slotResults.js`.
