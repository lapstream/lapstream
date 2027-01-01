# Format page

The Format page says what is meant to run at the event: which races there are, and how pilots move from
one to the next. The [Race control page](./race-control) answers a different question: what has run, and
what is running.

This page explains each setting on the Format page: what it does, why you might change it, and what
happens if you change it once racing has started. If you are new to formats, read [How a format
works](../explanation/how-a-format-works) first. To pick a built-in format and fit it to your pilots,
see [Choosing a format](../event/choosing-a-format). For a quick definition of any word, see the
[Glossary](./glossary).

## The canvas {#canvas}

A format is drawn as a graph. Each box is a **node**, which does one job, such as dealing pilots into
line-ups or running races. The lines between the nodes are **wires**. A wire carries one thing: a list of
pilots in order, called a **ranking**. A node passes on its pilots from its **outputs**, the sockets on
its right-hand side.

The way a wire is drawn shows how settled the pilots on it are:

- **Dotted:** nobody is known yet, because the group it comes from hasn't raced. Its places read like
  "Q · 1st", meaning whoever finishes 1st in Q.
- **Dashed:** the pilots are [provisional](./glossary#provisional). They follow a ranking that can still
  change, because more races are to come.
- **Solid:** the ranking is final and won't change.
- **Faint:** the wire carries nobody, such as a bracket's **Not in the bracket** output when every
  pilot got into the bracket.

So as an event goes on, the wires turn solid one stage at a time, from the entrants down to the event
result.

The format can only be changed after you press **Edit**, which also switches to the Canvas view. Edit is
off whenever the page opens, so a stray drag on race day can't rewire anything. While it is on, clicking
a node shows its settings in the side panel, and each change saves straight away as a new
[version](#version).

Ranking groups, draws and brackets have a lot of settings, so theirs are folded into sections. Each section has a line saying what it is set
to, such as "Race result, 3 laps", so you can read the whole setup without opening anything. Click a section to open it. It stays
open as you click from one node to the next, which makes it easy to compare the same setting on several groups. If a line turns amber,
something in that section needs a look, such as a line-up with more pilots than seats.

Many settings have a small **i** beside them. Point at it for a short explanation.

While editing, you can use these controls on the canvas:

- **Add a node:** right-click the canvas, or press Shift+A.
- **Wire two nodes:** drag from one socket to another.
- **Cut a wire:** right-click it.
- **Put a node in a session:** drag it onto the session's box.
- **Copy a node:** press Shift+D, or use **Duplicate** in its panel.
- **Remove a node:** press Delete, or use **Remove** in its panel.

**During an event:** you can't remove a ranking group that has raced, or cut a wire into one. The app
refuses because those races would no longer belong anywhere.

## Changing things during an event {#during-an-event}

You can change most of a format after racing has started, so each setting below has a **During an event**
note. Whatever you change, one or more of three things happens:

- **Results are worked out again.** The app doesn't store results as a finished list. It works them out
  from the stored laps each time they are shown, so changing a scoring rule re-scores the races already
  flown. If you change the rule back, the old result returns.
- **Later line-ups follow, or are flagged.** A line-up that isn't locked simply takes its new pilots. A
  locked one keeps its pilots and shows **Changed**, so that you can [decide what to do](#late-changes).
- **The change is refused,** if it would change who should be in a line-up that has already raced. Those
  pilots have flown, and that can't be undone. The message says which line-up is affected: "That would
  change A Final, which has already raced."

This means the same change can be fine at one point and refused at another. Changing how Qualifying is
scored is accepted right up until A Final flies. After that, a new ranking could mean the wrong pilots
flew in A Final, so the change is refused.

## Ranking group {#ranking-group}

A ranking group is the node that runs races. It holds the line-ups, the scoring rules and the results,
and it passes on the pilots as a ranking. Qualifying is a ranking group, and so are the finals.

Its settings are in six sections:

- **Race:** how one race is scored
- **Rounds:** how many times each line-up flies, and how those races add up to a ranking
- **Line-ups:** the pilots who fly together
- **Race control:** the channels, the time limit and the countdown
- **Names:** what the group and its races are called, and the session it is in
- **Outputs:** where its ranking goes next

They are described below in the same order.

### Scored on {#group-scored-on}

This decides how one race is scored, and so what a pilot is trying to do when they fly it. There are
three choices:

- **Race result:** whoever completes the [race distance](#group-race-distance) in the shortest total time
  wins. This suits finals, where pilots race each other directly.
- **Best consecutive laps:** a pilot's fastest unbroken run of laps counts, however many [Laps
  counted](#group-laps-counted) asks for. This suits qualifying, where one mistake needn't end a pilot's
  chances.
- **Average of fastest laps:** the average of a pilot's fastest laps counts, and they needn't be back to
  back. This is the most forgiving of the three, because a bad lap between two good ones does no harm.

For example, take a pilot who flies laps of 35.1, 34.2, 33.9, 36.0 and 34.0 seconds, with Laps counted
set to 3. Their best consecutive laps are the first three, which total 103.2 seconds. Their average of
fastest laps uses 33.9, 34.0 and 34.2, which average 34.03 seconds.

**During an event:** every race the group has flown is re-scored, so its ranking can move. Later line-ups
then react as described in [Changing things during an event](#during-an-event).

### Race distance {#group-race-distance}

The most laps a pilot may fly in a race. Scored on **Race result**, a group needs one: pilots who
complete the distance rank by their total time, and pilots who don't rank below them, by laps
completed and then total time. Scored any other way, it is up to the event's rules: a qualifying round
on the fastest 3 laps may let each pilot fly 3, 4 or 5 laps, or leave it blank, for as many as fit in
its time. It can't be fewer than the laps counted.

**During an event:** the races already flown are re-scored against the new distance, which can change the
order a lot. Changing 3 laps to 4 lifted pilots who had flown four laps above faster pilots who had only
flown three. Later line-ups then react as described in [Changing things during an
event](#during-an-event).

### Laps counted {#group-laps-counted}

How many laps count when the group is scored on **Best consecutive laps** or **Average of fastest laps**.
It is separate from how long pilots actually fly: a race can count the best 3 laps in a row while pilots
fly five or six. If you leave it blank, the group uses the event's own Laps counted setting, from the
Events page.

**During an event:** every race the group has flown is re-scored using the new number. Later line-ups
then react as described in [Changing things during an event](#during-an-event).

### Judging {#group-judging}

This decides whether judges can give penalties in this group's races, and where those penalties take
effect:

- **Off:** there are no judges.
- **Advisory:** penalties go to the race director, who enters them in the timing system. Choose this
  when the official result is kept in the timing system.
- **Judged:** penalties count in this app, and the timing system is never changed. Choose this when this app's
  result is the official one.

A group inside a bracket takes the setting from its [bracket](#bracket-judging).

**During an event:** you can change it at any time. Confirmed penalties count in the score only while the
group is **Judged**.

### Repeats {#group-repeats}

How many rounds the group runs, where a round is one pass through all of its line-ups. Repeats of 3 means
three rounds in all, so 6 line-ups make 18 races.

Leave it blank to make the group **open**: rounds carry on until you [stop the session](./race-control#stopping). This
suits qualifying, where you often run until the time runs out. Within one session, the groups must either
all be open or all have a number.

Two options under [Rounds combine by](#group-rounds-combine-by) set Repeats for you. **Single race**
fixes it at 1, and **First to win N** shows **Until won**, because the group runs until someone has won
enough.

**During an event:** raising it adds races, and lowering it removes races not yet flown. Changing open to
a number renames the races, for example from H1 in the row R1 to Q1/H1.

You can't lower it below a round that has raced. To drop those rounds, first use **Take out** on each of
their races, on the Race control page (see [Races that ran](./race-control#races-that-ran)). Those races
then stop counting, and the ranking goes back to the rounds that remain.

### Rounds combine by {#group-rounds-combine-by}

A pilot flies several races in a group, and this decides how those races add up to one place in the
ranking. There are four choices:

- **Points, added up:** each race gives points for finishing position, and the [points](#group-points)
  are totalled. This rewards a pilot who does well every time. Ties go to laps, then total time. A pilot
  who didn't start, or was disqualified in a judged race, scores nothing for that race.
- **Best result:** each pilot keeps only their best race, so a bad round doesn't count against them. With
  **Average of fastest laps** it works slightly differently: it takes their fastest laps from all rounds
  together, rather than from one race.
- **Single race:** the group runs one race, and the ranking is the order that race finished in.
- **First to win N:** the group keeps racing until someone has won enough races. The other pilots are
  placed by adding up their finishing positions, where lower is better, and then by the last race.

**During an event:** the races already flown are re-scored. Switching to **First to win N** ends the
group straight away if someone has already won enough.

Switching to **Single race**, or from **First to win N** to anything else, sets Repeats to 1. That is
refused once a later round has raced, because [Repeats can't go below a round that has
raced](#group-repeats).

### Wins needed {#group-wins-needed}

How many race wins decide a group using **First to win N**. With 2, the group ends as soon as a pilot has
won two races, so it could take two races, or several more if the wins are shared around.

**During an event:** the races already flown are counted again. If someone already has enough wins under
the new number, the group ends straight away.

### Winner must finish {#group-winner-must-finish}

An option for **First to win N**, used for MultiGP's Chase the Ace. Without it, whoever places first gets
the win, even if they didn't complete the distance. With it, a win counts only if the winner completed
the [race distance](#group-race-distance). A race that nobody finishes scores nothing at all, so no
finishing positions count from it either, and the group carries on until someone has won enough.

**During an event:** the races already flown are re-scored by the new rule.

### Points {#group-points}

The points for 1st, 2nd, 3rd and so on, typed as a list such as `10, 7, 5, 3, 1, 0`. It is used by
**Points, added up**. With that list, a pilot who finishes 1st, 2nd and 1st over three rounds scores 27.
A place beyond the end of the list scores nothing.

**During an event:** the races already flown are re-scored, and the event result follows.

### Rank pilots {#group-rank-pilots}

This setting appears once a group has more than one line-up. It decides how pilots from different line-ups
are placed against each other:

- **All together:** every pilot is compared with every other, whichever line-up they flew in. This suits
  qualifying, where the heats are only a way of getting everyone round the track.
- **Line-up by line-up:** everyone in the first line-up is placed first, then everyone in the second, and so
  on. Within a line-up, pilots are placed on their results as usual. This suits finals.

The second choice lets one group hold all of your finals. Say the A and B Finals are two line-ups in the same
group, and the winner of the B Final scores 30 points while the best pilot in the A Final scores 22. Ranked
**All together**, the winner of the B Final would win the whole event. Ranked **Line-up by line-up**, they are placed
7th, just below the six pilots in the A Final.

Ranked this way, each line-up is treated as a race of its own. Its races are named after it, so the A Final's are
A1, A2 and A3. The boards show it by itself while it flies, and the event result lists the pilots under
the name of their final. With [First to win N](#group-rounds-combine-by), each line-up carries on until it has its
own winner.

You still need a group for each final if you want them to have different rules, such as more races in the A Final, or
if the winner of one final moves up into the next.

**During an event:** no races are lost, but the ranking can change a lot, and the event result follows.
Later line-ups then react as described in [Changing things during an event](#during-an-event).

### Fly {#group-fly}

This also appears once a group has more than one line-up. It decides which line-up flies first in each round:

- **First line-up first:** the order they are listed in.
- **Last line-up first:** the other way round. With finals listed from A to D, each round then starts with the D Final
  and ends with the A Final.

The ranking isn't affected.

**During an event:** change it between rounds. In the middle of a round, the races that should now have
come earlier are marked as skipped, and you would have to use [Run this next](./race-control#run-this-next) on each of them.

### Line-ups {#group-line-ups}

The sets of pilots who fly together. Each has a name, a short name and a number of **seats**, which is
how many pilots it holds. **All line-ups** sets the seats on every line-up at once. **Pilots** shows how
many pilots each one has, as it does at the [Draw](#draw-line-ups).

A group runs the same line-ups in every round, so pilots keep their channel and know roughly when they
fly next. Pilots only change line-up when they reach the next [Draw](#draw).

You will normally change line-ups at the [Draw](#draw-line-ups) that fills them, rather than here,
because that keeps the two in step. If that draw makes [enough line-ups for everyone](#draw-line-ups), you can only
add or remove them there. A change made here stays on the group. The exception is a line-up's name: the draw and
the group each have their own, so if you rename one, rename the other as well.

**During an event:** a line-up that has raced can't be removed. You can reduce a line-up's seats below
the number of pilots already in it, but it then shows **More pilots than seats** until you sort it out.

### Race control {#group-race-control}

These settings say how the group's races are run. They apply when Lapstream does the timing. Another timing system runs its races by its
own settings.

The channels, minimum lap and countdown are normally the same for the whole event, so you set them once, on the
[Events page](../event/events#details), and every group uses them. Set one here only if this group needs something different. The group then
keeps its own, even if you change the event's.

- **Channels:** the video channels the pilots can be given. Each pilot keeps the channel they last flew on if they can. If two of them flew on the
  same one, the better qualifier keeps it, and the other gets a free channel as far as possible from those in use. In their first
  races, when nobody has flown yet, the pilot in the first seat gets the lowest channel, the second seat gets the next, and so on. There must be at
  least one channel for every seat. The event's channels are shown until you press one, which gives this group its
  own. **Use the event's** puts them back. There is [an example](../event/choosing-a-format#channels) of how a final's channels work out, and
  you can [change one pilot's channel](./race-control#changing-a-channel) on the Race control page.
- **Time limit:** how long the race lasts, in seconds from the start tone. Leave it blank for a race without one.
- **Time to finish a lap:** how long a pilot has to finish the lap they are on when the time limit is up. It has no effect without a time
  limit.
- **Minimum lap:** a pass doesn't count if it comes sooner than this after the pilot's last one. It stops a drone that
  lingers near the timer from being given extra laps. Leave it blank to use the event's, or enter 0 for no minimum.
- **Countdown:** how the race counts down to its start tone. [Running a race](../race-day/running-a-race#start) describes the two kinds. Choose
  **Event's** to go back to the event's countdown.

A group inside a bracket takes these from its bracket, where they are the same for every race.

**During an event:** a change applies to the races still to come, including one that is staged. Races already flown keep the settings they
were flown with, unless you choose to [score them again](../race-day/fixing-laps#left-out-laps). If a new time limit, time to finish a lap or minimum lap
would change any of them, Lapstream lists those races and asks.

### Name {#group-name}

What the node is called on the canvas and in the running order. Choose whatever reads best to you.

**During an event:** you can rename it at any time. No results change.

### Short name {#group-short-name}

A short code used to name the group's races. A group with the short name **A** and one line-up runs races
called A1, A2 and A3. The short name also labels seats that are still waiting for a pilot, so "Q · 1st"
means whoever finishes 1st in the group called Q.

When a session runs [open rounds](#group-repeats), its races are named after their line-ups instead, such
as H3 in the row R2. The mark beside this setting shows how the group's races are named at the moment.

**During an event:** the races take the new name, and no results change.

### Row label {#group-row-label}

The name of the group's row in the running order, when its session runs [One group at a
time](#session-running-order). Neighbouring groups with the same label share a row, which keeps several
races of the same stage together. Under **Take turns, round by round**, the rows read Round 1, Round 2
and so on, so this label isn't used.

**During an event:** you can change it at any time. No results change.

### Session {#group-session}

Which [session](#session) runs the group. A group that isn't in a session never runs, and a check warns
you about it. You can also drag the group onto a session's box on the canvas.

**During an event:** a group that has raced has to stay in its session.

### Outputs {#group-outputs}

Outputs let you send different parts of the ranking to different places. Each output takes a range of
places: **From** is the first place it takes, and **To** is the last. Leaving **To** blank means
**Last**, the end of the ranking.

A new group has one output, which carries the whole ranking, and one wire out of it can feed both a
[board](#board) and the next stage. Say the top 16 in qualifying go to a Pro bracket and everyone else to
a Sport bracket. There are two ways to split them:

- **Chain the stages.** Keep the one output and wire it into the Pro bracket, which takes as many pilots
  as it has seats, from the top. Then wire the Pro bracket's **Not in the bracket** into the Sport
  bracket. The cut follows the bracket's size if you change it, so there is only one number to keep
  right. A [draw](#draw) does the same with **Not in a line-up**. This suits most events where one stage
  fills up and the rest carry on.
- **Make two outputs,** one from 1 to 16 and one from 17 to Last, and wire each to its bracket. You need
  this when the split isn't simply "fill this stage, then pass on the rest", such as a band of places
  from 9th to 16th. It is also how a bracket's own races work: 1st and 2nd go through to one race, and 3rd
  and 4th drop to others, so each place has an output of its own.

Outputs can overlap, which is useful for boards. If you made two outputs for the racing, you can add a
third from 1 to Last and wire it only into a board, to show the whole ranking.

**During an event:** the change is refused if it would alter a line-up that has raced. A check warns if
an output leaves pilots with nowhere to go, meaning that no output takes them on to anything but a board.

## Draw {#draw}

A draw deals a ranking into line-ups. It is how pilots get from a list into groups who fly together, so
you will usually find one in front of every stage of an event. A draw has one output for each line-up,
plus one for pilots who [have no seat](#draw-not-in-a-line-up).

A draw is one line on [Preview](#views), under the session it feeds. The line says how many pilots are in line-ups, and
turns amber where something needs doing, such as a late pilot with no heat. Click it to open the line-ups, where you
[move pilots](#draw-hand-changes). The draw's panel on the canvas has its rules, and **Show the line-ups on Preview** takes
you to them.

### Seeding {#draw-seeding}

This decides how pilots are dealt into the line-ups. Three of the choices follow the order of the
ranking. Here is how twelve pilots, numbered by their place in the ranking, come out in four line-ups:

| Seeding | Line-ups | When to use it |
|---|---|---|
| **In ranking order** | 1, 2, 3 / 4, 5, 6 / 7, 8, 9 / 10, 11, 12 | Tiered finals, with the fastest pilots together in the A Final |
| **Snake seeding** | 1, 8, 9 / 2, 7, 10 / 3, 6, 11 / 4, 5, 12 | Balanced line-ups, each with a mix of fast and slower pilots |
| **Bracket seeding** | 1, 8, 9 / 4, 5, 12 / 2, 7, 10 / 3, 6, 11 | The start of a knockout, because seeds 1 and 2 can only meet in the last race |

The other two choices ignore the ranking's order:

- **Random draw** deals pilots at random. It is the usual choice for qualifying, because nobody has a
  ranking yet. Pilots are spread evenly, so 24 pilots in six line-ups of 6 become six line-ups of 4
  rather than four full ones and two empty ones. [Fill](#draw-fill) can change that.
- **Drawn by hand** leaves everyone in [Not in a line-up](#draw-not-in-a-line-up) until you choose. Open the draw on
  Preview, use **Pick pilots** on a line-up, then click the names to put in it.

**Bracket seeding** needs every line-up to have the same number of seats, and its seats can't be changed
by hand.

**During an event:** the change is refused if it would alter a line-up that has raced, which usually
means once any of them has. A draw that hasn't raced can change freely. Pilots you placed by hand stay
where they are.

### Line-ups {#draw-line-ups}

The **Line-ups** setting decides how many there are:

- **A list you make** has the line-ups you add and remove yourself. Use it when you know how many you want,
  such as an A and a B Final and nothing after them because there isn't time.
- **Enough for everyone** makes as many as it takes to seat every pilot who arrives, with the seats you set.
  Use it when you don't know how many pilots will come. With 6 seats, 12 pilots make an A and a B Final, and 30
  make an A to an E Final.

With **Enough for everyone**, the number of line-ups changes by itself when you add or remove a pilot, withdraw
one, give pilots classes or change the seats. A new line-up has the same seats as the last one. Two kinds of
line-up are never removed: one you have moved a pilot into by hand, and one that is wired somewhere other than
the group this draw fills. Until pilots have been entered, the draw keeps the line-ups it has.

Bracket seeding doesn't have this setting, because a bracket starts with a set number of races.

Each line-up has a name and a number of seats. When a draw fills one group line-up for line-up, as a
qualifying draw does, it leads that group: adding, removing or resizing a line-up here does the same
there. This means you can resize qualifying for a different number of pilots in one place, and **Enough for
everyone** changes the group as well as the draw. A new line-up is named after the last one, so Heat 4 follows
Heat 3, and the C Final follows the B Final.

If each of your finals is a ranking group of its own, a new line-up has no group to go to until you add one and
wire it. A check warns you that its pilots go nowhere.

Beside the seats, **Pilots** shows how many pilots each line-up has, and the last row counts those who are
[not in a line-up](#draw-not-in-a-line-up). Watch it as you change the seats: with 13 pilots and finals of 6,
it shows 6, 6 and 1, so you can see that somebody would fly the C Final alone. A number in amber means that a
line-up has more pilots than seats.

A line-up with nobody in it isn't a race, so it is left out of the running order and marked **Not needed**. It is a
race again as soon as somebody is in it. A line-up whose pilots could still come is different: it waits for them.
That is so for a class's finals until the classes can be split, and in a draw by hand while there are pilots you
haven't placed.

You can see the numbers before you know who the pilots are. Ahead of qualifying, the A Final already shows 6.
After a [Class filter](#class-filter) there is a dash instead, because nobody knows how many pilots of each class
are coming until they have been ranked.

**During an event:** once one of the draw's line-ups is [locked](#locked-line-ups) or has flown, adding a line-up moves
nobody. If filling it would mean dealing the pilots again, it starts empty, for you to [put pilots in](#draw-hand-changes).
Removing a line-up that has raced is refused.

With **Enough for everyone**, the number of line-ups stays as it is once one of them is
[locked](#locked-line-ups) or has flown, so that a late change can't rearrange an event that is under way. If you
need another line-up after that, change the setting to **A list you make**, and then add it as above.

### Fill {#draw-fill}

This decides what happens when there are more seats than pilots. With 13 pilots and three line-ups of 6:

| Fill | Line-ups | When to use it |
|---|---|---|
| **From the top** | 6, 6 and 1 | Finals, when you want a full A Final |
| **Spread evenly** | 5, 4 and 4 | Qualifying, or finals where you don't want anyone to fly alone |

It is offered for **In ranking order**, which fills from the top unless you change it, and **Random draw**,
which spreads evenly unless you change it. Ranking order stays in order either way, so the fastest pilots are
still together in the first line-up. The other seedings have a pattern of their own.

### Not in a line-up {#draw-not-in-a-line-up}

The output for pilots with no seat: those who didn't fit in the line-ups, and anyone you have withdrawn.
Wire it to a tier of the event result, so that those pilots still get a place. If you leave it unwired, a
check warns that they go nowhere.

### Session {#draw-session}

Draws the box of the session you pick around the draw on the canvas, so that it sits with the group it feeds.
It changes nothing else, because the group's own [Session](#group-session) decides when its races run.

### Moving and withdrawing pilots {#draw-hand-changes}

The rule you chose under Seeding won't always give you what you need, so you can override it for one
pilot. On [Preview](#views), click the draw to open its line-ups, then click a pilot. The side panel offers three actions:

- **Move to** puts them in another line-up. With a dealt draw, the other seats refill around them by the
  rule.
- **Withdraw** takes them out of every line-up, for a pilot who has gone home or broken their quad. They
  leave by [Not in a line-up](#draw-not-in-a-line-up).
- **Put back where the rule puts them** undoes a move or a withdrawal for that pilot.

The last change is named near the top of the side column, with an **Undo**. Each click takes back one more change,
and it still works after you close the page or on another computer. It can't change a line-up that has raced.
**Clear hand changes** puts every pilot in the draw back at once, and you can undo that too.

These changes belong to the event and not to the format. They don't make a new [version](#version), and going back to
an earlier version leaves them as they are. If that version doesn't have one of the line-ups, the changes that put pilots
in it are cleared, and the version's note says how many.

A bracket's seats can't be changed by hand.

**During an event:** you can't move or withdraw a pilot who has flown in a line-up. One who never took off can still be
taken out of it, and their seat stays empty in case they turn up. If you withdraw a pilot from a final that hasn't raced,
the next pilot in the ranking moves up to take the seat.

A [late pilot](../event/pilots-and-teams#late) waits in [Not in a line-up](#draw-not-in-a-line-up). You can move them into
any line-up of a qualifying draw, even one that has raced, and they have no result for the rounds they missed.

## Entrants {#entrants}

The node that every format starts from. It shows how many pilots are entered, but the list itself belongs to the
event, on the **Entrants** tab of the Events page. **Change who is entered** takes you there. That is why a
[saved format](#save-by-name) can be reused for another event, and why going back to an earlier [version](#version) of
the format doesn't change who is entered. [Putting pilots in an event](../event/pilots-and-teams#enter) shows how to enter
them.

The order pilots were entered in only matters if this node is wired straight into a draw or bracket that seeds from it,
as it is in the built-in **Heads-up knockout**.

### Disciplines {#entrants-disciplines}

If the event has several [disciplines](./glossary#discipline), such as 5-inch and Tinywhoop, the node has an output for
each. Everything after an output is that discipline's own format: its own heats, finals and result. A pilot who flies in
both goes down both.

When a discipline has no races yet, the node's panel offers to **start it from a format**. You choose from the same formats
as for a new event, and its races are added below the others, in sessions of their own. They are named after the
discipline, so its finals are the Tinywhoop Finals, and its result is on a board called `tinywhoop-result`.

To remove a discipline that has races, first cut its wires on this node.

### Classes {#entrants-classes}

If the event is split into [classes](./glossary#class), such as Pro and Sport, the node shows how many pilots are in each.
A class does nothing on its own. It only affects the racing once a [Class filter](#class-filter) uses it.

**During an event:** if a class filter uses the class you change, that pilot moves to its other output
straight away. Later line-ups then react as described in [Changing things during an
event](#during-an-event), so the change is refused if a line-up that has raced would get different
pilots.

## Class filter {#class-filter}

A class filter splits one ranking into two by class, keeping the order within each. Use it when pilots of
different classes share part of an event, but race or get results apart.

For example, say your pilots are either Pro or Sport, and they all fly the same qualifying, but each
class should have its own finals. Wire Qualifying's ranking into a class filter and tick **Pro**. The
node then has two outputs:

- **Pro** carries the pilots in the classes you ticked.
- **Other classes** carries everyone else: the Sport pilots, and any pilot with no class.

Each output is a ranking of its own, so the fastest Sport pilot is 1st on **Other classes**, even if they
were 5th overall. You can wire each output into its own [Draw](#draw) to seed that class's finals.

The built-in format **Qualifying split by class** is set up this way, with an [event result](#standings-event-result) for
each class. If each class should have its own qualifying too, start from **Separate qualifying for each class**, which has the
class filter straight after the Entrants node.

You can also use a class filter after an event result, to publish a separate board for each class.

The classes on offer are the event's own, from the **Entrants** tab of the Events page. A seat whose pilot
isn't known yet can't be sorted, so it waits at the filter until they are, and the panel shows how many
are waiting.

**During an event:** changing the ticks moves pilots between the two outputs straight away. Later
line-ups then react as described in [Changing things during an event](#during-an-event), so the change is
refused if a line-up that has raced would get different pilots.

## Bracket {#bracket}

A bracket is a ready-built knockout, shown as one node so that its dozens of races don't fill the canvas.
Wire a ranking into it, and it takes as many pilots as it has seats, from the top. It has two outputs:
the bracket's places, and **Not in the bracket** for the pilots who didn't get in.

**Open the bracket** (or press Tab) to see the races inside. You can look at them, but you can't edit
them one by one. The rule book's chart decides where each place goes, which is why every race has one
output per place, and the bracket builds its races from the settings below. Changing one of those settings
rebuilds the races, so it would overwrite any edit made to a single race. To change something for every
race, such as the race distance, use the bracket's settings.

**During an event:** changing any setting except the name rebuilds the races inside. Races already flown
stay in place as long as their line-ups don't change.

### Bracket {#bracket-chart}

Which chart to use, which sets how many pilots take part and who meets whom:

- **FAI** for 16, 32 or 64 pilots, with four pilots in a race.
- **MultiGP** for 16 pilots, with four pilots in a race.
- **Heads-up** for 8 or 16 pilots, with two pilots in a race.

Choosing a chart also sets the [final](#bracket-final) and [knockout places](#bracket-knockout-places)
its rule book uses, so check those if you had changed them.

**During an event:** the change is refused once a race has run, because the line-ups would change.

### Double elimination {#bracket-double-elimination}

Think of this as giving every pilot two lives. In each race the top half go through. The rest lose a life
and drop to the losers' side, where they can fight their way back. Missing out again on the losers' side
costs their last life, and their event is over.

With double elimination off, each pilot has one life, so the first race they miss out in ends their
event. Turning it off also turns the [small final](#bracket-small-final) on. FAI and heads-up brackets
offer the choice, and MultiGP's bracket is always double elimination.

**During an event:** the change is accepted if no race already flown would change. Turning it off on FAI
32 with the first race flown cut the bracket from 30 races to 16, and kept that race.

### Small final {#bracket-small-final}

An extra race for the pilots knocked out in the semi-finals, deciding the places just below the final. On
an FAI bracket it decides 5th to 8th, and on a heads-up bracket it decides 3rd. It is only offered
without double elimination, because the losers' side already separates those pilots.

If you turn it off, those pilots are placed by [Knockout places](#bracket-knockout-places) instead.

### Knockout places {#bracket-knockout-places}

How to order pilots who go out of the bracket at the same stage. It offers the same three choices as
[Knockout places on Standings](#standings-knockout-places), which has a worked example.

**During an event:** the change is accepted.

### Race distance {#bracket-race-distance}

How many laps each race in the bracket is flown over. Every race in a bracket uses the same distance, and
the first pilots to complete it go through.

**During an event:** the change is accepted, and the races already flown are re-scored.

### Judging {#bracket-judging}

This does the same job as [Judging on a ranking group](#group-judging), but for every race in the bracket
at once: **Off** has no judges, **Advisory** sends penalties to the race director for the timing system, and
**Judged** counts them in this app.

**During an event:** you can change it at any time. Confirmed penalties count in the score only while the
bracket is **Judged**.

### Final {#bracket-final}

How the last race is decided:

- **One race:** the order it finishes in is the result.
- **First to two wins:** the final repeats until a pilot has won two races. The other pilots are placed
  by adding up their finishing positions, where lower is better, and then by the last race. On a MultiGP
  bracket, a win also needs the pilot to complete the race distance, as [Winner must
  finish](#group-winner-must-finish) describes. On FAI and heads-up brackets, placing first is enough.

**During an event:** the change is accepted, except that changing to **One race** is refused once a
second final race has run.

### Ironman {#bracket-ironman}

A MultiGP rule that rewards dominance, offered when the final is first to two wins. If the top qualifier
has gone through the bracket unbeaten, they win the final by winning just its first race.

**During an event:** the change is accepted.

### Grand-final reset {#bracket-grand-final-reset}

An option for heads-up double elimination with a final of one race. The grand final is between the winner
of each side. The pilot from the winners' side hasn't lost a life yet, so if the pilot from the losers'
side beats them, each pilot has now lost once. With this on, the grand final then runs a second time to
settle it.

### Race control and names {#bracket-race-control}

The channels, time limit, minimum lap and countdown are the same settings as [on a ranking group](#group-race-control), used for every race in the
bracket. **Names** holds the bracket's name and its [session](#session).

### Ungroup and Remove {#bracket-actions}

**Ungroup** turns the bracket's races into ordinary nodes that you can edit one by one, for a one-off
variant of a bracket. You can find it on the bracket's panel, and on the panel of any race inside it. It
has a cost, which the app states before it goes ahead: the bracket overlay no longer shows it, the shared settings above are gone, and it can't be grouped again. The only way back is to
restore an earlier [version](#version). It still works after racing has started.

**Remove** deletes the bracket, and is refused once one of its races has run.

## Standings {#standings}

A standings node turns several rankings into one list of places. It does this with **tiers**. A tier is a
level of places, filled by whatever is wired into it. The tiers stack from the top: the first tier's pilots
take the first places, and each tier below carries on from where the one above stopped.

For example, this is the event result of a format with tiered finals:

| Tier | Wired from | Pilots | Places |
|---|---|---|---|
| A Final | The A Final's ranking | 6 | 1st to 6th |
| B Final | The B Final's ranking | 6 | 7th to 12th |
| Not in a final | The draw's **Not in a line-up** output | 3 | 13th to 15th |

You never set how many places a tier has, because that comes from how many pilots arrive. What you decide is
the order of the tiers, and that order is the point of the node: every pilot in the A Final places above every
pilot in the B Final, even one who flew slower laps.

**During an event:** its settings only change its own places, so they are accepted unless a line-up that
has raced depends on those places.

### Knockout places {#standings-knockout-places}

Pilots knocked out at the same stage of a knockout have no race between them to separate them, so this
rule places them. It applies only to tiers ticked [Knocked out together](#standings-tiers).

For example, four pilots go out at the same stage:

| Pilot | Finished in their race | Qualified |
|---|---|---|
| Ash | 3rd | 9th |
| Blake | 4th | 2nd |
| Casey | 3rd | 12th |
| Drew | 4th | 5th |

The three choices place them like this:

- **Tie: share the place.** All four share the same place.
- **By qualifying ranking,** as FAI does: Blake, Drew, Ash, Casey.
- **By race position, then qualifying,** as MultiGP does. Every 3rd goes above every 4th, then by
  qualifying: Ash, Casey, Blake, Drew.

### Qualifying ranking {#standings-qualifying-ranking}

The two rules above that use qualifying need to know which ranking that is, so the node gets a **Qualifying
ranking** socket. Wire the ranking into it, usually from the output of your qualifying group. This wire only
reads the order of the pilots: it takes nobody onward, so the same output can also feed your next race or a
board. It is drawn thinner and darker than a wire that carries pilots.

Without a wire here, pilots the rule can't otherwise split share a place.

The socket appears only where something would read it, which means a rule that uses qualifying and at least
one tier ticked [Knocked out together](#standings-tiers). A socket with a wire already in it stays, so that you
can see the wire and cut it.

**During an event:** wiring it, moving it or cutting it only changes this node's places, so it is accepted
unless a line-up that has raced depends on those places.

### Tiers {#standings-tiers}

Add one tier for each level of places, in order from the top, and wire a ranking into each. A tier's name is
only a label for you. Its pilots keep the order they arrive in, and if several wires go into one tier, the
first wire's pilots come first.

Tick **Knocked out together** on a tier whose pilots went out at the same stage, so that [Knockout
places](#standings-knockout-places) orders them instead. Pilots from a ranking are already in order, so a tier
wired from a whole ranking stays unticked, and for that tier the Knockout places setting does nothing.

### Event result {#standings-event-result}

Tick this on the node where pilots get their final places. Without one, nobody gets a place, and a check tells
you so.

An event can have several, each with its own 1st place, such as one for each class or each
[discipline](#entrants-disciplines). Every pilot has to reach one of them, once for each discipline they fly in, and the
checks tell you if somebody misses out or finishes twice. The commentary uses the node's name, so the winner of a node
called "Pro result" wins Pro.

For example, say 30 pilots qualify, the top 16 fly a Pro bracket and the other 14 fly a Sport bracket. Each bracket feeds
its own Standings node. If only the Pro one is ticked, a check says that 16 of 30 entrants reach the event result. Tick both,
and everyone has a place.

### One result from several competitions {#standings-several-competitions}

If you would rather have one list, add another Standings node with a tier for each competition. Wire the Pro standings into
the first tier and the Sport standings into the second, and tick **Event result** on the new node alone. The Pro pilots
then take 1st to 16th and the Sport pilots 17th to 30th, while each class's own board still shows its places from 1st.

## Combined points {#combined-points}

This node gives pilots points for the places they took in several separate rankings, and adds them up.
For example, if a championship has a final on Saturday and another on Sunday, wire each day's ranking
as a ranking of its own. Each ranking has its own points for 1st, 2nd, 3rd and so on, so Sunday can be worth
more if you want it to be.

Ties go to countback, meaning more 1sts, then more 2nds and so on, then to the better place in the latest
ranking. Pilots still level after all that share a place.

It only reads the rankings wired into it, so those rankings can still go on to the next stage of the
event as well.

To count the races themselves rather than the places, use a [Pooled ranking](#pooled-ranking).

## Pooled ranking {#pooled-ranking}

This node ranks the races of several ranking groups as if they were one group. It exists because a
group's line-ups are fixed. When qualifying needs new line-ups part-way through, or carries on the next
day, it has to continue as a second group, and a Pooled ranking lets both count towards one qualifying
result. With **Best result**, a pilot's best run counts, whichever group they flew it in.

You can also use one just to show several groups together. If Pro and Sport qualify separately, wire both into a Pooled
ranking and that into a [board](#board), and it lists everyone's times in one table. Each class's own ranking still decides
its finals.

Add a ranking for each group and wire the group into it. **Rounds combine by** is **Best result** or **Points, added
up**. The scoring comes from the groups themselves, so a check warns you if they are scored differently,
because their times then can't be compared.

It only reads the rankings wired into it, so a group's ranking can feed a pooled ranking and a new draw
at the same time.

To add up the places from separate rankings instead, use [Combined points](#combined-points).

## Team standings {#team-standings}

This node ranks teams from a ranking of pilots. Wire in the event result to get a final team table. Each
pilot's team comes from their own record, and pilots with no team count for nobody, which a check points
out.

- **Name for overlays:** the name an overlay uses to show this table.
- **Scored on:** **Lowest sum of places** adds up the places of a team's pilots, so a team placed 2nd,
  5th and 9th scores 16, and lowest wins. **Points per place** gives points from the **Points** list, and
  highest wins.
- **Pilots who count:** how many of a team's best pilots score, so that bigger teams don't gain an
  advantage. Leave it blank to count them all. Scored on places, a team with too few pilots ranks below
  the full teams.

Team standings pass no pilots on, because the table is the end of the line.

**During an event:** changes are accepted, and the table is worked out again from the ranking wired in.

## Board {#board}

A board publishes a ranking so that overlays can show it. An overlay asks for a board by its **Name for
overlays**, for example `qualifying` or `event-result`, so two boards can't share one. A board only reads
the ranking wired into it, and changes nothing about the racing. You can wire one from any output,
alongside whatever else that output feeds, so a board for the whole qualifying ranking and a board for
those who missed the top bracket need no outputs of their own.

An overlay's heading uses the name of the ranking wired into the board, such as **Leaderboard: Pro Qualifying**. To change it, rename
that node.

If you have [categories](../event/pilots-and-teams#categories), choose one beside **Pilots** to see its pilots' places
among themselves, with their place in the whole ranking under **Overall**. Every node that ranks pilots has this.

**During an event:** you can rename it, but a scene asking for the old name won't find this board until
you update its overlay URL.

## Reroute {#reroute}

A point on a wire, used to tidy a long one by bending it around other nodes. It has no settings, and
changes nothing about the racing.

## Switch, Group input and Group output {#inside-a-bracket}

You will only see these inside an opened bracket, and they have no settings. **Group input** is where
pilots enter the bracket, and **Group output** is where they leave. **Switch** appears with a
[grand-final reset](#bracket-grand-final-reset), and passes on the result of the reset race if it was
needed, or the grand final's if it wasn't.

## Session settings {#session}

A session is a block of the event, such as Qualifying or Finals. Click its name, in either view, to open
it in the side panel. The panel says whether the session is active and where it stopped; it is run from
[Race control](./race-control#running). It also lists what is in the
session, as the canvas shows it, with a bracket listed once rather than stage by stage. Click any of
them to open its own panel. While **Edit** is on, the session's settings, described below, appear
underneath.

On the canvas, a session is a box drawn around whatever is in it, so it has no position of its own. To
move one, drag its label and its nodes come along. A new, empty session waits in a row below everything
else, and can't be moved until something is in it. A session can only hold ranking groups, brackets and
draws, so nodes such as boards and standings sit outside the boxes. To put one of these three in a session,
drag it onto the box, which lights up to show it will join when you let go. Dragging it back out won't take it out,
because the box stretches to follow; use the **Session** setting in its panel for that. A node can overlap a box without being in it.

### Name {#session-name}

The session's name, shown here, in the strip of races on Race control, and in the overlays' title.

**During an event:** you can rename it at any time. No results change, and it doesn't make a new version.

### Race type {#session-race-type}

**Individual** for races of pilots, or **Team (relay)** for a relay, where the timing system sends one row
for each team and the pages show each team by the pilot flying its stint. A relay's races count nowhere
for now, as a format can't line up teams yet.

**During an event:** you can change it at any time. It doesn't make a new version.

### Running order {#session-running-order}

This decides the order the session's races run in, when it has more than one group. Take a session of A,
B, C and D Finals, of three rounds each:

- **One group at a time** runs all of one group, then all of the next: D1, D2, D3, C1, C2, C3 and so on.
- **Take turns, round by round** runs one race from each group in turn: D1, C1, B1, A1, D2, C2 and so on.
  Pilots then get a break between their races, which gives them time to change batteries and make
  repairs.

Open rounds ignore this setting. They always run line-up by line-up, round after round.

**During an event:** the change is accepted, and races yet to run are put in the new order. It can change
what runs next, and may set off the check for a pilot flying twice in a row.

### Taking turns {#taking-turns}

Sessions run one after another, unless you tick some to take turns with this one. That suits two groups who can share
a track, such as Pro and Sport, or 5-inch and 7-inch: while one races, the other charges batteries and makes repairs. The
built-in format [Separate qualifying for each class](../event/choosing-a-format#class-qualifying) is already set up this way.
**They swap** says how:

- **Round by round** runs all of one session's heats, then all of the other's: Pro R1, Sport R1, Pro R2, Sport R2 and so on. A
  bracket's stages are its rounds.
- **Race by race** swaps at every race: Pro H1, Sport H1, Pro H2, Sport H2 and so on. If one session has more heats, its extra ones end the
  round, so that everyone has flown as many rounds as each other.

Under them is the start of the order you will get.

![Pro Qualifying's settings, with Sport Qualifying ticked to take turns with it round by round, and the order that makes: Pro R1, Sport R1, Pro R2, Sport R2](/images/taking-turns.png){width=329}

[Preview](#views) shows the sessions together, with their races in that
order. They are all active at once, so you don't change session between turns, and each keeps its own rules, results and settings.

Finals are set separately from qualifying. If you leave them alone, they run one after the other, and if you tick them, they
take turns too.

A session can't take turns with one whose results it waits for, such as finals with their own qualifying, and the reason is beside it.

If a pilot is in two sessions that take turns, they may have to fly twice in a row. A check names them and both races. Click it to move
them to another heat.

**During an event:** you can tick another session, or change how they swap, and the races still to run are put in the new order. You
can't untick one if that would skip races, which it would once both have raced. To end one early, [stop it](./race-control#stopping), and the others
carry on.

### Sessions, in running order {#session-order}

The order the event's sessions run in, with this session marked. While **Edit** is on, the arrows beside
it move this session up or down one place, and the list shows what it moves past. For example, if a Pro
bracket and a Sport bracket each have a session of their own, move Sport Brackets above Pro Brackets so
that the top bracket runs last.

Sessions that [take turns](#taking-turns) share a number, and have a blue line beside them. The one on top goes first. The arrows move a session
among those it takes turns with, and moving it past any other takes them all along.

This is the order the strip of races on Race control shows the sessions in. Moving a session doesn't make
a new version.

A session can't move above one whose results it waits for. Brackets seeded from qualifying can't run
before Qualifying, for instance, because nobody knows who is in them until qualifying is over.

**During an event:** a session that has raced stays where it is, and no other session can move past it.
The running order goes on from the last race run, so a session moved above one that has raced would have
all of its races skipped.

### Groups, in running order {#session-groups}

The order the session's groups run in, which you change with the arrows. To choose which line-up goes first
inside a group, such as the lowest final, use the group's own [Fly](#group-fly) setting. Whatever this says, a race never runs before the
races that feed it.

A bracket is one entry here. Its races always run in the bracket's own order, so you can move the whole
bracket but not reorder the races inside it. To run a Sport bracket before a Pro bracket in the same
session, so that the top bracket comes last, move Sport above Pro. If each has a session of its own,
move the sessions instead, with [Sessions, in running order](#session-order).

### Take out of the format {#session-remove}

Removes the session from the format, for example if you decide not to run it. Its nodes stay on the
canvas, but its groups won't run until you put them in a session again.

**During an event:** this is refused once one of its groups has raced.

## Running the event {#running}

The event is run from the [Race control page](./race-control#running): making a session active,
stopping open rounds, moving a race up to run next, and settling a locked line-up whose pilots changed.
Preview and a session's panel here say which session is active and where one stopped, and a chip shows
a pin on the race moved up.

### Locked line-ups {#locked-line-ups}

Until a line-up is locked, it follows the ranking above it, so its pilots can change. It locks when you
[lock the results](./race-control#lock-results) of the session that fills it, or when its first race starts, whichever
comes first. If more than one session fills it, it locks once the results of all of them are locked.
You can still [move or withdraw a pilot](#draw-hand-changes) by hand in a locked line-up that hasn't raced.

When Lapstream does the timing, locking fixes the pilots' [channels](#group-race-control) as well, so you can read those out too. If a result is corrected
later, nobody has to change channel. If you choose **Use the new line-up**, only a pilot who is new to it is given a channel, and
everyone else keeps theirs.

### Changed since it was locked {#late-changes}

A late ruling can change the ranking above a locked line-up, so the pilots who should be in it no longer
match the pilots who are. The app doesn't reshuffle anyone without asking. The line-up shows **Changed
since it was locked** and says who is now in and who is now out. You choose what to do on Race control,
at the race still to run that uses the line-up: see [Use the new line-up and Keep this
one](./race-control#late-changes). The line-up on Preview links to it, and so does the check.

### Races that ran {#races-that-ran}

A race's panel says how many races ran in it. **Open on Race control** opens them on the Race control
page, which shows each race and is where you count, move, take out or type in one: see [Races that
ran](./race-control#races-that-ran) there.

The page warns you after a gap in the feed, because a race may be missing, and the warning stays until you
press **Dismiss**.

## The format's controls {#format-controls}

At the top of the right-hand column, above the side panel: the event's name, the version, and the
buttons below. The Canvas and Preview tabs head the main column.

### Another event's format {#other-events}

The page opens on the active event's. To open another event's format, open the event from [All
events](../event/events#all-events) and click **Format**, or find it on [All formats](#all-formats). You can do everything to it that you can to
the active event's, so next month's format can be made ready while this month's event is running.

Races and overlays still use the active event. So that you don't change the wrong format, one that isn't the active
event's has a yellow frame round it and is marked **Not active**. **Go to it** takes you back to the active event's, and so
does Format in the top bar. **Use another format** opens All formats to choose a different one for that event.

### All formats {#all-formats}

To see every format you have, rest the mouse on **Format** in the top bar and click **All formats**. On a tablet, tap **Format**
first. On a phone, it is under **Format** in the menu. An event with no format yet takes you there by itself, to [choose
one](../event/choosing-a-format#build).

![The All formats page: a list of formats, and the chosen one beside it with its picture and the events that used it](/images/all-formats.png)

The list has three parts:

- **Yours** are the formats you have [saved by name](#save-by-name).
- **Built in** are the ones that come with Lapstream.
- **Not saved by name** are the ones that only your events have. Each is listed under the event that raced with it last, and it
  says which format it started from.

**To find one**, type its name, an event that used it, a place or a month, such as "March". Click a format to see what it is for,
what it looks like and which events used it. **Open** shows it on this page, to look round it or change it. To see the format an
event had, open the event from [All events](../event/events#all-events) and click **Format**.

**To see how many races each would be**, look at the right of the list. The numbers are for the pilots you have entered, or for 24 if
nobody is entered yet. Type how many you expect in the **Pilots** box, and they change. [Open](./glossary#open) sessions are counted
with 3 rounds, as you decide on the day how many to fly. A format that doesn't suit that many pilots says so instead:

- **Needs** and a number means that some of its races would have nobody in them with fewer pilots than that.
- **Up to** and a number means that it has no room for more, so some of your pilots wouldn't fly.

**To use one at the event**, click **Use at** with the event's name. The button is there until the event's first race. If the event has
a format already, this [replaces it](../event/choosing-a-format#change).

**A built-in format** has a blue frame when it is open, and it can't be changed. **Save a copy to edit** makes a saved format of it
that you can change.

Saved and built-in formats open with 12 [made-up pilots](./glossary#made-up-pilot) in them, so that you can see who would fly where.
Use the **Field size** in a [dry run](#dry-run) to try another number.

### Saving a format by name {#save-by-name}

Give a format a name if you will use it often. Click **Save by name** on this page, or click the format on All formats and then
**Save by name** there.

A saved format keeps the nodes, wires, rules, layout and the names of the sessions, disciplines and classes. It leaves out the
entrants and hand changes, because those belong to the event. When you build from it, Lapstream [asks about any
names](../event/choosing-a-format#names) that the new event doesn't have. If you already have a format of that name, Lapstream asks
before making this its newest version. You can go back to the older ones.

**A saved format** has a purple frame round it when it is open. You can change it in the same way as an event's format, and it has
[versions](#version) of its own. Events you have already built from it don't change, as each has its own copy. To rename, describe
or delete it, click it on All formats and use the buttons beside its name.

### Sending a format to somebody else {#share-format}

Click the saved format on All formats, then **Export**. It saves a file, which names no pilots.

If somebody sends you one, click **Import a file** at the top of All formats. Lapstream shows you what is in the file before
anything is saved. If you already have a format of that name, you can keep both or replace yours, and the one you replace stays in
its list of versions. A file made with a newer version of Lapstream may need you to update yours first.

### Version {#version}

Every change to the format saves a new version, so this list works as your undo. It shows the current
version, and clicking it lists every saved one. **Go back to this** saves an old version again as the
newest, so nothing is lost. If the event has changed to another format, the old one is in the list too. Moving a node on the canvas doesn't make a new version, and nor does
[moving a pilot](#draw-hand-changes), which has an Undo of its own.

**During an event:** going back is refused if it would change a line-up that has raced, or leave a group
with fewer rounds than it has raced.

### Canvas and Preview {#views}

Two views of the same format, the tabs at the top of the main column. **Canvas** shows the graph of nodes
and wires, and is where the format is built. **Preview** shows what it will run: the sessions, with their
races in running order and the draws that feed them. Click a race to see who flies in it, or a draw to [move
pilots](#draw-hand-changes). The event is run from [Race control](./race-control#running). Clicking Format in the top bar always opens the active event's canvas.

The side panel is the same in both. A session, a node or a race shows the same panel whichever view you
clicked it in, and it stays open when you switch between them.

### Dry run {#dry-run}

Plays the format forward with made-up results, so you can see how it behaves before anyone flies. It
answers questions like these: does everyone reach an event result, do the brackets fill, and does
anyone have to fly two races in a row? Nothing is saved, and the live controls are off until you press
**End dry run**.

The dry run starts from where the event really is. Before any racing, that is the very beginning.
Part-way through an event, the races that have really run stay as they were, and the dry run plays on
from the next one. If a real race finishes while a dry run is on, the dry run plays again from the new
position.

A bar below the top bar runs the dry run. Its second line says how many races have been played, which
race was played last, and which one runs next. Click either race to open it in the side panel, where a
race that has been played shows its made-up result.

These buttons play races:

- **Next race** plays one race, the next in the running order.
- **Finish Round 2** plays races until the next one belongs to a different round. The button names the
  round, such as Round 2, Qualifying round 3 or Winners round 1. In a bracket each stage counts as a
  round, so you can step through the bracket a stage at a time.
- **Play to the end** plays every race that is left.

**Start again** goes back to where the event really is, with no made-up races played.

The made-up results are the same every time. Each made-up pilot keeps the same pace in every race, so
fast pilots tend to stay at the front and the finals come out in order of pace. Every pilot keeps that
pace from one dry run to the next, so you can end a dry run, change a setting, and run it again to see
what the change did.

Two settings change what is played:

- **Open rounds stop after** sets how many rounds an [open](./glossary#open) session runs before the
  dry run moves on to the next session. At an event you end open rounds yourself, with **Stop after
  this round**, but nobody is there to press it during a dry run. It starts at 3.
- **Field size** puts that many [made-up pilots](./glossary#made-up-pilot) in place of your entrants and plays
  from the very beginning. Use it to try a format at a different size, such as 48 pilots, before anyone
  has entered. Leave it empty to use your entrants. Classes are shared out between them in turn, and they fly in teams of 3.

Preview is the clearest way to follow a dry run. Each race's box turns green once it has been
played, and the race that runs next is blue. On a wide screen the bar stays at the top as you scroll,
and after each press the page scrolls to the race that runs next if it is off the screen. In the
Canvas view, each ranking group counts how many of
its races have run, and clicking one shows its ranking so far in the side panel. The wires show the
results flowing through the format: a group's wires turn from dashed to solid once its ranking is
final, and the pilots they carry move on to the next stage.

### Try two turnouts {#turnouts}

When you plan a format you may not know how many pilots will come. **Try two turnouts**, under the [checks](#checks), plays it to
the end with the fewest you expect and with the most, side by side. It is there while nobody is entered, and for saved formats and
built-in formats.

It shows how many races each number takes and how many line-ups nobody flies in, such as the races of a bracket that is too big.
Below that it lists what is wrong with only the smaller number, with only the larger, and with both. Click one to
see its node on the canvas, or **Dry run** to step through the format with that many pilots.

The numbers start at 8 and 24. Change either, and the comparison is worked out again. They are only for trying the format out: they
aren't saved, and they don't limit how many pilots you can enter.

### Checks {#checks}

After every change, the server tests the format and lists what it found, worst first. For example, it
checks that every entrant reaches an event result once in each discipline, that no line-up gets more pilots than seats, and
that nobody flies twice in a row. A check about one node takes you to that node on the canvas.

When races count nowhere, one check says how many, and opens the oldest on the Race control page,
where they are listed and [put in the race they were](./race-control#race-in-no-slot). A check about
a race to put right, one whose lap counts don't match its laps or one with penalties still to enter in
the timing system, opens [that race](./race-control#races-that-ran) there too.

A check about a race's [races that ran](./race-control#races-that-ran) has **Dismiss**, for when what it points out is
as it should be. It stays dismissed until that race's races change, then comes back. A check that races
were skipped comes back only if more are skipped, so typing the skipped races in doesn't bring it back.
