# Results on slots

How a race's result is stored, and which result counts. Decided on 7 Nov 2026 and built
9 Nov. The tables and views are in [`../normalized-schema.md`](../normalized-schema.md).

## The model

A **slot** is a place in the event's format, worked out from its graph ("Qualifying, Round 2,
Heat 3, these four pilots"), keyed by event and slot key. A **race** is a record of something that
flew. A slot holds up to two results and says which one counts:

```
Slot R2 H1
 ├─ Feed race      the 11:50 race, and any runs it replaced
 ├─ Typed in       one lap corrected
 └─ Counts         typed in
```

- its feed race (`slots.heatId`), when the timing feed recorded one;
- its saved versions (`result_versions`, keyed by slot): `manual` (typed in) and `feed` (the
  feed's record chosen again).

**What counts** is the slot's newest saved version, else its feed race's record.

## The rules, and why

- **The race and the result are corrected on their own.** Moving a race moves only the race; a
  typed-in result stays on the slot it was typed for.
- **The feed's record is never changed.** Nothing writes to a race's `results` or `laps` once the
  feed has finished it. Every hand change, from one lap to a whole result, is a `manual` version
  on the slot, typed from a copy of what counts. That keeps an audit trail, and the original data
  for debugging.
- **A typed-in result can fill a slot alone,** for a race the timing missed. No race is created
  to hold it. Such a fill doesn't move the running order: "what runs next" goes by feed fills
  only, so a round typed in later doesn't skip the order ahead.
- **A typed-in result needs no round or race number,** as it belongs to the slot.
- **A race in no slot counts for nothing.** Every race runs under a format, so its record stays,
  viewable, but no event figure reads it. The one exception is the race being flown: a race fills
  its slot at the checkered, so the event's newest race counts until it finishes, or the live
  figures would lose it while it runs. A race left unfinished stops counting once a later one
  starts. Two events predate formats and count nowhere: Moira 2025, made only to test the track
  map editor, and Abu Dhabi 2025, a team relay the graph can't run yet.
- **Penalties stay on the race,** as they are about what happened in it; judged scoring applies
  them to the counting result of the slot that race fills.
- **Slots must stay stable when the graph is edited.** A slot is named from its group, round and
  line-up, and races and typed-in results both hang on that name.

This is the reason behind AGENTS.md's "Program and the event's format are different questions":
the races are the record and are never changed, while the slots are a view of them that can
change, plus the choice of which counts.

## Who reads it

`v_slot_results` and `v_slot_laps` give each slot's counting rows. The per-race `v_results` and
`v_laps` answer a different question, what a race shows: its slot's counting rows when it fills
one, else its feed record. Both are built on the slot views, so the counting rule is written once.

| Reader | Reads |
|---|---|
| The format engine | each slot's counting rows; its cache key adds a per-slot version counter beside the race's |
| Event standings | every slot's counting rows and the race being flown |
| The race recap | the last finished race's slot; a race in no slot shows its feed record |
| Commentary's result checks | per race, through its slot |
| Judged scoring | the race's penalties on its slot's counting rows |
| Program's results panel | its race's slot; a race in no slot shows its feed record, read-only |
| The live race | the race itself |

## Where it is in the code

The `result_versions` table and the `v_current_versions`, `v_official_results` and `v_slot_*`
views (migrations 44 and 65 to 67 in `server/db/db.js`); `server/services/raceStore/official.js`;
the routes in `server/routes/slotResults.js`; `fillSlot`, `slotForFinishedRace` and `fillRaceSlot`
in `server/services/raceStore/formats.js`.
