# Line-ups that fit the number of pilots

**Status:** step 1, the Pilots column, is built. The rest is proposed.

## The problem

Nobody knows how many pilots will come until the day, but a format has a fixed number of line-ups. The
ready-made tiered finals always have four finals of six, A to D, and six qualifying heats:

| Pilots | What happens today |
|---|---|
| 12 | Two pilots in each heat. The A and B Finals are full. C and D are empty, and the empty D Final, which is first in the running order, stops all the others |
| 24 | Works |
| 30 | The A to D Finals are full, and the last six pilots get no final |

Adding or removing a final by hand means a box, a line-up, a place in the event result and two wires.

## The approach

No rules about finals. The draw and the group already decide who flies together and how they are ranked,
but some of what they do is fixed. This makes it a choice, so the same two boxes can make heats, finals or
anything else, and Lapstream never changes a choice by itself.

The ready-made formats come with the choices made. Someone running a club night sets the seats and need
not open the rest.

## The draw

```
Seeding      [ In ranking order  v ]
Line-ups     [ Enough for everyone v ]
Fill         [ From the top v ]

Line-up               Seats   Pilots
All line-ups          [ 6 ]      13
A Final               [ 6 ]       6
B Final               [ 6 ]       6
C Final               [ 6 ]       1
Not in a line-up                  0
```

### Line-ups: how many

- **A list you make:** you add and remove line-ups. This is how it works today.
- **Enough for everyone:** as many as it takes to seat every pilot who arrives, at the seats you set. 12
  pilots at 6 seats make two line-ups, and 30 make five.

The number follows the entrants, withdrawals and classes until one of the line-ups is locked or has flown.
After that it stays as it is.

### Fill: how pilots are shared out

- **From the top:** fill the first line-up, then the next.
- **Spread evenly:** make the line-ups as equal as possible.

With 13 pilots at 6 seats, that is 6, 6 and 1, or 5, 4 and 4. Which is better is up to the person running
the event: a full A Final, or no lone pilot.

Today this is tied to the seeding: ranking order always fills from the top, and a random draw always
spreads evenly. The choice is offered for those two. Snake and bracket seeding are patterns for spreading
pilots out, and a draw by hand is filled by hand, so they don't have it.

### Pilots: the new column

How many pilots each line-up has, beside its seats. An empty final, or one with a single pilot, shows while
the seats are being set, instead of being found in the checks afterwards. The last row counts the pilots
with no seat. The draw's box on the canvas shows the same numbers.

The number is known before the names are: ahead of qualifying, a draw already knows that six pilots will
arrive in the A Final. After a class filter it isn't known until qualifying has a ranking, so the column
shows a dash rather than 0. The group's own line-ups have the same column.

## The group

```
Rank pilots  [ One line-up after another v ]
Fly          [ Last line-up first v ]
```

### Rank pilots

- **All together:** every pilot is compared with every other, whichever line-up they flew in. This is how it
  works today, and it suits qualifying.
- **One line-up after another:** everyone in the first line-up, then everyone in the second, and so on. This
  suits finals.

With only the first of these, one group can't hold two finals. In a dry run with 12 pilots, the second
final's winner scored 30 points and was placed 1st in the event, above the A Final's best pilot on 25.
Clicking **Add a line-up** on a draw that feeds one final does this today, and no check warns about it.

### Fly

Which line-up goes first in each round: the **first**, as today, or the **last**, which ends the round with
the A Final.

## An empty line-up isn't a race

If nobody is in a line-up, there is no race to run, so it isn't in the running order. This is true of every
line-up: heats, finals and the races inside a bracket. In a bracket, the race's places go on to the next
races empty, as an unused seed's does now.

**Empty means that nobody can arrive.** These line-ups still wait, as they do today:

- One whose pilots aren't known yet, such as a final before qualifying has finished.
- One after a class filter that is still waiting for its pilots.
- One in a draw by hand, while there are pilots who haven't been placed.

If a pilot is added to an empty line-up later, it is a race again. If the running order has already gone past
it, it shows as skipped, as any missed race does.

## What tiered finals look like

Today there is a box for every final:

```
                                     ┌─ A Final ─┐
                                     ├─ B Final ─┤
Qualifying ──── Finals seeding ──────┤           ├──── Event result
                                     ├─ C Final ─┤
                                     └─ D Final ─┘
```

With these choices, one group holds them all, the way one group holds all the heats:

```
Qualifying ──── Finals seeding ───────── Finals ────── Event result
```

A box for each final still works, and is the way to give the A Final rules of its own, such as five races
when the others have three.

| Pilots | Finals, at 6 seats |
|---|---|
| 20 entered | A, B, C, D |
| 14 turn up | A, B, C |
| 12 left after qualifying | A, B |

## What the ready-made formats would start with

| Format | Qualifying draw | Finals |
|---|---|---|
| Tiered finals, with or without teams | Enough for everyone, spread evenly | Enough for everyone, from the top, ranked one after another, last first |
| Split by class | Enough for everyone, spread evenly | The same, for each class |
| Into one final | Enough for everyone, spread evenly | One line-up |
| MultiGP, FAI | Enough for everyone, spread evenly | The bracket, unchanged |
| Heads-up knockout, Practice | Unchanged | Unchanged |

Events that already have a format, and saved templates, keep theirs as they are.

## Other things it allows

- Pro and Sport line-ups in one group, each with its own order.
- Several rounds of small finals from one ranking, however many pilots there are.
- Qualifying heats that fly in the opposite order.

## What it costs

- Four more settings on the two boxes people use most. Each needs a plain name and a hint, and the ready-made
  formats have to be right without touching them.
- More pilots can mean more races: 40 pilots make seven finals, which is 21 races at three each. When there
  isn't time for that, a list of the finals you want does it.

## Order of building

Each step works without the ones after it:

1. **The Pilots column.** Built: a draw's `pilotCounts` and a group line-up's `pilotCount`
   (`server/services/formatEngine/serialize.js`).
2. **An empty line-up isn't a race.** This ends the stuck running order ([`TODO.md`](../../TODO.md), "Data
   model & ingest").
3. **The group's choices:** ranking and flying order.
4. **The draw's choices:** how many line-ups, and how they fill.
5. **The ready-made formats** built with them, and the guide's advice on removing heats and finals
   ([`choosing-a-format.md`](../../guide/event/choosing-a-format.md)) replaced.

## Notes for building it

- The server works out how many line-ups there are and stores ordinary ones in the graph, as a bracket's
  settings build its races, so the engine, the locks and the overlays go on reading plain line-ups. It is
  worked out again after a change to the entrants, their classes, a withdrawal or the seats, and for a dry
  run's field size.
- Line-ups are added and removed at the end only. A race is filed under its group, round and line-up number,
  so the ones that stay keep their races.
- `waitsAtFilter` (`serialize.js`) already says when a line-up only looks empty because its pilots are still at
  a class filter. The panel's "Nobody arrives here" and the "no pilots arrive" check need it too: both are
  wrong for a class's finals until qualifying has a ranking.
- After a class filter, the number comes from the classes on the Entrants node until the pilots are known.
- A line-up made by **Enough for everyone** carries on the names before it: Heat 4 after Heat 3, and C Final
  after B Final. Today every added line-up is called "Heat".
- A race in a group of several finals should keep the name it has now ("A1", "A Final, race 2"), and the event
  result should still say which final each pilot was in.
