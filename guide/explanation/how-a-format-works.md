# How a format works

A format describes an event as a flow of pilots. Pilots enter as a list, and each stage does something to
that list: it deals them into line-ups, races them, or stacks them into final places. On the Format page,
each stage is a box called a **node**, and the **wires** between them carry the list of pilots from one
to the next. Because the list is always in order, it is called a **ranking**.

The easiest way to understand this is to follow some pilots through. This page takes 24 pilots through
the built-in format **Qualifying into tiered finals**. In this format everyone qualifies together, then
the fastest six fly the A Final, the next six the B Final, and so on. For what a single setting does, see
the [Format page reference](../reference/format).

## The picture {#the-picture}

```
Entrants
   │
Qualifying draw
   │
Qualifying
   │
Finals seeding
   │
Finals
   │
Event result
```

Read it from the top. The entrants, from the event's [Entrants tab](../event/pilots-and-teams#enter), go in as a list, and the event's final places come out at the bottom.
A format can have more than one result, such as one for Pro and one for Sport.
The real format has two more nodes, called boards, which pass the qualifying ranking and the event result
to the overlays.

Notice that nothing here says what order the races run in. You don't wire that up. The app works out the
[running order](../reference/format#session-running-order) from these wires and each session's setting,
because a race can't run before the races that feed it. Sessions run one after another, unless you set some to
[take turns](../reference/format#taking-turns).

## Following the pilots through {#following-the-pilots}

**1. Before anyone flies.** The Qualifying draw deals the 24 pilots at random into four line-ups of six.
Finals seeding makes four line-ups too, the A Final to the D Final, but they have no pilots yet, because
nobody has a ranking. So the A Final's seats read "Q · 1st", "Q · 2nd" and so on, meaning whoever finishes
1st or 2nd in Q, which is Qualifying's short name. The Finals group's state reads **Waiting**.

**2. Qualifying, round 1.** Each of the four line-ups flies once, in races named H1 to H4 in the row R1.
Qualifying now has a ranking, so real names appear in the finals, shown in italics. Italics mean the
names are [provisional](../reference/glossary#provisional): they follow the ranking, which can still
change.

**3. Qualifying, round 2.** The same four line-ups fly again. Pilots improve their times, so the ranking
moves, and the names in the finals change with it. Qualifying is [open](../reference/glossary#open), so
another round is always waiting until you end it.

**4. Stopping qualifying.** When you press **Stop after this round**, the current round finishes and no
more start. The ranking is now final, so the names in the finals are too, and the first final is ready to
run.

**5. Locking.** Before the finals fly, you can press **Lock results** on qualifying. Nothing can then change its
ranking, which also fixes who is in the finals and which channel each pilot flies on. A line-up locks by itself
as well, when its first race starts. From then on it keeps its pilots
and their channels, even if a late ruling changes the ranking above it. The app [asks you what to do](../reference/race-control#late-changes) rather than
reshuffling anyone behind your back. It is a good idea to
[give pilots time to question their results](../race-day/fixing-laps#questions) before you lock.

**6. The finals.** The Finals group flies three rounds, each with the lowest final first: D1, C1, B1, A1, then
D2 and so on. That gives pilots a break between their races. They score points for where they finish in each
one.

**7. The result.** The Finals group ranks its pilots [line-up by line-up](../reference/format#group-rank-pilots), so everyone in
the A Final places above everyone in the B Final, and so on down. Event result takes that ranking as the event's
final places, and adds anyone who wasn't in a final below it.

## How the words relate {#how-the-words-relate}

Five words describe the structure of the racing. Each one is a part of the one above it, except that a
round and a line-up are two ways of slicing up the same races.

| Word | What it is | In this format |
|---|---|---|
| **Session** | A block of the event | Qualifying, Finals |
| **Ranking group** | Runs races and ranks its pilots | Qualifying, and Finals |
| **Line-up** | The pilots who fly together | Four in Qualifying, and the A to D Finals |
| **Round** | One pass through all of a group's line-ups | Open in Qualifying, three in Finals |
| **Race** | One flight by one line-up | Two rounds of qualifying are 8 races, and three rounds of finals are 12 |

Two things are easy to get wrong:

- **A round belongs to a group, not a session.** If a session has two groups that each run three rounds, it
  doesn't have six rounds. When the session takes turns between them, a row of its running order called "Round 1"
  holds the first round of both groups.
- **A line-up stays the same in every round.** Pilots keep their line-up, and so their channel, for as
  long as the group runs. This makes it easier to get pilots to the start on time. They only change
  line-up when they reach the next [Draw](../reference/format#draw), and even then most of them
  [keep their channel](../event/choosing-a-format#channels).

## Brackets {#brackets}

A bracket is the same idea, packed into one node so that its many races don't fill the canvas. If you
open one, you find ordinary races and wires, with each race being one line-up flown once.

The difference is what happens after each race. Instead of passing on one ranking, a race sends pilots
different ways depending on where they finish. In a four-pilot FAI race with [double
elimination](../reference/glossary#double-elimination), 1st and 2nd go through, while 3rd and 4th lose a
life and drop to the losers' side.

Brackets use the word "round" differently. A bracket's "Round 1" is a step of the knockout, and each of
its races runs only once. It isn't a [round](../reference/glossary#round) in the sense used above.

## How a race finds its place {#how-a-race-finds-its-place}

The format says what is meant to run, and Race control shows what did. When a race runs in the timing
system, the app has to work out which race of the format it was:

1. The race is recorded under whichever session is [active](../reference/glossary#active).
2. The app counts it as the race still to run, in any session, whose pilots are exactly those who flew.
   So a race you ran out of turn, or before switching session, still lands in the right place, and a
   check tells you. When several races have those pilots, as qualifying's heats do every round, the
   timing system's round number picks.
3. If the pilots match no race, it counts as the next race in the running order, and a check says the
   pilots differ.
4. If it landed in the wrong place, or never arrived, you can correct it under [Races that
   ran](../reference/race-control#races-that-ran) on the Race control page.

Races run on the app's own race control skip all this: race control knows which race it is running.

A session that the format doesn't run, such as practice, ranks nothing, even when its races have the
qualifying heats' pilots. Its races are listed on Race control as counting nowhere, and a check on the
Format page says so.

## Why changing a rule is safe {#why-changing-a-rule-is-safe}

The app doesn't store results as a finished list. It works them out from the laps each time they are
shown. So if you change a rule, the races already flown are re-scored, and if you change it back, the old
result returns.

The one firm limit is that a line-up that has raced can't change, because those pilots have already
flown. The app refuses any change that would alter one. For the full picture, see [Changing things during
an event](../reference/format#during-an-event).
