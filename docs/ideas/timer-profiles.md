# Named timers, profiles and custom thresholds

**Status:** built, with one thing left to settle, below. The Timing page and the pilot's lane were settled on a clickable mock-up.

## The problem

The right levels for a timer depend on more than the timer:

- **The venue and the drones.** Whoops in a hall, the same whoops in a noisier hall, and larger drones
  outdoors each need different levels. Each event kept its own, so moving between the three meant
  typing them in again, or finding an earlier event to take them from.
- **The pilot.** One with a weak video transmitter needs a lower threshold wherever they are seated.
  The race director lowered it again in every race.

## The words

| Word | Meaning |
|---|---|
| **Your timers** | The timers Lapstream knows, each with a name |
| **Profile** | A named set of levels for all the timers, with the pilots' custom thresholds |
| **Default threshold** | The threshold a timer slot has for any pilot without a custom one, set on the Timing page |
| **Custom threshold** | One pilot's own threshold in one profile |

They are in the user guide's glossary.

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

Built: [`../design/timing-page.md`](../design/timing-page.md), "Profiles", has 7 to 12 and why.

7. **A profile covers all the event's timers together,** not one timer each. A pilot's weak transmitter is
   weak at every timer, so what is set for the pilot has to be too. It has the pilots' custom thresholds as well as the
   timers' levels.
8. **There is one profile to start with, called "Default",** and always at least one.
9. **A new profile starts as a copy of the one in use,** custom thresholds included.
10. **The event names its profile, and doesn't copy it.**
11. **Changing profile follows the rule for the rest of the setup.**
12. **A timer the profile has no levels for** starts at its type's own starting values.

## Custom thresholds

Built: [`../design/race-control.md`](../design/race-control.md), "Custom thresholds", has 13 to 18 and 20 and why, and
[`../design/timing-page.md`](../design/timing-page.md), "Custom thresholds", has 19.

13. **A custom threshold belongs to a pilot in a profile, and applies on every timer.**
    This overturned "Detection settings never belong to a pilot".
14. **It is the threshold, never the gain.**
15. **Every threshold the race director sends is saved,** as it is sent, from whichever timer it is sent on.
    This overturned "a change is never kept for the next race".
16. **It is kept as a percentage of the height from the background to the default threshold.**
17. **It can be turned off and on,** keeping its number.
18. **The pilot's lane has one small icon for it,** which opens a panel with everything in it.
19. **The Timing page lists the profile's custom thresholds.**
20. **It follows the pilot, not the timer slot.**

## The Timing page

21. **One surface, not a stack of cards,** whose padding and margins took most of the page:

    | Part | What is in it |
    |---|---|
    | A bar across the top | What times the races and its state, the profile, Start and Stop |
    | Down the left | The timers in lap order, Add timer, the custom thresholds, and "Before each race" |
    | The rest | The chosen timer's settings, with the notes beside them |

    Built: [`timing-page.md`](../design/timing-page.md), 15 to 21. On a
    narrow screen the parts go one under another, with the custom thresholds after the settings.
22. **When the backgrounds were measured is said once,** beside Measure backgrounds, and not on each timer slot's row, as they are
    all measured together. Built.
23. **A line under Save says what is saved where:** which settings go in the profile, how many other events use it and so
    change too, and which stay with this event. Built.
24. **Race control names the profile** beside the race's rules, linking to the Timing page, for someone who has moved venue
    and not changed it. Built.

## Buttons

Built, on every page.

25. **Every button has a coloured fill that stands out from the card,** the greyed-out ones too: a dark shade of the main
    action's blue, or a dark red to remove something. Grey fills blended in, and the mock-up's outlines stood out too much
    once they were on every page. Set in the shared `Button`.
26. **A bin, a pencil and a cross stand for Remove, Rename and Close,** in a list's rows and a panel's corner, each named when
    hovered over. The app has all three already. An action that appears once, such as Remove timer, keeps its words.

## To settle

- **The pads check** has one height for every pilot, so a pilot with a weak transmitter may fail it on a drone that is fine.

## The order to build it in

Each step is useful by itself, and brings its part of the user guide.

1. The buttons (25 and 26), by themselves, as they change every page. Built.
2. The Timing page's new layout (21 and 22), with what it has now. Built.
3. Named timers (1 to 6). Built. Before profiles, as profiles used by many events would otherwise give one timer another's
   levels, which is why levels were moved into the event
   ([`split-timing.md`](../design/split-timing.md), decision 7).
4. Profiles (7 to 12, 23 and 24). Built.
5. Custom thresholds (13 to 20). Built.
