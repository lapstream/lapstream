# Events

In Lapstream, an **event** is one race meeting: a club night, a round of a league, or a weekend championship. It holds the format, every race and its laps, the track map, and the colours and
logos of the overlays. This page shows how to make one and get it ready.

## Making an event {#new}

1. Rest the mouse on **Events** in the top bar and click **All events**. On a tablet, tap **Events** first. On a phone, it is under **Events** in the menu.
2. Click **New event**, and type a name.
3. Leave **Make it the active event** ticked if this is the one you are going to run next.
4. Click **Make event**.

The event opens on its **Details**. The tabs beside that are **Entrants**, **Images**, **Colours** and **Overlay CSS**. You can fill in as much or as little as you like: an event only needs a name
before you can race.

## All events {#all-events}

**Events** in the top bar opens the active event. Every event you have is on **All events**, under it in the same menu. The active one comes first, then those that haven't raced yet, and then the rest by when they last raced.

![The All events page: a list of events with their dates, places, pilots and races, and the chosen one beside it with buttons to open it and to make it active](/images/all-events.png)

- **To find an event**, type its name, its place, who ran it or a month, such as "March".
- **To look at an event**, click it, then click **Open**. This doesn't change which event is active. You can change anything about it there, whether it is active or not.

## The active event {#active}

Only one event is **active** at a time. Every race that is flown is recorded in the active event, and the overlays show it. So check that the right one is active before you start racing.

To change it, choose the event on [All events](#all-events) and click **Make active**. The same button is at the top of the event's own page. The timing has to be stopped first, because each event
[keeps its own timers](../timer/#each-event): click **Stop** on the **Timing** page.

You can prepare an event without making it active. Its details, entrants, images, colours, format and [track](./track) can all be set up in advance while another event is being run. Open the event, and
click **Format** or **Track** at the top for those two. The timing is the exception, because the **Timing** page always shows the active event.

## Copying an earlier event {#duplicate}

If you run the same kind of event every month, you don't need to set it up again each time. Choose the last one on [All events](#all-events) and click **Duplicate**.

You get a new event with "(copy)" after its name, open on its **Details** so that you can rename it.

| The copy has | The copy doesn't have |
|---|---|
| The details | Any races, laps or results |
| The same entrants, disciplines and classes, and the format | Line-ups that were locked |
| The same [track](./track), and what the [lights](./lights) do | Any commentary |
| The timers, and the [profile](../timer/levels#profiles) with their levels | The timers' backgrounds, which you [measure at each venue](../timer/levels#measure) |
| The logo, sponsors, scene picture, colours and CSS | |

The copy isn't active until you click **Make active**. Two things usually need changing after that: open the **Entrants** tab and
[change who is entered](./pilots-and-teams#enter) to the pilots who are flying this time, and [choose or draw another track](./track#all-tracks) if it is different.

The format is copied just as you left it. Anyone you withdrew last time is still withdrawn, and if exactly the same pilots enter, they are drawn into the same heats. To put pilots back where the draw
places them, open the **Preview** tab of the Format page, click **Qualifying draw** to open it, and then click **Clear hand changes**.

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

## Deleting an event {#delete}

Choose it on [All events](#all-events), click **Delete**, and click **Delete** again when it asks. This deletes all its races and results too, and you can't undo it. The pilots stay, because they belong to Lapstream and not to an event.

You can't delete the active event while the timing is running.
