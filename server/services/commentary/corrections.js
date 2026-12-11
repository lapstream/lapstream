"use strict";

const { raceName, raceValue } = require("./moments");

// Corrections to results the log has already stated (docs/design/race-commentary-log.md,
// "Corrections"). `derived.lastRace` is only the latest heat, and a penalty decided after the
// next race, or an official result imported hours later, changes one that is no longer there.
// So this compares what the log last said about each heat with the heat's result in the database
// now. Pure: the service reads both.

// The kinds of line that state a heat's result, and so what the log last said about it.
const RESULT_KINDS = ["result", "result-provisional", "result-under-review", "result-changed", "result-stands"];

// For each heat's latest result line (`said`, from the log) and its result now (`now`: by heat
// id, `{ fullName, rankingMode, pilots: [{ pilotId, name }], waiting, upheld }`), the correction to
// say, if any: `result-changed` when its order differs from the order stated; `result-stands`
// when it was stated as under review and no flag is waiting any more, none was upheld and the
// order holds. A winner is named only in a race scored on its finishing order (a qualifying heat
// has none), and in a changed result only when the change is to first place.
function correctionsFor(said, now) {
  const out = [];
  said.forEach((line) => {
    const heat = now.get(line.heatId);
    if (!heat || !heat.pilots.length) return;
    const orderIds = heat.pilots.map((p) => p.pilotId);
    const order = heat.pilots.map(raceName);
    const stated = line.values.orderIds || [];
    const winner = heat.rankingMode === "race_result" ? order[0] : null;
    if (orderIds.join() !== stated.join()) {
      const newWinner = orderIds[0] !== stated[0] ? winner : null;
      out.push({ kind: "result-changed", heatId: line.heatId, values: { race: raceValue(heat), winner: newWinner, order, orderIds } });
    } else if (line.kind === "result-under-review" && !heat.waiting && !heat.upheld) {
      out.push({ kind: "result-stands", heatId: line.heatId, values: { race: raceValue(heat), winner, orderIds } });
    }
  });
  return out;
}

module.exports = { RESULT_KINDS, correctionsFor };
