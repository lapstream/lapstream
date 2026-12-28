# The track

Each event has a track of its own. The [Track Map overlay](../broadcast/overlays#track-map) shows each pilot as a dot going round it, and Lapstream needs to know its shape for that. You can skip this if you aren't going to use the
overlay.

## Drawing the track {#draw}

You draw the track by putting down what the pilots fly through, in the order they fly it. Lapstream draws the line of the lap through it all.

1. Click **Track** in the top bar. It opens the active event's track. To draw another event's, choose it on the **Events** page and click **Track**.
2. If you have a plan of the track, click **Layout image** above the map and choose the file. It can be a drawing, a photograph from above, or a screenshot from a track designer. Without one, you draw on a plain grid.
3. Click **Add**, then **Gate**, and click the map where the start/finish gate is.
4. Keep clicking round the track, in the direction the pilots fly. Each click adds another gate. To put down something else, click **Done**, then **Add** again, and choose a flag, a tunnel, or two or three gates stacked on top of each other.
5. Stop at the last [obstacle](../reference/glossary#obstacle) before the start. Lapstream joins it to the first.
6. If the line doesn't go where the pilots do, choose **Bend in the line** under **Add**, and click the line where it should go another way.

![A track drawn over its plan, with the list of its gates and flags beside it](/images/track-map-trace.png)

The map needs at least three things on it, and it saves itself as you go.

If you only want a line for the overlay, and don't mind where the gates are, you can draw the whole track with **Bend in the line**. Put more bends on the corners, and fewer on the straights.

### Putting something right {#edit}

- **Move something** by dragging it on the map. The line follows.
- **Add something in the middle of the lap** by choosing it under **Add** and clicking the line there. Clicking a bend puts it in place of the bend.
- **Change the order** with the arrows beside each obstacle in the list.
- **Remove an obstacle** by clicking it, then clicking **Remove** in the list. To remove a bend, click it, then click **Remove bend** above the map. You can also press Delete.
- **Undo the last change** by clicking **Undo**, or pressing Ctrl+Z.

If it is hard to see the line on top of the plan, click **Layout image** and make the plan fainter with **Fade**.

### How each obstacle is flown {#obstacles}

Click an obstacle, on the map or in the list, to open its settings:

- **Name** is what you call it. Without a name, the list says what kind of obstacle it is.
- **Stacked** is how many gates are on top of each other. If there is more than one, **Fly through** says which of them the pilots go through.
- **Direction flown** is for a gate or a tunnel. You can turn it round if the pilots fly it the other way, or choose to have them go over the top of a gate and back through it.
- **Orientation** turns the obstacle. A new one turns by itself to face the lap, until you turn it. For a flag, this is **Side it is passed on**.
- **Fly it again later in the lap** is for an obstacle the pilots go through more than once. It goes on the end of the lap, and you can move it with the arrows.

## Seeing it in 3D {#in-3d}

Click **3D** above the map to look round the course as it stands on the field. It helps to check that the gates face the right way, and to show the course to somebody who hasn't flown it.

The first time, Lapstream asks for two sizes:

- **Width of the layout image** is how far it is on the ground from one side of your plan to the other. If you drew on the plain grid, it is the width of the map. A rough guess is fine.
- **Size of a gate** is how wide the opening is that the drones fly through.

You can change both later with **Size**. The top of the page then shows roughly how long a lap is.

![A course in 3D, with its gates, its flags and the line of the lap](/images/track-map-3d.png)

- **To look round**, drag the ground. Scroll to go nearer or further away. **Corner**, **Side** and **Above** each show the whole course again from that place.
- **To change the course**, do what you do in **Simple**: drag a gate to move it, or choose something under **Add** and click where it goes. It is the same course, so it changes in both.
- **If a gate stands on something**, click the gate and set its **Height off the ground**. You can only do this in 3D.
- **If you are outside in the sun**, choose **Day** to make the course easier to see.

The [Track Map overlay](../broadcast/overlays#track-map) stays flat.

## Showing it to your pilots {#share}

Pilots can learn the course on their phones before they fly it. They can look round it, stop at each obstacle to see how it is flown, and fly a lap.

1. Click **Share** at the top of the page. If you haven't used 3D yet, Lapstream first asks [how big the track is](#in-3d).
2. Click **See what pilots see** to look at it yourself.
3. Click **Copy the link** and send it to your pilots. Or click **Print the code** and put it up at the venue, for them to scan with their phones.

![The course on a pilot's phone, stopped at a gate, with buttons to go on to the next one or fly the lap](/images/track-pilot-view.png){width=300}

Pilots don't need an app or an account. The link opens a page on lapstream.org, over their own mobile data, so they don't need your network. Your laptop doesn't need the internet to make the link or the code.

The whole track is inside the link, so nothing is uploaded. It also means that a link always shows the track as it was when you shared it. **If you change the course, share it again.**

The link has the event's name, the obstacles with their names, and the line of the lap. It leaves out the layout image, the timing points and the lights.

The more obstacles there are, the finer the code is. With more than about 60, print it large or send the link. If a track is too big for a code, Lapstream only gives you the link.

## Using a track again {#saved-tracks}

If you fly the same track at more than one event, you only need to draw it once.

- **To save it**, click **Saved tracks** at the top of the page, type a name for it and click **Save**. This keeps the obstacles, the timing points, the layout image and the sizes you gave for 3D.
- **To use it at another event**, open that event's track, click **Saved tracks**, then click **Use** beside its name.

The event gets a copy of its own. If you move a gate on the day, the saved track stays as it was. If you want to keep the change, save the track again under the same name, and it replaces the old one.

If the event already has a track, Lapstream asks before replacing it, as you can't undo this. If races have been timed on the old one, some sector records may start again. See [timing points](#timing-points).

## If you have timers part of the way round {#timing-points}

A [timing point](../reference/glossary#timing-point) is a place on the course where a timer can stand. This is for races with [split timers](../timer/#split-timers), or timed by [another timing system](../timer/other-system) that has its own sector timers.

If the timer is at a gate, a flag or a tunnel, click it and tick **A split timer can stand here**. If it is somewhere between two of them, choose **Timing point** under **Add**, and click the line at that place. Timing points are numbered in the order the pilots pass them. The dots are then corrected as each pilot passes one, instead of only once a lap.

You can add them the day before, when you don't know yet which timers you will have. Each split timer you add on the [Timing page](../timer/#split-timers) goes to the next timing point that has none, and a timing point with no timer does no harm.

It is best to have them on the map before the first race. Sector times are only compared over the same part of the track, and Lapstream knows which part it is by the timing points at each end. If you add timing points after some races, the sector records start again.

A timing point at a gate moves with the gate. To move one that is by itself, drag it along the line. To remove it, click it, then click **Remove timing point** above the map.

If you move a timing point where races have already been timed, Lapstream asks if the timer has moved on the track as well:

- **No, only the drawing** keeps the sector times and records as they are.
- **Yes, the timer has moved** starts new records for the sectors on either side of it. The other sectors keep theirs.

## Seeing it move {#preview}

Click **Preview**, then **Run a lap**, to see a dot go round the track. This is a good way to check that it goes in the right direction and doesn't cut a corner.

The dots move at each pilot's own pace, which Lapstream doesn't know until they have flown a lap. Type a rough time in **Estimated lap time**, at the top of the page, if you want them to move from the start of the first
race.
