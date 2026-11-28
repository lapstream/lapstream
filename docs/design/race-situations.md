# Race situations

What a race director deals with, how established timing software handles each, and what race
control should do.
A list still growing. Each situation is a made-up race in the server tests
([`race-log.md`](race-log.md), "Made-up races") and a test of race control's rules
(`server/tests/raceSituations.test.js`).

Each entry gives, as far as it needs to, the race's rules, what happens on the track, what the
race director does, what established timing software does, what the result should be, and anything that varies
between events. Times are from the start tone.

## The clock runs out mid-lap

**The race:** qualifying. The race lasts 2 minutes from the start tone, one tone for every pilot,
plus 30 seconds to finish the lap each pilot is on:

- a tone at 2:00;
- a warning tone at 2:20, with 10 seconds left;
- a tone at 2:30, and an announcement that the race is over and all pilots land.

In qualifying a pilot's result is measured from their first crossing.

**What happens:** pilot A crosses the line at 1:52 and is partway round when 2:00 passes. A
crosses again at 2:24. Pilot B is slower, and is mid-lap at 2:00 too, but crashes and never
crosses again.

**What the race director does:** nothing during the race. Once B is down, they judge whether B
wants to carry on: do they still have their goggles on, are they flicking switches on their
radio, have they stood up, are they waiting to fetch their drone? If the race director decides
the race is over, they press End Race (a tone, and the announcement that the race is over).
Once the race has ended, by the button or at 2:30, they press Finalise, which records the results
and moves on to the next race in the running order.

**What established timing software does:** it counts A's 2:24 lap, because the lap started before 2:00 and finished
inside the window. B's unfinished lap doesn't count. Ending the race early changes neither result.

**What the result should be:** A's last lap (32 s) counts. B's laps stop at their last crossing
before 2:00. If A had crossed at 2:35 instead, outside the window, that lap wouldn't count. Once A
crosses at 2:24 they are finished: a further crossing at 2:29, though inside the window, doesn't
count.

Ending the race stands: nothing crossed after the button counts, even before 2:00. Once the race
director ends a race nobody should be flying, for safety, so a bad call is put right with a re-run
or an edited result. A passing crossed before the button but reported after it
still counts, as the timer reports passings late.

**What varies:** the window's length is set per event. Some events cut every pilot off at 2:00
exactly. The time limit always runs from the one start tone, never from each pilot's first
crossing. An older style of racing staggers the starts, each pilot with their own tone, 2 minutes
and window; race control doesn't handle that for now, as every pilot then has a different window.
Some timing systems announce each pilot as they finish: "Pilot X, done".

The same button ends a race before 2:00. If A flies 3 laps by 1:10 and decides not to do any more
(goggles off and so on), and B crashes at 1:45 and also looks to be finished, the race director
presses it then.

## A false start

**What happens:** the race is due to start. The countdown sounds, and a pilot takes off before
the start tone. The countdown is one of two: "beep, beep, beeeeep", or "starting on the tone in
less than five" and the tone after a random 1 to 5 seconds.

**What the race director does:** presses End Race, then Re-run. Or they let the race run, and the
pilot usually flies back to give up the advantage.

**What the result should be:** after a re-run, nothing from the false start counts, neither laps
nor crossings. A race left to run is timed as normal. Anything more is for the judges or the race
director, who may change or delete that pilot's result.

## An abort

**What happens:** a fire, or another safety issue such as a spectator on the track.

**What the race director does:** presses End Race, then Re-run.

**What the result should be:** nothing from the aborted race counts, neither laps nor crossings.

## A restart after laps have been flown

The same as an abort: nothing flown before the restart counts.

## A pilot who never starts

**What the race director does:** nothing. They will probably look to see whether the pilot is
still on the start block.

**What the result should be:** a DNS (did not start): no laps and no time. A pilot who takes off
but crashes before reaching the line is a DNS too: neither crosses the line, so race control
can't tell them apart.

**What varies:** in a race to a number of laps, a DNS never finishes, so the race doesn't end by
itself when the others have. The race director presses End Race, or it ends when the window
closes. That is little work, and not worth working round.

## A race to a number of laps

**The race:** a final to 3 laps, with the same 2-minute limit and 30-second window.

**What happens:** pilot A finishes their third lap at 1:10, and the last pilot, D, at 1:45.

**What race control does:** announces each pilot as they finish ("Pilot A, done", then "Pilot D,
done"), then that all pilots are finished. The race is over the moment the last pilot finishes.

**What varies:** if D started their third lap at 1:59, they have until 2:30 to finish it.
