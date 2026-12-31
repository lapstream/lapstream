# Who flies on which channel

The rule is `formatEngine/channels.js`.

Pilots keep their channel as far as they can. Some find changing hard, it takes time at the start line,
and one on the wrong channel can cost another their video. A channel for each seat, as there was at first,
works through a group's rounds, whose line-ups are fixed, but each new Draw re-seats the pilots, so nearly
everyone changed between qualifying and the finals, and again from race to race of a bracket.

This is about races our own timing runs. Another timing system gives its races their channels itself.

## The rule

Every race gives out its channels in two steps, with no setting:

1. **Keep.** Down the qualifying order, each pilot keeps the channel they last flew on, unless a better
   qualifier in the race has it, or the group doesn't use it.
2. **Fill in.** Then each pilot left without one, best qualifier first, gets the free channel furthest
   from those taken, or the lowest of any level.

Six channels, R1 to R6, in a final of six:

| Qualified | Flew on | Gets |
|---|---|---|
| 1st | R5 | R5 |
| 2nd | R5 | R2 |
| 3rd | R1 | R1 |
| 4th | R3 | R3 |
| 5th | R1 | R4 |
| 6th | R6 | R6 |

- **Two steps, not one pass,** as that makes the fewest changes. In one pass, 2nd would be given R1, the
  next in order, and 3rd would have to change for no reason.
- **The channel they last flew on, not the one they qualified on.** A pilot moved off a channel in a
  bracket stays on the new one. Going back whenever the old one was free would mean more changes.
- **No channel flown yet,** as in practice: seat order, lowest first.
- **Qualifying order** is the ranking the line-up's draw seeds it from, and for a bracket's races the
  bracket's seeding. A line-up fed straight from a ranking is in that order already.
- **No ranking yet,** as from practice into qualifying: line-up order stands in for qualifying order.
- **Races still to come** are worked out as though those before them had flown, so a final shows the
  channels it would have as the results stand.
- **A group's channels are the ones it can use,** no longer one for each seat in order. There must still be
  at least as many as its biggest line-up has seats.
- **No setting,** as the rule covers every case met so far, and a race that needs something else is changed by
  hand.

## When they are fixed

The channels lock with the line-up: as the results that fill it are locked
([`scoring-again.md`](scoring-again.md)), or as its first race starts. Until then they follow the
ranking, and are shown as provisional with the pilots.

They are kept by pilot in `lineup_channels`, apart from the lock, as they outlast it: that is how the
others stay put when a new line-up is used. A race our own timing runs locks its line-up at the start
tone, on the channels it is flown on; any other locks its line-up as its result comes in. A channel the
group has since stopped using is given again.

- A result corrected afterwards leaves them alone, even if the qualifying order changed.
- When it changes who should be in the line-up and **Use the new line-up** is chosen, only a pilot new
  to it needs a channel. The others stay put whoever qualified higher, as they may have set theirs.

## Changing one by hand

On Race control, each pilot's channel is a button that opens a menu of the group's channels, saying which are
free and whose the others are:

- with the pilots of any race still to run, chosen in the strip or from Next race in the side panel;
- in the pilot's lane, for the race that is staged, or waiting to be run again.

Picking a taken channel swaps the two pilots, so nobody is left without one or sharing. The change:

- **holds until it is changed again,** locked or not, over anything the rule works out;
- **is for the line-up,** so for every race still to run of it, and then counts as the channel they last
  flew on;
- **is made only before the start,** as a pilot's timer slot is ([`race-control.md`](race-control.md),
  "Moving a pilot to a spare timer slot"). From the countdown until the race is finalised, the
  line-up's channels are only shown, in its later races too.

What else follows from it:

- **Nobody but the two pilots moves.** Once a line-up's pilots are all known, one change keeps the others'
  channels as they are too, as they may have been told them. While the line-up is provisional, only the
  pilots changed are held, and the rest go on following the ranking.
- **A staged race isn't staged again.** Race control tunes only the pilots who changed (`rechannel`), so a
  timer slot a pilot was moved to stays, and so does each pilot's threshold.
- **It is kept with the channels given out** (`lineup_channels`), with nothing to say it was by hand: the
  rule leaves alone any channel given out.

The Format page shows the channels but doesn't change a pilot's. It is still where a group's list is set.
