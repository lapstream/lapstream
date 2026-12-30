# Open practice

Pilots fly when they like and get their times. There are no heats, no start and no finish: somebody plugs in, flies a
battery, lands, and the next person goes. The timing runs all session, and each pilot's laps go to them.

**This is an idea, not a design.** Nothing here is built, and only [who is here](#who-is-here) is decided. It is short
on purpose. Clubs run practice in different ways, so what is most wanted is how it works at yours: see
[Questions for clubs](#questions-for-clubs).

## What Lapstream has now

The nearest thing is the **Practice** format: up to 8 pilots in one group, each on a channel of their own, flying a race
that lasts until **End Race** is clicked. It suits a fixed group. It doesn't suit an evening where people come and go:

- **The pilots are fixed for the whole race.** Changing one means ending the race and starting another.
- **Nothing counts before the start tone,** so somebody has to run a race for anyone to be timed.
- **More pilots than channels** can't be timed in one race.

## What it might do

- **Timing is always on** while the session is open.
- **Each channel has a pilot, and the pilot can change at any time.** Laps go to whoever was on the channel when they were
  flown.
- **A pilot's laps are grouped into runs,** one for each battery, so the break between two is never counted as a lap.
- **A lap that isn't right is quick to remove,** or to move to the pilot who flew it.
- **Leaderboards for the session** keep themselves up to date: fastest lap, fastest 3 in a row, most laps.
- **Overlays and callouts** work as they do in a race, for a screen or a speaker at the field.

## Who is here

The session needs a list of who has turned up, as nobody can search a database of hundreds of pilots each time one
lands. That is the event's entrants, once [they are kept with the event](../design/entrants.md):

- **It can start empty and grow** all session, as people arrive.
- **Who is flying on a channel is chosen from it,** so changing pilot is a click or two on a short list.
- **A late arrival is added from the same place.** A name that isn't on the list is looked for in the whole Roster,
  and choosing it enters the pilot and puts them on the channel at once. Somebody new to the Roster can be added there.

## What makes it hard

- **Knowing who is flying.** A timer hears a channel, not a pilot. When two pilots share one, something or somebody has to
  say that it changed hands.
- **Knowing when a run has ended.** A maximum lap time can say so: too long since the last pass, and the pilot must have
  landed. It doesn't work where pilots take turns on one channel with no wait between them, as the gap can be no longer than
  a lap. It also can't say who is next. So it could be a setting, but not the only way.
- **Detection levels.** They are set for each race now. Over a session, pilots with strong and weak video transmitters use the
  same channel, and the levels have to suit them all or change with the pilot. A pilot's
  [custom threshold](../design/timer-profiles.md), decided and not built, would do the second.
- **Changing a channel while others fly.** One channel has to be retuned without disturbing the rest.
- **Hours, not minutes.** A race's log of everything the timer sent is about 20 MB for 50 minutes. A whole evening kept
  the same way would be about 100 MB.

## How it could fit

- **A session of its own kind, not one very long race.** A race's pilots, start and finish are assumed in too many places.
- **The same kind of log.** A race already keeps [a log that is only added to](../design/race-log.md), and works the laps out
  from it. Here the log would hold the passes, who took over which channel and when, and every correction, so a mistake
  noticed later can still be put right.
- **The timers' drivers as they are,** since they already hand up passes and signal in one form for every timer.

## Ways to change pilot

These could sit side by side, for a club to use whichever suits it:

- one click for the next pilot, on the race director's screen
- a queue for each channel
- a maximum lap time, ending a run by itself
- a device the pilots pass between them ([a handheld](handheld.md))

## Questions for clubs

Add to these, or answer them for your club, in an issue or a pull request.

1. How many pilots come, and how many fly at once? Do they share channels?
2. How do you decide who is next? Is anybody running the session, or does it run itself?
3. How soon after one pilot lands does the next take off?
4. What do pilots want to know, and when: every lap as it is flown, or a list when they land?
5. Which leaderboards matter, if any? Does anyone look at them after the day?
6. Who should be able to remove a lap: anyone, the pilot who flew it, or one person in charge?
7. Do you hold quick races in the middle of practice? Should those laps count in the practice times?
8. What is the most annoying part of how it works now?
