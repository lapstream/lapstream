# The Timing page, more visual

Groundwork for FPVGate, from the maintainer: a Timing page that can hold more than one timer, and
shows timers as pictures rather than a drop-down list, with the demo started from the Dashboard.
Settled on a mockup, whose drawings are the final ones, and reviewed against the code it
changes. Built: a fresh install has no events and opens on the demo bar (8 and 10);
nothing chosen is the `"none"` source, with the server holding the lock (6 and 7); race
control's timers are a list, the old settings files migrated (12); the demo never overrides a
timing choice (9); each event keeps its own timing (2); the server lists race control's timers, each with its role and setup as saved
(12); and the page itself, in `frontend/src/pages/timing.jsx` and
`frontend/components/timing/`. A timer's status on its card is the timer pill's, which race
control's feed carries with the key its setup is kept under. What's arriving is the server's,
in `/api/status` (`server/services/adapters/arrivals.js`).

## The page it replaced

The Timing page was a Source card with a drop-down list: race control (our own timing), race
frames from a file or a URL, a replay of a recorded event, the mock race, and RotorHazard, not
offered yet. Under race control a second list picked its one timer: the virtual LapRF or a LapRF
8-Way at its address. While race control was the source, the timer's setup panel sat below. The
source always had a value: a fresh install started on race control.

## The idea

The maintainer's sketch:

```
 Start/finish line    Split 1          Split 2
 [  LapRF      ]    [ FPVGate ]     [ FPVGate ]       [ Add timer ]
   connected          ...             ...
```

- A strip across the top of the page, with a large card for each timer: its picture, its role
  and place in the lap above it, and a few words below on whether it is connected.
- A large card at the end to add another timer.
- Clicking a timer's card shows its settings below.
- Read left to right, the strip is the course: the start/finish line, then each split in the order a
  lap meets it.

## Decided

### The two paths

1. **The page asks which path first:** race control (Lapstream's own timing) or another timing
   system. Choosing race control shows the list of timers on the Timing page.
2. **The two choices show whenever nothing times the races:** on a fresh install, and after
   removing race control's last timer. Choosing race control goes straight to the **timer
   picker**, so race control never exists without a timer. As today, nothing is changed or
   removed while a source runs; the page says why and offers Stop.
   *It is the active event's choice,* as each event keeps its own timing
   ([`split-timing.md`](split-timing.md), decision 7). With no event active the page leads to the
   Events page instead, and when another event is made active it shows that one's.
3. **The choice itself.** Titled "How are the races timed?", with "Choose how this event's races are
   timed. Each event keeps its own choice, and you can come back and change it whenever the timing is
   stopped." Under the two cards, when another event has timers, "Or use the timers from another
   event" brings its timers here. Two large cards:
   - **Race control**, "Lapstream's own timing", with the LapRF's and FPVGate's drawings: Lapstream
     runs each race on timers you plug in, or on the virtual LapRF with no hardware.
   - **Another timing system**, "It runs the races, and Lapstream follows": it starts and stops
     each race and keeps the laps, and Lapstream reads its race frames.

   Not "attached" or "external", which would be second names for the two paths.
4. **No race bar before anything is chosen,** as today: it shows only while a source runs. The
   nav doesn't change.
5. **A step has breadcrumbs above its title,** one for each step before it, going back to it:
   "Timing", the page's view of what's chosen, when something is; then "How are the races
   timed?"; and on the address step "Which timer is on the start/finish line?". The step itself
   is its title, so it has no breadcrumb. It was built with a Back button, which went to the step
   before, not where you came from: after Change how races arrive, Back opened the two choices,
   never seen, rather than the view. The steps are views over the choice stored, not edits to
   it: the new timer or source takes the old one's place only when its last step completes.
   Going back, or leaving the page halfway, changes nothing. So the two choices can be looked at
   with something chosen, removing nothing: Replace timer, or Change how races arrive, then "How
   are the races timed?". While a source runs or is paused, neither opens.
6. **Nothing chosen is a source of its own, `"none"`,** in `SOURCES`
   (`server/services/settings.js`), not an empty value: the settings route, reading the settings
   and the server's start each put race control back in place of an empty or unknown source. It
   is the default on a fresh install, in place of race control; an upgraded install keeps the
   source its settings name, which goes to its active event. A new event starts on it too. The
   server refuses Start while nothing is chosen, and the
   Dashboard's timing step says "Choose how the races are timed", linking to the Timing page.
7. **The server holds the lock, not only the page.** While a source runs or is paused, the
   settings route refuses (409, with the reason the page shows) a change to any field the page
   locks: the source, the timer and its address, and each source's own settings. A second admin,
   a second tab or a script can't cut off a running race. The timer's setup, the timer slot table,
   is outside it: it is saved through race control's own route and keeps its own rule, nothing
   changed while a race is counting down or racing.

### The demo

8. **The Dashboard starts the whole demo** (`POST /api/demo`) from a big bar across the top,
   under the nav: "New to Lapstream? Try the demo", then a tile for each thing it sets up (the
   event with twelve made-up pilots in four teams, the format of qualifying into one final with
   its first round raced, as recordings with their signal ([`race-log.md`](race-log.md)), the
   track map, and race control running on the virtual LapRF). It shows
   only while the install has no events, and takes the place of the small "Try the demo" button
   while it does; after that the small button keeps its rule, beside the next step while the
   active event has no format. Under the bar, a smaller card, "Or start your own event", leads to
   the Events page.
9. **The demo never overrides a timing choice.** It sets race control on the virtual LapRF at its own
   event and starts it, leaving every other event's timing as it was. With a source running or
   paused, the server refuses it, as it does making any event active.
10. **A fresh install has no events,** so the big bar is what it opens on. Nothing makes an event
    behind the user's back:
    - The database stops creating "Default Event": the migration that made it
      (`server/db/db.js`) does so only for an old database with heats to give an event.
    - `ensureActiveEvent` (`server/services/raceStore/events.js`) stops making one whenever none
      is active. Its callers handle there being none: the server's start, the active event's
      route, race ingest, the mock race, heats and history. A race arriving with no active event
      is refused, and the reason shown (AGENTS.md, rule 15), rather than filed under an event
      made up for it. Race control says so in its problem line. A race from another timing
      system is dropped without a word, as it is with no active session; its reason is shown
      with the frames refused in what's arriving (23).
    - The guide's getting started steps make an event and start its format from a preset, in
      place of renaming the Default Event.
11. **The virtual LapRF stays a timer anyone can pick on the Timing page,** as now, for any event,
    the demo's or their own, in the timer picker with the real timers. After the demo the list
    shows it as the one timer; removing it goes back to the two choices.

### Race control

12. **Race control's timers are a list, from this build.** The settings' `raceControlTimer` and
    `laprfAddress` give way to a list of timers, each one of [your timers](#your-timers) or a virtual LapRF, its place in the list
    its place on the course: the first on the start/finish line, the rest split timers. The list is the active event's, kept with it
    ([`split-timing.md`](split-timing.md), decision 7), and so is each setup but its levels (32). One migration, while this work has the code open (AGENTS.md,
    rule 12), not a compromise now and another later. Each timer's setup is already kept by timer
    (`raceControlTimerSetups`). A later need, a timer's delay or a speed trap's role, adds a field
    to an entry. The server answers the page with the list, each timer with its role, status and
    timer slots worked out there (rule 9), so the page draws whatever list it is given.
13. **The timer picker** asks "Which timer is on the start/finish line?": your timers first (28), then, for a new one,
    a card for each type, with its drawing, name and a line on what it is. For a split it asks "Which timer is at split 1?", and leaves
    out the virtual LapRF unless the start/finish timer is one, as nobody would fly past it. In order: the LapRF 8-Way, RotorHazard's receivers,
    FPVGate, NaeTime and the virtual LapRF, the order timers are listed in everywhere. One we have
    built for but never used says "Not tried on a timer yet" in place of its few words, so it can be
    chosen by those who have one, and nobody takes it for proven.
14. **A new timer with an address has a step of its own** after the picker: "Where is the LapRF?",
    with its name and address, under the breadcrumbs (5). The choice completes there, not on the picker. One of
    your timers has both already, so choosing it completes there and then. Both can be changed in the timer's
    settings, the address behind the lock, and its setup stays with it (26).
    FPVGate's, "Where is the FPVGate?", starts with 192.168.7.1, where every one is on a USB
    cable, the usual way to set one up, and says so, with Ethernet and Wi-Fi's addresses given by
    the network, and a link to FPVGate's own networking guide. Later it lists the timers found on
    the network (its firmware's discovery), with the address as the fallback. Not now: checking
    that something answers before the step completes, which needs a way to reach a timer without
    starting it. RotorHazard's says where to read the address, as its users have its pages
    open in a browser already, and that it needs our plugin, with a link to the user guide's steps,
    which are there without the internet. A web address pasted in keeps only its host and port.
15. **The page under race control is one surface, not a stack of cards,** whose padding and margins took most of
    the page. Across the top, a bar: what times the races, its state, the profile (32), Start and Stop. Down the left, the timers in lap
    order, Add timer, the custom thresholds (43), then the pads check under "Before each race", which is the active event's setting, as the
    timers are. The rest is the chosen timer's settings, with the notes beside them. On a narrow screen the parts go one
    under another, the custom thresholds and the pads check last. It replaced a heading, a strip of cards with a notch pointing at the
    settings, and a card for the pads check. A link to a timer's settings names the timer
    (`/timing?timer=<its key>`) and selects its row: the timer pill's (`frontend/components/TimerPill.jsx`), and any
    warning about one timer of several.
16. **A timer's row:** its drawing, its role (start/finish line, split 1, and so on), its name, and
    its status in the timer pill's words and colours so the two never disagree. A timer not heard from is
    drawn greyed, its status in red.
17. **The selected row takes the settings' colour,** with an edge in the selected colour, and so opens into them.
18. **The settings are the timer's setup as today** (the timer slot table, Save and Measure
    backgrounds), with Replace timer and Remove timer. Both wait until race control is stopped.
    That table is a LapRF's, fitting the virtual LapRF too: eight receivers, each with a gain from
    0 to 63 and a threshold from 100 to 3000 (`server/services/timing/timerSetup.js`). Every
    other type of timer differs: FPVGate reports its own number of timer slots, has one gain for
    its receiver, and an `enter` level for each timer slot, with `exit` a percentage below it set
    for the whole timer ([`timing-paths.md`](timing-paths.md)). So nothing on the page assumes a
    LapRF: the table's rows come from the setup's own length, and its columns
    from the fields the server lists with each timer (`timerSlotFields`, `receiverFields` and
    `timerFields`, those set for the whole timer: each one's label, range, starting value and
    what a blank means), so the ranges are typed only on the server (AGENTS.md, rule 9).
    The server lists FPVGate's: each timer slot's default `enter`, its one receiver's gain, and
    its `exit` percentage, the one field set for the whole timer. A receiver for each timer slot
    is set in its row; one receiver for them all is set above the table, "For the whole timer",
    with the whole timer's own fields, so FPVGate's gain and percentage are there and its table
    has no gain column. They save with the same Save, as the server takes the whole setup at
    once. RotorHazard's receivers are the same without a gain. Each later type comes the same way.
    NaeTime's adds a choice, its levels: automatic, set by the timer, or manual, set here. It is a
    field for the whole timer with `options` in place of a range, and the fields that count only on
    manual (`forManualLevels`) are off while it is on automatic.
19. **Stopped and running each say what they allow,** as the app starts with the source
    stopped, so stopped is how the page is most often first seen:
    - Stopped: the timer's row says "Stopped", with a grey dot, as the timer pill's words come from
      hearing the timer; its drawing isn't greyed, which means running but not heard. The timer slot table shows the saved setup, read
      only, with "Start the timer to change these settings". The address, Replace timer
      and Remove timer work.
    - Running: the other way round. The timer slot table is editable; the address, Replace timer
      and Remove timer are off, with "Stop the timer to replace or remove it" beside them.
    - Choosing a timer doesn't start it: a source never starts by itself, as today, and the
      bar has Start. The demo is the one exception.
20. **Add timer is under the timers,** opening the timer picker for the next split. It waits until
    the timers are stopped, as Replace timer does.
21. **With more than one timer** ([`split-timing.md`](split-timing.md)), a line over them says they are in the
    order the drones pass them. A timer's role comes from its place in the list; Move earlier and Move
    later change it. The track map's timing points are in the list too, each with its timer or "Add a timer here",
    and a line under it names a split timer with none (`split-timing.md`, 9). The bar's buttons say "Start all timers" and "Stop all timers", and a split
    timer's settings have a Stop and Start of its own, which work at any time. Its row is amber when
    it is quiet, not red, which means laps are being lost. An FPVGate's settings are its receiver's one gain and the percentage `exit`
    sits below `enter`, and for each timer slot whether it is in use, its default `enter` and its
    background. A timer not heard from shows how
    long, with its address and Try again, in place of its settings (not built). Roles that aren't a point on
    the lap, a speed trap's two timers and a pit lane, still need thought then.

### Another timing system

22. **The choice of how its races arrive** asks "How do its races reach Lapstream?": a card each,
    with an icon, for race frames from a URL, race frames from a file, a replay of a recorded
    event, the mock race, and RotorHazard, "Coming later".
23. **Once chosen, one surface as race control's (15), with no list.** It is one source, with nothing to add.
    The bar names the path and where its races arrive from,
    with Change how races arrive (once stopped), its state, Pause and Stop. Below it, side by
    side: its settings, locked while it runs as today, and what's arriving (the last frame and
    how long ago, the race in it, its pilots matched to the roster, and frames refused and why).
    The pilots line needs the alias check surfaced here; the rest the source knows today. Race
    control in shadow, the trial alongside another timing system, fits here later.

### The drawings

24. **Our own work, in one style, with no company's marks** (AGENTS.md, rule 19), so no LapRF,
    Orqa or C5MK lettering. Pictures only for hardware you can hold; icons for the rest (a link,
    a file, a recording).
25. **The mockup's drawings are the final ones,** RotorHazard's apart: flat-shaded isometric SVG,
    each device a box seen from one corner, its top lit and its sides in darker shades of its main
    colour, with a soft shadow beneath.
    - The LapRF: red, its antenna board and eight gold patches on top.
    - FPVGate: a blue box longer than it is wide, its white diffuser on top, the USB-C port and
      SD slot on a short end.
    - The virtual LapRF: the LapRF as a dashed outline in the link colour, with a plain shadow.
    - RotorHazard's receivers: a silver-grey box, near square, with two fans, slots and ports.
      People build them in all shapes, so it goes by the S32_BPill case in RotorHazard's own
      repository, without the logo on its lid and sides.
    - NaeTime, drawn later: a board with its receivers, screen, buttons and network socket where NaeTime's
      board layout has them (`NaeTime Receiver.kicad_pcb` in its repository), without its logo. Its green,
      its parts' heights and its having no case are guesses, until there is a photograph to go by.

    Weighed against: pixel art, which clashes with the admin pages and loses fine detail at card
    size; a rotating 3D model, which needs a 3D library (about 600 KB) and the graphics card for
    little gain, and moves on a page used under pressure.

    They come into the repository with the build, the commit saying they were drawn for
    Lapstream.

### Your timers

Race directors swap timers between events, borrow them and move them to other networks, and an address says little
about which timer it is: every FPVGate on a USB cable answers at 192.168.7.1, and one on Wi-Fi can be given a new
address any day.

26. **Lapstream keeps one list of your timers, for every event:** each one's name, type and last address, and its own ID
    if it gives one (the `timers` table, `server/services/raceStore/yourTimers.js`). An event names those on its course by
    id, and a timer's setup is kept under it, so a new address loses nothing. The virtual LapRF isn't in the
    list: it has no address, and is the same everywhere.
27. **A new timer joins the list as the settings that put it on the course are saved,** so a refused save leaves
    nothing behind. It is called its type and a number, "FPVGate 1", unless a name is typed.
28. **The timer picker shows your timers above the types.** One already on this event's course is greyed, saying where it is.
    One that no event has on its course can be deleted there, taking its levels in every profile and what events kept of it. One that any event has
    can't be, as that event would be left with a hole in its course: the server refuses, naming the events.
29. **A timer's own ID becomes its name when it first connects,** unless somebody has typed one, which is
    never replaced. Not before, as adding a timer doesn't connect to it. The ID is kept beside the name, so a renamed
    timer is still known. Only FPVGate gives one, `gateId` in its `hello`. RotorHazard's could come from our plugin. A
    LapRF gives a name when asked, but the club V1's is "RaceTime", which looks like the maker's own and so the same on every
    one. NaeTime's isn't known. For these, the right timer is the one the user picks.
30. **A different timer answering is a warning, and changes nothing.** When the ID isn't the one kept, the race bar, the
    timer's row and its settings say so, naming the timer it is if it is one of yours. Laps still count: the person there
    may have swapped it on purpose, and which timer is chosen is theirs to change.
31. **A name can be changed at any time, a race included,** and shows at once wherever the timer is named. It is looked up each
    time it is shown (`services/timing/timerIdentity.js`), so nothing has to restart.

On updating, every timer an event had becomes one of yours, "LapRF 1" and so on. The same type at the same address at two
events becomes one timer. That is wrong for two FPVGates that took turns on one USB cable, but nothing kept
tells those apart; the first to connect gives the timer its ID, and the other is then warned about.

### Profiles

The right levels depend on the venue and the drones as well as the timer. While each event kept its own, moving from a hall to a
field and back meant typing them in again.

32. **A profile is a named set of levels for all your timers** (the `timer_profiles` table,
    `server/services/raceStore/timerProfiles.js`), each timer's under the key its setup is kept under (26). It covers them all together,
    not one timer each, as the pilots' custom thresholds (43) have to apply at every timer.

    | In the profile | With the event |
    |---|---|
    | Each timer's default thresholds, gain, `exit` percentage, and who sets its levels (NaeTime) | Which timers it has, and their order |
    | The pilots' custom thresholds | Each timer's backgrounds, which are the venue's, and which of its timer slots are in use |

    The rest of the server sees one setup for each timer, as before: `services/settingsBox.js` puts the two halves together as it
    reads them and parts them as it saves.
33. **The event names its profile, and doesn't copy it.** A change on the Timing page is saved in the profile, so any
    other event on it has the change too, and there is no step to save numbers back. A race already run keeps the levels in its race log.
34. **There is always at least one.** The first is called "Default", and somebody who races in one place never needs
    another. Any can be renamed, Default included.
    Rejected: ready-made "Indoor" and "Outdoor" ones. Their numbers would be guesses, and what suits one hall doesn't suit the next.
35. **A new profile is a copy of the event's,** custom thresholds included, which the event is then on, so it starts from numbers that already work.
36. **A new event starts on the oldest profile,** Default unless it was deleted. A copy of an event, and one given another
    event's timers, start on that event's.
37. **A timer the profile has no levels for** is at its type's starting values.
38. **Changing profile follows the rule for the rest of the setup.** It is refused while a race is counting down or racing, and while
    backgrounds are being measured. A race staged and not yet run is staged again, and one being re-run takes the new levels. Every timer changes or none does, a stopped split
    timer included. The page holds the choice while something typed isn't saved, which it would lose.
39. **A change of gain asks for the backgrounds to be measured again** on a timer whose backgrounds move with its gain, an
    FPVGate's. The event keeps the gain they were measured at (`measuredGain`), and the server works out from it whether they need it, so going
    back to the old profile clears the warning. A LapRF's don't move, by our measurements on a V1.
40. **Deleting one that other events are on asks which they should use instead.** The active event's own can't be deleted, nor so the only one.
41. **A line under Save says what is saved where:** what goes in the profile, how many other events a change reaches, and what stays with
    this event.
42. **Race control names the profile** beside the race's rules, linking here, for somebody who has moved venue and not
    changed it. A finalised race names the one it was run on, without the link.

On updating, the active event's levels became Default. Any other event whose levels differed got a profile named after it, so
nobody's numbers were lost.

### Custom thresholds

43. **The profile's custom thresholds are listed under the timers,** as they are for every timer and not the one selected. They are made on the Race control
    page, where a pilot's signal is there to judge by ([`race-control.md`](race-control.md), "Custom thresholds", has how they work). Each is "20% below default",
    as its number differs from timer to timer, with a tick box to use it or not, and a bin.
44. **Three or more much the same, all above or all below, and the page says the default is probably wrong,** as that is a venue's trouble and not a pilot's.
    "Much the same" is within 8% of the default's height, a guess until there are events to go by.
45. **It names a timer whose backgrounds aren't measured,** where a threshold is a level of its own, as a custom one is less exact there.

## When building

- **The list behaves as tabs** though it doesn't look like them: tab roles, the up and down arrow keys from
  row to row, the panel labelled by its row. It is a third look for switching a view, beside
  the tab row's two (`ViewSwitch`'s `card` and `attached`), for the review of
  Judging's tab row in [`../../TODO.md`](../../TODO.md) to take in.
- **The drawings go in as SVG files,** not colour classes in components: they are artwork, not
  admin UI built from the dark tokens (AGENTS.md, rule 18). The commit adding them says they
  were drawn for Lapstream (rule 19).
- **Rewritten, not deleted** (rule 21): `e2e/timing.spec.js`, which drives the Source drop-down;
  the demo's test in `e2e/dashboard.spec.js`; the settings stub in
  `e2e/fixtures/signInAsAdmin.js`; the server's tests expecting race control as the default
  source; the guide's "Try the demo" and "Set up the timing" steps; and `docs/openapi.yaml`, for
  the `"none"` source, the lock's 409, the demo's refusal and the list of timers.
