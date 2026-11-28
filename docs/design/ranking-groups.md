# Ranking groups and points-scored finals

Design record. **Built as the Ranking Group node of the format graph**
([`format-graph.md`](format-graph.md)), which decides the interface questions left open here.
It settled a P1: a `race_result` session ranked on total time summed over the whole event, so
the board rewarded flying least. That whole-event ranking is gone.

Companion to [`ranking-modes.md`](ranking-modes.md), which covers how a session is scored.
This covers *who is ranked against whom*, and how several rounds of one race combine into one
placing.

Figures below come from British Championships 2026 (event 5), which is in the tracked
database and can be re-run.

## The bug this answers

`getStandings()` takes a `sessionId`, but only to look up the format. Both of its SQL
queries filter on `eventId` alone, so the session never narrows what gets counted.

Ranking that event's finals today puts Dana Holt first on 500.8s. Holt flew **zero timed
laps in the finals** -- the whole figure is qualifying, and it leads because there is less of
it than anyone else's.

The comparator is not at fault. For `race_result` it ranks pilots who reached the race
distance by total time, and the distance is 3 laps. Summed across 85 heats every pilot
clears 3 laps immediately, so the field collapses into one bucket ordered by least
accumulated time.

Two things are wrong and both must be fixed. Scoping alone leaves a plausible but still
incorrect board; fixing the comparator alone makes the symptom disappear while the board
stays meaningless.

## Ranking group

**The set of heats whose results are ranked together.**

- Qualifying: one group for the session.
- Tiered finals: one group per tier. Event 5 had four -- D, C, B, A -- each run three times.

A group is not a draw heat. Qualifying has five draw heats and one group; the finals have
four draw heats and four groups. The relationship is many-to-one and the ratio changes per
session, so the two cannot be collapsed.

A group is not a round either. All fifteen finals heats were "Round 15".

### Membership already exists

The Running Order for the finals session holds exactly four entries -- `D Final`, `C Final`,
`B Final`, `A Final` -- with pilots assigned. They match the tiers derived from the heats
that actually ran, pilot for pilot.

So membership is a race-director decision that is **already captured**, in the place the
architecture says intent belongs. It is not inferred from heat labels, and must not be:
seeding the top N into A and working down is only the starting point, and the director
re-arranges it when someone withdraws, or merges a final too thin to run.

**Do not derive groups by clustering heats that share a roster.** It fits this event and is
exactly the kind of heuristic that quietly does the wrong thing at the next one.

### Group order is its own number

A above B above C above D cannot be derived from anything stored.

The draw's `orderNumber` runs `D=1, C=2, B=3, A=4` -- the order they *race in*, smallest
final first. Ranking order is the exact inverse, so it cannot be reused even here.

The group's name is a label and nothing parses it. Feed labels will not always be `A1`; a
double-elimination bracket produces names like `Bracket 1/2 Lower Final`.

### Which group ranks a pilot

A pilot's results may span groups, so one group has to be treated as theirs:

> **A pilot is ranked in the last group they raced in.**

- Tiered mains: each pilot races one tier, so the rule never has to choose.
- Promotion after qualifying: the pilot only ever flies their new tier. Still one group.
- Double elimination: the last group raced is the one they were eliminated in, which is
  what confers the placing.

Not needed for any format running today. Recorded so nothing hard-codes one-pilot-one-group,
which double elimination would break.

## Aggregation: points, not time

Event 5's finals were scored on points per run, summed. Not on total time -- that was never
how this format ran.

| Position | 1st | 2nd | 3rd | 4th | 5th | 6th | 7th | 8th |
|---|---|---|---|---|---|---|---|---|
| Points | 10 | 7 | 5 | 3 | 1 | 0 | 0 | 0 |

A DNF needs no special case. It finishes last and takes whatever the scale gives that
position -- in a six-pilot heat, 0.

A pilot who **did not start** scores 0, whatever position they are listed in, and is listed below everyone who started. The feed can't tell a non-starter from a
pilot who crossed the start line and crashed before finishing a lap: both have no laps, and
no race director set the timing system's own DNS flag in any capture we hold. So the operator marks
it, which saves a new version of the race's result; the feed's flag counts too when set.
Pilots level on everything else, such as two with no laps, are ordered by the finishing
position the feed gave them, which is the published order.

### Worked example: the A final

Positions within each run, and the resulting board:

| Pos | Driver | Points | A1 | A2 | A3 |
|---|---|---|---|---|---|
| 1 | quilby | 20 | 1st (10) | 6th (0) | 1st (10) |
| 2 | FPV Barnaby | 18 | 2nd (7) | 1st (10) | 5th (1) |
| 3 | SpiralS | 11 | 4th (3) | 5th (1) | 2nd (7) |
| 4 | KPV | 11 | 3rd (5) | 4th (3) | 4th (3) |
| 5 | Dale Flyer | 10 | 6th (0) | 3rd (5) | 3rd (5) |
| 6 | BadAndBold | 8 | 5th (1) | 2nd (7) | 6th (0) |

This matches the published results page exactly, and the per-run positions were reproduced
from stored data using the existing comparator. **All the raw data needed for points is
already in the database** -- nothing needs re-ingesting.

### Tie break: laps, then time

SpiralS and KPV both finish on 11 points. The published tie break is named "Best Combined
Result" and resolves as **total laps descending, then total time ascending**:

```
SpiralS : 8 laps, 165.414s
KPV     : 8 laps, 169.650s   -> 4.235s behind
```

This is the same rule the comparator already applies to pilots short of the criterion (see
[`ranking-modes.md`](ranking-modes.md), "One ranking comparator").

> A sorted-positions tie break (compare best finishes element by element) fits this table
> too, and is wrong. It was ruled out by the 4-second gap being the figure quoted to pilots
> on the day -- a positions rule produces no seconds. Worth re-confirming against another
> event's results page before building on it.

### Cap laps per run before summing

Sum each run's laps **capped at the race distance**, not the raw count.

A race director can set the lap count wrong. Pilots keep flying until they hear the tone, so
a fourth lap gets recorded on a three-lap race and does not count. Uncapped, that pilot gains
a lap in the tie break over someone who stopped on three.

Nobody exceeded 3 laps in event 5, so this is latent -- but the tie break is exactly where it
would bite.

## Open questions

- **Where a group sits, and how a race reaches it** -- settled in
  [`format-graph.md`](format-graph.md): session > group > line-up > slot, with the race that ran
  filling a slot.
- **Where the points scale lives.** On the group, with the rest of its scoring settings.
  `10-7-5-3-1-0` is a MultiGP standard, not a universal one, so it cannot be hardcoded.
- **A scale shorter than the field.** Decide what an 8-pilot heat does with a 6-entry scale.
- **The tie break rests on recollection**, not a document. Confirm before building.
- **The management UI** is settled as a node graph. A Ranking Group node owns its line-ups
  and rules, a Standings node sets the group order, and a double elimination is a node group.
  See [`format-graph.md`](format-graph.md).
