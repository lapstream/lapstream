# Events

In Lapstream, an **event** is one race meeting: a club night, a round of a league, or a weekend championship. It holds the format, every race and its laps, the track map, and the colours and
logos of the overlays. This page shows how to make one and get it ready.

## Making an event {#new}

1. Click **Events** in the top bar. Your events are listed down the right.
2. Under **New event**, type a name.
3. Leave **Make it the active event** ticked if this is the one you are going to run next.
4. Click **Add**.

The event opens on its **Details**. The tabs beside that are **Images**, **Colours**, **Overlay CSS** and **Track map**. You can fill in as much or as little as you like: an event only needs a name
before you can race.

## The active event {#active}

Only one event is **active** at a time. Every race that is flown is recorded in the active event, and the overlays show it. So check that the right one is active before you start racing.

To change it, choose the event in the list and click **Make active**. The timing has to be stopped first, because each event
[keeps its own timers](../timer/#each-event): click **Stop** on the **Timing** page.

![An event called Summer Cup, with buttons for Make active, Duplicate and Delete, above the list of events](/images/event-actions.png){width=430}

You can prepare an event without making it active. Its details, images, colours and track map can all be set up in advance while another event is being run. The format and the timing are the exceptions, because the
**Format** and **Timing** pages always show the active event.

## Copying an earlier event {#duplicate}

If you run the same kind of event every month, you don't need to set it up again each time. Choose the last one in the list and click **Duplicate**.

You get a new event with "(copy)" after its name, open on its **Details** so that you can rename it.

| The copy has | The copy doesn't have |
|---|---|
| The details | Any races, laps or results |
| The format, with the same entrants | Line-ups that were locked |
| The track map | Any commentary |
| The timers and their settings | The timers' backgrounds, which you [measure at each venue](../timer/levels#measure) |
| The logo, sponsors, scene picture, colours and CSS | |

The copy isn't active until you click **Make active**. Two things usually need changing after that: go to the **Format** page and
[change the entrants](../reference/format#entrants-pilots) to the pilots who are flying this time, and [draw the track](#track-map) again if it is different.

The format is copied just as you left it. Anyone you withdrew last time is still withdrawn, and if exactly the same pilots enter, they are drawn into the same heats. To put pilots back where the draw
places them, click the **Qualifying draw** node on the Format page, and then **Undo hand changes**.

## The details {#details}

- **Event name** is the title that viewers see on the overlays.
- **Organiser** and **Location** are shown together above the name on the pilot grid, as "Organiser - Location". Leave either one blank if you don't want it.
- **Say the name as**, and the same for the organiser and the location, are for the [commentary](../broadcast/commentary). If the voice reads something wrongly, spell it here as it sounds. For
  example, write `F P V` so that it says the three letters.
- **Laps counted** is how many laps in a row pilots are compared on. If you leave it blank it is 3, which is the usual number. It is not the length of a race: pilots can fly six laps and be ranked on their
  best three in a row. A part of the format can use a different number of its own.

Under **Race control** are three settings for how races are run. They apply when Lapstream does the timing, and they save you setting the
same thing on every part of the format:

- **Channels** are the video channels your pilots fly on. If you pick none, Lapstream chooses for you: each race gets the channels that keep its
  number of pilots furthest apart. Pick your own if your event has to keep to certain channels, and pick at least as many as the pilots in
  your biggest race.
- **Minimum lap** stops a drone that lingers near the timer from being given extra laps. A pass that comes sooner than this after the pilot's
  last one doesn't count. If you leave it blank it is 3 seconds, which suits a small indoor track. On a longer track you can raise it, as
  long as it stays well below your fastest pilot's lap. If you find out later that it was too long, you can
  [score the races again](../race-day/fixing-laps#left-out-laps).
- **Countdown** is how each race counts down to its start tone. [Running a race](../race-day/running-a-race#start) describes the two kinds.

If one part of the format needs something different, such as a practice with the simpler countdown, set it
[on that ranking group or bracket](../reference/format#group-race-control). It then keeps its own setting, whatever you change here.

Click **Save** when you have finished. While there are changes to save, the page says **Not saved yet**.

## The logo and sponsors {#images}

Open the **Images** tab. Each picture is saved as soon as you choose it.

- **The event logo** is shown beside the event's name on the overlays, and fills the empty tiles of the pilot grid when there are fewer pilots than spaces.
- **Sponsors** are shown in a row at the foot of the pilot grid and the other full-screen overlays. Add a picture for each one, and drag them into the order you want. Each is named after its file, so give the files sensible names before you add them.

A PNG with a transparent background looks best for both, because the overlays are dark.

Colours and Overlay CSS are explained in [Choosing the overlays' look](../broadcast/overlay-theme).

## Drawing the track map {#track-map}

The [Track Map overlay](../broadcast/overlays#track-map) shows each pilot as a dot going round your track. Lapstream needs to know the track's shape for that, so you draw it once, by clicking your way round it.
You can skip this if you aren't going to use the overlay.

1. Open the **Track map** tab.
2. If you have a plan of the track, add it under **Layout image**. It can be a drawing, a photograph from above, or a screenshot from a track designer. Without one, you draw on a plain grid.
3. Click where the start/finish gate is. That is point 1.
4. Keep clicking round the track, in the direction the pilots fly. Put more points on the corners, and fewer on the straights.
5. Stop just before you get back to the start. Lapstream joins the last point to the first.

![A track drawn over its plan, with numbered points around it](/images/track-map-trace.png){width=430}

The map needs at least three points, and it saves itself as you go. To put something right:

- **Move a point** by dragging it.
- **Add a point in the middle** by clicking the line.
- **Remove a point** by clicking it, then clicking **Remove point** above the map. You can also press Delete.
- **Undo the last change** by clicking **Undo**, or pressing Ctrl+Z.

**Fade** makes the plan fainter, if it is hard to see the line on top of it.

### If you have timers part of the way round {#timing-points}

A [timing point](../reference/glossary#timing-point) is a place on the course where a timer can stand. This is for races with [split timers](../timer/#split-timers), or timed by [another timing system](../timer/other-system) that has its own sector timers.

Choose the **Timing points** tool, and click the line at each place. They are numbered in the order the pilots pass them. The dots are then corrected as each pilot passes one, instead of only once a lap.

You can add them the day before, when you don't know yet which timers you will have. Each split timer you add on the [Timing page](../timer/#split-timers) goes to the next timing point that has none, and a timing point with no timer does no harm.

It is best to have them on the map before the first race. Sector times are only compared over the same part of the track, and Lapstream knows which part it is by the timing points at each end. If you add timing points after some races, the sector records start again.

To move a timing point, drag it along the line. To remove one, click it, then click **Remove timing point** above the map.

If you drag a timing point where races have already been timed, Lapstream asks if the timer has moved on the track as well:

- **No, only the drawing** keeps the sector times and records as they are.
- **Yes, the timer has moved** starts new records for the sectors on either side of it. The other sectors keep theirs.

### Seeing it move {#preview}

Click **Preview**, then **Run a lap**, to see a dot go round the track. This is a good way to check that it goes in the right direction and doesn't cut a corner.

The dots move at each pilot's own pace, which Lapstream doesn't know until they have flown a lap. Type a rough time in **Estimated lap time (seconds)** if you want them to move from the start of the first
race.

## Deleting an event {#delete}

Choose it in the list and click **Delete**. This deletes all its races and results too, and you can't undo it. The pilots stay, because they belong to Lapstream and not to an event.

You can't delete the active event while the timing is running.
