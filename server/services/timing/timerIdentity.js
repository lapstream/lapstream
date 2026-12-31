"use strict";

// Which timer one on the course is: `name()` what it is called now, as it can be renamed while it runs,
// `line(driverLine)` takes each line it sends, true when one says something new of which it is, and `other()` is the timer
// that answered in its place, `{ name, reportedId }`, its name null for one not in the list, or null.

// The virtual LapRF, which has only a name.
const calledAlways = (name) => ({ name: () => name, line: () => false, other: () => null });

// The timer `id` of your list. `idIn(driverLine)` is the ID the timer gives itself in a line, for a type that has
// one (timers.js). A different one from the ID kept only warns, as every FPVGate on a USB cable answers at the same address
// and the timer chosen is the user's to change.
function identityOf({ raceStore, id, idIn = () => null }) {
  let reportedId = null;
  return {
    name: () => raceStore.getTimer(id).name,
    line(driverLine) {
      const said = idIn(driverLine) ?? reportedId;
      if (said === reportedId) return false;
      reportedId = said;
      raceStore.timerReported(id, reportedId);
      return true;
    },
    other() {
      const { type, reportedId: own } = raceStore.getTimer(id);
      if (reportedId === null || reportedId === own) return null;
      return { reportedId, name: raceStore.timerReporting(type, reportedId)?.name ?? null };
    },
  };
}

module.exports = { calledAlways, identityOf };
