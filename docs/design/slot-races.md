# A slot's races

How a race's result is stored, which race counts in a slot, which fills move the running order,
and what a race is called, as decided and built. What was turned down is at the end.

## The model

A **slot** is a place in the event's format, worked out from its graph ("Qualifying, Round 2,
Heat 3, these four pilots"), keyed by event and slot key. A **race** is a row of `heats`, of one
of two kinds:

- a **timed race**, recorded by the timing feed or by race control, with its record in `laps`
  and `results`;
- a **typed-in race** (`heats.source = 'manual'`), a result typed in for a race the timing
  missed, which has no record of its own.

A race holds its saved versions (`result_versions`, keyed by race): `manual` (typed in) and
`feed` (the feed's record chosen again). **What a race shows** is its newest version, else its
own record.

A slot keeps every race put in it (`slot_races`) and says which one counts:

```
Slot R2 H1
 ├─ the 11:50 race   timed; one lap corrected by hand
 ├─ the 11:58 race   timed; its re-run
 └─ Counts           the 11:58 race, as it shows
```

**What a slot counts** is its counting race, as that race shows it. The counting race is the race
picked by hand (`countsByHand`), else the slot's newest, the highest race id: a timed race's row
is made when the timing first sends it, a typed-in race's when it is saved.

## The rules, and why

- **A race keeps its result.** A correction belongs to the race it corrects, and goes with it if
  the race moves to another slot.
- **A slot keeps every race that filled it.** A re-run joins the slot of the race it re-ran and,
  as the newest, counts; the attempt stays beside it rather than becoming a leftover. A race is in
  one slot at most, so putting it in another takes it out of the first.
- **Count this holds.** A race picked by hand counts, on an older race or on the newest, until
  another race in the slot is picked or it leaves the slot. A newer race joins without counting;
  nothing else clears a pick, as the race director may be waiting for a race that then doesn't
  come the way they thought. Count it as, from a check, moves a race to the slot
  and picks it there.
- **Taking a race out** takes any of the slot's races out, with its pick; when it was the one
  counting, the newest race left counts in its place.
- **Not a race** (`heats.notARace`) is for a race that wasn't one, such as test laps the timing
  system recorded during setup. The race stays on record and leaves its slot as when taken out,
  and nothing that lists races reads it: it is no leftover, nor the last race to finish, nor a
  later race that has started, and flags raised on it leave Judging's queue. Whatever scores
  races or learns from them reads the slots, which it has left. The race being flown can't be
  marked, as what it did live already happened; the race being flown, in turn, isn't passed over
  for a newer race marked Not a race, as that one has finished. Undo leaves it a leftover rather
  than putting it back in its slot.
- **Which fills move the running order.** Next is the first empty slot after the marker, the
  fill with the highest `seq`. A timed race moves the marker to itself, so after a race flown out
  of turn the next race flown brings the order back. A pinned race (Run this next) is a detour:
  it gets no `seq`, and the order goes on from where it was, so a missed R1 H3 flown when R3 H4
  was due is followed by R3 H5, and race control's race after it says so. A typed-in race moves
  the marker only when no slot after it in the running order holds a race: results typed in as a
  dead timer's races fly keep the order going, and a missed race typed in late doesn't bring back
  races skipped on purpose.
- **The feed's record is never changed.** Nothing writes to a race's `results` or `laps` once the
  feed has finished it. Every hand change, from one lap to a whole result, is a `manual` version
  on the race, typed from a copy of what it shows. That keeps an audit trail, and the original
  data for debugging.
- **A typed-in race wasn't flown at a time we know.** Its row is made when it is saved, so its id
  and `finishedAt` say nothing about when it flew. Whatever asks what flew last passes it over:
  the race being flown, the last race to finish, whether a later race has started, a pilot's last
  lap, and the order of a pilot's races for the lap prediction, where typed-in races come first.
- **A race the timing missed is typed in on its slot** (Enter results by hand), never as a
  loose race: it gets the round and race numbers race control would give the slot, the next run
  number for them, and its result as its first version, and it joins the slot as its newest race.
  Typing in is refused for a slot whose pilots aren't known, or that won't run.
- **The feed never writes to a typed-in race.** A timing record with the same session and numbers
  makes the next run, as it does after a finished race. A race set up by hand with no result yet,
  as the old Add race made and a database may still hold, is different: the feed lands on
  it, and it becomes a timed race, so what flew counts as flown.
- **A typed-in race has no timing feed** to go back to, so "use the timing feed" is refused for
  one, and its history has no feed entry.
- **A slot's results that had no race got a typed-in race** in migration 79, in the session of the
  frame holding the slot's group, with no round or race number. Its fill has no `seq`, so it
  doesn't move the running order: "what runs next" goes on from the slot a timed race filled last.
- **A race in no slot counts for nothing.** Every race runs under a format, so its record stays,
  viewable and correctable, but no event figure reads it. The one exception is the race being
  flown: a race fills its slot at the checkered, so the event's newest timed race counts until it
  finishes, or the live figures would lose it while it runs. A race left unfinished stops counting
  once a later one starts. Two events predate formats and count nowhere: Moira 2025, made only to
  test the track map editor, and Abu Dhabi 2025, a team relay the graph can't run yet. Race
  control lists the races in no slot and places them; Format's checks hold one for all of them,
  `unassigned`, saying how many and linking to the oldest there.
- **Penalties stay on the race,** as they are about what happened in it; judged scoring applies
  them to what the race shows.
- **Slots must stay stable when the graph is edited.** A slot is named from its group, round and
  line-up, and its races hang on that name.

This is the reason behind AGENTS.md's "Format and Race control answer different questions": the
races are the record and are never changed, while the slots are a view of them that can change,
plus the choice of which counts.

## A race from another timing system

Race control's race carries its slot from the start ([`timing-paths.md`](timing-paths.md)). A
race from another timing system is placed by one rule, live and at the finish, so it is scored
live in the slot its checkered then fills. In order:

1. **A race already in a slot keeps it,** as the checkered comes again whenever the timing system
   amends a race. A race is fitted only at its first finish: one that finished before and is in no
   slot stays out, so a race taken out by hand, or marked Not a race, isn't put back when the
   timing system amends it.
2. **A re-run joins the race before.** The race before is the newest race in a slot, timed or
   typed in, the highest race id but this one. A race is its re-run when its pilots are that
   slot's line-up, as the slot stands now, and either:
   - they aren't the next race's line-up, or
   - they are, and the timing system shows it as the race before: the same label, and the same
     round and race numbers, each compared where both races have one, with at least one compared.

   It joins that slot whichever session it was stored under, so a race director who switches
   session between an attempt and its re-run still gets one slot. The slot's line-up is compared,
   not the attempt's pilots, so a race started without a pilot just moved into it, then flown
   again with them, is the re-run it is.
3. **Otherwise the pilots pick the slot, anywhere in the event.** The races searched are those
   still to run whose pilots are known (ready, or next), and the race goes to the one whose line-up
   is the pilots who flew. Of several, those in the race's round, when that leaves any, then the
   first in the running order. When the pilots fit none, the race takes the next race, with the
   `different-pilots` check, if that is in the session the race was stored under; otherwise it
   fills no slot and is a leftover, as a race doesn't go to another session's slot on no evidence.

A race fitted across sessions is how a race director who forgot to switch session is caught: a
final flown while Qualifying is still active finds the final, and is scored by its rules while it
flies, with the `other-session` check (below). A provisional line-up, still following a ranking,
is never searched: with eight pilots in two fixed heats, the A final's provisional line-up can be
exactly heat 1's. Skipped races aren't searched either, as they only come back by a pin, so a
match never rewinds the order. A race stored under a session the format doesn't run, such as a
practice flown in the qualifying heats, is fitted to nothing.

Of sessions that take turns, a race is stored under the one its pilots are fitted to (`sessionForFeedRace`), not the one
whose turn it is. The turn passes as soon as a race finishes, while its last frames are still arriving, and from a system
that gives no start time they would be taken for a second race, in the other session.

The round number tells apart qualifying's line-ups, which come round every round. An open session
lists only the rounds run so far and the next, so fitting looks as far as the race's round: the
first race seen after a late start, R2 H1, fills R2 H1 rather than R1 H1, and the `races-skipped`
check says round 1 was skipped. A timing system that numbers rounds differently from the format
raises the same check on its first race, so the offset shows at once instead of every race
quietly landing a round out.

The pilots are both the race before's and the next race's in a qualifying of one heat, in a
final's runs, and when the last qualifying heat and the first final have the same pilots, so the
label and numbers decide. A final's run set up in the timing system as a new race is the next run;
the same race flown again is a re-run. Labels are compared as `heats.label` holds them, as the
timing system sent them. A typed-in race has no label and carries its slot's numbers, so the
timing system's record of a race typed in during an outage, arriving straight after it, joins its
slot.

Numbers alone never place a race, as a timing system may number each session from 1: an A final
with exactly qualifying heat 1's pilots would take that heat's place. A race numbered like a race
in another slot raises the `numbered-like` check instead (below).

## Where a race can go by hand

A race's places are the slots it can be moved to, ranked, so Move… lists the likeliest first and a
leftover's best guesses are the first three: the two never disagree. A slot can take a race put in
by hand unless its session was stopped short of it or a seat in its line-up has no pilot yet. A
provisional line-up can, as where a race goes by hand is the race director's call; fitting never
searches one, as it has no such word to go on. A race's own slot isn't one of its places. An open
session not stopped offers the round after the last it lists, and the race's own round when that
is further, so a race can go to a round not listed yet; once it is there, that round is listed,
and the next move can reach the one after.

The ranking, by in turn:

1. **The pilots in common** with the slot's line-up, an exact match first.
2. **What the slot holds**: an empty slot, or one holding only typed-in races, before one holding
   a timed race, which is likely its own flight.
3. **A typed-in race in it that agrees** with this one: the race director typed in this very
   flight during an outage. It tells apart rounds whose line-ups repeat, which the pilots can't.
4. **Nearness to where the race flew**, between the slots of the races flown just before and after
   it, by race id, as a race's row is made at its green. A typed-in race wasn't flown at a time we
   know, so it has no nearness.
5. **The running order.**

A typed-in race **agrees** with a timed one when they have the same finishing order, each pilot
the same number of laps, and each pilot's race time within 0.1 s, both scored by the slot's rules.
Typed-in times are copied from a screen or the pit board to the hundredth or tenth, and two
different flights of the same pilots don't land every pilot within a tenth. Lap times aren't
compared, as a typed-in race may credit laps with no time. Each place says whether its pilot, laps
and time are the same, so the page marks a time different by this rule, not one of its own.

### Moving a race

**Move…** puts a race in a slot. It joins whatever the slot holds, and the slot's newest race
counts as usual: the move is the race director's choice, unlike the app changing a pick by
itself. It keeps its pick unless the slot has its own, which holds. It keeps its `seq` too, so the
marker goes where it goes: a race moved back takes the order with it, which goes on from there. A
race from no slot has no `seq`, and is placed as a typed-in race is: it moves the marker only when
no slot after its new one holds a race, so a race placed late doesn't bring back races skipped on
purpose.

**Bring the races after it too** is for a session out by a round, a late start: the timed races in
each slot after the race's old one, in its session, move the same number of places in the running
order, each slot's together. Typed-in races stay, as they were typed in for the slot they are in.
An open session lists as many rounds as that takes. It is refused for a race in no slot, which has
no races after it, into another session, where "the same number of places" means nothing, and past
the end of a session of fixed rounds.

A move can be previewed: the races moving, each slot a race leaves or joins with the race counting
there before and after, where the running order goes on before and after, and the picks dropped.
The preview makes the move inside a transaction and rolls it back, so it can't disagree with the
move. A move answers with the placements before (each race's slot, `seq` and pick), and Undo puts
them back.

## Checks on a slot's races

Six of the Format page's checks are about a slot's races, as warnings, since each can be right:

- `newer-race`: a race is picked by hand and a newer race has joined the slot. The pick holds
  (Count this holds, above), so the race director is told rather than overruled.
- `typed-and-timed-differ`: a slot holds a typed-in race and a timed race, and some typed-in race
  finishes in an order no timed race does: one of the two may be wrong.
- `rerun`: a slot holds more than one timed race. The timing system can make the next race look
  exactly like a re-run (a final's next run flown as the same race again), which would lose a
  race's result, and re-runs are one or two races in a hundred, so every one is shown.
- `numbered-like`: a race has the session, round and race numbers of an older race in another
  slot: a re-run flown after other races, or the late record of a race typed in earlier. "Heat 3/6
  is numbered like R1 H3, which has run. Count it as a re-run of R1 H3?" Besides Dismiss it has
  Count it as, which moves the race to that slot (`countAs`) and picks it there.
- `other-session`: a timed race is in a slot of another session than the one it was stored under.
  "B ran while Qualifying was active." The stored session can't be changed, so the check is told
  and dismissed rather than fixed. Not raised between sessions that take turns, which are active together.
- `races-skipped`: the running order moved past races still to run. It is about the race that
  moved it past them, the first of the later races to move the marker, and lists them
  (`skipped`). "R2 H1 ran when R1 H1 was due: 6 races are now skipped." It catches a late start,
  and a race whose pilots happen to fit a race far ahead, which would leave the race really due
  unable to find its own slot. A skip can be deliberate, hence Dismiss. Moved back by hand, the
  race takes the marker with it, and the order goes on from it.

Each can be dismissed, as can every check whose cause can rightly stand; a check with a fix, such
as a pilot in the wrong line-up, has no Dismiss. A dismissal (`check_dismissals`, keyed by event,
check and subject, the slot) stores the state the check was dismissed in: the slot's race ids in
order and the counting race, `"412,415>415"`. The check stays hidden while the slot is in that
state, so a race joining, leaving or being picked brings it back, rather than a dismissal hiding
something it was never shown. For `races-skipped` the state is the slots it skips, and it stays
hidden while it skips none it didn't then: typing a skipped race in keeps it away, and skipping
more brings it back.

Two more are about one race in a slot and have a fix, so no Dismiss. Each carries the race
(`heatId`) and no node, so Format's checks panel opens it on Race control, where both are done, and
its chip in the strip has the warning mark:

- `check-laps`: for some pilots the timing system's lap count doesn't match the laps it listed (it
  voided or credited a lap without saying which). Editing the race's results is the answer, as an
  edited result is never counted.
- `penalties-to-enter`: a race judged in advisory mode has penalties the race director hasn't yet
  ticked off as entered in the timing system.

## What a race is called

The server names every race (`raceNameOf` in `server/services/raceNames.js`), in three forms, so
no page, overlay or line of commentary works a name out for itself:

| Form | For | By its label | By its slot |
|---|---|---|---|
| `name` | On its own: pages and the race bar | "Heat 3/6" | "R1 H3", "A2" |
| `fullName` | Commentary, written and said | "Heat 3/6" | "Round 1, Heat 3 of 6", "A Final, race 2" |
| `nameInRound` | Beside the round a graphic shows | "Heat 3/6" | "Heat 3", "A Final" |

A race is named by the first of these it has:

- **The label its timing system sent.** At such an event that system's names are what the pilots
  see on its screens and hear from its race director, so ours match them. Commentary's voice says
  its "/" as "of" (`phrases.js`), so "Heat 3/6" isn't read as a fraction.
- **Its slot**, for a race control race, a typed-in race and a feed race whose label hasn't come.
  In full, an open round's race is "Round 1, Heat 3 of 6"; a group run more than once adds its
  race, "A Final, race 2", as each run is a race; and a bracket race adds its stage after its
  title, "Race 5, winners round 2", or names it once when the two are the same, "Small final".
  Beside the round, a graphic shows the line-up's own name: "Round 2 · A Final".
- **Its start**, in the server's time zone, the venue's: "15:42 race", in full "the 15:42 race".
- **"Race" and its id**, for a race with none of these: a typed-in race taken out of its slot.

Before the feed has sent the next race, commentary has only its slot's name, so one race can be
"Up next: Round 2, Heat 1 of 6" and then "Heat 3/6: ZAP wins". Both are right, and the second
matches the pit board.

`heats.label` holds only the label the timing system sent, null when it sent none. A re-run keeps
its race's label, its run being `runNumber`, and race control writes none. Migration 81 took the
" (run N)" an older version added off the labels stored, and cleared race control's; a stand-in an
older version stored for a race sent with no label (its class, or "Heat N") can't be told from a
real label and stays.

The race being flown is named from the frame (`session.information`), as the timing system sent
it. Race control sends its race's `nameInRound` there, as a timing system sends its label.

## Who reads it

`v_results` and `v_laps` give what each race shows. `v_counting_races` gives each slot's counting
race, and `v_slot_results` and `v_slot_laps` what that race shows, with its slot: built on the
race views, so the rule for what a race shows is written once.

| Reader | Reads |
|---|---|
| The format engine | each slot's counting race; its cache key is the race's version, which its saved results bump too |
| Event standings | every slot's counting race, in its slot's session, and the race being flown |
| The race recap | the last timed race to finish, as it shows |
| Commentary's result checks | per race |
| Judged scoring | the race's penalties on what it shows |
| A race's results on Race control | the race, whose result can be changed whether it counts or not |
| The running order | which slots hold a race, and the highest `seq` |
| The live race | the race itself |

## Considered and set aside

- **Warning about a format edit that would remove a raced slot, then doing it.** Such an edit is refused, and
  its races are taken out first. A confirm clicked by mistake on a bracket that has raced would leave 30 leftovers
  to match back one at a time, as restoring the old format version brings back the slots but not the races in them.
- **Refusing a move into a slot that holds a race.** The race director would have to clear each one first. The
  preview says what the move changes instead.
- **Moving a race's stored session with its slot.** It edits the race record, follows every re-fit, and could put
  two races numbered alike in one session. The stored session says only which was active when the race flew. It is
  kept because a race from another timing system is matched to its row by its numbers within a session.
- **Limiting how far fitting looks,** such as to the current round. It would rule out the late start it is for.
- **Naming every race by its slot under another timing system.** It would announce names the pilots can't match to
  what that system shows them. A setting to choose would be a switch nobody knows to look for.
- **Clicking a repeat item to add a round.** The round would have to be stored, would show as still to run until the
  session is stopped, and would need a way to take it off again.

## Where it is in the code

The `slot_races` and `result_versions` tables and the `v_current_versions`, `v_official_results`,
`v_results`, `v_laps`, `v_counting_races` and `v_slot_*` views (migration 79 in
`server/db/db.js`); `server/services/raceStore/official.js`; the routes in
`server/routes/raceResults.js`; `fillSlot`, `pickCountingRace`, `takeOutOfSlot`,
`movesMarker`, `fillRaceSlot`, `typeInRace` and `dismissCheck` in
`server/services/raceStore/formats.js`; a race from another timing system is placed by
`slotForFeedRace` there (the re-run rule is `rerunSlot`, fitting `slotForRace` in
`server/services/formatEngine/schedule.js`, over the order `orderReaching` its round), at the finish through
`server/services/adapters/crossReference.js` and live through `liveRaceSlot`, from the race
`liveRaceOf` in `server/services/raceIngest.js` gives; Count this, moving a race or taking it out by
hand, marking it Not a race, typing one in and dismissing a check, in `server/services/formatService.js` (`countRace`,
`moveRace`, `restorePlacements`, `takeOut`, `markNotARace`, `enterResults`, `dismissCheck`), Take out on `DELETE
/api/heats/:id/slot` and Not a race on `/api/heats/:id/not-a-race`. A race's places are
`racePlaces` in `server/services/raceStore/formats.js`, ranked in
`server/services/formatEngine/places.js`, on `GET /api/heats/:id/places`; a move is planned there
too (`planMove`), put on `PUT /api/heats/:id/slot`, and undone on `PUT
/api/events/:eventId/format/placements` (`placeRaces`, `tryOut` for the preview). The checks are `slotRaceChecks`
and `skippedChecks` in `server/services/formatEngine/checks.js`, with `stillDismissed`;
`check_dismissals` is migration 80, `heats.notARace` migration 82, and a flown race, neither typed
in nor Not a race, is `flownRace` in `server/services/raceStore/utils.js`. A race's names are
`server/services/raceNames.js`, a slot's are made in `server/services/formatEngine/schedule.js`
(`fullSlotName`), and the store names its races in `nameRaces` and `nameOfRace` in
`server/services/raceStore/formats.js`; migration 81 cleared the labels.
