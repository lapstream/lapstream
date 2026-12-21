const test = require("node:test");
const assert = require("node:assert");
const { createGuide } = require("../services/captureGuide");
const { STEPS, createFpvgateContext, swapVerdict, driftOf } = require("../services/fpvgate/guide");
const { standInTimer, capturing, until } = require("./fpvgateStandIn");

// The capture tool's guided run: the runner on made-up steps, one of FPVGate's steps against a
// stand-in timer that keeps a setup, and the verdicts its steps reach from what they measure.

// A guide of `steps` on made-up contexts, whose `hold()` waits until the step is aborted. `lines`
// is what it recorded, `printed` what it showed, `putBacks` how often it put the setup back (each
// taking a moment, as a request to a timer does), and `ended` what `onEnd` was given.
function madeUpGuide(steps) {
  const seen = { lines: [], printed: [], putBacks: 0, ended: null };
  const hold = (signal) => () => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("skipped"))));
  const guide = createGuide({
    steps,
    contextFor: (signal) => ({ hold: hold(signal) }),
    putBack: async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      seen.putBacks += 1;
    },
    write: (line) => seen.lines.push(line),
    print: (text) => seen.printed.push(text),
    onEnd: (how) => {
      seen.ended = how;
    },
  });
  return { guide, seen };
}

test("a step skipped while it runs is recorded as skipped, its setup is still put back, and the run goes on", async () => {
  const { guide, seen } = madeUpGuide([
    {
      stage: 1,
      step: 5,
      title: "Changes",
      before: [],
      changes: true,
      async run({ hold, found }) {
        found("half-way");
        await hold();
      },
    },
    { stage: 1, step: 6, title: "After", before: [], run: async ({ found }) => found("ran") },
  ]);
  guide.begin();
  guide.answer("");
  await until(() => seen.lines.some((line) => line.kind === "finding"));
  assert.strictEqual(guide.answer("s"), true, "s is the run's while a step runs");
  await until(() => seen.printed.some((text) => text.startsWith("2 of 2")));
  guide.answer("");
  await until(() => seen.ended);

  const events = seen.lines.filter((line) => line.kind === "step" && line.step === 5).map((line) => line.event);
  assert.deepStrictEqual(events, ["started", "skipped"]);
  assert.strictEqual(seen.putBacks, 1);
  assert.deepStrictEqual(seen.ended, { stopped: false });
  assert.ok(seen.printed.some((text) => text.includes("half-way")) && seen.lines.some((line) => line.kind === "finding" && line.text === "ran"));
});

test("a step that needs nothing from you runs as soon as it is shown", async () => {
  const { guide, seen } = madeUpGuide([
    { stage: 1, step: 2, title: "First", before: [], run: async ({ found }) => found("first") },
    { stage: 1, step: 3, title: "At once", before: [], startsItself: true, run: async ({ found }) => found("at once") },
  ]);
  guide.begin();
  guide.answer("");
  await until(() => seen.ended);

  assert.ok(seen.lines.some((line) => line.kind === "finding" && line.text === "at once"), "ran with no Enter of its own");
});

test("stopping during a step ends the run only once its setup is put back", async () => {
  const { guide, seen } = madeUpGuide([{ stage: 1, step: 5, title: "Changes", before: [], changes: true, run: ({ hold }) => hold() }]);
  guide.begin();
  guide.answer("");
  await guide.stop();

  assert.strictEqual(seen.putBacks, 1);
  assert.deepStrictEqual(seen.ended, { stopped: true });
});

// One of FPVGate's steps, the one titled `title`, run by a guide on a capture of `timer`, waits
// shortened. Resolves, once the run is over, with what the step found.
async function ranOn(t, timer, title) {
  let context = null;
  const capture = capturing(t, timer, { onLine: (line) => context?.feed(line) });
  context = createFpvgateContext({ capture, rssiHz: 20, scale: 0.01 });
  await context.begin();
  const findings = [];
  let ended = false;
  const guide = createGuide({
    steps: STEPS.filter((step) => step.title === title),
    contextFor: context.contextFor,
    putBack: context.putBack,
    write: (line) => line.kind === "finding" && findings.push(line.text),
    print: () => {},
    onEnd: () => {
      ended = true;
    },
  });
  guide.begin();
  guide.answer("");
  await until(() => ended);
  return findings;
}

test("a step that changes the timer's setup leaves it as it began, and says what the timer confirmed and refused", async (t) => {
  const timer = await standInTimer();
  const before = structuredClone(timer.setup);
  const findings = await ranOn(t, timer, "A timer slot's setup");

  assert.deepStrictEqual(timer.setup, before);
  assert.ok(findings.find((text) => text.startsWith("Enter 77")).includes("confirmed by a slot message"), findings.join("\n"));
  assert.ok(findings.find((text) => text.includes("at its exit")).includes("answered 400"), findings.join("\n"));
});

test("a gain that holds every timer slot inside a crossing is reported, with the passes that come as it ends", async (t) => {
  const findings = await ranOn(t, await standInTimer(), "Gain, without a drone");

  assert.match(findings.find((text) => text.startsWith("Gain 89")), /inside a crossing by timer slot 1: 100%/, findings.join("\n"));
  assert.match(findings.find((text) => text.startsWith("Back at gain 30")), /8 passes/, findings.join("\n"));
});

test("a swap tells a background that goes with its frequency from one that stays, and not one too close to call", () => {
  assert.match(swapVerdict({ before: [30, 40], after: [40, 30], wander: 1 }), /with the frequency/);
  assert.match(swapVerdict({ before: [30, 40], after: [30.5, 39.5], wander: 1 }), /with the timer slot/);
  assert.match(swapVerdict({ before: [33, 34], after: [34, 33], wander: 1 }), /too close/);
});

test("a timer clock that runs fast is reported fast, and one that runs slow slow, by how much", () => {
  // A pong every 5 s for 10 minutes, round trips between 2 and 12 ms, from a timer whose clock
  // runs `ppm` parts per million fast of ours.
  const pongs = (ppm) =>
    Array.from({ length: 121 }, (_, idx) => {
      const roundTripMs = 2 + (idx % 6) * 2;
      const midMs = idx * 5000;
      return { ms: midMs + roundTripMs / 2, roundTripMs, data: { bootId: "b", us: midMs * 1000 * (1 + ppm / 1e6) } };
    });

  const fast = driftOf(pongs(100));
  assert.ok(fast.ppm > 99 && fast.ppm < 101, fast.ppm);
  assert.ok(driftOf(pongs(-50)).ppm < 0);
});
