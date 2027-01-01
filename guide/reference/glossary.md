# Glossary

The words the app uses, one for each idea. Most are the Format page's, spelled as the page spells them:
for how to use a setting, and what happens if you change it during an event, follow the link to the
[Format page reference](./format). The words for timing are set out in [How the timing words fit
together](#timing-words).

Three different things are called slots, so each is always named in full: a [format
slot](#format-slot), a [timer slot](#timer-slot) and a [video slot](#video-slot).

## How the main words fit together {#main-words}

A **session** is a block of the event, such as Qualifying. It runs one or more **ranking groups**. Each
ranking group has **line-ups**, the sets of pilots who fly together. One flight by one line-up is a
**race**, and one pass through all of a group's line-ups is a **round**. **Repeats** says how many rounds
the group runs.

So a group with 6 line-ups and 3 repeats has 3 rounds and 18 races.

## How the timing words fit together {#timing-words}

A [gate](#gate) is what the drones fly through, and a [timer](#timer) usually sits at the foot of one,
detecting each drone's radio signal as it flies past. Inside the timer, a [receiver](#receiver) picks up
the signal, and each [timer slot](#timer-slot) follows one channel at a time. A LapRF has eight
receivers, each with one timer slot. Some timers, such as FPVGate, have a single receiver that listens to
each of their eight timer slots in turn.

One timer stands on the start/finish line and times the laps. Any others are [split timers](#split-timer), part of the
way round, and divide each lap into [sectors](#sector).

## Active {#active}

The session that races currently count towards. When a race finishes in the timing system, it goes into
the active session. Only one session is active at a time, unless some [take turns](#taking-turns), and you set it on the Race control page. See
[Set active](./race-control#set-active).

## Average of fastest laps {#average-of-fastest-laps}

A way to score a race, where a pilot's score is the average of their fastest laps. [Laps
counted](#laps-counted) says how many, and they needn't be back to back. A pilot with too few laps ranks
below everyone who has enough, by laps completed and then best lap. See [Scored
on](./format#group-scored-on).

## Background {#background}

What a [timer](#timer) hears on a channel when no drone is close by. It is never quite zero, and it differs
from one venue to the next, so you measure it on the Timing page before racing. See [Setting the timer's
levels](../timer/levels#measure).

## Best consecutive laps {#best-consecutive-laps}

A way to score a race, where a pilot's score is their fastest unbroken run of laps. [Laps
counted](#laps-counted) says how many. A pilot who never flies that many in a row ranks below everyone
who did, by laps completed and then total time. See [Scored on](./format#group-scored-on).

## Best result {#best-result}

A way to add up a pilot's races, where only their best race counts, so a bad round does no harm. With
[Average of fastest laps](#average-of-fastest-laps), it takes their fastest laps from all rounds together
instead. See [Rounds combine by](./format#group-rounds-combine-by).

## Board {#board}

A node that publishes a ranking so that overlays can show it. An overlay asks for a board by its **Name
for overlays**. See [Board](./format#board).

## Bracket {#bracket}

A ready-built knockout: FAI for 16, 32 or 64 pilots, MultiGP for 16, or heads-up for 8 or 16. It appears
as one node, and you can open it to see the races inside. Those races change only through the bracket's
settings, or after **Ungroup** turns them into ordinary nodes. See [Bracket](./format#bracket).

## Bracket seeding {#bracket-seeding}

A way for a [Draw](#draw) to deal pilots that keeps the top seeds apart, so that seeds 1 and 2 can only
meet in the last race. Every line-up must have the same number of seats, and its seats can't be changed
by hand. Twelve pilots in four line-ups come out as 1, 8, 9 / 4, 5, 12 / 2, 7, 10 / 3, 6, 11.

## Canvas {#canvas}

The view of the format as a graph of nodes and wires. **Preview** shows the same format as a running
order with its line-ups. Nodes can only be changed after pressing **Edit**.

## Category {#category}

A label on a pilot, such as Club Members or Over 40, for finding pilots and for giving a group a leaderboard of its own.
A pilot can be in several, and they never change who races whom, as a [class](#class) can. See
[Categories](../event/pilots-and-teams#categories).

## Checks {#checks}

The tests the server runs after every change to the format. For example, it checks that every entrant
reaches an event result once, and that no line-up gets more pilots than seats. A check about one node
takes you to that node.

## Class {#class}

How good a pilot is, such as Pro or Sport, and not the kind of drone they fly, which is a [discipline](#discipline). A
pilot has one for each event. An event that isn't split into classes is [Open](#open). See
[Pro and Sport](../event/pilots-and-teams#classes).

## Class filter {#class-filter}

A node that splits one ranking into two by class, keeping the order within each. For example, with Pro
ticked, Pro pilots leave by one output, and everyone else leaves by **Other classes**. This lets pilots
qualify together and then have finals or results of their own. See [Class filter](./format#class-filter).

## Combined points {#combined-points}

A node that gives pilots points for their places in several separate rankings and adds them up, such as a
final on each day of a championship. Each ranking has its own points scale. Ties go to countback, meaning
more 1sts and then more 2nds, then to the better place in the latest ranking. Pilots still level after
that share a place. To treat several groups' races as one group instead, use a [Pooled
ranking](#pooled-ranking).

## Control point {#control-point}

A place on the [track map](../event/track#control-points) that the line of the lap goes through, with nothing there to fly
through. It can have a height. You only need one where the line between two [obstacles](#obstacle) doesn't go the way the pilots do.

## Custom threshold {#custom-threshold}

One pilot's own [threshold](#threshold), for someone who is hard to detect or is given laps they didn't fly. It is kept in the
[profile](#profile) and used on every timer, whichever timer slot they are on. See [Custom thresholds](../timer/levels#custom).

## Discipline {#discipline}

A competition of its own within an event, for drones that can't race each other fairly, such as Tinywhoop and 5-inch. A
pilot can fly in several. Each has its own races and result. See
[More than one kind of drone](../event/pilots-and-teams#disciplines).

## Dive gate {#dive-gate}

A [gate](#gate) up on legs, with its opening at the top, flat or sloped. The drones drop down through it and leave by a side,
or for a reverse dive go in at a side and climb out of the top. See [Dive gates](../event/track#dive-gates).

## DNS and DNF {#dns-and-dnf}

DNS, "did not start", is a pilot who never passed the timer in a race. DNF, "did not finish", is a pilot who started a race
to a number of laps and didn't complete them. A race with only a time limit has no DNFs, as each pilot keeps the
laps they flew.

## Double elimination {#double-elimination}

A bracket where every pilot starts with two lives. Missing out on the places that go through costs a life
and drops the pilot to the losers' side. Missing out again there costs their last life, which ends their
event. The final has its own rules: see [Final](#final).

With double elimination off, each pilot has one life. FAI and heads-up brackets can turn it off, and
MultiGP's always has it.

## Draw {#draw}

The node that deals a ranking into line-ups, following its [Seeding](#seeding). Hand changes are made
here too. A draw that fills one ranking group line-up for line-up leads that group: adding, removing or
resizing a line-up at the draw does the same in the group. See [Draw](./format#draw).

## Drawn by hand {#drawn-by-hand}

A way for a [Draw](#draw) to deal pilots, where you choose each line-up yourself. Everyone starts in [Not
in a line-up](#not-in-a-line-up), and **Pick pilots** on a line-up lets you click names into it.

## Dry run {#dry-run}

A rehearsal of the format with made-up results, to see how it behaves before anyone flies. Nothing is
saved. See [Dry run](./format#dry-run).

## Enter and exit {#enter-and-exit}

The two levels a RotorHazard, FPVGate or NaeTime timer uses to notice a drone. A pass begins when the signal rises above enter, and ends
when it falls below exit. On a LapRF a single [threshold](#threshold) does this job. A NaeTime timer can
[set its own](../timer/naetime#levels). See [Setting the timer's levels](../timer/levels#numbers).

## Enough for everyone {#enough-for-everyone}

A [Draw](#draw)'s **Line-ups** setting that makes as many line-ups as it takes to seat every pilot who arrives.
The other choice is **A list you make**, where you add and remove them yourself. See
[Line-ups](./format#draw-line-ups).

## Entrants {#entrants}

The pilots taking part in an event, chosen on the **Entrants** tab of the Events page. On the Format page, the node of the
same name is where they start. See [Entrants](./format#entrants).

## Event result {#event-result}

A [Standings](#standings) node that gives pilots their final places, with **Event result** ticked. An event can have
several, such as one for each class. Without one, nobody gets a place. See [Event result](./format#standings-event-result).

## Fill {#fill}

A [Draw](#draw)'s setting for sharing pilots out when there are seats to spare. **From the top** fills the first
line-up, then the next, and **Spread evenly** makes them as equal as possible. See [Fill](./format#draw-fill).

## Final {#final}

A bracket's last race, set to **One race** or **First to two wins**. With first to two wins, the final
repeats until someone has won two races, and the others are placed by adding up their finishing
positions, then by the last race. See [Final](./format#bracket-final).

## Finalise {#finalise}

Recording a race's result once it is over. Until you finalise it, nothing is recorded, and you can still run the race again.
Finalising it also gets the next race ready. See [Running a race](../race-day/running-a-race#finalise).

## First to win N {#first-to-win-n}

A way to run and rank a group, where it keeps racing until someone has won as many races as **Wins
needed** says. The others are placed by adding up their finishing positions, then by the last race. See
also [Winner must finish](#winner-must-finish).

## Fly {#fly}

The setting that decides whether the first or the last of a group's line-ups flies first in each round. Flying the last
one first ends every round of finals with the A Final. See [Fly](./format#group-fly).

## Format library {#format-library}

The formats an event can start from: your own [saved formats](#saved-format), and those that come with Lapstream, which are the
built-in formats. Open it by clicking the name at the top of the Format page. See [The format library](./format#library).

## Format slot {#format-slot}

A place in the event's format for a race to fill, such as round 2 of Qualifying's H3, with its pilots.
Each race that runs is put in the format slot it fills. A format slot can hold more than one race, such
as a re-run beside the first attempt, and one of them counts. A race in no format slot isn't ranked. See
[A race's slot](./race-control#slot). Not to be confused with a [timer slot](#timer-slot) or a [video
slot](#video-slot).

## Gain {#gain}

How much a [receiver](#receiver) amplifies the signal it picks up. Too little, and drones flying past are hard to
notice. Too much, and a drone can show up on another pilot's channel as well as its own.

## Gate {#gate}

An [obstacle](#obstacle) the drones fly through, often made of PVC pipe and fabric. A [timer](#timer) usually sits
at the foot of one.

## Grand-final reset {#grand-final-reset}

An option for heads-up double elimination. The pilot from the winners' side reaches the grand final
without having lost a life, so if the pilot from the losers' side beats them, the grand final runs again
to settle it.

## Group input and Group output {#group-input-and-group-output}

Two nodes you see inside an opened bracket. Group input is where pilots enter the bracket, and Group
output is where they leave it.

## Heat {#heat}

The audience's word. Overlays and commentary say heat because viewers know it, and the admin pages say
[line-up](#line-up) and [race](#race) instead.

You will still see it in names. Some timing systems call their races things like "Heat 3/6", and a
new line-up is called "Heat 1" until you rename it.

## Holeshot {#holeshot}

A pilot's first pass of the timer after the start. The Race control page marks it **HS** and gives it a time of its own,
measured from the start tone. Lap 1 there runs from the holeshot to the next pass.

## In ranking order {#in-ranking-order}

A way for a [Draw](#draw) to deal pilots, usually filling each line-up in turn from the top of the ranking. This
puts the fastest pilots together, as tiered finals need. Twelve pilots in four line-ups come out as 1, 2,
3 / 4, 5, 6 / 7, 8, 9 / 10, 11, 12. If there are spare seats, the last line-up is the short one.

## Ironman {#ironman}

A MultiGP option for a final of first to two wins. If the top qualifier has gone through the bracket
unbeaten, they win the final by winning just its first race.

## Judging {#judging}

Whether judges can give penalties in a group's races, and where those penalties take effect. **Off** has
no judges. With **Advisory**, penalties go to the race director to enter in the timing system. With
**Judged**, penalties count in this app and the timing system is never changed. A bracket's races all take the bracket's
setting.

## Knocked out together {#knocked-out-together}

A tick on a [Standings](#standings) tier, saying that its pilots went out at the same stage of a knockout.
[Knockout places](#knockout-places) then orders them. Other tiers keep the order their pilots arrive in.

## Knockout places {#knockout-places}

The rule for ordering pilots who were [knocked out together](#knocked-out-together), since they have no
race between them to separate them. They can share the place, go **By qualifying ranking** as FAI does,
or go **By race position, then qualifying** as MultiGP does, where every 3rd goes above every 4th. See
[Knockout places](./format#standings-knockout-places) for a worked example.

## Laps counted {#laps-counted}

How many laps count when a race is scored on [Best consecutive laps](#best-consecutive-laps) or [Average
of fastest laps](#average-of-fastest-laps). It is set for the event, and a ranking group can set its own.
It is separate from [Race distance](#race-distance): a race can count the best 3 laps in a row while
pilots fly five or six.

## Light {#light}

Anything with LEDs that Lapstream can run through WLED: on a gate or a flag, at the launch stands, or along the floor. See
[Lights on the course](../event/lights).

## Line-up {#line-up}

The pilots who fly together. A group runs the same line-ups in every round, so a pilot keeps their
channel and has a rough idea of when they fly next. See also [Heat](#heat).

## Locked {#locked}

A locked line-up keeps its pilots rather than following the ranking above it. A line-up locks when you
[lock the results](./race-control#lock-results) that fill it, or when its first race starts. If the pilots
arriving at a locked line-up later change, it shows **Changed**, and you choose **Use the new line-up**
or **Keep this one** on [Race control](./race-control#late-changes). A line-up that has raced can't change, so there only **Keep this one** works.

Locked results can't be changed by anything until you unlock them. You lock them for a whole session, once all of
its races have run.

## Look {#look}

What the [lights](#light) do at each moment of a race, such as the countdown or the finish. Each event has its own, and you can
save one by name to use at others. See [Choosing what they do](../event/lights#look).

## Made-up pilot {#made-up-pilot}

A pilot called Pilot 1, Pilot 2 and so on, who stands in for a real one so that you can see how a format works. There are 12
of them in a [saved format](#saved-format) or a built-in format, and as many as you ask for with **Field size** in a
[Dry run](#dry-run).

## Not in a line-up {#not-in-a-line-up}

The output of a [Draw](#draw) for pilots with no seat: those who didn't fit, and anyone
[withdrawn](#withdraw). Wire it to a result, so that they still get a place.

## Obstacle {#obstacle}

Anything on the track that the pilots have to fly through or round: a [gate](#gate), a flag, a tunnel, a
[dive gate](#dive-gate), or gates stacked on top of each other. You put them on the [track map](../event/track#draw) in the order they are flown. A flag or a gate that
only stands there can be left out of the lap.

## Open {#open}

What [Repeats](#repeats) shows when it is left blank. The group runs round after round until you stop the
session on Race control, with **Stop after this round** or **Stop now**. **Carry on** undoes a stop. When every group in
a session is open, its races are named by line-up and listed by round, such as H3 in the row R2.

An event is also Open when it isn't split into [classes](#class), so everyone races together.

## Output {#output}

A socket where pilots leave a node. On a ranking group, each output takes a range of places in the
ranking: **From** is the first place it takes, and **To** is the last. Blank means **Last**, the end of
the ranking. Wires decide where each output's pilots go.

## Points {#points}

The scale of points for 1st, 2nd, 3rd and so on, typed as `10, 7, 5`. A place beyond the end of the scale
scores nothing.

## Points, added up {#points-added-up}

A way to add up a pilot's races, where their [Points](#points) from every round are totalled. Ties go to
laps, then total time. A pilot who didn't start, or was disqualified in a judged race, scores nothing for
that race.

## Pooled ranking {#pooled-ranking}

A node that ranks the races of several ranking groups as if they were one group. Use it when qualifying
has to continue as a second group, such as on a second day or with new line-ups, or to show several groups in one table. The groups must be
scored the same way, or a check warns that their times don't compare. To add up places from separate
rankings instead, use [Combined points](#combined-points).

## Profile {#profile}

A named set of levels for all of your timers: their default thresholds, gains and exit percentages, with the pilots' [custom thresholds](#custom-threshold). Make one for each kind of place you
race, or each type of drone, and choose the right one on the Timing page. Several events can use the same profile. See
[Different levels for different places](../timer/levels#profiles).

## Provisional {#provisional}

Not settled yet. Names in italics are provisional: they follow the ranking above them until the line-up
is [locked](#locked) or its first race starts.

## Race {#race}

One flight by one line-up. Its name comes from the group's and line-up's [short names](#short-name) and
the round, so Q2/H1 is group Q, round 2, line-up H1. A race that runs only once goes by the group's short
name alone, such as R5.

A race timed by another timing system goes by the name that system gave it, such as "Heat 3/6", since
that is what the pilots see on its screens. Commentary says the name in full: "Heat 3 of 6", "Round 1,
Heat 3 of 6", or "A Final, race 2" for a final's second race.

## Race distance {#race-distance}

The most laps a pilot may fly in a race. [Race result](#race-result) and every race in a bracket need
one; any other way of scoring may set one too, as an event's rules say, or leave it to the time limit.

## Race result {#race-result}

A way to score a race, where pilots who complete the [Race distance](#race-distance) rank by total time.
Those who don't rank below them, by laps completed and then total time.

## Race states {#race-states}

The chip for each race in the running order shows one of these states:

- **Raced:** it has run.
- **Runs next:** it is the next to run.
- **Ready:** its pilots are known.
- **Waiting:** its pilots aren't known yet.
- **Skipped:** a later race in the running order has already run.
- **Won't run:** the session was stopped before it.
- **Runs only if needed:** the race before it decides.
- **Not needed:** nobody is in it, or the race before it settled it.

A warning mark on the chip's corner means a check is about that race; hover over the chip to read it. A
group that repeats ends with a dotted chip of circling arrows after its last race, standing for the races
still to be added; hover over it to read which: the race repeats until someone has won twice, or the round
repeats until the session is stopped. It goes once the final is decided or the session stopped.

## Races that ran {#races-that-ran}

Every race flown as this one: a re-run joins the first attempt, and the newest counts unless you pick
another by hand. On the [Race control page](./race-control#races-that-ran) you can move a race counted in
the wrong place, or type in one the timing missed.

## Random draw {#random-draw}

A way for a [Draw](#draw) to deal pilots at random, usually for qualifying, when nobody has a ranking
yet. Unless you change its [Fill](#fill), pilots are spread across the line-ups so that spare seats fall evenly.

## Rank pilots {#rank-pilots}

The setting that decides how a group with several line-ups places its pilots: **All together**, as in
qualifying, or **Line-up by line-up**, which places everyone in the A Final above everyone in the B Final. See
[Rank pilots](./format#group-rank-pilots).

## Ranking {#ranking}

A list of pilots in order. It is what every wire carries between nodes.

## Ranking group {#ranking-group}

The node that runs races. It holds the line-ups, the scoring rules and the results, and its
[outputs](#output) pass on its ranking.

## Receiver {#receiver}

The part of a [timer](#timer) that picks up the drones' radio signal. Its gain, how strongly it
amplifies that signal, belongs to the receiver. A LapRF has a receiver for each [timer
slot](#timer-slot), so each of its timer slots has a gain of its own. A timer with one receiver for all
its timer slots has one gain for them all.

## Re-run {#re-run}

Flying a race again from the start, after a false start or a stop for safety. Nothing flown before the re-run counts.

## Repeats {#repeats}

How many rounds a group runs, so 3 means three rounds in all, not one and three more. Left blank, it is
[Open](#open). It is fixed at 1 for [Single race](#single-race), and reads **Until won** for [First to
win N](#first-to-win-n).

## Reroute {#reroute}

A point on a wire, used to tidy a long one. It changes nothing about the racing.

## Reverse entry and exit {#reverse}

With a reverse entry, the pilot flies past the side of a [gate](#gate), turns round and comes back through it. With a reverse exit,
they go through and then turn back past the side of it. "On the left" is the pilot's left, as they reach the gate or as they
leave it. See [Entries and exits](../event/track#turns).

## Round {#round}

One pass through all of a group's line-ups. In a bracket, "Round 1" also names a step of the knockout,
where each race runs only once.

## Rounds combine by {#rounds-combine-by}

The setting that decides how a pilot's races add up to one place in the group's ranking. The choices are
[Points, added up](#points-added-up), [Best result](#best-result), [Single race](#single-race) and [First
to win N](#first-to-win-n).

## Row label {#row-label}

The name of a group's row in the running order, when the session runs **One group at a time**.
Neighbouring groups with the same label share a row. Under **Take turns**, the rows read Round 1, Round 2
and so on, and the label isn't used.

## Run this next {#run-this-next}

A button on Race control that moves a race in an active session up to run next. **Put it back in
order** undoes it. See [Run this next](./race-control#run-this-next).

## Running order {#running-order}

The order races are meant to run in. The app works it out from the wires, because a race can't run before
the races that feed it. A session's own setting decides the rest: **One group at a time**, or **Take
turns, round by round**.

## Saved format {#saved-format}

A format saved for other events to start from. It keeps the nodes, wires, rules and layout, and the names
of the sessions, disciplines and classes. It leaves out the entrants and any hand changes. Saved formats are kept in the
[format library](#format-library).

## Saved track {#saved-track}

A track you have given a name, so that it is easy to find and use at other events. Each event gets a copy of its own. Tracks
without a name are on the **All tracks** page too, under the event that flew them. See [Using a track
again](../event/track#saved-tracks).

## Scored on {#scored-on}

The setting that decides how one race is scored. The choices are [Race result](#race-result), [Best
consecutive laps](#best-consecutive-laps) and [Average of fastest laps](#average-of-fastest-laps). On
[Team standings](#team-standings), it decides how a team scores instead.

## Seats {#seats}

How many pilots a line-up holds. Seats set at a [Draw](#draw) carry on to any line-up that one of its
outputs fills alone.

## Sector {#sector}

One part of a lap, from one timer to the next. A [split timer](#split-timer) divides the lap into two sectors, and
two split timers divide it into three. The last sector always ends at the start/finish line.

## Seeded by number {#seeded-by-number}

The way a bracket's own draw deals pilots, placing each seat from the rule book's chart. You can't choose
it yourself, and those seats can't be changed by hand.

## Seeding {#seeding}

The setting that decides how a [Draw](#draw) deals pilots into line-ups. The choices are [Drawn by
hand](#drawn-by-hand), [In ranking order](#in-ranking-order), [Snake seeding](#snake-seeding), [Bracket
seeding](#bracket-seeding) and [Random draw](#random-draw).

## Session {#session}

A block of the event that runs the groups put in it. Races count towards the [Active](#active) one as
they run.

## Short name {#short-name}

The code that names a group's or line-up's races, such as Q or H1. A group's short name also marks seats
that are waiting for a pilot, so "Q · 1st" means whoever finishes 1st in Q.

## Single race {#single-race}

A way to run and rank a group, where it runs one race and the ranking is the order that race finished in.

## Small final {#small-final}

An extra race for the pilots out in the semi-finals, deciding the places below the final. It is only
offered without double elimination.

## Snake seeding {#snake-seeding}

A way for a [Draw](#draw) to deal pilots a seat at a time across the line-ups and back, so that each
line-up gets a similar mix of fast and slower pilots. Twelve pilots in four line-ups come out as 1, 8, 9
/ 2, 7, 10 / 3, 6, 11 / 4, 5, 12.

## Split-S {#split-s}

Flying over the top of a [gate](#gate), turning down, and coming back through it. In a reverse split-S the pilot goes through the
gate first, then climbs and turns back over it. See [Entries and exits](../event/track#turns).

## Split timer {#split-timer}

A [timer](#timer) part of the way round the lap, which times the [sectors](#sector). It never changes a lap time or a
result, as those come from the timer on the start/finish line. See [Adding timers round the
course](../timer/#split-timers).

## Standings {#standings}

A node that stacks rankings into one list of places. Each [tier](#tier) is a level of places filled by what is wired into it, top tier first. The final places of an event come from these,
where [Event result](#event-result) is ticked.

## Switch {#switch}

A node inside a bracket with a [Grand-final reset](#grand-final-reset). It passes on the result of the
reset race if it was needed, or the grand final's if it wasn't. It shows **Reset needed**, **No reset**,
or **Waiting** until that is known.

## Starting grid {#starting-grid}

The row of launch stands the drones take off from. It is on the [track](../event/track#draw), but isn't part of the lap.

## Taking turns {#taking-turns}

[Sessions](#session) that share the track, swapping after each round or after each race, instead of running one after
another. They are all [Active](#active) at once. See [Taking turns](./format#taking-turns).

## Team standings {#team-standings}

A node that ranks teams from a ranking of pilots, on **Lowest sum of places** or **Points per place**.
**Pilots who count** says how many of a team's best pilots score, and leaving it blank counts them all.

## Threshold {#threshold}

How strong a pilot's signal has to be for a [timer](#timer) to count a pass. It should be below the weakest real pass
and above everything else. Every pilot has the default set on the Timing page, unless they have a
[custom threshold](#custom-threshold). See [Setting the timer's levels](../timer/levels).

## Tier {#tier}

One level of places in a [Standings](#standings) node, filled by what is wired into it. Everyone in a higher
tier places above everyone in a lower one. In tiered finals, the A Final is one tier and the B Final the next.

## Timer {#timer}

The electronic device that detects each drone's radio signal as it flies past, often placed at the foot
of a [gate](#gate). Race control times its races with the timer chosen on the Timing page.

## Timer slot {#timer-slot}

A part of a [timer](#timer) that follows one channel at a time. Race control tunes each timer slot to a
pilot's channel for each race. Each has its own threshold, its own background (its signal level with
no drone on), and can be set aside if it gives trouble. On a LapRF each timer slot has a
[receiver](#receiver) of its own; a timer with one receiver listens to each of its timer slots in turn.
Beside a pilot's name on the Race control page it is shortened to TS, so TS 3 is timer slot 3.
Not to be confused with a [format slot](#format-slot) or a [video slot](#video-slot).

## Timing point {#timing-point}

A place on the course, part of the way round the lap, where a [split timer](#split-timer) can stand. You put them on the
[track map](../event/track#timing-points), which can be drawn before you know which timers you will have.

## Usual class {#usual-class}

The [class](#class) a pilot normally flies in, kept with them on the Roster. They are put in it when they are entered in an event
that has a class of that name. See [Pro and Sport](../event/pilots-and-teams#classes).

## Version {#version}

A saved state of the format. Each change makes a new one, though moving a node on the canvas doesn't.
Going back saves the old one again as the newest, and is refused if it would change a line-up that has
raced.

## Video slot {#video-slot}

One of the nine cells of the video wall, on the Broadcast page, each holding one channel. The pilot grid
overlays place each pilot's tile in the video slot holding their channel, and leave out a pilot whose
channel has none. See [Say which channel is in which tile](/broadcast/pilot-video#video-wall). Not to be confused with a [format slot](#format-slot) or a [timer slot](#timer-slot).

## Winner must finish {#winner-must-finish}

An option for [First to win N](#first-to-win-n), used for MultiGP's Chase the Ace. A win counts only if
the winner completed the race distance, and a race nobody finishes scores nothing.

## Withdraw {#withdraw}

Takes a pilot out of every line-up at a [Draw](#draw), and they leave by [Not in a
line-up](#not-in-a-line-up). The other seats refill around them, except in [Drawn by
hand](#drawn-by-hand). A pilot in a line-up that has raced can't be withdrawn.

## Your timers {#your-timers}

The [timers](#timer) Lapstream knows, each with a name, kept for all your events. You choose from them when you put a timer
on an event's course. See [Naming your timers](../timer/#your-timers).
