# Ranking mode, scoring window and race distance

Design record for how a race is scored. Built in migration 20 on the session; since migration
39 the three fields are settings on a Ranking Group node of the event's format
([`format-graph.md`](format-graph.md)), and a race outside the format takes the defaults. The
rules under "What the race director confirmed" are authoritative; the rest is our design.

*Who* is ranked against whom, and how several runs of one race combine into a placing, is a
separate question -- see [`ranking-groups.md`](ranking-groups.md).

## The model

Three fields, each meaning exactly one thing:

| Field | Scope | Meaning |
|---|---|---|
| `rankingMode` | format group | `consecutive` (best N-consecutive window), `fastest_laps` (average of the N fastest laps) or `race_result` (total race time) |
| `scoringLaps` (N) | event default (3), group override | The lap count the event scores and compares on: the window, or how many fastest laps are averaged |
| `raceDistance` | format group | Laps actually flown. `NULL` = open (a time-limited window) |

They replaced `scoringMode` (`fastest_1/2/3`, `race_position`), `startType` and `lapQuota`,
which mixed *what is measured* with *how much of it*, and a feed-derived `session.lapCount`
that was always null from the club feeds (both club formats stated only a time cap).

All three are resolved in one place, `raceStore.resolveSessionFormat()`. Nothing
downstream re-derives them.

## What the race director confirmed

- **The scoring window and the distance flown are different numbers.** Some qualifying heats
  are exactly 3 laps; others score the best 3 consecutive of as many laps as fit in the time
  window (5–6 is a vague maximum).
- **A common-tone (heads-up) start is never scored on consecutive laps**, so start type
  follows from ranking mode and is never set by hand.
- **Pilots short of the criterion rank by laps completed, then total time.** This applies to
  both modes: a qualifier who never strings N laps together still gets ranked, below
  everyone who did.
- More than 3 laps has never been used for qualifying, but N is a plain number, not a fixed
  set.

How each format actually runs, from the race director:

- **Qualifying ("any 3 consecutive")**: a time window, typically about 2 minutes set per race,
  plus about 30 s to finish a lap in progress. Up to 6 pilots, each launching whenever they
  choose (many wait for clear air). Timing starts at a pilot's first crossing; the run from the
  grid is not recorded and does not matter. Ranked purely on the best 3 consecutive across all
  rounds.
- **Heads-up (N laps)**: a standing grid 10–30 m behind the line and a common start tone. The
  winner is first to N laps (usually 3, varying by track) within a time cap (usually 2 minutes
  and 30 s, sometimes 3–4 minutes). Finishers are ranked by total race time from the tone to
  completing lap N; everyone else below, by laps then time.
- Best lap and best 3 consecutive are shown in both; in heads-up they are supplementary.

## Average of the N fastest laps (`fastest_laps`)

FAI's qualifying option 2 (Sporting Code F9 2026 V2, F9U.6.3 b): a pilot's score is the average of
their N fastest laps "in all the qualifying rounds". Option 1 is `consecutive`. FAI lets the
organiser pick, so it is a setting on the group and the FAI built-in keeps option 1.

- **Any laps, from any race.** The laps need not be back to back or in one race. A group
  ranked on `best` pools every race's laps, so two laps in round 1 and one in round 2 make a
  score. No single race's set can beat the pool, which is why `best` needs no new option for
  it. A Pooled ranking pools the same way across sessions. Pooling lives in
  `formatEngine/rank.js` (`scorePooled`).
- **Ties:** the next fastest lap after the N, then the one after (FAI's 4th and 5th for
  N = 3). A pilot without that lap loses the tie.
- **Short of N laps in total:** ranked below everyone who has N, by laps then best lap, as for
  `consecutive`.
- **One race's figure** is the average of its own N fastest (`fastestAvgMs`, with every lap
  time fastest first in `fastestLapsMs`). That is what the race result, its recap, the pilot
  tiles and the live finish show.
- **Personal best** ("TO PB", the recap's PB flag) is the pilot's best one-race average of the
  event (`standings.totalsByPilot[].bestFastestAvgMs`), as the window's PB is its best
  one-race window.
- **Time penalties go on the average**, as they go on the window in `consecutive`
  (`judgedScoring.penaltyOn`). FAI doesn't use time penalties; this only matters for a format
  someone makes up, which would set smaller penalties.
- **Labelled `AVG N`** on the boards and the overlays, beside `N LAP` and `TOTAL`.

Switching a group's mode mid-event re-scores every race it has run: results are worked out
from the stored laps each time they are read, by the group's current rules.

## Why `scoringLaps` is the event-wide one

The window is the club's yardstick and barely changes within an event; the distance changes
from session to session (qualifying is often open; finals length depends on the track).
Sharing the distance instead would mean a 5-lap final silently rescored qualifying as
best-5 and broke every PB comparison. In `race_result` mode N still drives the supplementary
consecutive figure (finals pace against qualifying pace).

## `startType`: the column went, the concept stayed

`consecutive` and `fastest_laps` → `lap_only`, `race_result` → `heads_up`, derived only in
`resolveSessionFormat()`. Storing it would be two columns holding one fact.

The *concept* is kept because its readers ask a timing question, not a ranking one: "does
this race have a common start instant?" (`computePositionByPilot`, `computeTotalRaceTime`,
the mapper's first-crossing logic). If they branched on `rankingMode` instead, pace and
position maths would have to know ranking policy to find where lap 1 starts, which breaks as
soon as a third mode appears. See AGENTS.md, "Duplicate vs. abstraction".

## One ranking comparator

In `server/services/raceRanking.js`, for a finished race's results and a judged race in
progress ([`judging-penalties.md`](judging-penalties.md)).

```
0. Disqualified (a judged race's penalty) below did-not-start, below everyone else
1. Achieved the criterion?  yes ranks above no
     consecutive:   has a valid best-N window
     fastest_laps:  has N timed laps
     race_result:   laps >= raceDistance
2. Both achieved:           metric ascending (best-N time, N-fastest average, or total race
                            time); level, the best lap, or for fastest_laps the next fastest
                            lap and then the one after
3. Neither achieved:        laps desc, then total time asc
4. Still tied:              the source's position (the feed's at the checkered, or the
                            published one), then name
```

Step 4 is for pilots level on everything we store, typically two with no laps. The timing system
has seen who crossed the start line and we haven't; its order is the published one (British
Championships 2026 D1). Heads-up feeds carry no crossing time, so the position is the only
trace of it (checked against the 30 Aug 2026 DrOx captures).

Before this, pilots short of the window fell straight through to a name comparison, so a
2-lap pilot could rank below a 0-lap one alphabetically. Non-achievers show `+N Laps`.

## One scoring window, named scalars

With a single N, the old count-keyed maps (`bestConsecMsByCount["3"]`...) became named
scalars: `bestConsecMs`, `latestConsecMs`, `consecDeltaMs`, `pbMs`/`pbDeltaMs`/`pbStatus`
(of the scored figure: the N-window, or in `fastest_laps` the N-fastest average), and `lapPbMs`/`lapPbDeltaMs`/`lapPbStatus` for the single lap. **Best lap
stays a separate value**, not "count 1": it is a different measurement that is wanted
whatever N is. With no count to pick, two rows on one tile can no longer show different
metrics (the old "TO PB" vs delta-row mismatch).

## Race distance vs track laps

Two numbers, both server-side:

```
session.lapCount   = raceDistance                             (null when open)
session.trackLaps  = raceDistance ?? max(scoringLaps, leaderLaps + 1)
session.distanceOpen = raceDistance == null
```

`lapCount` is the lap counter's denominator and what `finished` is measured against, so an
open heat reads "LAP 3" with no total. `trackLaps` is only the lap count for the distance
graphics. Collapsing them put every leader permanently on "LAP 4/4".

In open mode the bar starts at N laps and grows ahead of the leader (the `+ 1` means the
rescale happens mid-lap, never with the leader pinned at 100%), and the FINISH label is
dropped. **The one-frame jump when the bar grows is accepted**: every marker moves together,
so it reads as the bar getting longer, and it happens once or twice a heat. Easing it would
mean moving the lap lines from React props to refs.

## Loose ends

- `race_result` with an open distance is refused when a format is saved; the server falls
  back to the leader's lap count if one reaches it anyway.
- N > 3 is possible but has not been checked visually for overflow.
