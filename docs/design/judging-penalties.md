# Judging: modes and penalties

What the head judge's decision does to a race, as agreed. Flagging, the
head judge's queue, relay stints and race recording are in
[`judging-system.md`](judging-system.md). Open items are in [`TODO.md`](../../TODO.md) under
Judging.

## The principle

Judging never edits the timing system's record.

- **Timing faults** (a missed or double-counted crossing) belong to the race director, who fixes
  them in the timing system during the race; the feed carries the fix and our saved laps follow it.
- **A judge's decision is a penalty**, picked from the event's list and recorded here. Depending
  on the mode, it is advice for the race director, or an adjustment this system applies on top
  of the timing figures.

## Modes

Set on the format group, beside the race's other rules, so one event can run advisory
qualifying and a judged endurance final. A finished race takes the mode of the slot it fills; a
race in no slot has no rules, so it isn't judged, and penalties already decided on it wait until
it is in a slot ([`format-graph.md`](format-graph.md), "A race in no slot has no ranking").

| | Off | Advisory | Judged |
|---|---|---|---|
| Judges flag, head judge decides | no | yes | yes |
| Decisions change figures here | — | never | yes, as adjustments |
| Where a penalty ends up | — | entered in the timing system by the race director | only here; the timing system is never changed |
| Who declares the result | the timing system | the timing system | this system |
| Suits | no judges | short races, small crews | endurance, a full judging team |

## The penalty list

Set up per event, since events run different rules, on Judging's setup page (`/judging/setup`)
for the active event. The head judge picks from it, so every
judge's decision of the same kind is the same penalty. Each entry has a name (the reason a
viewer sees, such as "Missed gate"), a kind and an amount:

| Kind | Meaning |
|---|---|
| `laps` | −N laps off the counted laps (heads-up, endurance). A pilot can fall short of the distance. |
| `seconds` | +N seconds on the figure the race is ranked on, added at the finish: the total time, and in a consecutive race the scored window too. |
| `lap` | The lap it names doesn't count (best-N-consecutive, fastest lap): one off the lap count, left out of the best lap and the average, and the window is worked out without it. Its time stays in the total time, which is time flown. |
| `dq` | Disqualified: scores nothing and is listed last, below a DNS. The race counts for nothing in the event's figures either: its laps set no record or PB. |

## Flow

1. A judge flags a pilot on the Judge Panel: a moment, not a lap. A flag counts while a race
   runs and for 10 seconds after its checkered (the race's, not a pilot's), and
   is about that race; anything outside that is a fumble and is refused
   (`server/services/flagWindow.js`). A race that isn't judged refuses flags.
2. In both modes the overlays show that pilot as under review: a short message, or just a flag
   icon. The server publishes a small per-pilot under-review state for this; the head judge's
   queue stays off the overlays' feed.
3. The head judge confirms the flag with a penalty from the list (naming the lap when the kind
   needs one), or rejects it. The lap picker starts on the lap the pilot was flying when flagged;
   reaction time can put the incident on the lap before, so it is a starting point. Withdrawing
   a penalty keeps it in the history.
4. **Advisory:** confirmed penalties go on the race director's list for that race. They enter
   each one in the timing system and tick it off. A race with confirmed penalties not yet ticked
   raises the `penalties-to-enter` check on its slot, which marks its chip on Race control.
   Every figure here is the timing system's; the race director's
   edit comes back through the feed.
5. **Judged:** confirmed penalties apply as adjustments (below). The timing system is never changed for
   them, and this system declares the result.

## Judged figures

Timing lap count 37, adjustments −1 (lap 12) and −1 (lap 23): judged laps 35.

- Adjustments apply in the scoring code everything shares, after the timing figures and before
  ranking. The live race (tower positions, laps down, gaps), the boards, the recap, the
  standings and the format's progression all use them, and no overlay works them out.
- The server publishes judged figures in the usual fields (lap count, position, gaps), with
  the timing figure and the list of adjustments alongside, so an overlay can show "35 (−2)" or
  a penalty stack. At an event without judging nothing changes.
- A lap penalty applies as soon as it is confirmed, so an endurance team can plan around it. A
  time penalty shows as pending during the race and is added at the finish.
- A `lap` penalty stores the lap's time as well as its number, so it still finds its lap if
  the feed renumbers: the lap with that time, the nearest to its number if two share it. If
  the feed has changed that lap's time since, the penalty strikes nothing and says so
  (`lap-not-found`); the race's results flag it for the head judge to give again.
- In a judged race the live positions always come from the rule the result is declared by
  (`server/services/raceRanking.js`), with the feed's position breaking ties, penalties or
  not, so a penalty never switches the rule mid-race. Gaps compare a penalised pilot at the
  same judged lap as everyone else: a struck lap's crossings, or a pilot's first laps for a
  `laps` penalty, are left out. The track graphics keep the real crossings.
- One module applies the penalties for the race's results, the event's standings and the
  live race: `server/services/judgedScoring.js`. Deciding or withdrawing a penalty
  republishes at once, and scores the feed's last frame again, since a quiet feed (after the
  checkered) sends nothing to pick it up.

## Overlays

The under-review flag, in both modes. In judged mode: a chip
beside the pilot grid's lap counter ("−1", "+30s", amber while pending), "Disqualified" with the
laps flown on a disqualified pilot's tile, the penalties under each name on the race recap
("+5s JUMP START", where a short race's pilots find out), struck laps crossed through, and a
full-canvas penalties board for endurance. The grid's badge and the pace cards show the judged
position. See [`../overlays.md`](../overlays.md).

## What went

The head judge's lap edits (invalidate lap, false start, ignore crossing, insert split) and the
server code that applied them to the live view, which was a second scorer with its own ranking
rule. Timing faults go to the race director; penalties replace the rest.
