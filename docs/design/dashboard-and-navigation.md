# The Dashboard and the navigation

What the Dashboard is for, how the admin pages are divided, and where each setting is edited. Built.

## The Dashboard

It answers two questions nothing else does: is this event ready to race, and what needs me? It isn't a
settings page, and it doesn't repeat the race bar, the timer pill or the scoring-problems banner, which show
what is happening now on every page.

- **Each line is one fact in one place.** "Ready to race" has a line per area, always shown, with its state:
  ok, warn, bad, or off (not used at this event, nothing wrong). "Needs attention" has only what arrives during
  an event and asks for someone: feed names to match, flags waiting. A fact never appears in both.
- **The server words every line** and gives its level and the page it links to (`GET /api/readiness`, admin
  only), as with the format checks and the scoring problems. The page lists them and turns the page key into a
  link. Nothing is worked out twice.
- **Off is not a warning.** A track map and a voice are optional, and an event without one is not unready, so
  their lines say so in grey. A warning is for something that will go wrong if left.
- **Not shown:** whether the overlays are connected in OBS. Nothing tracks that.

**Before the first race, it is the setup path** (`dashboard/SetupView.jsx`):

- A header with the event's name, organiser and location, how many of the five steps are done, and the next
  thing to do as the page's one primary button.
- Five steps in the navigation's order: the event, pilots, format, timing, the first race. Each is done, the
  current one, or still to do, with a line of facts and a link.
- "For the audience": the optional areas, with the track map drawn small once there is one.
- The day's running order.

**Once a race has run, it is the day at a glance** (`dashboard/RaceDayView.jsx`): readiness folded into one strip
of chips, Needs attention as a card of its own since it asks for action, the day's figures, the running order so
far, the board the race in progress counts towards, the next race's pilots, and the last few lines of commentary.

**The running order never invents a total.** Qualifying often repeats until it is stopped, so the number of
races, and how long the day takes, isn't known at the outset. A session with open repeats shows one row per round
so far and says it runs until stopped; a fixed session shows all its races. Progress is races run, never
"13 of 48" or a percentage, and nothing estimates a time: the app keeps a running order, not a day plan. It comes
from `GET /api/progress`.

**Its look:** the steps and the running order's sessions take the format canvas's node colours, which exist for
the same job, telling kinds of thing apart on a dark ground. Its type is a step up from the other pages, as it is
read at a glance and often from arm's length (`dashboard/DashCard.jsx`). Area icons were tried on every line and
step, and taken out: they added little.

## The navigation

```
Dashboard · Events · Roster (2) · Format · Track · Timing · Race control · Broadcast · Judging
```

- **In the order an event is set up, then run.** A first version put the race-day pages first and Events near
  the end, which read as backwards to someone setting up.
- **Roster** holds the reference lists, Pilots, Teams, Aliases and Categories, as tabs heading one surface. It carries the
  count of feed names waiting to be matched, so a new one from another timing system isn't missed. Pilots and
  teams are tiles, as headshots let a pilot be spotted by face. They become a table when a tile needs more fields
  than it can show at a glance.
- **Events, Format and Track have a menu,** of the active event's and all of them ([All events](#all-events),
  [`format-graph.md`](format-graph.md#all-formats) and [`track-page.md`](track-page.md), 10). Resting the mouse on the word opens it, and
  a click on the word still goes to the active event's, which is where most visits are for. A tap opens it on a touch screen, and
  the arrow beside the word is for the keyboard. In the drawer, below `lg`, All events, All formats and All tracks are listed under them.
  - *Only these three have one.* An earlier menu held Pilots, Teams and Aliases, which are the same kind
    of thing and became tabs on the Roster. The track an event flies and every track there is are
    not. A button on the Track page was tried on a mock-up, and hid an important page. Nor are they tabs beside Canvas
    and Preview, which are views of one event's format.
  - *It is the same on every page,* and goes by the active event. It kept to the event the page was for at first, so a look at
    another event's format left both words leading somewhere else. Another event is got ready from its own page, which has
    a Format and a Track button.
  - *A Library entry,* for tracks, formats and light looks together, cut across three pages that have entries of their own, and made
    the bar longer.
- **Broadcast** is what goes out to the audience: the graphics' launchers, the video wall and the commentary. Not
  "Overlays", as the commentary is a voice and a log as much as a ticker. The launchers are also at `/overlay/`, with
  no sign-in, for OBS on another computer ([`logins.md`](logins.md), "The overlays' index").
- **Judging** is one entry with views: Queue, Judge panel and Setup. A judge lands on the Judge panel and sees only that.

**The health pill** (`components/HealthPill.jsx`, worked out in `lib/health.js`) shows only while something is
on: the timing source, this page's link to the server, judging at a judged event, recording. It takes the colour
of the worst reading and names it, and a click lists each with the way to its page. Ages are details, never
colours: race control publishes only while a race is staged, so between races the feed's last update grows while
nothing is wrong. A colour comes from a state something reported.

## All events

A page of its own (`/events/all`, `components/events/AllEvents.jsx`), built as All formats and All tracks are: a search over a
list, with the chosen one beside it. The list stood down the right of the page it was choosing for, which does for five events
and not for a hundred.

- **A list, not pictures,** as events look alike. What tells two club nights apart is when they were, where, and how many flew.
- **The active event first, then those not raced yet,** the newest first, as they are the ones being got ready. The rest are under
  the year they last raced. An event has no date of its own, and its races say when it was.
- **Making an event active is apart from looking at it,** in a part of the panel that says what it does and names the event that
  is active now. Opening one changes nothing. Making one active changes what the overlays show and where the races go.
- **No Save as,** as a track has: Duplicate starts an event from an earlier one, and an event's settings are its own.
- **What was given up:** another event is a click further away, and two events' colours or images can't be compared by going down the
  list with the view kept open. Finding one event among many matters more.

## An event's settings in one place

- **Branding belongs to the event, not to the app.** An organiser running events for two clubs keeps each club's,
  and duplicating a past event is the quick way to start the next. So the theme, colours, logos, sponsors and
  overlay CSS are views on the event's own page, each at an address of its own: Details, Images, Colours
  and Overlay CSS.
- **Any event can be edited, not only the active one.** The heading says when it isn't active, with the button that makes it so.
- **Details saves with its button,** since a half-typed name would otherwise reach the overlays. The rest save as they change.
- **A setting tied to a task stays where the task is done:** the pads check on Timing, the penalty list on
  Judging's Setup, the estimated lap time on Track.
- **Laps counted is the exception,** on the event for now though it shouldn't be event-wide
  ([`TODO.md`](../../TODO.md), "Laps counted shouldn't be an event-wide setting").

**Tabs head the surface whose content they switch,** as Material's secondary tabs do, rather than sitting on a
card of their own, which cut them off from what they control. Inside, sections are told apart by headings, not
more cards. An event's page is laid out as the Track page is: a heading with the name and what is done to the whole of it,
over the panel, at the full width. Judging doesn't follow this yet ([`TODO.md`](../../TODO.md), "Judging's tab row").
