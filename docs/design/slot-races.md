# A slot's races

How a race's result is stored, which race counts in a slot, which fills move the running order,
and what a race is called, as decided and built. The work still to come is in
[`../plans/program-into-format.md`](../plans/program-into-format.md).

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
  come the way they thought. Putting a race in a slot by hand, from the race panel, picks it.
- **Taking a race out** takes the race the slot counts, with its pick, and the newest race left
  counts in its place.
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
  which Program's Add race made and a database may still hold, is different: the feed lands on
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
  test the track map editor, and Abu Dhabi 2025, a team relay the graph can't run yet.
- **Penalties stay on the race,** as they are about what happened in it; judged scoring applies
  them to what the race shows.
- **Slots must stay stable when the graph is edited.** A slot is named from its group, round and
  line-up, and its races hang on that name.

This is the reason behind AGENTS.md's "The format and Program answer different questions": the
races are the record and are never changed, while the slots are a view of them that can change,
plus the choice of which counts.

## Checks on a slot's races

Two of the Format page's checks are about a slot's races, as warnings, since either can be right:

- `newer-race`: a race is picked by hand and a newer race has joined the slot. The pick holds
  (Count this holds, above), so the race director is told rather than overruled.
- `typed-and-timed-differ`: a slot holds a typed-in race and a timed race, and some typed-in race
  finishes in an order no timed race does: one of the two may be wrong.

Each can be dismissed, as can every check whose cause can rightly stand; a check with a fix, such
as a pilot in the wrong line-up, has no Dismiss. A dismissal (`check_dismissals`, keyed by event,
check and subject, the slot) stores the state the check was dismissed in: the slot's race ids in
order and the counting race, `"412,415>415"`. The check stays hidden while the slot is in that
state, so a race joining, leaving or being picked brings it back, rather than a dismissal hiding
something it was never shown.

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
| Program's results panel | the race, whose result can be changed whether it counts or not |
| The running order | which slots hold a race, and the highest `seq` |
| The live race | the race itself |

## Where it is in the code

The `slot_races` and `result_versions` tables and the `v_current_versions`, `v_official_results`,
`v_results`, `v_laps`, `v_counting_races` and `v_slot_*` views (migration 79 in
`server/db/db.js`); `server/services/raceStore/official.js`; the routes in
`server/routes/raceResults.js`; `fillSlot`, `pickCountingRace`, `takeOutOfSlot`,
`slotForFinishedRace`, `movesMarker`, `fillRaceSlot`, `typeInRace` and `dismissCheck` in
`server/services/raceStore/formats.js`; Count this, putting a race in its slot or taking it out by
hand, typing one in and dismissing a check, in `server/services/formatService.js` (`countRace`,
`assignSlot`, `unassignSlot`, `enterResults`, `dismissCheck`). The checks are `slotRaceChecks` in
`server/services/formatEngine/checks.js`; `check_dismissals` is migration 80. A race's names are
`server/services/raceNames.js`, a slot's are made in `server/services/formatEngine/schedule.js`
(`fullSlotName`), and the store names its races in `nameRaces` and `nameOfRace` in
`server/services/raceStore/formats.js`; migration 81 cleared the labels.
