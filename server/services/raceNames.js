"use strict";

// What a race is called (docs/design/slot-races.md, "What a race is called"), in the three forms
// its readers want: `name` on its own, for pages ("R1 H3", "Heat 3/6"); `fullName`, for
// commentary ("Round 1, Heat 3 of 6", "Heat 3/6"); and `nameInRound`, beside the round a graphic
// shows ("Heat 3", "A Final"). Every race is named here, so no reader works a name out of
// `heats.label` itself.

const pad = (n) => String(n).padStart(2, "0");

// The race's names from the label its timing system sent: the label itself in every form, as it
// is what the pilots see on that system's screens and hear from its race director.
function namedByLabel(label) {
  return { name: label, fullName: label, nameInRound: label };
}

// A race named by its slot in the running order (formatEngine/schedule.js): a race control race, a
// typed-in race, a race to come, and a feed race whose label hasn't come.
function namedBySlot(slot) {
  return { name: slot.name, fullName: slot.fullName, nameInRound: slot.nameInRound };
}

// `race` ({ id, label, startedAt }) named by its label, else by `slot` (the running order's slot
// it is in), else by its start in the server's own time zone, the venue's ("the 15:42 race"). A
// race with none of them, a typed-in race taken out of its slot, is "Race" and its id, as nothing
// else tells it apart.
function raceNameOf(race, slot = null) {
  if (race.label) return namedByLabel(race.label);
  if (slot) return namedBySlot(slot);
  if (race.startedAt) {
    const at = new Date(race.startedAt);
    const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    return { name: `${clock} race`, fullName: `the ${clock} race`, nameInRound: `${clock} race` };
  }
  return { name: `Race ${race.id}`, fullName: `Race ${race.id}`, nameInRound: `Race ${race.id}` };
}

module.exports = { namedByLabel, namedBySlot, raceNameOf };
