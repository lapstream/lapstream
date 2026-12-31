# Named timers, profiles and custom thresholds

**Status:** decided, and built as far as named timers. The Timing page and the pilot's lane were settled on a clickable mock-up.

## The problem

The right levels for a timer depend on more than the timer:

- **The venue and the drones.** Whoops in a hall, the same whoops in a noisier hall, and larger drones
  outdoors each need different levels. An event keeps its own today, so moving between the three means
  typing them in again, or finding an earlier event to take them from.
- **The pilot.** One with a weak video transmitter needs a lower threshold wherever they are seated.
  Today the race director lowers it again in every race.

## The words

| Word | Meaning |
|---|---|
| **Your timers** | The timers Lapstream knows, each with a name |
| **Profile** | A named set of levels for all the timers, with the pilots' custom thresholds |
| **Default threshold** | The threshold a timer slot has for any pilot without a custom one, as on the Timing page now |
| **Custom threshold** | One pilot's own threshold in one profile |

They go in the user guide's glossary as each is built.

## Named timers

Built: [`../design/timing-page.md`](../design/timing-page.md), "Your timers", has them as they are.

1. **Lapstream keeps a list of your timers,** for every event: each one's name, type and last address,
   and its ID if it reports one. A timer's setup is kept under the timer, not its address. Every FPVGate
   on a USB cable has the same address, and one on Wi-Fi can be given a new one any day.
2. **The timer picker shows your timers first,** then the types, for a new one. A new timer has one more
   box to fill in, its name. The virtual LapRF stays as it is, with no name to give.
3. **The name starts as the timer's ID, and can be changed.** Adding a timer doesn't connect to it, so
   its ID isn't known until it first connects. Until then it is its type and a number, "FPVGate 1".
   A name someone has typed is never replaced.
4. **The ID is kept beside the name,** so a renamed timer is still recognised. When the timer that
   answers has a different ID from the one chosen, Lapstream warns, naming the one it is if it knows it,
   and changes nothing.
5. **Only FPVGate is known to report an ID** (`gateId`, in its `hello`). For the others the right timer
   is the one the user picks. RotorHazard's could come from our own plugin. A LapRF gives a name when
   asked, but the club V1's is "RaceTime", which looks like the maker's own and so the same on every one. NaeTime's
   isn't known.
6. **The names are used wherever a timer is named:** its card, the timer pill's panel and the warnings.

## Profiles

7. **A profile covers all the event's timers together,** not one timer each. A pilot's weak transmitter is
   weak at every timer, so what is set for the pilot has to be too.

   | In the profile | With the event, as now |
   |---|---|
   | Each timer's gain, default thresholds, `exit` percentage, and who sets its levels (NaeTime) | Which timers it has, and their order |
   | The pilots' custom thresholds | Each timer's backgrounds, which are the venue's |
   | | Which timer slots are in use |

8. **There is one profile to start with, called "Default".** Someone timing at home, or with a few
   friends, never needs another. The user makes as many more as they like, and can rename any of them,
   Default included. There is always at least one.
   Rejected: ready-made "Indoor" and "Outdoor" presets, once planned for the LapRF. Their numbers would be
   guesses, and what suits one hall doesn't suit the next.
9. **A new profile starts as a copy of the one in use,** custom thresholds included, so it starts from
   numbers that already work.
10. **The event names its profile, and doesn't copy it.** A change on the Timing page is saved in the
    profile, and any other event using it has the change too. So there is one set of numbers, and no
    step to save them back. A race already run keeps the levels in its race log.
11. **Changing profile follows the rule for the rest of the setup:** refused while a race is counting down
    or racing, and a race staged and not yet run is staged again. An FPVGate's backgrounds move with its
    gain, so a change that alters its gain asks for them to be measured again.
12. **A timer the profile has no levels for** starts at its type's own starting values.
    *Deleting a profile other events use* asks which one they should use instead. The one in use can't be deleted.

## Custom thresholds

13. **A custom threshold belongs to a pilot in a profile, and applies on every timer.** A timer that is badly
    placed gives everyone trouble, and is put right by its default thresholds.
    This overturns "Detection settings never belong to a pilot", whose reason was that most pilots bring
    several drones. A profile separates a pilot's whoop from their outdoor drone. It doesn't separate two
    whoops, so a custom threshold will sometimes be wrong for the drone being flown. It will be right more often
    than not, and is one click to turn off.
14. **It is the threshold, never the gain.** An FPVGate has one gain for all its pilots, and RotorHazard's
    receivers and NaeTime have none to set.
15. **Every threshold the race director sends is saved,** as it is sent, from whichever timer it is sent on.
    It goes to the pilot's timer slot on every timer straight away, mid-race too. None lasts for a single race.
    This overturns "a change is never kept for the next race", which had the race director do it again each
    race as a reminder that the drone needs fixing. The label in the pilot's lane (18) is the reminder now,
    without the work.
16. **It is kept as a percentage of the height from the background to the default threshold,** as each
    type of timer has a scale of its own. 20% below the default is:

    | Timer | Background | Default | Custom |
    |---|---|---|---|
    | LapRF, whose threshold is already a height above the background | any | 800 | 640 |
    | FPVGate, whose `enter` is a level of its own | 34 | 100 | 87 |

    A percentage of the FPVGate's `enter` itself would be wrong: 70% off 100 is below its background.
    - *The percentage is kept unrounded,* so the number sent is the number used next time.
    - *It can be above the default as well as below,* for a pilot given laps they didn't fly.
    - *When the default changes,* the custom threshold moves with it.
    - *A background not measured yet is taken as the usual one for that type of timer,* so a custom threshold always
      works and is always saved. What it comes to on such a timer is approximate until its backgrounds are measured,
      and only the Timing page says so.
      Rejected: keeping it for that race only until they are measured, which left people wondering why.
    - *A NaeTime timer setting its own levels* takes no custom thresholds. Its lane says "auto", as now.
17. **It can be turned off and on,** keeping its number, for a pilot who borrows a good drone. Off stays off
    until someone turns it on, or sends a new threshold for that pilot. Turned on or off during a race, it applies from that
    moment. Sending the default threshold's own number removes it, as does Remove on the Timing page.
18. **The pilot's lane has one small icon for it,** which opens a panel with everything in it. A dot on the icon marks a
    custom threshold in use, and hovering over it gives the number.
    - *The icon ends the status line, not the name's,* as the status is short and a name may not be.
    - *The panel* has − and +, the number, a slider for smaller steps, Send, and Reset, which turns the custom threshold off.
      Once it is off, Restore, with its number, takes Reset's place. A line says whether the pilot is on the default or a
      custom threshold.
    - *The panel opens clear of the pilot's own lane,* where the new threshold is drawn against their peaks before it is sent.
      Closing the panel forgets a change that wasn't sent.
    - *− and + stop on the default* on the way past it. From 640 in steps of 50 they would go from 790 to 840, and never
      reach 800.
    - *It is the same for any number of pilots, and in every state of the race.* Once the race is over, the panel also
      says what it was flown at, and that a change is for the next race.

    Rejected: − and + in the lane, as now, and labels such as "Custom (default 800)", which compete with the
    pilot's name. So did a column each for the default and custom numbers.
19. **The Timing page lists the profile's custom thresholds,** as "[Pilot]: 20% below default", each with a tick box to turn it
    on or off, and Remove. When three or more pilots have much the same percentage, it says that the default is probably
    wrong.
20. **It follows the pilot, not the timer slot.** Moved to a spare, they have the spare's default threshold with
    their percentage applied.
    Lapstream can't tell a weak drone from a bad timer slot. Lowering the threshold for a bad timer slot gives its
    pilot a custom threshold they don't need, which the dot shows in their next race.

## The Timing page

21. **One surface, not a stack of cards,** whose padding and margins took most of the page:

    | Part | What is in it |
    |---|---|
    | A bar across the top | What times the races and its state, the profile, Start and Stop |
    | Down the left | The timers in lap order, Add timer, the custom thresholds, and "Before each race" |
    | The rest | The chosen timer's settings, with the notes beside them |

    Built, but for the profile and the custom thresholds: [`timing-page.md`](../design/timing-page.md), 15 to 21. On a
    narrow screen the parts go one under another, with the custom thresholds after the settings.
22. **When the backgrounds were measured is said once,** beside Measure backgrounds, and not on each timer slot's row, as they are
    all measured together. Built.
23. **A line under Save says what is saved where:** which settings go in the profile, how many other events use it and so
    change too, and which stay with this event.
24. **Race control names the profile** beside the race's rules, linking to the Timing page, for someone who has moved venue
    and not changed it.

## Buttons

Built, on every page.

25. **Every button has a coloured fill that stands out from the card,** the greyed-out ones too: a dark shade of the main
    action's blue, or a dark red to remove something. Grey fills blended in, and the mock-up's outlines stood out too much
    once they were on every page. Set in the shared `Button`.
26. **A bin, a pencil and a cross stand for Remove, Rename and Close,** in a list's rows and a panel's corner, each named when
    hovered over. The app has all three already. An action that appears once, such as Remove timer, keeps its words.

## To settle

As each step is built:

- **How low a custom threshold can go.** Too low, and it counts other pilots' passes. In the one flown LapRF test
  another channel rose 346 above the background, against a default of 800
  ([`../timers/laprf.md`](../timers/laprf.md)). It has to stay above the background on every timer.
- **The usual background for each type of timer** (16), from real ones. One set too low could put a custom threshold
  below the timer's true background.
- **Which profile a new event starts on.** Proposed: Default, with "Use the timers from another event" and a
  copy of an event bringing theirs.
- **Updating.** Proposed: the active event's levels become Default, and any other event whose levels differ gets a profile
  of its own, named after the event, so nobody's numbers are lost.
- **The pads check** has one height for every pilot, so a pilot with a weak transmitter may fail it on a drone that is fine.

## The order to build it in

Each step is useful by itself, and brings its part of the user guide.

1. The buttons (25 and 26), by themselves, as they change every page. Built.
2. The Timing page's new layout (21 and 22), with what it has now. Built.
3. Named timers (1 to 6). Built. Before profiles, as profiles used by many events would otherwise give one timer another's
   levels, which is why levels were moved into the event
   ([`split-timing.md`](../design/split-timing.md), decision 7).
4. Profiles (7 to 12, 23 and 24).
5. Custom thresholds (13 to 20).
