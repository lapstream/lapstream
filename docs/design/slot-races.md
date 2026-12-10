# A slot's races

How a race's result is stored, and which race counts in a slot, as decided and built. The work
still to come, a slot keeping every race and re-runs among them, is in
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

A slot holds the races put in it (`slot_races`) and says which one counts:

```
Slot R2 H1
 ├─ the 11:50 race   timed; one lap corrected by hand
 └─ Counts           the 11:50 race, as it shows: with the correction
```

**What a slot counts** is its counting race, as that race shows it. The counting race is the race
picked by hand (`countsByHand`), else the slot's newest. A slot holds one race until step 1b of
the plan keeps every race, so for now its newest is its only one.

## The rules, and why

- **A race keeps its result.** A correction belongs to the race it corrects, and goes with it if
  the race moves to another slot.
- **The feed's record is never changed.** Nothing writes to a race's `results` or `laps` once the
  feed has finished it. Every hand change, from one lap to a whole result, is a `manual` version
  on the race, typed from a copy of what it shows. That keeps an audit trail, and the original
  data for debugging.
- **A typed-in race wasn't flown at a time we know.** Its row is made when it is saved, so its id
  and `finishedAt` say nothing about when it flew. Whatever asks what flew last passes it over:
  the race being flown, the last race to finish, whether a later race has started, a pilot's last
  lap, and the order of a pilot's races for the lap prediction, where typed-in races come first.
- **The feed never writes to a typed-in race.** A timing record with the same session and numbers
  makes the next run, as it does after a finished race. A race set up by hand with no result yet
  (Program's Add race) is different: the feed lands on it, and it becomes a timed race, so what
  flew counts as flown.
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
| The live race | the race itself |

## Where it is in the code

The `slot_races` and `result_versions` tables and the `v_current_versions`, `v_official_results`,
`v_results`, `v_laps`, `v_counting_races` and `v_slot_*` views (migration 79 in
`server/db/db.js`); `server/services/raceStore/official.js`; the routes in
`server/routes/raceResults.js`; `fillSlot`, `slotForFinishedRace` and `fillRaceSlot` in
`server/services/raceStore/formats.js`.
