# Program folds into Format

Ideas for review, from the maintainer noting friction between three admin pages:
Events, Program and Format. Two parts were built first: results hanging off the format's slot,
since moved onto races ([`../design/slot-races.md`](../design/slot-races.md)), and the navigation
([`../plans/dashboard-and-navigation.md`](../plans/dashboard-and-navigation.md)), where Program is
for now a link from the format's side column. The rest is below, and
[`../plans/program-into-format.md`](../plans/program-into-format.md) is how it gets built.

## Terms

Each term below means one thing in this doc.

| Term | Meaning |
|---|---|
| **Slot** | A place in the format where a race is meant to happen, named by session, round and race ("Qualifying R1 H3"). |
| **Line-up** | The pilots a slot expects. |
| **Race** | One recorded flight (a `heats` row). A slot holds one or more races; a re-run adds another. |
| **Timed race** | A race recorded by timing: our own race control or another timing system. |
| **Typed-in race** | A race whose whole results the race director typed in. It has no timing record. Stored as `heats.source = 'manual'`. |
| **Feed** | The live data from another timing system. |
| **Label** | The name the other timing system gives a race ("Heat 3/6"), kept on the race (`heats.label`). |
| **Fitting** | Putting a race from the feed into a slot automatically, by its pilots ([below](#fitting-a-feeds-races-to-slots)). |
| **Correction** | An edit to a timed race's results, such as a different crossing peak or an impossible lap time taken out. |
| **Counting race** | The slot's race marked Counts: the slot's result. |
| **Leftover** | A finished race in no slot and not marked Not a race. |
| **Marker** | The point in the running order that decides which slot is next. |
| **Run** | Only a final's numbered races (Run 1, Run 2), never a race in a slot. |
| **Repeat item** | Not a slot: an item at the end of a group that repeats (a final run until won, an open session), standing for races not made yet. |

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

With the slot as the unit, Format's chips already are the list of races, and Program's
remaining job, showing what didn't fit, is a check.

- **The slot's panel shows its races.** A raced slot, chosen in the strip on Race control, shows
  in the side panel its races and which one counts, with the counting race's short finishing order (position, pilot,
  laps, time), which fits the 340px panel.
- **Full results open on Race control** ([below](#the-strip-of-races-on-race-control)), at
  that race: its lanes or results table, lap times, typing results in, the history, penalties.
  The results table has eight columns, too wide for the side panel.
- **Warnings become marks on chips.** Program's row badges (check laps, penalties to enter) become
  small marks on the chip, so a race that needs attention stands out.
- **Every event has a format, and every session is a format session.** Every race should run
  under a format, even on a casual day; when something is hard to express in the graph, improve
  the graph. So nothing needs to work for an event without one. Sessions are then created and
  edited only on Format. Program's session form and Add session go, and race type moves into
  Format's session settings. The two events that predate formats, Moira 2025 (made to test the
  track map editor) and Abu Dhabi 2025 (a team relay, next point), get a format before Program
  goes or are deleted, whichever is less work.
- **Relays don't hold this up.** The graph has no team relay yet, and relay events come about every
  two years, so Program goes without waiting for one. Race type stays a session setting, so a relay
  event still runs live: the team shown under the pilot flying, relay stints, the overlays. Until
  relays are designed, their races count nowhere: on record, leftovers on Race control, with no
  standings. The relay design is a TODO item.
- **Results are typed in from the slot's panel**, in two ways ([A slot's races](#a-slots-races)): Correct
  edits a timed race's results, and Enter results by hand makes a typed-in race and puts it in
  the slot, replacing Program's Add race. Neither asks for a round or race number, as the slot gives them.

Program's other jobs:

- **A race's details aren't edited.** The race is the feed's record and is never changed, the slot
  names the race, and fitting goes by pilots, so Program's race form has no job left. A wrong detail
  is fixed by moving the race to the right slot.
- **"Not a race" replaces Delete**, for test laps the feed recorded during setup and the like. The
  race stays on record for debugging, and nothing else reads it: every reader that lists races,
  scores them or learns from them skips it, so the rule needs no list of readers to keep current.
  A race in a slot leaves it, as described under [A slot's races](#a-slots-races), and a slot left
  empty is to run again. It is neither a leftover nor a race a re-run can match. The race being
  flown can't be marked; what already happened live, a commentary line or an overlay, stays
  happened. Undo is in a folded "Not races" list under the leftovers on Race control, and makes the
  race a leftover again rather than putting it back in its slot. Built
  ([`../design/slot-races.md`](../design/slot-races.md), and on Race control
  [`../design/race-control.md`](../design/race-control.md)): the race recap and
  Judging's queue skip it, and the lap-time prediction's lap 1 allowance learns from the slots,
  which it has left.
- **Moving a race can reach any session.** Fitting already searches every session; Move… covers the
  rare race that still lands in the wrong one.
- **A race that counts nowhere**, a leftover, is any finished race at the event that is in no
  slot and not marked Not a race: no session filter and no matching of numbers. Leftovers have their
  own panel on Race control ([below](#the-strip-of-races-on-race-control)); Format keeps only the
  check that some count nowhere, linking there.

Considered and set aside: a third view on Format listing every race that ran, like Program's tree.
The chips already are that list, and a hundred of them fit on one screen, which Program's tree
doesn't manage.

## The strip of races on Race control

Built ([`../design/race-control.md`](../design/race-control.md), "The strip of races"). Chosen after clickable mock-ups of three ways to reach a race: full results in a sheet over
Format's sessions, a third view on Format (Races) with a strip of the event's races over one race,
and that strip on Race control. Race control already shows one race at a time, the one running or
one it ran (`?heat=<id>`), reached today from Program's "Open on Race control" and the link after
Finalise. The strip goes above that race and chooses which one it is.

- **Each page answers its own question.** Format says what is meant to run (Canvas and Preview,
  [below](#formats-views-canvas-and-preview)); Race control what ran and what is running, and runs
  it. A chip on Format links to its race there, and Format grows no third view.
- **One place shows a race.** A race on our own timing has two detailed views today, Program's
  results panel and Race control's timeline and table; this leaves one.
- **Now is the live race**, its lanes filling in. Any other race shows its lanes as recorded, with
  a way back to the live race in the side panel in place of "Back to the race being run". A race
  still to run shows its line-up, or says it waits on earlier races.
- **The side panel holds the race's slot**: its heading, which race counts, Correct, Enter
  results by hand, Move…, Take out, Not a race, its checks, a short finishing order and the changes made to it.
- **Leftovers have a panel of their own** in the side column, shown only while there are any, so
  they can't hide at either end of a long strip: each race by the time it ran, with its winner.
  The strip stays one item per slot. A leftover opens below the strip like any past race, with no
  item lit, and the side panel then shows its best guesses with their evidence, Match, Move… and
  Not a race.
- **Under another timing system** the page has no lanes, as that system sends laps, not signal
  strength: the race below is its results table, corrected by typing. Race control is hidden from
  the nav under a feed today, so the page shows then, named Races in the mock-up.

The mock-ups settled two worries: the three bands stacked above a race (the strip of races, the
time axis, the whole-race overview) read clearly enough, and the page changing between a live
race, a past one and one not yet run is fine.

Set aside: the Races view on Format. It worked, but put what ran on the page that says what is
meant to run, and left a race our timing ran with two detailed views. Without its side column the
layout changed on switching to it from the other views.

### The strip

- **The strip goes by race order, not the clock.** Races still to run have no time, and the breaks
  between sessions would spend width saying nothing. It is grouped by session, with a mark at each
  round, and covers the whole event, those still to run included.
- **One item per slot**, a set width, so labels stay readable and a long event scrolls sideways. A
  slot holding several races is one item; the side panel lists its races.
- **An item shows the race's code alone** ("H3", "Run 2"). A mock-up tried the winner under it,
  and the code was enough.
- **The strip heads the race, not the side panel**: it switches what is under it, as tabs do.
- **The strip shows exactly the running order's slots**, each in the state the server assigns
  and with the chip's look for it: raced, next, ready, waiting for its pilots, skipped, won't run
  (the session was stopped), runs only if needed, not needed. A check on a race adds a mark, as
  on its chip. Nothing is guessed ahead: an open session or a final run until won gains its next
  slot when it is due, as the chips do today.
- **A repeat item ends a group that repeats**, after its last slot, with the `IterationCw` icon:
  "Race repeats until someone has won twice" for a final run until won, "Round repeats until the
  session is stopped" for an open session. The server puts it in the running order, and it goes
  when the final is decided or the session stopped. It opens no race, and the arrow keys step
  over it. Format's chips end the same way, so the two agree.
- **Jump to now**, to the race running or due next, which the server names as it does for the race
  bar. The strip opens there. The current session's name stays pinned at the strip's left edge
  while it scrolls.
- **Previous and Next, and the left and right arrow keys, step through the races**, for going
  through results one after another. In the mock-ups this held up over many results in a row.

**It is not the race bar.** The race bar is the app's controls, on every page so a race can be
stopped or re-run from wherever the race director is, mid-edit on a pilot's callsign, say. The strip
only chooses what its page shows, so it sits on the page's own surface, heading the race it
switches, as tabs head what they switch, and doesn't read as a second bar for the whole app.

**Reuse.** Judging also picks a race. The same strip there would give the app one way of saying
"this race".

**Tried in the app before Program goes**, in place of two more mock-ups: editing a past race's
results, under our own timing and under a feed, and a 50-lap race on the virtual LapRF. The page
reuses views that exist, Race control's timeline and table and Program's results panel, so the
real thing is the better test, and anything that doesn't work well is fixed before step 5.

## Format's views: Canvas and Preview

Built ([`../design/race-control.md`](../design/race-control.md), "Running the event").
Format's two views become **Canvas**, first, and **Preview**, renamed from Sessions: the format is
designed on the canvas, and Preview shows what it will run. Preview only shows: the sessions, rounds
and chips in running order, a race's line-up in the side panel, and a dry run, which keeps the next
race in view there. Whatever does something goes where its job is:

- **Running the event goes to Race control**, beside the slot's races and their actions (above).
  A race still to run, chosen in the strip, has **Run this next** in its side panel, or **Put it
  back in order** on the race moved up, still only in the active session. A session's name in the
  strip, its group's heading or the current session's name at the left edge, opens the session in
  the side panel: Active or **Set active**, **Stop after this round** and **Stop now** or **Carry
  on**, and where it stopped. The strip shows what each did: a pin mark on the race moved up, "won't
  run" on a stopped session's races. Preview and the canvas's session panel say which session is
  active and where one stopped, as text.
- **A locked line-up whose arriving pilots changed is settled on Race control.** A line-up locks
  by hand or when its first race starts; if the ranking above it then moves (a corrected result, a
  penalty, another race made to count), it doesn't reshuffle but shows who is now in and out. The
  race still to run that uses it gets a check mark in the strip, and its side panel shows the change
  with **Use the new line-up** (only while no race has run with it) and **Keep this one**. It is
  decided on race day, about a race still to run, usually after a correction made on Race control.
  The canvas's draw panel and Preview say "Changed since it was locked" as text, and Format's check
  links to Race control.
- **Line-up work stays on the canvas**, in a draw's panel, where it already is: hand picks, Lock,
  undoing hand changes, and a pilot's Move, Withdraw and Put back. Preview shows the line-ups
  without them.

Preview's chips keep the running order's states, in the looks the strip shares. A dry run is
shown by them, and half of them (waiting for its pilots, runs only if needed, not needed) say how
the format behaves rather than how far it has got. The rename touches the `/format/sessions` route,
the guide and the tests.

## A race's session

Decided, not built. A race is stored under the session that was active when it flew, and that is
all its session says. Where a race counts is read only from the slot it fills, which fitting may
find in any session. Nothing on screen groups races by the session they were stored under; the
best-guess panel can show it as evidence ("recorded while Qualifying was active").

The stored session keeps one working job: matching a race from another timing system to the row
already holding it. That system sends no id of its own, only its round and race numbers and, once
the race has started, its start time. The start time is matched across the whole event; before the
start, the numbers are matched in the active session, as that system's numbers repeat from one
session to the next.

Set aside: moving a race's session with its slot, which edits the race record, chases every
re-fit, and could put two races numbered alike in one session; and dropping it, as the matching
above would need it back in another form.

## What a race is called

Built ([`../design/slot-races.md`](../design/slot-races.md), "What a race is called"). A race is
named by the timing that ran it:

- **Under the feed**, by its label from the other timing system ("Heat 3/6"), in commentary,
  overlays and admin pages alike. At such an event that system's names are what the pilots see,
  on its screens, in the pits and from the race director, so ours match them.
- **Under our own race control**, and for a feed race whose label hasn't arrived yet, by its
  slot's name.
- **A leftover with no label**, by its start time ("the 15:42 race").

The chips and the strip show slot codes, as they show slots, not races. The server publishes a
race's name in three forms: the short form ("R1 H3") for pages, the full form ("Round 1, Heat 3
of 6") for commentary, and the line-up's own name ("Heat 3", "A Final") for graphics, which show it
beside the round as they did before. A group run more than once is named in full with its race ("A Final,
race 2"), as each run is a race, and a bracket race with its stage after its title ("Race 5,
winners round 2"): one rule for finals and brackets. A feed label is said with "/" as "of", so
the voice doesn't read "Heat 3/6" as a fraction. Pages show the name the server sends and
never read `heats.label` themselves.

Before the feed has sent the next race, commentary has only its slot's name, so one race can be
"Up next, Round 2, Heat 1 of 6" and then "Heat 3/6: ZAP wins". Both are right, and the second
matches the pit board.

Set aside: naming every race by its slot, which would announce names the pilots can't match to
what their timing system shows; a setting to choose, a switch nobody knows to look for over a
choice the rule makes; saying a final's runs "round 2", as the Format page's rows call them, and
a bracket race's stage before its number; and graphics showing the slot's short or full name in
place of the round.

## Fitting a feed's races to slots

Built ([`../design/slot-races.md`](../design/slot-races.md), "A race from another timing system").
Race control carries its slot from the start
([`../design/timing-paths.md`](../design/timing-paths.md)), so this is for races from another
timing system. Line-ups at an event are copied from that system's, so the pilots in a race should
match one of ours exactly, which makes them the strongest evidence.

1. **Pilots first.** A race goes to the slot whose line-up matches who flew, searching the races
   still to run in every session, not just the active one. Forgetting to switch the active session
   is probably the commonest real mistake; this way a bracket race flown while Qualifying is still
   active finds its own slot, with a check: "R5 ran while Qualifying was active". Only slots whose
   pilots are known are searched (ready, or next), never a provisional line-up still following a
   ranking: with eight pilots in two fixed heats, the A final's provisional line-up can be exactly
   heat 1's, and the two would match the same race. Today's code already searches only these.
2. **When several slots share that line-up**, the round number picks the round where it tells them
   apart (qualifying, where the same heat comes round every round). Otherwise the race takes the
   first of them in the running order (the runs of a final; see [A final's runs](#a-finals-runs)).
   This comes after the re-run rule (below) and the round number: ahead of the re-run rule, a
   re-run of run 1 would fill run 2; ahead of the round number, a late start's R2 H1 would quietly
   fill R1 H1 ([A race in the wrong slot](#a-race-in-the-wrong-slot)).
3. **The running order is the expectation.** The next race should be the running order's next. When
   the evidence puts it somewhere else, it goes there, with a check saying so.
4. **When the pilots match no line-up**, for example after a substitution, the race takes the next
   slot in the running order, with the check that the pilots differ, as today.

A bracket can bring one line-up together twice: in FAI's 16-pilot chart, race 1's four pilots can
all reach the final, first and second by the winners' side, third and fourth by the losers'. It
needs no tie-break, as the two are never both still to run with their pilots known: each pilot
follows one path through a bracket, so the later race takes those pilots from the earlier one's
results and waits on it.

Race names ("Heat 3/6", "Bracket (Winners) 1-1") are never used to fit: a timing system's pattern
for them can't be relied on, especially in brackets. The re-run rule only asks whether a race's name
is the same as the race before's, which needs no pattern. Today the feed goes by position first, so this
is a change.

### Re-runs

Built ([`../design/slot-races.md`](../design/slot-races.md), "A race from another timing system").
Re-runs are rare, one or two races in a hundred, so the running order and fitting come first, and a
race is taken as a re-run only when it comes straight after its attempt. A race is a re-run of the
race before it, the newest race in a slot, timed or typed in, when its pilots are that slot's
line-up and either:

- they aren't the next slot's line-up, or
- they are, and the timing system shows it as the same race as the race before: the same label
  and the same round and race numbers, each compared where both races have one. With neither to
  compare, it is the next race.

It then joins that slot, whichever session it was stored under, so a race director who switches
session between an attempt and its re-run still gets one slot. Anything else is fitted by the rule
above. The line-up compared is the slot's, not the attempt's, so a race started without a pilot who
had just been moved into it, then flown again with them, is taken as the re-run it is.

The pilots are both the race before's and the next slot's in a qualifying of one heat, in a final's
runs ([below](#a-finals-runs)), and when the last qualifying heat and the first final have the same
pilots. The label and numbers decide then. The label is the timing system's own, as it sent it:
"A Final Race 1" flown again keeps its name, and the next run is "A Final Race 2". A typed-in race
has no label and carries its slot's round and race numbers, so the timing's own record of a race typed in during a
feed outage, arriving straight after it, joins its slot.

Other signs of a re-run raise a check and move nothing: a race numbered like a race already in a
slot in the session both were stored under, such as a re-run flown after other races, or a late
record of a race typed in earlier: "Numbered like R1 H3, which has run. Count it as a re-run of R1
H3?" Numbers are compared only within a session, as a timing system may number each session from
1. Our own race control knows when a race is flown again and needs none of this.

Set aside: taking any race whose numbers and pilots match a race already in a slot, in any session,
as its re-run. Under a timing system that numbers each session from 1, an A final with exactly the
pilots of qualifying heat 1 would replace that heat's first result.

### A slot's races

Results are never typed into a slot. They always belong to a race, and a race to a slot.

**Which race counts.** A slot keeps every race that has filled it, and exactly one is its counting
race. By default the newest counts, by when it arrived: when the timing sent it, or when a typed-in
race was saved. Count this on another race picks it by hand, and the slot shows that the default
has been overridden. A pick by hand holds: a newer race joins the slot without taking Counts, with a
check: "A newer race arrived for R1 H3. The race picked by hand still counts." Count this on the
newest race is a pick by hand too, and holds the same way: the race director may be expecting a
race that then doesn't come in the way they thought, and the app doesn't second-guess what they
chose. When the counting race leaves the slot (moved, taken out or marked Not a race), the default
takes over again, and the newest race left counts. The panel lists the counting race first, then
the rest newest first. So the designed fix for a final's next run taken as a re-run, moving it on,
brings back the race it replaced.

**Two ways to type results:**

- **Correct**, on a timed race, starts from its recorded results: a different crossing peak, an
  impossible lap time taken out. Corrections are versions of that race's results, the newest
  counting, with their history and restore as today. A correction always moves with its race, and
  is taken out with it.
- **Enter results by hand**, from any slot's panel, empty or not, makes a typed-in race and puts
  it in that slot. Its results start as a blank sheet with the slot's line-up, and it takes the
  slot's round and race numbers. It is for a race the timing recorded nothing for, or recorded the wrong race in its
  place. As the newest race it counts, unless a pick by hand holds. It stays in its slot when other
  races are moved out: when a timed race in the wrong slot is moved to its own, the typed-in race
  for that slot stays. Fitting never moves a typed-in race.

**A typed-in race and a timed race that disagree.** A slot holding both, with different finishing
orders, gets a check, as they should be two records of one flight. Two timed races in a slot are
an attempt and its re-run, which are expected to differ, so they raise none.

**Checks that may need no fix.** Most checks go when their cause is fixed, as the server works them
out again after every change, and they stay that way. A check whose cause can rightly stand gets a
**Dismiss** button. The two above are such checks: the race director looks, and the counting race
is right. So is a race that ran while another session was active, which stays history once the
race is in its slot. A check with a fix has no Dismiss: pilots who differ from the line-up go when
the line-up is corrected, and a leftover goes when it is placed or marked Not a race. A dismissal is
recorded on the server against what the check is about, so the check goes in every browser; it
comes back if that changes again, such as another race arriving or a different race counting. The feed-gap warning's
"Checked" button becomes Dismiss to match, as a button names its action.

**The marker.** Next is the first empty slot after the marker. A typed-in race counts as raced
wherever it is, and moves the marker when no race comes after it in the running order, so a timer
that fails mid-session leaves the order going on as results are typed in. A missed race typed in
late, with races after it, leaves the marker where it is, so a race skipped on purpose between
doesn't come back. A timed race moves the marker to itself, as today, so after a race flown out of
turn by mistake the next race flown brings the order back. The exception is a pinned race (Run this
next): it is a detour, filling its slot and leaving the marker where it was, so a missed R1 H3
flown again on R3 H4 is followed by R3 H5.

A slot held one race until step 1b of the plan, with "replaced" worked out from matching numbers,
so moving a re-run on left its slot empty, as if never flown, and the race it replaced counted
nowhere and was missing from the leftovers. The slot now keeps every race, the newest counting
unless one is picked, and the marker rule above is built
([`../design/slot-races.md`](../design/slot-races.md)).

**Typed-in results belonged to the slot** until step 1a of the plan moved them onto races
([`../design/slot-races.md`](../design/slot-races.md)), and stayed there when a race moved
out. That was built so a result imported from the results website could fill a slot no race of ours
reached, without a placeholder race; the import has left the public app, and a typed-in race covers
a missed race. Moving results onto races re-keys `result_versions` to races, rebuilds the `v_slot_*`
views, puts the result routes back on races, turns each typed-in result standing alone in a slot
into a typed-in race, and rewrites that design doc.

Program's Add race makes a typed-in race with numbers and pilots but no results, which today are
saved on the slot it is counted in. The migration moves a slot's typed-in results onto the
typed-in race in it, making it complete. A typed-in race in no slot holds no results, so it is
deleted; one that does hold results becomes a leftover instead. Every `manual` race is handled
alike: an earlier migration also marked `manual` the older races with no start time, a feed race
announced and never flown among them, and none of them has a timing record either. Until step 1b
a typed-in result didn't move the running order, and a pinned race moved the marker to itself, so
the first empty slot after it came next, a race skipped on purpose included.

### A format edit that would empty a slot

A slot has raced when it holds a race, timed or typed in. An edit that would remove such a slot or
change its line-up's pilots is refused with the reason, as edits over a race are today ("Qualifying
has raced in round 5, so it needs at least 5 rounds"), so nothing is left orphaned. To go ahead, its
races are taken out first: **Take out**, a race action beside Move… and Not a race, makes a race a
leftover with its corrections. Ending a session early is Stop, not an edit, so this is for a format
restructured after racing, which is rare.

Set aside: warning and doing it in one go. A confirm clicked by mistake on a bracket that has raced
would leave 30 leftovers to match back one at a time, as restoring the old format version brings
back the slots but not the races in them.

Today a slot filled by a typed-in result alone doesn't count as raced, so its group can be removed,
orphaning the result where nothing shows it.

### A race in the wrong slot

The prevention and its check are built ([`../design/slot-races.md`](../design/slot-races.md));
the correction, Move… with the races after it, is built on the server
([`../design/slot-races.md`](../design/slot-races.md), "Moving a race"), its page to come.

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
expected R1 H1, so a check says so: "R2 H1 ran when R1 H1 was due: 6 races are now skipped." Round
1 shows as skipped, for its results to be typed in. If the timing system numbers rounds differently
from the format, the same check fires on the first race, so the offset shows at once instead of
every race quietly landing a round out.

The check fires whenever the order skips races, however it came about: a late start, or a race whose
pilots happen to be the line-up of a slot far ahead, which would otherwise leave every race between
skipped, and the race really due, flown next, unable to find its own slot. It has Dismiss, as a skip
can be deliberate. A race moved back, or marked Not a race, takes the marker with it, so the order
goes on from where it was. Set aside: limiting how far fitting looks, such as the current round only,
which would rule out the late start it is for.

**Correction.** One race is moved from its slot's panel (Move…, below). A whole session out by a
round would take a dozen such moves while racing carries on, so moving one race should offer to move
the races after it the same way: "and the 11 races after it, one round later". The same way means
the same number of places in the running order, a round or a single race: a substitute whose
pilots fit no line-up can put one race a heat early, and every race after it follows. Each slot's
races move together. A placement made by hand is never redone by automatic matching.

### A final's runs

MultiGP's final (Chase the Ace, 7.9.2) runs the same four pilots again and again until one has won
twice; FAI's successive finals work the same way, and tiered finals run each final a set number of
times on points. This section covers every final whose line-up races more than once, in either
running order. Run one group at a time (D1 D2 D3 C1…), a tiered final's runs come back to back as
Chase the Ace's do; taking turns (D1 C1 B1 A1 D2…), a re-run follows its own attempt with other
finals between, so it is harder to mistake, but the check below costs nothing there. Each run is
its own slot, but nothing about the
pilots tells one run from the next, or a run from a re-run of it. Qualifying has the same pilots
every round too, but there the round number settles it. A final may have no such number.

On a feed, the only thing that separates the next run from a re-run is how the race director sets it
up in their timing system: a new race is the next run, and the same round and race number flown
again is a re-run. Either mistake changes who wins:

- **The next run taken as a re-run**, when the director flies the same race again instead of adding
  one. It joins the slot of the run before it and counts in that race's place, so that race's win
  is lost and the final still shows undecided after someone has won twice. A slot's other races
  count for nothing, so no check mentions it.
- **A re-run taken as the next run**, when the director sets the re-run up as a new race after the
  first attempt was finished. Both count, and the abandoned attempt's winner keeps a win. A re-run
  called before the race was finished never counts, so this only happens to a race stopped late.

What it needs: the final's panel lists every run in order, with each run's winner and the other races in
its slot, so a wrong count of wins shows at a glance; and a check on every re-run, whenever a slot
gets a second timed race, since a mistake in a final decides the event. It is raised on every
re-run, not only a final's, as a final is only a label in the format graph, and re-runs are rare
enough that a check on each costs little. A race re-flown on purpose needs no fix, so the check has
Dismiss, as the two under [A slot's races](#a-slots-races) do. The check is built (`rerun`); the
final's panel is not.

## The mock-up

A clickable mock-up on a made-up event, built and not kept in the repo. What its review
settled:

- **Moving a race starts from its panel and stays on Race control.** Move… opens a picker over
  the page listing every slot that can take the race, closest line-ups first or in running order,
  with a search by race or pilot. Each row shows the slot's line-up with the pilots in common
  picked out, and Put here. "Bring the races after it too" covers a late start. **Match** on a
  leftover's best guess puts it in that slot in one click, with Undo.
- **A move can reach a round not listed yet.** An open session lists only the rounds run so far
  and the next, so for one the picker also offers the round after the last listed, and the race's
  own round when that is further. A race moved there lists that round, so moves can go on one
  round at a time. Set aside: clicking the repeat item to add a round of slots, which would have to
  be stored, would leave an empty round showing as to run until the session is stopped and need a
  way to take it off again, and would turn the repeat item from a marker into a control.
- **A move can change what counts, and says so first.** A slot a moved race goes into may already
  hold a race that isn't moving, such as one typed in. The moved race joins it, and the newest
  counts as usual: the move is the race director's own choice, unlike the app changing a pick by
  itself. Before Put here, the picker lists what the move would change, worked out on the server:
  each race that moves ("Heat 3/6: R1 H3 → R2 H3"), each slot whose counting race changes or
  doesn't ("R2 H3: the moved race will count in place of the race typed in"), where the running
  order goes on ("Next race becomes R3 H1, was R2 H4"), and a pick by hand dropped because the slot
  joined has its own. A move has Undo, putting every race back with its pick and the marker. Set
  aside: refusing a move into a slot holding a race that isn't moving, which would make the race
  director clear each one first. Set aside after a second
  mock-up: Move… taking the race to Format's chips, held there with the other sessions folded, as it
  left the page the race is on, and Format's chips now only show.
- **Races and rounds are not dragged.** A handle on a chip or a round label looks like it moves the
  chip or the round, when it moves the race recorded in it, and explanatory text doesn't fix a
  control that looks like it does something else. Rounds can't be moved as a whole.
- **Which race counts is set on its card.** The counting card's pill says "Counts"; the others say
  "Count this". Each card links to its own full results.
- **A best guess shows its evidence**: the pilots in common, the race times place by place, and the
  two finishing orders side by side. The table must use the matcher's own tolerance for "same time",
  or it will highlight a difference the matcher accepted.
- **Best guesses are the top of Move…'s list**, its first three, so Match and Move… never disagree
  on which slot is likeliest. One ranking, among the slots that can take the race (their pilots
  known), by in turn: the pilots in common with the slot's line-up, an exact match first; an empty
  slot, or one holding only a typed-in race, before one holding a timed race, which is likely its
  own flight; a typed-in race in the slot that agrees with this one, the race director having
  typed in this very flight during an outage, which tells apart rounds whose line-ups repeat; and
  nearness in the running order to where the race flew, by the races flown just before and after
  it. Built, with the rule below ([`../design/slot-races.md`](../design/slot-races.md), "Where a
  race can go by hand"), and on Race control's Move… and best guesses
  ([`../design/race-control.md`](../design/race-control.md)).
- **A typed-in race agrees with a timed one** when they have the same finishing order, each pilot
  the same number of laps (none for a pilot who didn't start), and each pilot's race time within
  0.1 s. Typed-in times are copied from a screen or the pit board to the hundredth or tenth, and two
  different flights of the same pilots don't land every pilot within a tenth. Lap times aren't
  compared, as a typed-in race may have credited laps with no time. The evidence table marks a time
  as different by the same rule, as the server sends it.
- **The shared switch component needs a ring.** Its track is the sheet's colour, so on a sheet or
  dialog the unselected option looks like plain text.
- **A right-click menu was considered and dropped.** At most it would be a shortcut built from the
  panel's actions.

## Suggested order

1. **A slot's races, and typed-in results on races**: several races to a slot with one counting
   and a pick by hand holding, Correct and Enter results by hand, typed-in races, the marker rule
   with a pinned race as a detour, a slot holding any race counting as raced, and the two checks
   with Dismiss. The rest stands on this.
2. **Re-runs, and the check on every re-run**, which guards the race that decides the event.
3. **The fitting rule** above, with its checks.
4. **The slot's panel**: which race counts and its corrections; a final's runs; moving a race to any
   session, with an offer to move those after it; Take out; the
   [strip on Race control](#the-strip-of-races-on-race-control); marks on chips; the leftovers
   panel with "Not a race".
5. **Sessions edited only on Format**, Moira 2025 and Abu Dhabi 2025 given formats or deleted,
   then Program removed. Best landed soon after step 4, so races aren't shown in two places for long.
6. **[Format's views](#formats-views-canvas-and-preview)**: Canvas first, Sessions renamed Preview
   and only showing, its running controls on Race control. Needs the strip from step 4.

Before step 2: [what a race is called](#what-a-race-is-called), as its own change. The re-run rule
compares labels, so a race's label must first hold only what the timing system sent.

## What removing Program touches

Step 5's list, so nothing is left pointing at a page that is gone. Done; the plan's step 5 says
where it departed.

- **The page:** `frontend/src/pages/program.jsx`, its route in `App.jsx`, and
  `frontend/components/program/`. `HeatResultsPanel.jsx` and `PenaltyChecklist.jsx`, whose jobs
  (a race's results, penalties still to enter) move to Race control's side panel; Judging's
  decision panel keeps the results route.
- **Links and text pointing at it:** "Program: the races that have run" in `FormatHeader.jsx` and
  `TemplateForm.jsx`, "the session stays on Program" in `SessionSettings.jsx`, and the `program`
  page link in `dashboard/Readiness.jsx`, which no check uses.
- **Server:** the routes only Program calls, `POST`/`PUT /api/heats` (Add race, the race form) and
  `POST`/`PUT /api/sessions` (the session form; Format makes sessions through
  `formatService.js`), each also out of `server/routes/access.js`, `docs/design/logins.md` and
  `docs/openapi.yaml`. What exists only for Program's tree in `raceStore/heats.js`: its pilot and
  lap counts, row badges and creating a race by hand. Comments naming Program in `history.js`,
  `official.js`, `formats.js`, `databaseState.js` and `raceIngest.js`.
- **`session.programName` becomes `session.sessionName`**, the session's name for the overlays,
  beside `session.name`, the feed's class name ("Pro"). Six overlays read it. Its own rename commit,
  with no change in behaviour.
- **Tests:** the Program test in `e2e/navigation.spec.js`, and the server tests of the removed
  routes, taken out as a change of their own that lists each.
- **Docs:** AGENTS.md's rule on the format and Program, which stays in AGENTS.md, as it says which
  page a feature belongs on, and becomes: "**Format and Race control answer different questions:**
  Format says what is meant to run; Race control shows what ran and what is running, and runs it. A
  race counts by filling a slot, and one in no slot is a leftover on Race control. Each race is
  shown in one place, so two pages never show it differently." ("And runs it" waits for step 6.)
  The user guide's tutorial, how-a-format-works, Format reference, glossary and reference index;
  the docs that mention Program, `architecture.md`, the design docs, `dev-notes.md` and
  `README-TESTERS.md` among them; and the TODO entry.

`electron/staging/` is a build copy and regenerates.

## Where things are in the code

- Program: `frontend/src/pages/program.jsx` and `frontend/components/program/`. A race's results:
  `frontend/components/HeatResultsPanel.jsx`.
- Race control, where the strip goes: `frontend/src/pages/race-control.jsx`.
- Format's Sessions view and panels: `frontend/src/pages/format.jsx` and
  `frontend/components/format/` (`SessionPanel`, `SessionOverview`, `SessionSettings`, `RacePanel`,
  `ChecksPanel`).
- Slots: the `slots` table; `fillSlot`, `slotForFeedRace`, `fillRaceSlot` and
  `listUnslottedRaces` in `server/services/raceStore/formats.js`; `slotForRace` in
  `server/services/formatEngine/schedule.js`; the counts-nowhere check in
  `server/services/formatEngine/checks.js`.
- Re-runs: `rerunSlot` in `server/services/raceStore/formats.js`. Counting a race by hand:
  `moveRace` and `takeOut` in `server/services/formatService.js`, and `SlotRace` in the race
  panel. The feed-gap warning: `server/services/feedOutage.js`.
- Saved results: the `slot_races` and `result_versions` tables and the views over them (migration
  79 in `server/db/db.js`); `server/services/raceStore/official.js`; the routes in
  `server/routes/raceResults.js`.
