# More than one timer in a race

Split timing on Lapstream's own race control: a timer on the start/finish line, and others part of
the way round. Built, and not yet tried on real timers: each event keeps its own timers, race
control runs all of them, the Timing page sets them up, the race bar and the checks say how they are
doing, the race timeline shows and corrects their crossings, and the track map says where each stands. Speed traps and pit stops, which
need timers with other roles, are in [`TODO.md`](../../TODO.md), "More than one timer in a race".

## Decided

1. **Only the start/finish timer makes laps.** The laps, and so the positions, the finish and the
   results, are worked out from its crossings alone. Split timers divide a lap into sectors: extra
   figures on top, for bragging rights and for the commentators to talk about. So:
   - a race has the same laps and the same result with its split timers or without them;
   - a lap a split timer missed still counts, with a gap in its sectors;
   - a split timer that stops mid-race never stops the race or holds it up.

   It also means the best timer belongs on the start/finish line, with cheaper ones round the course.
2. **The timers in a race can be of different types.** Many people have a mix: an FPVGate, which is
   cheap to build, beside an older RotorHazard or a club's LapRF. So nothing in race control may
   assume that a race's timers share a type, a signal scale or a set of levels. Each keeps its own
   driver behind the driver interface ([`timing-paths.md`](timing-paths.md)).
3. **Each timer fills its own timer slots, in seat order.** Seat n is on the nth timer slot in use, as
   on the one timer now ([`race-control.md`](race-control.md)), worked out for each timer by itself. So
   a pilot can be on timer slot 3 of one timer, where 2 is set aside, and on 2 of another.
   - *A split timer with fewer timer slots in use than the race has seats* takes the first seats, and
     the race is staged with a note naming the pilots who get no times there. On the start/finish
     timer it still stops the race being staged. The first seats rather than the best qualifiers, so
     a pilot's splits don't come and go from race to race for no reason they can see.
   - *Changing a pilot's channel* before the start retunes them on every timer.
   - *Moving a pilot to a spare timer slot* is for the start/finish timer only. A bad timer slot on a
     split timer is set aside on the Timing page: splits matter too little for a second control.
4. **No delay setting.** Lapstream matches each timer's clock to its own by itself, as it does now
   ([`race-log.md`](race-log.md), "Clocks"), and nobody has to work out or type in a correction.
   - *Take a sector time as good to about ±10 ms,* and less certain over Wi-Fi, whose delays vary. The
     guide has to say so, and that lap times aren't affected. It is a working figure, not a measured
     one: matching the clocks is about 1 ms of it (four LapRF races and an FPVGate run, all read
     back from their recordings), and how far apart two types put the same pass isn't known.
   - *A steady difference between two timers* makes one sector longer and the next shorter by the same
     amount, much the same for every pilot, so pilots still compare fairly within a sector.
   - *Tightening it* comes once split timing works well. If a type turns out to be steadily early or
     late, the correction is built in for that type.
5. **Every timer shares the race timeline's lanes, and one at a time is worked on.** Settled on a
   clickable mock-up. A row of buttons above the lanes, one for each timer, chooses which; clicking
   another timer's mark in a lane chooses it too.
   - *The chosen timer* is drawn as the one timer is now: its signal, threshold, flags and the
     detections it didn't count, with its times under the lane. On the start/finish timer those are
     lap times, on a split timer those of the sector that ends there.
   - *The others* are faint lines behind it, each crossing a small mark with its label. Zoomed out so
     far that the labels would crowd, they go and the lines fade further. A toggle in the timeline's
     toolbar leaves out the lines, for the marks alone; the lines are the default.
   - *Splits can be edited as laps can:* moved, added and deleted, and a pilot's threshold sent from any timer, in
     its own numbers, applies on them all ([`race-control.md`](race-control.md), "Custom thresholds"). A long
     track and commentators make them worth putting right. Only the chosen timer's can be, so nobody
     changes a lap while working on a split.
   - *Each timer has its own scale,* so different types fit in one lane, and *its own colour*, kept
     whether it is chosen or faint: the start/finish timer's blue, then green (`#2fb36c`), pink
     (`#e968aa`) and yellow (`#dfcf3c`). Orange and purple already mean selected and timed by hand.
     The labels stay the main way to tell them apart, as green and pink are close for some people
     who are colour-blind.
   - *Selecting a crossing* shows its lap divided into its sectors.
   - *With one timer* there are no buttons, and the page is as it is now.
   - Rejected: a separate view for each timer, which hides how the timers fit together in a lap.
6. **A quiet split timer never goes red and never holds up a race.** Splits are the likeliest to drop
   out, being further off and perhaps on Wi-Fi, and red on the timer pill tells the race director to
   end the race.
   - *The pill's colour is the start/finish timer's alone,* so red still means that laps are being lost.
   - *A split timer quiet for 15 seconds* adds a small amber note beside the pill, "Split 2 quiet". A
     shorter silence shows only in the pill's panel, which lists every timer with its status and when
     it was last seen.
   - *Before the start* it is the same note, and the race can be started without that split.
   - *When it comes back* it carries on by itself. The passes it made meanwhile are asked for again
     where the timer keeps them (LapRF, RotorHazard and FPVGate, not NaeTime).
   - *What is missing stays missing:* no time for that sector on the overlays, never a guess. The
     race's checks say it in one line for the timer, "Split 2 was quiet from 0:42 to 1:10", not one
     for each pilot and lap.
   - *A split missed while its timer was working* is a note under the pilot's name on the timeline, "no
     S2 on lap 3", not a check, as a crash or a missed gate leaves the same gap.
7. **An event keeps its own timers, and how it is timed.** Race directors travel, and the timers at a
   race can be their own, the club's or lent by people there, so they differ from event to event.
   They were the computer's, in its settings, as was the source. They joined what an event already
   keeps: its channels, countdown, pads check and track map.
   - *What goes with the event:* race control or another timing system, with that system's own
     settings; race control's timers in course order; and each one's timer slots in use and
     backgrounds. Its levels and gain are in a profile, which the event names and other events can share
     ([`timing-page.md`](timing-page.md), 32). A setup was kept by the timer's address, and every FPVGate on a USB cable has
     the same one, so a borrowed timer took the levels of whichever came before it. It is now kept by the timer,
     from the list of your timers ([`timing-page.md`](timing-page.md), 26).
   - *A new event starts with no timers.* They are added, or taken from an earlier event with "Use the
     timers from…": the timers, their order, their profile and their timer slots in use, but not the backgrounds, which are measured
     again at the new venue. A copy of an event has them the same way.
   - *Making an event active needs the timing stopped,* as the timers change with it, and the refusal
     says so.
   - *An event comes before its timers.* With none active, the Timing page leads to making one. The
     demo makes its own.
   - *On updating,* the timing the settings hold goes to the active event.

   This changed Lapstream with one timer too, so it was built first, by itself
   (`server/services/settingsBox.js`, `services/timing/earlierTimers.js`).
8. **Every timer stops together, and a split timer can be stopped by itself.** With more than one timer,
   the Timing page's Start and Stop say "Start all timers" and "Stop all timers".
   - *Each split timer has its own Stop and Start,* for one that is misbehaving, needs a new battery or
     has to be moved or given back while the racing goes on. It works at any time, during a race too, as
     a split never changes a lap or a result (1): the laps flown meanwhile have a gap there.
   - *A split timer stopped by itself stays stopped* until it is started again, through Stop all and
     Start all too, as someone chose it.
   - *It keeps its place:* with Split 1 stopped, Split 2 is still Split 2.
   - *Its row says "Stopped",* with no note that it is quiet (6), as nothing is wrong.
   - *The start/finish timer has no Stop of its own.* Without it there are no laps, so stopping it is
     stopping the race, too much for a button on its row that is easy to click by mistake.
   - Making another event active still needs every timer stopped (7).
9. **The track map has timing points, and the event's split timers fill them in order.** The
   map is often drawn the day before, with the pilots' details, when nobody knows which timers will
   turn up or work. A place on the course is known then; the timer standing there isn't.
   - *The map editor adds, moves and removes timing points,* and says nothing of timers.
   - *The Timing page shows the points* in its list of timers, in course order, each with its timer or "Add a timer here".
     A timer added takes the next empty point, and Move earlier and Move later move it into empty
     ones too, so nobody goes back and forth between the two pages.
   - *An empty point is fine,* with no warning.
   - *With more split timers than points,* a notice names the one without: "Split 3 has no timing point on
     the track map". Its sector times still count.
   - *With no track map* the Timing page is as it was, with no notices.
   - *Another timing system* uses the same timing points, matched by how many there are, as the maps
     already made are.
   - Rejected: placing each timer by name on the map, which ties the map to timers not yet known, and
     gives the course a second order that can disagree with the Timing page's.
10. **The map's markers run past a quiet split timer to the next working one.** A marker never
    passes a timer that hasn't seen its pilot, so a split timer that dropped out would hold every marker
    just short of it, greyed, on every lap.
    - *They go at the predicted pace* to the next working timer and are corrected there: once a lap when
      every split is quiet.
    - *Quiet is 15 seconds,* as on the race bar (6). Sooner could have the markers changing back and
      forth on patchy Wi-Fi.
    - *A split timer stopped by itself (8), or with no timing point (9),* is passed the same way, as
      is a timing point with no timer.
    - *When it comes back,* it is used again for each pilot from the next time it sees them.
    - *A working timer that misses one pilot* still holds that pilot's marker until the next timer sees
      them, as a missed crossing can't be told from a crash until then.
11. **Sector times are only compared over the same stretch of track.** Sectors are known only by
    number, so a split timer added part way through an event shortens a sector, and the first pilot
    through it would take a record set over a longer one.
    - *Each race keeps where its split timers stood,* so a sector is known by the timing points (9) at its
      two ends.
    - *A timer at a new place* starts new records for the sectors it makes. One whose two ends are as
      they were keeps its record, whatever its number is now.
    - *A timer replaced by another at the same point* changes nothing: the earlier times are still valid.
    - *Going back to earlier places* brings their records back.
    - *With no track map* the number of split timers is all there is to go by: a different number starts
      every sector's records again.
    - *Another timing system's sectors* are known by number, as it says nothing of where its timers are, and
      are never compared with race control's.
    - *Changing the event to another track* (the Track page, [`track-page.md`](track-page.md), 18) makes a new place of each
      point there that its races were timed at elsewhere.
    - *Dragging a timing point asks whether the timer has moved too,* once races have been timed there.
      "Only the drawing" keeps the records; "the timer has moved" makes it a new place, and the timer
      goes with it. Closing the question puts the point back. Before then points drag freely.

## The order to build it in

1. An event keeps its timers and how it is timed (7), still with one timer. Built.
2. Race control runs several timers: each one's seats, levels, health and clock, every crossing in the
   race log with the timer it came from, the splits worked out into each lap's sectors, and one split
   timer stopped and started by itself (8). With
   virtual split timers beside the virtual LapRF, so all of it can be tried and tested without
   hardware. Built ([`race-control.md`](race-control.md), "Split timers").
3. The Timing page adds, orders and removes timers, and stops and starts them (8). Built
   ([`timing-page.md`](timing-page.md), 20 and 21).
4. The timer pill, its panel and the checks (6). Built ([`race-control.md`](race-control.md), "The race bar"
   and "The checks").
5. The race timeline (5). Built ([`race-control.md`](race-control.md), "The race timeline" and "The race
   director's changes").
6. The guide. Built ([Split timers](../../guide/timer/index.md#split-timers), and
   [Correcting a split](../../guide/race-day/fixing-laps.md#splits)).
7. The track map's timing points, filled by the event's split timers (9, 10), and sector
   records kept to the same stretch (11). Built ([`timing-page.md`](timing-page.md), 21,
   [`track-map-calculations.md`](../track-map-calculations.md), "Timing points", and
   [Timing points](../../guide/event/track.md#timing-points)).
