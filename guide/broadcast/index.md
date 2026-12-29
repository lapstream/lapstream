# Putting overlays in OBS

An overlay is a graphic for your stream, such as a leaderboard or a bracket. Each one is a web page that Lapstream serves, and OBS shows it as a
**browser source**. The page follows the racing by itself, so once an overlay is in a scene there is nothing to press during the event.

This page covers getting an overlay into OBS and laying it out. To decide which ones to use, see [What each overlay shows](./overlays). To put graphics
over the pilots' video, see [Overlays over the pilots' video](./pilot-video).

You need OBS 31 or later, because older versions can't draw some of the overlays' colours.

## Add an overlay {#add}

1. If OBS runs on a different computer from Lapstream, read [the next section](#second-computer) first.
2. Click **Broadcast** in the top bar. The **Graphics** tab lists the scenes and the overlays, each with a picture.
3. Click the one you want. Its options open, with its address at the bottom.
4. Set the options, then click **Copy**. To see the overlay in a browser tab first, click **Open**.
5. In OBS, click **+** under **Sources**, choose **Browser**, and give the source a name.
6. Paste the address into **URL**. Set **Width** to 1920 and **Height** to 1080, then click **OK**.

![The Timing Tower's options, with the address to copy at the bottom](/images/overlay-options.png){width=560}

Always use 1920 by 1080, even for a small graphic. Overlays are drawn on a page of that size, so a smaller source cuts part of it off. To make an
overlay smaller, drag its corners in the OBS preview.

### Changing an option later {#change-options}

The options aren't saved in Lapstream. They are part of the address, and the address is kept in OBS. When you open an overlay's options again later,
they are back at their usual settings.

To change an option, set all the ones you want again, click **Copy**, and paste the new address over the old one in the source's properties in OBS.

This means the same overlay can be in OBS several times with different options. For example, you could have one leaderboard for Pro and another for Sport.

## If OBS is on a different computer {#second-computer}

The address you copy starts the same way as the address of the page you copied it from. If you opened Lapstream with the link under **On this computer**,
the overlay's address starts with `localhost`, which means "this computer". It will work there and nowhere else.

1. In the Lapstream window, find the link under **On other devices (same network)**.
2. Open that link in a browser on the main computer, the one that runs Lapstream. Sign in, open **Broadcast**, and copy the addresses from there.
3. Get them to the OBS computer, by email or in a file on a USB stick for example, and paste them into OBS.

The overlays themselves don't need anyone to sign in, so OBS can show them straight away. If one doesn't load, Windows Firewall on the main computer is
probably blocking Lapstream. Allow it through on private networks.

If you will be copying a lot of addresses, it is easier to do it on the OBS computer. An admin can't sign in there until you
[allow it](../event/network#admin-elsewhere).

If the main computer's address on the network changes, the overlays in OBS stop working until you paste in new ones. A router can usually be told to give
a computer the same address every time, which is worth doing before a big event.

## The background picture {#background}

Overlays draw a background picture unless you tell them not to. That is what you want for a full-screen graphic, such as a leaderboard between races.

If the overlay goes **over live video**, untick **Show background image** before you copy the address. The rest of the page is then transparent, and the video
shows through. If you leave it ticked, the picture covers your video.

The picture comes from the event's theme. You can [use one of your own](./overlay-theme#picture).

## Using several overlays at once {#layering}

Most overlays also draw the event's title at the top left and a coloured line around the edge of the screen. Full-screen ones have a row of sponsors
along the bottom too. That makes each one look finished by itself, but if you put two in the same OBS scene, the title and the line are drawn twice.

To keep them on one overlay only, add `chrome=0` to the end of the address of each of the others, in OBS:

- If the address has no `?` in it, add `?chrome=0`. For example, `http://localhost:3000/overlay/solo/battle` becomes
  `http://localhost:3000/overlay/solo/battle?chrome=0`.
- If it already has a `?`, add `&chrome=0`. For example, `…/overlay/solo/battle?bg=0` becomes `…/overlay/solo/battle?bg=0&chrome=0`.

You now have only the graphic. Smaller graphics move up to the top left corner of the page, so drag the source in OBS to put them where you want them.

Untick **Show live-data signal indicator** on all but one as well, for the same reason.

::: tip Look at the ready-made scenes first
The two [pilot grids](./pilot-video) already combine the title, race progress, race status, records and sponsors with the pilots' video, as one source.
:::

## The signal bars in the corner {#signal}

The small bars at the bottom right show how recently the overlay heard from the timing. They are there for you, not for the viewers.

| Bars | What they mean |
|---|---|
| All lit | Everything is arriving as it should |
| Fewer lit, amber or red | Nothing new has arrived for a few seconds |
| Red, none lit | Nothing has arrived for 20 seconds, or the overlay has lost its connection to Lapstream |
| Grey | The overlay has just opened and is waiting |

If Lapstream runs your races, it sends nothing while no race is staged. The bars go red during a long break, and that is normal. They come back when you
stage the next race.

If you would rather viewers never saw them, untick **Show live-data signal indicator** and copy the address again.

## Before you go live {#check}

Run through these with a race from [the demo event](/tutorial/), or a practice race:

1. Switch to each OBS scene in turn and check that its overlays appear.
2. Start a race, and check that the overlays follow it.
3. Look for a background picture covering a camera, or a title drawn twice.
4. Check the names. You can choose between nicknames, full names and 3-letter codes on nearly every overlay.

If Lapstream restarts or the network drops, overlays reconnect by themselves within a few seconds. An overlay that shows nothing at all, because OBS was
opened before Lapstream, needs a **Refresh**. See [A page or an overlay is stuck](/race-day/when-something-goes-wrong#stuck).
