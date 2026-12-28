"use strict";

const { FINISH_MS, START_MS } = require("../../shared/looks.mjs");

// Which moment of a race it is for the lights (server/shared/looks.mjs), from the feed's race state, so it works
// with any source of timing. The start comes with the race itself, never before it: a light that gave away the tone
// would be a false start for whoever saw it. Calls `onChange` with each new moment.
function createRaceMoments({ clock, onChange }) {
  let state = "idle";
  let moment = "idle";
  let cancel = () => {};

  function become(next, forMs, then) {
    cancel();
    cancel = forMs ? clock.schedule(() => become(then), forMs) : () => {};
    moment = next;
    onChange(moment);
  }

  const changes = {
    staging: () => become("ready"),
    arming: () => become("countdown"),
    racing: () => become("start", START_MS, "racing"),
    finished: () => become("finish", FINISH_MS, "idle"),
  };

  return {
    current: () => moment,
    note(next = "idle") {
      if (next === state) return;
      state = next;
      (changes[state] ?? (() => become("idle")))();
    },
  };
}

module.exports = { createRaceMoments };
