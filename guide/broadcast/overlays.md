# What each overlay shows

There are more overlays than any one event needs. Start with the moment you want to fill, choose one or two, and add more when you know what your stream is missing.

| When | Good choices |
|---|---|
| During a race | [Timing Tower](#timing-tower), [Pace Cards](#pace-cards), [Race Progress](#race-progress), [Track Map](#track-map) |
| Just after a race | [Race Recap](#race-recap) |
| While the next pilots get ready | [Heat Lineup](#heat-lineup), [Next Heat Lineup](#next-heat-lineup) |
| Between races in qualifying | [Leaderboard](#leaderboard), [Pace Spread](#pace-spread) |
| During the finals | [Bracket](#bracket), [Gap Graph](#gap-graph), [Battle](#battle) |
| In a long break, or on a screen at the venue | [Leaderboard](#leaderboard), [Form Chart](#form-chart), [Quad Scene](#quad-scene) |

If you can show the pilots' own video, start with the [pilot grids](./pilot-video), which hold several of these already. To add an overlay to OBS, see
[Putting overlays in OBS](./).

The pilots, teams and sponsors in the pictures are made up.

## During a race

### Timing Tower {#timing-tower}

The standings as a narrow list down the left of the screen, which leaves room for a camera beside it. For each pilot it can show:

- **GAP**, how far they are from the pilot one place above them.
- **TO P1**, how far they are from first place.
- **The time that decides their place**, such as their best 3 consecutive laps.

![The timing tower down the left side of the screen](/images/overlay-timing-tower.jpg){width=560}

The tower shows the standings of the event, not only the pilots in the air. It has room for about 17 pilots, and a longer list runs off the bottom of the screen. For a bigger field, use the
[Leaderboard](#leaderboard) between races and [Pace Cards](#pace-cards) during them.

### Pace Cards {#pace-cards}

A card along the bottom of the screen for each pilot in the race, with three times:

- **Last lap** is the lap they have just finished.
- **The middle time** is their best of the whole event, on whatever the event ranks them by.
- **TO PB** compares this race with that best. It is empty until they have flown enough laps to compare.

![Four pace cards along the bottom of the screen](/images/overlay-pace-cards.jpg){width=690}

It shows up to four pilots unless you change **Max pilots to show**. The cards stay in the order of the [video wall](./pilot-video#video-wall), so each pilot's card stays in the same place.
Change **Ordering mode** to **By position** if you would rather have the leader on the left.

There is also an option for large headshots that stand up above the cards, for a scene with an empty area over them.

### Race Progress {#race-progress}

One line for the whole race, from the start to the finish, with a marker for each pilot moving along it. It shows at a glance who is ahead and how far there is to go.

![A line from start to finish with a marker for each pilot](/images/overlay-race-progress.jpg){width=690}

The markers show how far each pilot has flown. Lapstream only knows exactly where a drone is when it passes a timer, so between timers the marker moves at the pace the pilot has been flying. If a
pilot crashes, their marker slows down and turns grey.

### Track Lanes {#track-lanes}

The same idea with a separate line for each pilot, which fills with their colour. It takes up more height than Race Progress, but the markers never overlap, so it is easier to read in a close race.

![A line for each pilot, filled as far as they have flown](/images/overlay-track-lanes.jpg){width=690}

In a race of more than about ten laps, both of these show one lap at a time, with the lap number beside each pilot.

### Track Map {#track-map}

A map of your track with a dot for each pilot going round it.

![A map of the track with six pilots on it](/images/overlay-track-map.jpg){width=560}

You need to [draw your track](../event/track#draw) first. Until you do, the overlay says that no track has been drawn.

As with Race Progress, a dot's position between timers is worked out from the pilot's pace. Timers part of the way round the track make it more accurate.

### Race Status {#race-status}

A small card that says whether the race is staging, racing or finished, and how long it has been running.

### Commentary Ticker {#commentary-ticker}

A line of text along the bottom of the screen that says what is happening, such as a new record or who is up next. See [Commentary](./commentary).

## Between races

### Leaderboard {#leaderboard}

The standings of the whole event on a full screen, split into groups. It fits up to 54 pilots.

![The leaderboard during qualifying, with a group for each of the four finals, and the six pilots who would miss them last](/images/overlay-leaderboard.jpg){width=560}

During qualifying, each group is one of your finals, with its letter behind it, so viewers can see who would be in the A Final if qualifying ended now. The
groups follow your format, whatever size your finals are, and there is nothing to set. Pilots who would miss the finals come last, with no letter.

Any other leaderboard, such as a final's own or the event result, has no letters. It is still split into groups so that it fits the screen, and
**Pilots per group** sets how many go in each. The same goes for qualifying if its places don't fill your next races in order, as when each race
has a mix of fast and slow pilots, or if it leads to a bracket.

You can choose up to three columns, from the time that decides the place, the gap to first, top speed and pit stops.

### Heat Lineup {#heat-lineup}

"On the line": the pilots in the race that is ready to start, with their headshots, their place so far, and how consistent their laps have been.

![Six pilots with their headshots and their times so far](/images/overlay-heat-lineup.jpg){width=560}

It changes when you stage the next race, so it is a good scene to show while the pilots put their goggles on.

### Next Heat Lineup {#next-heat-lineup}

"Up next": the same graphic for the race after that one. In a bracket it also says what the pilots are racing for.

It reads the running order from the event's format. If your event has no format running, this overlay shows nothing.

### Race Recap {#race-recap}

The result of the last finished race: the winner, everyone else, and every lap in the race. Brighter greens are quicker laps, and purple is the best lap of the event.

![A race's result, with the winner's headshot and everyone's laps](/images/overlay-race-recap.jpg){width=560}

It keeps showing the last result until the next race finishes, so you can go back to it at any time.

### Pace Spread {#pace-spread}

Every pilot as a dot on one line of time. It shows something a leaderboard can't: whether fifth place is just behind fourth or a long way off. Pilots with similar times are put into groups, such as
"Leaders" and "Contenders".

![Thirty pilots on a time axis, in groups by pace](/images/overlay-pace-spread.jpg){width=560}

### Form Chart {#form-chart}

How fast each pilot is, against how consistent they are. A pilot's consistency is the share of their laps that are within 10% of their own best.

![Thirty pilots on a chart of place against consistency](/images/overlay-form-chart.jpg){width=560}

Pilots on the left are the highest placed, and pilots at the top are the most consistent. So someone at the bottom left has one very fast time but can't repeat it often. It takes a minute to read, so keep it for a
long break or a screen at the venue.

## In the finals

### Bracket {#bracket}

The whole bracket, filled in as races finish, with the next race marked.

![A 16-pilot double elimination bracket with the next race marked](/images/overlay-bracket.jpg){width=560}

A bracket of 16 pilots fits on one screen. For a bigger one, change these options:

- **Side** shows only the winners' side or the losers' side. This suits 32 pilots. If you leave it on **Both sides**, a bracket of 32 shows the side that the next race is on.
- **View** can be set to **Follow the race up next**, which shows only the part of the bracket around the next race. This suits any size, and you need it for 64 pilots.

If the event's format has no bracket, the overlay says so.

### Gap Graph {#gap-graph}

How far each pilot was behind the leader at the end of every lap. Lines that come together are pilots catching up.

![Each pilot's gap to the leader, lap by lap](/images/overlay-gap-graph.jpg){width=560}

It works only for heads-up races, where the first to finish wins. In qualifying it says **Heads-up races only**.

### Battle {#battle}

A small card for two pilots who are close together. The bar fills up as the gap shrinks.

![Two pilots' names and the gap between them](/images/overlay-battle.jpg){width=360}

Normally it finds the closest fight in the race. To follow one place, such as the last one that goes through to the next round, choose that place in the options. **Bar full at** sets how close is
close: on a small indoor track half a second may be a big gap, and on a long outdoor one it is nothing.

## Teams

These need teams on your pilots and a **Team standings** node in the event's format. Without one, they show a faded example.

- **Team Standings** fills the screen with each team's logo, pilots and total. It suits 4 to 8 teams of 2 to 4 pilots.
- **Team Standings Card** is a small version for a corner, with each team's place and total.

![Four teams with their pilots and totals](/images/overlay-team-standings.jpg){width=560}

## Small cards

These are small enough to go over a camera. Remember to [turn off the title](./#layering) if another overlay in the scene already shows it.

- **Fastest Lap** shows the quickest lap of the event and who flew it.
- **Fastest Laps** shows the event's best run of laps, such as the best 3 consecutive, and can list each lap in it.
- **Sector Records** shows the quickest time in each part of the track, and the lap you would get by adding them together. It needs timers part of the way round the track.
- **Session Title** is only the event's title: its logo, its name and the session.
- **Penalties** lists the penalties in a judged race and the laps that still count. It is experimental.

## For a screen at the venue

### Quad Scene {#quad-scene}

Four graphics on one screen, meant for a TV that the pilots can see and not for the stream. It has a timing tower, the pace spread and the track map.

::: warning The Quad Scene isn't finished
The fourth quarter is empty and says "Bottom right", and you can't choose what goes in each quarter. If that would look wrong at your event, show one of the full-screen overlays instead.
:::

To show an overlay on a TV without OBS, open its address in a browser on the computer connected to the TV, and press **F11** to fill the screen.

## Options that several overlays share {#shared-options}

- **Pilot name** is the pilot's nickname, full name or 3-letter code. The nickname is used unless you change it. A pilot without a nickname or a code is shown by their full name.
- **Board** chooses which standings to show. **What's racing now** follows the event: it shows qualifying while that is being flown, then each final. Choose a named board to keep an overlay on one ranking,
  such as Sport Qualifying. An overlay with a title then says which it is, for example **Leaderboard: Sport Qualifying**, so you can show one for each class. The choices are the [Board](/reference/format#board) nodes in the event's format.
- **Pilots** shows one [category](../event/pilots-and-teams#categories) alone, such as Club Members. Their places and gaps are worked out among themselves, and an overlay with a title names the category in it. You only see this option once you have added a category.
- **Ordering mode** is either **By position**, where pilots move as their places change, or **Manual**, where each pilot stays in the place their channel has on the [video wall](./pilot-video#video-wall).
- **Leaderboard movement** is a small mark after a pilot's name. ▲4 means they have gone up four places since the last race, ▼2 means they have dropped two, and **NEW** means that this is their first time on
  the leaderboard.

Times are coloured too. **Purple** is the best of the whole event, and **green** is a pilot's own best. The exception is Race Recap, where the greens show how quick each lap was.
