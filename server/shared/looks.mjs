// What the lights do at each moment of a race (docs/design/track-page.md, 11), shared by the server, which tells
// the lights, and the Track page, which draws them doing it.
//
// A look is `{ name, moments, leader }`: `moments` has a rule for each of MOMENTS, `{ effect, colour, to, speed }`,
// where `effect` is one of EFFECTS, `colour` and `to` its two colours as "#rrggbb", and `speed` 0 to 100; and
// `leader` is one of LEADER_WAYS.

export const MOMENTS = ["idle", "ready", "countdown", "start", "racing", "finish"];

// How long the start and the finish are played before what follows them.
export const START_MS = 2000;
export const FINISH_MS = 15000;

// What the lights on the course do once a pilot leads: each gate turns their colour as they go round, or all of
// them at once for a moment at the end of each lap, or nothing.
export const LEADER_WAYS = ["round", "lap", "off"];
export const LEADER_LAP_MS = 3000;

// What a light shows in the leader's `colour`.
export const leaderRule = (colour) => ({ effect: "steady", colour, to: "#000000", speed: 50 });

// Each effect as WLED plays it: `fx` is its number there, `speeds` WLED's speed at 0 and at 100, and `colours` how
// many of the rule's two it uses. The numbers and the timings below are from WLED's source, FX.cpp, the same in every
// version from 0.14 to 16. Blink stops at about two flashes a second: three or more can set off a seizure in
// someone with photosensitive epilepsy, and WLED itself goes on to twelve.
export const EFFECTS = {
  steady: { fx: 0, colours: 1, speeds: [128, 128] },
  fade: { fx: 2, colours: 2, speeds: [0, 255] },
  blink: { fx: 1, colours: 2, speeds: [105, 235] },
  chase: { fx: 37, colours: 2, speeds: [0, 255] },
  sweep: { fx: 47, colours: 2, speeds: [12, 200] },
  rainbow: { fx: 9, colours: 0, speeds: [8, 200] },
};

export const wledSpeed = ({ effect, speed }) => {
  const [slow, fast] = EFFECTS[effect].speeds;
  return Math.round(slow + ((fast - slow) * speed) / 100);
};

// How many LEDs a chase's blocks are, and how much of the strip a sweep's tail is.
export const CHASE_BLOCK = 5;
export const SWEEP_TAIL = 1 / 3;

// How long an effect takes to come round, in ms, at WLED's speed `sx`.
const CYCLE_MS = {
  steady: () => 1000,
  fade: (sx) => 65536 / ((sx >> 3) + 10),
  blink: (sx) => (255 - sx) * 20 + 48,
  chase: (sx) => (50 + 255 - sx) * 2 * CHASE_BLOCK,
  sweep: (sx) => 65536 / ((sx >> 2) + 1),
  rainbow: (sx) => 65536 / ((sx >> 2) + 2),
};

export const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

// The LEDs on a usual gate, for a strip drawn with fewer.
const USUAL_LEDS = 74;
const wrapped = (value) => value - Math.floor(value);
const hue = (turn) => [5, 3, 1].map((n) => {
  const k = (n + turn * 6) % 6;
  return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)));
});

// How much of the rule's first colour shows `along` (0..1) a strip, `way` (0..1) through a cycle.
const SHARES = {
  steady: () => 1,
  // WLED never fades all the way to the second colour, and rests there for a fifth of the time.
  fade: (along, way) => (30 + 225 * Math.sin((Math.PI / 4) * Math.max(0, 1 - Math.abs(2.5 * way - 1))) * Math.SQRT2) / 255,
  blink: (along, way) => (way < 0.5 ? 1 : 0),
  chase: (along, way) => (wrapped((along * USUAL_LEDS) / (2 * CHASE_BLOCK) - way) < 0.5 ? 1 : 0),
  sweep: (along, way) => Math.max(0, 1 - wrapped(way - along) / SWEEP_TAIL),
};

// The colour `along` (0..1) a strip playing `rule`, `ms` after it began, as [r, g, b] of 255.
export function colourAt(rule, along, ms) {
  const way = wrapped(ms / CYCLE_MS[rule.effect](wledSpeed(rule)));
  if (rule.effect === "rainbow") return hue(wrapped(along + way));
  const share = SHARES[rule.effect](along, way);
  const to = rgbOf(rule.to);
  return rgbOf(rule.colour).map((v, idx) => to[idx] + (v - to[idx]) * share);
}

const rule = (effect, colour, speed, to = "#000000") => ({ effect, colour, to, speed });

// The look of an event nobody has chosen one for.
export const STARTER_LOOK = {
  name: "Club night",
  moments: {
    idle: rule("rainbow", "#35d0e5", 20),
    ready: rule("fade", "#ff8c00", 45, "#1f3dff"),
    countdown: rule("chase", "#ff8c00", 75),
    start: rule("steady", "#00ff55", 50),
    racing: rule("sweep", "#35d0e5", 50, "#001a33"),
    finish: rule("blink", "#ffffff", 50),
  },
  leader: "round",
};
