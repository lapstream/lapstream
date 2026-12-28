"use strict";

const { LEADER_LAP_MS } = require("../../shared/looks.mjs");
const { gateKey, gatesPassed } = require("../../shared/leaderTrail.mjs");
const { channelColorBand } = require("../channelColor");

// The pilot first on track and how far they have got, in laps, as the timers have seen and never an estimate:
// `{ pilotId, reached }`. Null before anyone has passed a timer, with two level, and in a time trial, where pilots
// start when they choose, so the first on track isn't winning.
function leaderOf({ session, derived, event }) {
  if (session?.startType !== "heads_up") return null;
  const first = Object.entries(derived?.positionByPilot ?? {}).filter(([, { trackPosition }]) => trackPosition === 1);
  if (first.length !== 1) return null;
  const [pilotId, { completedLaps, recentCrossings, timingPoints }] = first[0];
  const last = recentCrossings?.at(-1);
  const split = last?.point ? event?.track?.timingPoints.find(({ id }) => id === timingPoints[last.point - 1]) : null;
  return { pilotId, reached: split ? last.laps + split.along : completedLaps };
}

// The colours the leader leaves on the lights during a race (docs/design/track-page.md, 12), kept both ways a look
// can ask for: on each gate since they passed it, and for a moment on all of them at the end of each lap. Calls
// `onChange` when either has changed.
function createLeaderTrail({ raceStore, clock, onChange }) {
  let reached = 0;
  let held = new Map();
  let lap = null;
  let endLap = () => {};

  function clear() {
    endLap();
    reached = 0;
    held = new Map();
    lap = null;
  }

  function showLap(colour) {
    endLap();
    lap = colour;
    endLap = clock.schedule(() => {
      lap = null;
      onChange();
    }, LEADER_LAP_MS);
  }

  return {
    // The race as the feed now has it.
    note(state) {
      if (state?.raceFlags?.state !== "racing") return clear();
      const leader = leaderOf(state);
      if (!leader || leader.reached <= reached) return undefined;
      // A pilot with no channel has no colour, and the last leader's would be wrong.
      const colour = channelColorBand(state.pilots?.find(({ id }) => String(id) === leader.pilotId)?.videoFrequency)?.ledHex.toLowerCase() ?? null;
      gatesPassed(raceStore.eventPasses(state.event.id), reached, leader.reached).forEach((gate) => held.set(gate, colour));
      if (Math.floor(leader.reached) > Math.floor(reached)) showLap(colour);
      reached = leader.reached;
      return onChange();
    },
    // The colour for a light on the gate `at`, or on none, in a look that follows the leader `way` (LEADER_WAYS).
    colourFor(at, way) {
      if (way === "lap") return lap;
      return (way === "round" && at && held.get(gateKey(at))) || null;
    },
  };
}

module.exports = { createLeaderTrail };
