# A handheld for spotters and practice

A small battery-powered device with a couple of buttons and perhaps a small screen, one for each
channel. In a race a spotter holds it: to say their pilot is ready, and to flag something for the judge.
In practice the pilots pass it between them and press it when the next one takes over.

**Nothing here is decided, and no hardware has been chosen or tried.** The one part built is the server's
side of a flag: a button's press is a route already
([`../design/logins.md`](../design/logins.md), "Flag buttons").

## What a press does

The handheld has no modes to set. It says which button was pressed on which channel, and Lapstream knows what is
running, so it decides what that means.

| Button | Before a race | During a race | Open practice |
|---|---|---|---|
| **Main** | The pilot is ready. Pressed again, they aren't | Nothing | The next pilot takes over the channel |
| **Flag** | Nothing | Flags the pilot for the judge | Nothing, or perhaps takes back the last lap |

- **The flag button is only ever for flags in a race,** so nobody has to stop and think which one to press.
- **Ready informs the race director and never holds them up.** Each channel shows as ready or not, and the race can
  be started either way, or one flat battery would stop the event. It is cleared each time a race is
  staged.
- **Flags need a judged event,** as they do now.

## Changing pilots in practice

[Open practice](open-practice.md), where pilots fly when they like with no heats, isn't built, and this depends on it. Whoever
is on a channel has the laps flown on it, so a change of pilot has to be quick to make and easy to put right.

- **The screen shows who is flying and who is next.** The main button swaps them.
- **The order isn't strict.** Up and down buttons go through the names, so a pilot flying out of turn can find their own.
- **The change counts from when the button was pressed,** not when the message arrived. The new pilot's first pass
  starts their clock, so the time between two pilots is never a lap.
- **Somebody will forget to press it,** so laps can be moved to another pilot afterwards, on the race director's screen.

## Why LoRa

LoRa is a slow, long-range radio that works below 1 GHz.

- **2.4 GHz is full at a race.** Nearly every control link is there. With 60 pilots at an event, eight are racing and
  others have left a transmitter switched on in the pits, and Wi-Fi and any timers using it share the same band.
- **Slow doesn't matter.** A press is a few bytes.
- **No Wi-Fi at any point.** A base station plugs into the race director's computer by USB. It makes the
  calls to Lapstream, signing in once for each handheld it hears.

What it has to cope with:

- **Presses at the same moment.** Eight spotters may all press ready within a second or two, and messages sent
  together can be lost. The base station confirms each press, the handheld shows that it has, and one not
  confirmed is sent again after a short random wait. Each message says how long ago the button was
  pressed. The flag route takes resent and late presses already, and the others would work the same way.
- **Rules that differ by country:** which frequencies can be used (868 MHz in the UK and Europe, 915 MHz in the
  US), and in some places how much of the time a device can transmit.
- **The few control links below 1 GHz.** Few racing pilots use them now, but it should be checked beside one.

## The hardware

- **Ready-made boards may do.** There are ESP32 boards with LoRa and a small screen, some with a holder for an 18650
  battery. A second one can be the base station. That leaves the case, the buttons and the firmware.
- **Two buttons and an LED are enough for a race.** The screen, and the buttons for up and down, are for practice.
- **The race director needs to see** which handhelds are heard and how full their batteries are.

## A page first

A page on a tablet could do all of this, and would show whether the idea works before anything is made.
It is for trying it out, and perhaps for small events, as it needs Wi-Fi. Where 2.4 GHz is busy, 5 GHz
Wi-Fi on channels 36 to 48 is clear of the control links and of the video channels.

The order that suggests: open practice with a "next pilot" button on the race director's screen, then the page, then the
handheld.

## Open questions

- Does each channel have its own spotter, or does one person watch several?
- Is a handheld's channel fixed and labelled, or chosen on its screen? Fixed can't be set wrongly; chosen means any
  spare will do.
- In practice, should a handheld be able to take back a lap, or only the race director?
- How far does it reach indoors, with people and a building in the way?
- How long does a battery last with the screen on?
