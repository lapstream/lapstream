// Race control's sounds as the tab with the sound on plays them (docs/design/race-control.md, "The
// race bar"). The server says what sounded and, for a spoken one, its words; the tones are made
// here. A tone is notes played one after another: `hz` its pitch, `ms` how long it lasts and
// `gapMs` the silence after it. The countdown's beeps and the tone are one pitch, as "beep, beep,
// beeeeep".
export const TONES = {
  beep: [{ hz: 880, ms: 250 }],
  tone: [{ hz: 880, ms: 1200 }],
  time: [
    { hz: 660, ms: 300, gapMs: 80 },
    { hz: 990, ms: 600 },
  ],
  warning: [
    { hz: 990, ms: 150, gapMs: 100 },
    { hz: 990, ms: 150, gapMs: 100 },
    { hz: 990, ms: 150 },
  ],
  end: [
    { hz: 880, ms: 350, gapMs: 50 },
    { hz: 660, ms: 350, gapMs: 50 },
    { hz: 440, ms: 900 },
  ],
};

// What "Test" plays, to check the speaker and the voice before racing: a beep, then words.
export const TEST_SOUNDS = [
  { sound: "beep", say: null },
  { sound: "test", say: "Sound check" },
];
// The words wait this long after the beep, so the two don't overlap.
export const TEST_GAP_MS = 500;

// The race bar's sounds (oldest first) whose ids aren't in `heard`, a Set.
export const unheard = (sounds, heard) => (sounds || []).filter((sound) => !heard.has(sound.id));

// A sound reaching the tab later than this is not played: after a lost connection, a start tone
// would start the pilots late.
const TOO_LATE_MS = 2000;
export const inTime = (sound, nowMs) => nowMs - sound.atMs < TOO_LATE_MS;

// How to play `sound`: its words, spoken ({ say }), or its tone ({ notes }); null for neither.
export function howToPlay(sound) {
  if (sound.say) return { say: sound.say };
  return TONES[sound.sound] ? { notes: TONES[sound.sound] } : null;
}

// Whether the bar warns that no tab plays race control's sounds: a race staged or counting down,
// with the sound on in no tab.
export const soundMissing = (state, anywhere) => !anywhere && (state === "staged" || state === "armed");
