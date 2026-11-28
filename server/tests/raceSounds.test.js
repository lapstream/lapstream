const test = require("node:test");
const assert = require("node:assert");
const { createRaceSounds } = require("../services/timing/raceSounds");

// Race control's sounds as the race bar carries them: the spoken ones with their words, a pilot by
// their say-it-as spelling first, every sound with an id of its own, and only the latest kept.

const PILOTS = {
  7: { name: "Karl Payne", nickname: "KPV", spokenName: "K P V" },
  8: { name: "Ghost Rider", nickname: "Ghost", spokenName: null },
};

test("the spoken sounds carry their words, a pilot as their name should be said", () => {
  const sounds = createRaceSounds({ pilotOf: (id) => PILOTS[id], startMs: 1000 });
  sounds.heard({ sound: "starting-on-the-tone" }, 2000);
  sounds.heard({ sound: "tone" }, 4000);
  sounds.heard({ sound: "done", pilotId: 7 }, 9000);
  sounds.heard({ sound: "done", pilotId: 8 }, 9500);
  sounds.heard({ sound: "all-finished" }, 9500);
  assert.deepStrictEqual(
    sounds.list().map(({ id, sound, say, atMs }) => [id, sound, say, atMs]),
    [
      ["1000-1", "starting-on-the-tone", "Starting on the tone in less than five", 2000],
      ["1000-2", "tone", null, 4000],
      ["1000-3", "done", "K P V done", 9000],
      ["1000-4", "done", "Ghost done", 9500],
      ["1000-5", "all-finished", "All pilots finished", 9500],
    ]
  );
});

test("only the latest twelve are kept, and ids carry on counting", () => {
  const sounds = createRaceSounds({ pilotOf: () => null, startMs: 5 });
  for (let n = 0; n < 15; n += 1) sounds.heard({ sound: "beep" }, n);
  assert.deepStrictEqual(
    sounds.list().map((sound) => sound.id),
    Array.from({ length: 12 }, (_, idx) => `5-${idx + 4}`)
  );
});
