"use strict";

// Race control's sounds as the race bar carries them for the tab with the sound on to play
// (docs/design/race-control.md, "The race bar"): the latest few, each with an id no other sound
// has, even after a restart, so a page plays only those it hasn't seen; a spoken one with its
// words. The page makes the tones itself.

// More than a race makes at once: "done" for each of eight pilots, then "all pilots finished".
const KEPT = 12;

// The words of each spoken sound, given the pilot's name as it should be said.
const WORDS = {
  "starting-on-the-tone": () => "Starting on the tone in less than five",
  done: (name) => `${name} done`,
  "all-finished": () => "All pilots finished",
};

// A pilot's name as it should be said: their say-it-as spelling, else their callsign, else their
// name.
const spokenNameOf = (pilot) => pilot?.spokenName || pilot?.nickname || pilot?.name || "A pilot";

// The sounds kept, from race control's sound messages: `heard(message, atMs)` adds one, and
// `list()` gives them oldest first. `pilotOf(id)` is a pilot's record; ids count on from
// `startMs`, the moment the source started.
function createRaceSounds({ pilotOf, startMs }) {
  let kept = [];
  let seq = 0;
  return {
    heard({ sound, pilotId = null }, atMs) {
      seq += 1;
      const words = WORDS[sound];
      const say = words ? words(spokenNameOf(pilotId === null ? null : pilotOf(pilotId))) : null;
      kept = [...kept, { id: `${startMs}-${seq}`, sound, pilotId, say, atMs }].slice(-KEPT);
    },
    list: () => kept,
  };
}

module.exports = { createRaceSounds };
