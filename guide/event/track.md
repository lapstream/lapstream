# The track

Each event uses one of your tracks, and you can use the same track at as many events as you like. The [Track Map overlay](../broadcast/overlays#track-map) shows each pilot as a dot going round it, and Lapstream needs to know its shape for that. You can skip this if you aren't going to use the overlay.

## Drawing the track {#draw}

You draw the track by putting down what the pilots fly through, in the order they fly it. Lapstream draws the line of the lap through it all.

1. Click **Track** in the top bar. It opens the active event's track. If the event has no track yet, Lapstream shows you [the tracks you already have](#all-tracks). Click **Draw a new track** there. To draw one for an event that isn't active, open the event from [All events](./events#all-events) and click **Track**.
2. If you have a plan of the track, click **Layout image** above the map and choose the file. It can be a drawing, a photograph from above, or a screenshot from a track designer. Without one, you draw on a plain grid.
3. Click **Add**, tick **Keep adding until I click Done**, and choose **Gate**. Then click the map where the start/finish gate is.
4. Keep clicking round the track, in the direction the pilots fly. Each click adds another gate. To put down something else, click **Done**, then **Add** again, and choose a flag, a tunnel, a dive gate, or two or three gates stacked on top of each other.
5. Stop at the last [obstacle](../reference/glossary#obstacle) before the start. Lapstream joins it to the first.
6. If the line doesn't go where the pilots do, choose **Control point** under **Add**, and click the line where it should go another way.
7. Choose **Starting grid** under **Add**, and click where the drones take off. Its arrow shows which way the drones take off. It turns by itself to face the way the lap starts, and you can turn it with **Orientation**. It isn't part of the lap. You can leave it out if you like.
8. Click **Save** at the top of the page, and type a name for the track. See [Saving your changes](#save).

![A track drawn over its plan, with the list of its gates and flags beside it](/images/track-map-trace.png)

The map needs at least three things on it.

If you only want a line for the overlay, and don't mind where the gates are, you can draw the whole track with **Control point**. Put more of them on the corners, and fewer on the straights.

### Putting something right {#edit}

- **Look closer** by scrolling, or pinching on a trackpad, over the part you want to see. Drag an empty part of the map to move round it. **Whole track** shows it all again.
- **Move something** by dragging it on the map. The line follows.
- **Add something in the middle of the lap** by choosing it under **Add** and clicking the line there. Clicking a [control point](#control-points) puts it in place of the control point. If **Keep adding until I click Done** isn't ticked, one click adds one thing.
- **Change the order** with the arrows beside each row in the list.
- **Remove something** by clicking it, then clicking **Remove** in the list. You can also press Delete.
- **Undo the last change** by clicking **Undo**, or pressing Ctrl+Z.

If it is hard to see the line on top of the plan, click **Layout image** and make the plan fainter with **Fade**. All the way to the left hides it.

### Saving your changes {#save}

Nothing is saved, and the overlays don't change, until you click **Save** at the top of the page. Lapstream then asks how:

- **Save** puts your changes in place of the track as it was. If the track has been raced on, Lapstream says at how many events, as they will show the changed track too.
- **Save as** keeps the old track, and saves yours as a separate one. Type a name for it, or use the one Lapstream suggests. If the active event uses the old track, tick **Use the new track at** to change the event to the new one. Otherwise the event stays on the old one.

If you leave the page with changes you haven't saved, Lapstream asks what to do with them first.

### How each obstacle is flown {#obstacles}

Click an obstacle, on the map or in the list, to open its settings:

- **Name** is what you call it. Without a name, the list says what kind of obstacle it is.
- **Stacked** is how many gates are on top of each other. If there is more than one, **Fly through** says which of them the pilots go through.
- **Entry** and **Exit** are how the pilots come to a gate or a tunnel, and how they go on from it. See [Entries and exits](#turns).
- **Keep the flag** is the side of the pilot the flag is on as they pass it.
- **Loop round the flag** is for a flag the pilots turn right round, and don't only pass. Without it, the line goes past the flag by the shortest way. If the next gate is right beside the flag, the line comes down round the flag and into the gate.
- **Distance from the flag** is how wide the line goes round a flag.
- **Height off the ground** is for a gate, a tunnel or a flag that stands on something. **Held up by** is what it stands on: legs, something solid, or cables from above. Lapstream has to know [how big the track is](#in-3d) before you can set heights.
- **Orientation** turns the obstacle. A new one turns by itself to face the lap, until you turn it. A flag in the lap turns by itself, to lean over the line.
- **Part of the lap** is ticked for everything the pilots go through or round. Untick it for something that only stands there, such as a flag that marks the way, and the line no longer goes to it. It moves to the bottom of the list, under **Not part of the lap**.
- **Fly it again later in the lap** is for an obstacle the pilots go through more than once. It goes on the end of the lap, and you can move it with the arrows.

### Entries and exits {#turns}

Lapstream works out how each gate is flown from what is before and after it, and shows it as **Automatic**. If the pilots should fly it another way, choose the **Entry** or the **Exit** yourself:

| | Entry | Exit |
|---|---|---|
| **Straight** | They fly straight in. | They fly straight on. |
| **Reverse, on the left** or **right** | They fly past that side of the gate, turn round and come back through it. | They turn that way out of the gate and come back past it. |
| **Over the top** | A split-S: they go over the gate, turn down and come back through it. | A reverse split-S: they go through, then climb and turn back over the gate. |

Left and right are as the pilot sees them. A gate can have both, so you can describe a tight group of gates one at a time, the way you would on a track walk. Pilots see the same words when you [share the track](#share).

If you set both, some choices may not go together, because each one says which way the gate is flown. Set one of them back to **Automatic** to have them all again.

If two gates are stacked, and the pilots go out through one and straight back through the other, you don't have to set anything. The line makes a half loop between them.

### Example: a Dutch 8 {#dutch-8}

A Dutch 8 is two gates side by side, with a flag at the outer end of each. The pilots go through the first gate, loop round its flag, cross between the gates, loop round the other flag, and leave through the second gate. You don't need any control points for it:

1. Add the obstacles in the order they are flown: the first gate, its flag, the other flag, the second gate.
2. On each flag, choose which side of the pilot it is on under **Keep the flag**. It is one side for the first flag and the other side for the second.
3. Tick **Loop round the flag** on both flags.
4. Leave the **Entry** and **Exit** of both gates on **Automatic**. The loops already bring the line to the gates, so a reverse entry would add another one.

Keep the flags in line with the gates. If they stand well in front of the gates or behind them, the line between the loops may cross a gate. If it does, put a control point in the gap between the gates.

### Dive gates {#dive-gates}

A [dive gate](../reference/glossary#dive-gate) is up on legs, with its opening at the top. It has some settings of its own:

- **Flown** is **Down** if the pilots drop in through the top. Choose **Up** for a reverse dive, where they go in at the side and climb out of the top.
- **Leave through** is the side the pilots have to come out of, as they see it when they reach the gate. Leave it on **Any side** if it doesn't matter. When the gate is flown up, this is **Enter through**, the side they go in by.
- **Top** is flat, or sloped with one side higher. A sloped one is easier for new pilots. When you choose it, the exit becomes the tall opening straight ahead, under the high side. You can change that afterwards.
- **Height of the top** is how high the opening is. A sloped one has a height for each side.

### Shaping the line with control points {#control-points}

A [control point](../reference/glossary#control-point) is a place the line goes through where there is nothing to fly through. Use one wherever the line should go wider, or higher, than it does by itself. You can put one anywhere:

- **On the line**, it goes in at that part of the lap.
- **On a gate, a flag, a tunnel or a dive gate**, it goes in just before that obstacle.
- **Anywhere else**, it goes in after whatever is open in the list, or at the end of the lap if nothing is.

To set how high it is, click the control point and move **Height**. It is easiest to judge in [3D](#in-3d). Until you do, the line decides the height by itself. **Let the line set the height** goes back to that.

To send the line over a gate, or round the side of it, you don't need control points. Set the gate's [entry or exit](#turns) instead.

## Seeing it in 3D {#in-3d}

Click **3D** above the map to look round the course as it stands on the field. It helps to check that the gates face the right way, and to show the course to somebody who hasn't flown it.

The first time, Lapstream asks for two sizes:

- **Width of the layout image** is how far it is on the ground from one side of your plan to the other. If you drew on the plain grid, it is the width of the map. A rough guess is fine.
- **Size of a gate** is how wide the opening is that the drones fly through.

You can change both later with **Size**. They are saved with the track. The top of the page then shows roughly how long a lap is, and the page opens in 3D from then on. Click **2D** to see the map from above.

![A course in 3D, with its gates, its flags and the line of the lap](/images/track-map-3d.png)

- **To look round**, drag the ground. Scroll to go nearer or further away. **Corner**, **Side** and **Above** each show the whole course again from that place.
- **To change the course**, do what you do in **2D**: drag a gate to move it, or choose something under **Add** and click where it goes. It is the same course, so it changes in both.
- **If a gate stands on something**, click the gate and set its **Height off the ground**. You can do this in 2D too, once you have said how big the track is.
- **If your flags are taller or shorter than they look here**, click one and choose the **Height of the flag**. The next flag you add is the same height.
- **If you are outside in the sun**, choose **Day** to make the course easier to see.

The [Track Map overlay](../broadcast/overlays#track-map) stays flat.

## Showing it to your pilots {#share}

Pilots can learn the course on their phones before they fly it. They can look round it, stop at each obstacle to see how it is flown, and fly a lap at a slow, normal or fast speed.

1. Click **Share** at the top of the page. If you haven't used 3D yet, Lapstream first asks [how big the track is](#in-3d).
2. Click **See what pilots see** to look at it yourself.
3. Click **Copy the link** and send it to your pilots. Or click **Print the code** and put it up at the venue, for them to scan with their phones.

![The course on a pilot's phone, stopped at a gate, with buttons to go on to the next one or fly the lap](/images/track-pilot-view.png){width=300}

Pilots don't need an app or an account. The link opens a page on lapstream.org, over their own mobile data, so they don't need your network. Your laptop doesn't need the internet to make the link or the code.

The whole track is inside the link, and lapstream.org doesn't keep a copy. A link always shows the track as it was when you shared it. **If you change the course, share it again.**

The link has the track's name, the obstacles with their names, and the line of the lap. It leaves out the layout image, the timing points and the lights. Anyone with the link can see what is in it, and it is sent to GitHub, which hosts lapstream.org, when somebody opens it.

The more obstacles there are, the finer the code is. With more than about 60, print it large or send the link. If a track is too big for a code, Lapstream only gives you the link.

## All your tracks {#all-tracks}

Every track you save is kept, so you only need to draw it once. To see them all, rest the mouse on **Track** in the top bar and click **All tracks**. On a tablet, tap **Track** first. On a phone, it is under **Track** in the menu.

![The All tracks page: a picture of each track, and the chosen one large beside them, with buttons to use it and to open it](/images/all-tracks.png)

- **To find a track**, type its name, an event that flew it, a place or a month, such as "March". You can also sort them by when they were last flown, by how often, or by how long a lap is.
- **To look round a track**, click its picture, then click **Open**. This doesn't change which track your event uses. You can change the track there too, or [save it as a new one](#save).
- **To use a track at the active event**, click its picture, then click **Use at** with the event's name.
- **To use a track at another event**, open the event from [All events](./events#all-events) and click **Track**, then **Use another track**. An event with no track yet takes you straight to your tracks.
- **To rename or delete a track**, use the buttons beside its name. You can't delete a track that an event uses or has flown.

If the event has already raced, Lapstream asks before it changes to another track. The races it has run stay with the track they were flown on. If races were timed part of the way round, some sector records may start again. See [timing points](#timing-points).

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

Click **Preview**, then **Run a lap**, to see a dot go round the track. This is a good way to check that it goes in the right direction and doesn't cut a corner. **Stop the lap** stops it.

The dots move at each pilot's own pace, which Lapstream doesn't know until they have flown a lap. Type a rough time in **Estimated lap time**, at the top of the page, if you want them to move from the start of the first
race.
