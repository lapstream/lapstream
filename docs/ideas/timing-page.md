# The Timing page, more visual

Groundwork for FPVGate, from the maintainer: a Timing page that can hold more than one timer, and
shows timers as pictures rather than a drop-down list, with the demo started from the Dashboard.
Settled on a mockup, whose drawings are the final ones; not built yet.

## The page today

The Timing page (`frontend/src/pages/timing.jsx`) is a Source card with a drop-down list: race
control (our own timing), race frames from a file or a URL, a replay of a recorded event, the mock
race, and RotorHazard, not offered yet. Under race control a second list picks its one timer: the
virtual LapRF or a LapRF 8-Way at its address. While race control is the source, the timer's setup
panel sits below (`frontend/components/timing/TimerSetupPanel.jsx`). The source always has a
value: a fresh install starts on race control (`server/services/settings.js`).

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
   system. Choosing race control shows the strip of timers on the Timing page.
2. **The two choices show whenever nothing times the races:** on a fresh install, and after
   removing race control's last timer or the other timing system. Choosing race control goes
   straight to the **timer picker**, so race control never exists without a timer. As today,
   nothing is changed or removed while a source runs; the page says why and offers Stop.
3. **The choice itself.** Titled "How are the races timed?", with "Choose how the races are
   timed. You can come back and change it whenever no race is running." Two large cards:
   - **Race control**, "Lapstream's own timing", with the LapRF's and FPVGate's drawings: Lapstream
     runs each race on timers you plug in, or on the virtual LapRF with no hardware.
   - **Another timing system**, "It runs the races, and Lapstream follows": it starts and stops
     each race and keeps the laps, and Lapstream reads its race frames.

   Not "attached" or "external", which would be second names for the two paths.
4. **No race bar before anything is chosen,** as today: it shows only while a source runs. The
   nav doesn't change.
5. **A step after the choice has a Back button** beside its title, not a breadcrumb: the timer
   picker isn't a page under the choice.

What it changes: the source gains a value for nothing chosen, the default on a fresh install in
place of race control.

### The demo

6. **The Dashboard starts the whole demo** (`POST /api/demo`) from a big bar across the top, under the nav:
   "New to Lapstream? Try the demo", then a tile for each thing it sets up (the event with twelve
   made-up pilots in four teams, the format of qualifying into one final with its first round
   raced, the track map, and race control running on the virtual LapRF). It shows only while the
   install has no events, and takes the place of the small "Try the demo" button while it does;
   after that the small button keeps its rule, beside the next step while the active event has no
   format. Under the bar, a smaller card, "Or start your own event", leads to the Events page.
7. **The virtual LapRF stays a timer anyone can pick on the Timing page,** as now, for any event,
   the demo's or their own, in the timer picker with the real timers. After the demo the strip
   shows it as the one timer; removing it goes back to the two choices.

### Race control

8. **The timer picker** asks "Which timer is on the start/finish line?": a card for each, with its
   drawing, name and a line on what it is. The LapRF 8-Way, FPVGate, the virtual LapRF, and
   RotorHazard's receivers greyed as "Coming later". FPVGate is "Coming later" too until its
   driver is built (AGENTS.md, rule 16).
9. **The page under race control:** a heading naming the path, with its state, Pause and Stop;
   then the strip and the selected timer's settings, in one panel; then the pads check, in a card
   of its own titled "Before each race".
10. **A timer's card:** its role above it (start/finish line, split 1, and so on), then its
    drawing, its name, its status in the timer pill's words and colours so the two never
    disagree, and a dot for each receiver, in use or set aside. A timer not heard from is drawn
    greyed, its status in red. Every card is one height, on one baseline.
11. **The selected card has a full ring in the selected colour, and a notch** in the top edge of
    the settings below points up at it. Not a tab: a tab pulls the selected card below the
    others, and its edge doubles where it meets the content.
12. **The settings are the timer's setup as today** (the receiver table, Save and Measure
    backgrounds), with Replace timer and Remove timer. Removing waits until race control is
    stopped.
13. **One timer first.** An Add timer card ends the strip, disabled until race control runs on
    more than one: "Additional timers are used for split timing, speed traps or pit stops. Race
    control runs on one for now." Not a dotted edge: on Format a dotted edge means a round
    repeats.
14. **With more than one timer** (the multiple-timer item in [`../../TODO.md`](../../TODO.md)): an
    arrow between each two cards, and a line saying the lap runs left to right, then back to the
    start/finish line. A card's role comes from its place in the strip; Move earlier and Move
    later change it. An FPVGate's settings are one gain for its receiver, and for each slot whether
    it is in use, its enter and exit levels and its background. A timer not heard from shows how
    long, with its address and Try again, in place of its settings. Roles that aren't a point on
    the lap, a speed trap's two gates and a pit lane, still need thought then.

### Another timing system

15. **The choice of how its races arrive** asks "How do its races reach Lapstream?": a card each,
    with an icon, for race frames from a URL, race frames from a file, a replay of a recorded
    event, the mock race, and RotorHazard, "Coming later".
16. **Once chosen, no strip.** It is one source, with nothing to add, so a card and its settings
    beneath would only cost height. A heading names the path and where its races arrive from,
    with Change how races arrive (once stopped), its state, Pause and Stop. Below it, side by
    side: its settings, and what's arriving (the last frame and how long ago, the race in it, its
    pilots matched to the roster, and frames refused and why). The pilots line needs the alias
    check surfaced here; the rest the source knows today. Race control in shadow, the trial
    alongside another timing system, fits here later.

### The drawings

17. **Our own work, in one style, with no company's marks** (AGENTS.md, rule 19), so no LapRF,
    Orqa or C5MK lettering. Pictures only for hardware you can hold; icons for the rest (a link,
    a file, a recording).
18. **The mockup's drawings are the final ones:** flat-shaded isometric SVG, each device a box
    seen from one corner, its top lit and its sides in darker shades of its main colour, with a
    soft shadow beneath.
    - The LapRF: red, its antenna board and eight gold patches on top.
    - FPVGate: a blue box longer than it is wide, its white diffuser on top, the USB-C port and
      SD slot on a short end.
    - The virtual LapRF: the LapRF as a dashed outline in the link colour, with a plain shadow.
    - RotorHazard's receivers: a grey box with eight antennas.

    Weighed against: pixel art, which clashes with the admin pages and loses fine detail at card
    size; a rotating 3D model, which needs a 3D library (about 600 KB) and the graphics card for
    little gain, and moves on a page used under pressure.

    They come into the repository with the build, the commit saying they were drawn for
    Lapstream.
