# Overlays over the pilots' video

If you can get the pilots' video into OBS, Lapstream can put each pilot's name, place and lap times over their own picture. The two **pilot grid** scenes do this,
one for six pilots and one for four.

![The six-pilot grid over six pilots' video: the title and race progress along the top, a pilot in each tile, records and sponsors along the bottom](/images/overlay-pilot-grid.jpg){width=690}

Everything in this picture except the video comes from one browser source.

## Which grid to use {#which}

- **Six-Pilot Grid** has two rows of three tiles. Along the bottom are the event's best laps, the closest battle, and the sponsors.
- **Four-Pilot Grid** has two rows of two larger tiles. The space on the right holds a timing tower and the track map.

Choose by how many pilots fly in a race. If your races have four pilots or fewer, the four-pilot grid shows each of them larger. A tile with no pilot shows the
event's logo.

## How the layers fit together {#layers}

Lapstream doesn't handle the video itself. OBS shows the video, and the pilot grid is laid on top with holes for it. In the OBS scene you need three layers,
from bottom to top:

1. A **background picture**, for the areas around the tiles.
2. The **video**.
3. The **pilot grid**, as a browser source with **Show background image** unticked. Leave it filling the whole screen.

The video has to line up with the tiles exactly. The next two sections give the numbers for it. They are for an OBS canvas
of 1920 by 1080, which you can check in OBS under **Settings**, **Video**, **Base (Canvas) Resolution**.

## If all the video is in one picture {#multiview}

Many receivers and multiviewers put up to nine pilots in one picture, in three rows of three. One OBS source then covers every tile.

1. Add the capture as a source in OBS, below the pilot grid.
2. Right-click it and choose **Transform**, then **Edit Transform**. Make sure the crop values are all 0.
3. Set the position and the size for your grid:

   | Grid | Position | Size |
   |---|---|---|
   | Six pilots | 24 by 162 | 1872 by 1053 |
   | Four pilots | 10 by 162 | 2112 by 1188 |

4. Now crop the parts of the picture that the grid doesn't use. In the preview, hold **Alt** and drag the edge of the source inwards:
   - **For six pilots,** drag the bottom edge up until only the top two rows are left.
   - **For four pilots,** do the same, then drag the right edge in until only the first two columns are left.
5. Check that each pilot's picture fills its tile, with no gap and nothing showing outside it.

These numbers are for a picture in the usual widescreen shape (16:9), filling the capture from edge to edge.

## If each pilot has their own video source {#separate}

Give each source the position and size of its tile. Positions are measured from the top left of the screen.

**Six pilots.** Every tile is 624 by 351.

| | Left | Middle | Right |
|---|---|---|---|
| Top row | 24 by 162 | 648 by 162 | 1272 by 162 |
| Bottom row | 24 by 513 | 648 by 513 | 1272 by 513 |

**Four pilots.** Every tile is 704 by 396.

| | Left | Right |
|---|---|---|
| Top row | 10 by 162 | 714 by 162 |
| Bottom row | 10 by 558 | 714 by 558 |

## Say which channel is in which tile {#video-wall}

The video in a tile stays where it is all day, because each receiver stays on one channel. The pilots change with every race. So you tell Lapstream which **channel** is in
each tile, and it puts the right pilot's name there.

1. On the **Broadcast** page, click **Video wall**.
2. The nine boxes match a picture of three rows of three. For each part of your picture, choose the channel that is shown there.
3. Click **Save Slots**.

![The Video wall tab, with a channel chosen for the first six slots](/images/video-wall.png){width=560}

The overlays follow within a few seconds. You don't need to copy their addresses again.

- **The six-pilot grid** uses slots 1 to 6, which are the top two rows.
- **The four-pilot grid** uses slots 1, 2, 4 and 5, which are the top left corner.
- **Slots 7 to 9** aren't shown on either grid.

A channel can only be in one slot.

::: warning Check that every channel you race on has a slot
Once you have chosen a channel for any slot, a pilot whose channel has no slot is **left off the grid**. If someone is missing, look at the channel beside their name
in Race control, then find it on the Video wall tab.

If you haven't chosen any slots at all, the pilots fill the tiles in order, and the names probably won't match the video.
:::

To check it, stage a race and compare each tile with the video under it. Asking one pilot at a time to cover their camera is a quick way to be sure.

## What a tile shows {#tile}

- **At the top left,** the pilot's place and name. The six-pilot grid shows their team too. An arrow and a number, such as ▲4, mean that they have moved up that many
  places on the leaderboard.
- **At the top right,** two times, which depend on the kind of race:
  - In qualifying, the first is how their best laps compare with the best of the event. It is named after what counts, such as **3 LAP** for the best 3
    consecutive laps. The second, **TO PB**, compares this race with their own best.
  - In a heads-up race, **GAP** is the time to the pilot ahead, and **TO P1** is the time to the leader.
- **At the bottom left,** their headshot.
- **At the bottom right,** the lap they are on, their latest lap times, and a small graph of their recent laps.

A **purple** time is the best of the event, and a **green** one is the pilot's own best.

You can turn most of this off in the grid's options, and add the pilot's channel or a smaller headshot beside the name. On the six-pilot grid the tiles are small, so keep the number of previous laps low.

**Ordering mode** is set to follow the video wall, and should stay that way over live video. If you change it to **By position**, the names move to other tiles as the
pilots pass each other, and the video doesn't move with them.
