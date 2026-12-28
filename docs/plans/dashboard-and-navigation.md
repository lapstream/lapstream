# The Dashboard and the navigation

Agreed for the release item "The Dashboard page and the navigation" in
`TODO.md`, and built (steps 1 to 6 below). The Program fold into Format
([`../ideas/program-into-format.md`](../ideas/program-into-format.md)) is not part of this
plan; Program stays under Format, reached by a link, until that lands.

## Why

The Dashboard had become a settings page: of its six cards, four were settings (the source, the
timer's setup, race recording, and the demo's offer), one repeated the race bar (Current race), and
one was the commentary log. Nothing on it gave an overview of the event or a way into the areas
that need a look. The navigation had grown to eleven links, one per page, in the order the pages
were built.

The cards were grouped by theme (running the race, timing setup, the event, results, pilots,
judging, broadcast, the app) and the pages rearranged around those groups. The race bar, the
timer pill and the scoring-problems banner already show what is happening now on every page, so
the new Dashboard does not repeat them. It answers two questions nothing else does: is this event
ready to race, and what needs me?

## The Dashboard

```
 Try the demo                                   (first run only: the event has no format)

 Needs attention                                (only while something does)
   ! 2 names from the timing feed match no pilot              Aliases ›
   ! 3 flags waiting for the head judge                       Judging ›

 Ready to race · BDRA Champs
   ✓ Format        Passes its checks                          Format ›
   ✓ Pilots        24 entered                                 Pilots ›
   ! Track map     Not traced: the track graphics have nothing to draw   Track map ›
   ✓ Timing        Race control on the LapRF 8-Way, running   Timing ›
   ! Timer         Backgrounds not measured yet               Timing ›
   – Judging       Off at this event
   – Commentary    No voice is listening                      Overlays ›
```

- **Each line is one fact in one place.** "Ready to race" is a line per area, always shown, with
  its state: ok, warn, bad, or off (not used at this event, nothing wrong). "Needs attention" is
  only what arrives during an event and asks for someone: feed names to match, flags waiting. A
  fact never appears in both.
- **The server words every line** and gives its level and the page it links to
  (`GET /api/readiness`, admin only), as the format checks and the scoring problems already are.
  The page lists them and turns the page key into a link. Nothing is worked out twice.
- **Off is not a warning.** A track map and a voice are each optional, and an
  event without one is not unready; their lines say so in grey. A warning is for something that
  will go wrong if left: a format failing its checks, timing points that don't match the timing.
- **Current race goes.** The race bar shows the same race, state and label on every page. Its
  sector-timing note becomes the Track map line.
- Left out for now: whether the overlays are connected in OBS. Nothing tracks that today.

## Where the other cards go

| Card | From | To |
|---|---|---|
| Source, Timer setup | Dashboard | **Timing**, a page of its own. The timer pill links there. |
| Pads check ("each pilot seen on their channel") | Event dialog | Timing, in race control's settings, for the active event |
| Commentary | Dashboard | Overlays, under the overlay list |
| Overlay CSS override | Event dialog | Overlays, for the active event |
| Race recording | Dashboard | Judging, Setup view |
| Penalty list | Event dialog | Judging, Setup view, for the active event |
| Estimated lap time | Event dialog | Track map page (only the track graphics use it) |

The event dialog keeps the event itself (name, organiser, location and how the voice says each),
and Laps counted. Each setting is still stored per event and copied by
Duplicate; only where it is edited moves. The pages it moves to work on the active event, as
Format already does, so preparing an event ahead still means making it active first.

**Laps counted stays on the event for now**. It shouldn't be event-wide, as that
limits the format graph, but heads-up groups have no field of their own and take it as the
yardstick for personal bests and records. It exists so a fastest-laps board can run across
qualifying and finals; that needs rethinking before it can move (see `TODO.md`).

## The navigation

```
Dashboard · Events · Pilots ▾ · Format · Program · Timing · Race control* · Overlays · Judging
                    Pilots · Teams · Aliases (2)
```

- **In the order an event is set up, then run**: the event first, as it is one of
  the first things made, then who races (Pilots, which Format's entrants are picked from), what
  they race, the timing, and the race day's pages. A first version put the race-day pages first
  and Events near the end, which read as backwards to someone setting up.
- **Race control** shows only with our own timing, as now. **Program** stays after Format until
  the fold.
- **Judging** is one tab with views: Queue (the head judge's queue and review), Judge panel, and
  Setup (admin: penalty list and recording). A judge still lands on the Judge panel and sees only
  that; a head judge sees Queue and Judge panel.
- **Pilots ▾** holds the three reference lists, edited now and then. Aliases carries the count of
  feed names waiting to be matched, so a new one from another timing system isn't missed.
- **Events** gets Edit and Track map on its active-event card, so the track map has a way in
  besides each event's card.

Later, not in this piece of work: one health pill in place of the top bar's readings (built,
below); About and licence in the account menu, and Report a problem (after the
release); the Guide link (built with the guide shipped in the app,
[`../ideas/user-guide.md`](../ideas/user-guide.md)).

## Order of work

Each step is its own commit and leaves the app working.

1. This plan, and the Laps counted finding in `TODO.md`.
2. The readiness summary on the server: the service, the route, tests, `openapi.yaml`.
3. The Timing page: Source and Timer setup moved, the pads check added, the timer pill's link,
   the tab.
4. The Dashboard on the readiness summary; Current race and the sector-timing note removed.
5. The moves: Commentary and the CSS override to Overlays; recording and the penalty list to
   Judging's Setup view; estimated lap time to the Track map; the event dialog trimmed; Edit and
   Track map on the active-event card.
6. The navigation: Judging's views, Pilots ▾ with the alias count.

Docs move with the step that changes them: AGENTS.md's UI notes, `docs/design/logins.md`, the
design docs that send readers to the Dashboard or the event dialog, and the user guide.

## The Dashboard, second version

The first version's two lists worked but looked plain. Three concepts were drawn
(a cockpit of tiles, a setup path, a race-day view). The setup path was chosen
before the first race and the race-day view once racing starts. The cockpit's track map and LapRF
timer slot pictures were the most striking, but depend on how an event is set up, so they appear
only where the event has them.

**Before the first race: the setup path.**

- A header with the event's name, organiser and location, how many of the five steps are done,
  and the next thing to do as the page's one primary button. "Try the demo" sits beside it while
  the event has no format, in place of the demo's own card.
- Five steps in the navigation's order: the event, pilots, format, timing, the first race. Each
  is done, the current one (outlined), or still to do, with a line of facts and a link. The timing
  step shows a bar per timer slot's background while race control runs on a timer; the race step
  names the first race and its pilots.
- "For the audience": the optional areas (track map, commentary, judging), the
  track map drawn small once it is traced.
- The day's running order (below).

**Once a race has run: the day at a glance.**

- Readiness folds into one strip of chips, opening to the full list. Needs attention stays a card
  of its own, as it asks for action.
- Figures: races run, the fastest lap and the best consecutive window with who set them, and laps
  flown.
- The day so far (the running order, below), the board the race in progress counts towards (top
  six), the next race's pilots, and the last few lines of commentary with whether a voice listens.

**The running order never invents a total**. Qualifying often repeats until it is
stopped, so the number of races, and how long the day takes, isn't known at the outset. A session
with open repeats shows one row per round so far and says it runs until stopped ("6 races a round,
until stopped"); a fixed session (a bracket, a set number of rounds) shows all its races. Progress
is races run, never "13 of 48" or a percentage, and nothing estimates a time: the app keeps a
running order, not a day plan.

**From the server, as before.** The readiness summary gains the five steps and the timer's
timer slots; a second route, `GET /api/progress`, says whether racing has started and gives the
running order's rows, races run and laps flown. The next race (`derived.nextHeat`), the live
board, the event's records and the commentary are on the feed already, and the page shows them as
the overlays do.

**Colour, and type a size up**. The steps and the running order's sessions take the
format canvas's node colours, which exist for the same job: telling kinds of thing apart on a dark
ground. Pilots appear as headshots, or their initials on their team colour; the board's first three
in gold, silver and bronze (`--selected`, and `--silver` and `--bronze`, added for it). Area icons
were tried on every line, chip and step, and taken out again: they added little. The Dashboard's
type is a step up from the other pages (20px card titles over 16px text, larger figures and
squares), set once in `components/dashboard/DashCard.jsx` and the Dashboard's own pieces: it is read
at a glance, often from arm's length, where the other pages are read up close. The admin's base size
is unchanged.

**Views as tabs**. The views were switched with a small pill at the top of the page, and a view
was easy to miss behind it. They are now a row of full-size tabs, the open one raised and
underlined in the primary colour. Cards side by side on the Dashboard also stretch to the taller
one's height, so no gap opens under the shorter.

**Program as a view of Format**. Program left the top bar for the third of
Format's tabs, Sessions, Canvas and Program, so the pages about the event's races sit together
and the top bar is one tab shorter, without the work of folding Program in before the release.
Sessions and Canvas sit side by side because they are one page sharing its side panel: each is
an address of its own (`/format/sessions`, `/format/canvas`), switched without leaving the page,
and `/format` opens the one used last. Program is its own page (`/format/program`), so opening it
ends a dry run or editing; accepted, as it lasts only until the fold. The fold itself, removing
Program, moved after the release. Program later left the tabs for a link (below, "An event's
settings in one place").

**The health pill**. The top bar's readings (Source, WS, Updates, Error, Judging,
Recording) became one pill, `components/HealthPill.jsx`, worked out in `lib/health.js`. It shows
only while something is on: the timing source, this page's link to the server (also once it
drops), judging at a judged event, recording while it is on. It takes the colour of the worst
reading and names it ("Recording failed", with "+1 more" for any other problem); with none, it
names the source and its state ("Race control connected"). A click lists each reading, with the
way to its page. Ages are details, never colours: race control publishes and heartbeats only
while a race is staged, so between races the feed's last update and the link's last message both
grow while nothing is wrong. A colour comes from a state something reported: the source's own,
whether the link is open, recording's. The pill and the timer pill close the same way
(`hooks/useDismiss.js`).

**The Overlays page as tabs**. Its four parts became tabs like Events', Format's
and Judging's: Graphics (the launchers, at `/overlays`), Video wall, Branding (the event's logos
and overlay CSS) and Commentary, each at an address of its own. The Dashboard's commentary links
open the Commentary tab (page key `commentary`), where they used to open the whole page.

## An event's settings in one place

The theme was chosen in the Events page's Edit event dialog, but the logos, sponsors, picked
colours and override CSS were on the Overlays page's Branding tab, for the active event only.
Branding belongs to the event, not to the app: an organiser running events for two clubs keeps
each club's, and duplicating a past event is the quick way to start the next. So it moved to the
event.

**The Events page** is split as the Format page is. Down the right (340px), the chosen event
(its name, whether it is active, and Make active, Duplicate and Delete) over the new event form
and the list of events. On the left, one surface with the chosen event's views as tabs across
its top, each at an address of its own:

- **Details** (`/events/<id>`): name, organiser, location, how the voice says them, and the laps
  counted. Saved with its button, since a half-typed name would otherwise reach the overlays.
- **Images** (`/events/<id>/images`: logo, scene picture and sponsors), **Colours** (`/colours`: the theme
  and its picked colours) and **Overlay CSS** (`/overlay-css`): the event's branding, each
  saved as it changes.
- **Track map**: the tracing and the estimated lap time. It has since become the Track page
  ([`design/track-page.md`](../design/track-page.md)).

The tabs head the surface whose content they switch, as Material's secondary tabs do, rather
than sitting on a card of their own: a card between them cut the tabs off from what they
control. Inside, sections are told apart by headings, not more cards. Broadcast's views
followed: each is one surface, so its tabs head it.

**Format is split as Events is.** Its tabs were Sessions, Canvas and Program, but they weren't
one kind of thing: Sessions and Canvas are two views of the format that switch the main column
and share the side panel, while Program is another page with a layout of its own. No place for
the row suited all three; a bar across the top of both columns, tried first, claimed the whole
page for tabs that change half of it. Program became a link ("Program: the races that have
run", with "Back to the format" on its page), from the format's side column and from the
template picker, until it folds in. Sessions and Canvas then head the main column, one surface
with the sessions divided by lines in it, and the side column holds the format itself (the
event, the version, the Template, Dry run, Edit and checks buttons) over the side panel, as
Events' holds the event over its list.

Judging keeps its row as a card under the race bar until it is decided (`TODO.md`, "Review the
other tab rows").

**Pilots ▾ became the Roster** (`/roster`, `/roster/teams`, `/roster/aliases`): the three
reference lists as tabs heading one surface, as Broadcast's, rather than a menu of three pages.
Its name names the area, as Format and Broadcast do, where "Pilots" would have named its first
tab too. The top bar's Roster and its Aliases tab both carry the count of feed names to match.
Pilots and teams are tiles on the surface, a card each since each opens its own dialog, and the
headshots let a pilot be spotted by face. They become a table when a tile needs more fields than
it can show at a glance, or people sort and filter the list rather than search it.

Any event can be edited, not only the active one; the event's header says when the overlays
won't show it until it is active. Choosing another event keeps the view, so two events'
branding can be compared. The bare `/events` opens the active event. Settings tied to a task stay
where it is done: the pads check on Timing, the penalty list on Judging's setup.

**Overlays became Broadcast** (`/broadcast`). With the branding gone, what was left (the graphics'
launchers, the video wall and the commentary) is what goes out to the audience rather than all
overlays: the commentary is a voice and a log as much as a ticker. Its views keep their
addresses under the new name; the overlays themselves stay at `/overlay/...`, so no OBS scene
changes.
