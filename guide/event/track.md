# The track

Each event has a track of its own. The [Track Map overlay](../broadcast/overlays#track-map) shows each pilot as a dot going round it, and Lapstream needs to know its shape for that. You can skip this if you aren't going to use the
overlay.

## Drawing the track {#draw}

You draw the track once, by clicking your way round it.

1. Click **Track** in the top bar. It opens the active event's track. To draw another event's, choose it on the **Events** page and click **Track**.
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

## If you have timers part of the way round {#timing-points}

A [timing point](../reference/glossary#timing-point) is a place on the course where a timer can stand. This is for races with [split timers](../timer/#split-timers), or timed by [another timing system](../timer/other-system) that has its own sector timers.

Choose the **Timing points** tool, and click the line at each place. They are numbered in the order the pilots pass them. The dots are then corrected as each pilot passes one, instead of only once a lap.

You can add them the day before, when you don't know yet which timers you will have. Each split timer you add on the [Timing page](../timer/#split-timers) goes to the next timing point that has none, and a timing point with no timer does no harm.

It is best to have them on the map before the first race. Sector times are only compared over the same part of the track, and Lapstream knows which part it is by the timing points at each end. If you add timing points after some races, the sector records start again.

To move a timing point, drag it along the line. To remove one, click it, then click **Remove timing point** above the map.

If you drag a timing point where races have already been timed, Lapstream asks if the timer has moved on the track as well:

- **No, only the drawing** keeps the sector times and records as they are.
- **Yes, the timer has moved** starts new records for the sectors on either side of it. The other sectors keep theirs.

## Seeing it move {#preview}

Click **Preview**, then **Run a lap**, to see a dot go round the track. This is a good way to check that it goes in the right direction and doesn't cut a corner.

The dots move at each pilot's own pace, which Lapstream doesn't know until they have flown a lap. Type a rough time in **Estimated lap time (seconds)** if you want them to move from the start of the first
race.
