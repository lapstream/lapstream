const test = require("node:test");
const assert = require("node:assert");
const { createGuide } = require("../services/captureGuide");
const { ALONE_STEPS, createFpvgateContext, swapVerdict, driftOf } = require("../services/fpvgate/guide");
const { DRONE_STEPS, walkedPast, replayVerdict, minimumLapVerdict, stillInside, standing, flightOf } = require("../services/fpvgate/droneSteps");
const { standInTimer, capturing, until } = require("./fpvgateStandIn");

// The capture tool's guided run: the runner on made-up steps, FPVGate's steps against a stand-in
// timer that keeps a setup, and the verdicts its steps reach from what they measure.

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

test("Enter while a step waits on you carries the step on, and is recorded", async () => {
  const { guide, seen } = madeUpGuide([
    {
      stage: 3,
      step: 3,
      title: "Waits",
      before: [],
      async run({ ready, found }) {
        await ready("Plug it in.");
        found("went on");
      },
    },
  ]);
  guide.begin();
  guide.answer("");
  await until(() => seen.printed.some((text) => text.includes("Plug it in. Then press Enter.")));
  guide.answer("");
  await until(() => seen.ended);

  assert.ok(seen.lines.some((line) => line.kind === "step" && line.event === "ready" && line.text === "Plug it in."));
  assert.ok(seen.lines.some((line) => line.kind === "finding" && line.text === "went on"));
  assert.ok(!seen.printed.some((text) => text.includes("Still running")));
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
// shortened by `scale`; `onReady(press)` is called each time the step waits on you, `press` being
// Enter. Resolves, once the run is over, with what the step found.
async function ranOn(t, timer, title, { onReady = (press) => press(), scale = 0.01 } = {}) {
  let context = null;
  const capture = capturing(t, timer, { onLine: (line) => context?.feed(line) });
  context = createFpvgateContext({ capture, rssiHz: 20, scale });
  await context.begin();
  const findings = [];
  let ended = false;
  const guide = createGuide({
    steps: [...ALONE_STEPS, ...DRONE_STEPS].filter((step) => step.title === title),
    contextFor: context.contextFor,
    putBack: context.putBack,
    write: (line) => line.kind === "finding" && findings.push(line.text),
    // Once the step is waiting, which it is only after this returns.
    print: (text) => text.endsWith("Then press Enter.") && setImmediate(onReady, () => guide.answer("")),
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

test("a walk ends only at Enter, however many passes come first, and every pass is read and asked for again by number", async (t) => {
  const timer = await standInTimer();
  const pass = (seq, slot, peak) => ({ type: "pass", bootId: 1, seq, slot, frequencyMhz: timer.setup.slots[slot].frequencyMhz, us: seq * 1e7, peakUs: seq * 1e7, peak });
  // Three weak passes from lifting the drone, then, well after them, the walks.
  const onReady = async (press) => {
    [pass(8, 0, 75), pass(9, 0, 90), pass(10, 0, 72)].forEach(timer.pass);
    await new Promise((resolve) => setTimeout(resolve, 200));
    [pass(11, 0, 186), pass(12, 3, 90), pass(13, 0, 176), pass(14, 0, 179)].forEach(timer.pass);
    await new Promise((resolve) => setTimeout(resolve, 200));
    press();
  };
  // A tenth of the real waits, not a hundredth: the step waits on the replay's answer, which a
  // loaded test run can hold up past a tenth of a second.
  const findings = await ranOn(t, timer, "Passings", { onReady, scale: 0.1 });

  assert.deepStrictEqual(
    findings.filter((text) => text.startsWith("Pass ")).map((text) => Number(text.split(" ")[1])),
    [8, 9, 10, 11, 12, 13, 14],
  );
  assert.ok(findings.some((text) => text.startsWith("3 strong passes on timer slot 1 for 3 walks, and 4 others")), findings.join("\n"));
  assert.match(findings.at(-1), /after number 7 again: 7 passes came back, each as it came the first time\. Then it said the replay had ended/);
});

test("a walk's passes are told from the weak ones that come of handling the drone", () => {
  // The peaks on the test timer, over a background of 31, as the drone was lifted and then walked past three times.
  const passes = [75, 90, 72, 74, 186, 176, 90, 80, 179].map((peak) => ({ slot: 0, peak }));

  assert.deepStrictEqual(walkedPast([...passes, { slot: 3, peak: 200 }], 0, 31).map((pass) => pass.peak), [186, 176, 179]);
  assert.deepStrictEqual(walkedPast([], 0, 31), []);
});

test("a replay is reported with the passes missing from it and the fields that differ", () => {
  const first = [1, 2, 3].map((seq) => ({ type: "pass", seq, slot: 0, peak: 100, arrivedMs: seq * 1000 }));
  const asSent = first.map(({ arrivedMs, ...pass }) => pass);

  assert.match(replayVerdict(first, asSent), /3 passes came back, each as it came/);
  assert.match(replayVerdict(first, asSent.slice(1)), /2 passes came back, and 1 of the 3 wasn't among them/);
  assert.match(replayVerdict(first, asSent.map((pass) => ({ ...pass, resent: true }))), /differing from the first time in resent/);
});

test("drones on the pads rise on their own timer slots, and the bleed is the rise on another", () => {
  // Three seconds at 20 a second: timer slot 1 reads 80, then 90 for a second; 2 reads 36; 4 reads 40.
  const frames = Array.from({ length: 60 }, (_, idx) => ({ ms: idx * 50, rssi: [idx >= 20 && idx < 40 ? 90 : 80, 36, 33, 40, 33, 33, 33, 33] }));
  const background = Array(8).fill(33);

  assert.deepStrictEqual(standing(frames, background, [0]), { rises: [{ slot: 0, lowest: 47, highest: 57 }], bleed: { slot: 3, rise: 7 } });
  assert.deepStrictEqual(standing(frames, background, [0, 3]).bleed, { slot: 1, rise: 3 });
});

test("a flight's laps show a pass seen twice and one missed, and the enter level sits between the weakest pass and the strongest bleed", () => {
  // Laps of about 12 s on timer slot 1 (0-based 0), with one pass seen twice and one missed.
  const own = [0, 12, 12.5, 24, 48, 60].map((seconds, idx) => ({ slot: 0, us: seconds * 1e6, peak: [120, 95, 130, 110, 100, 125][idx] }));
  const passes = [...own, { slot: 2, us: 30e6, peak: 80 }];
  const reading = (seconds, levels) => ({ us: seconds * 1e6, rssi: [150, 33, ...levels, 33, 33, 33, 33, 33] });
  // Before the holeshot, timer slot 3 read 200, which doesn't count; while flying, 60 at most.
  const frames = [reading(-1, [200]), reading(6, [60]), reading(30, [45])];

  const flight = flightOf({ passes, frames, slot: 0, background: 33 });
  assert.deepStrictEqual({ doubles: flight.doubles, missed: flight.missed, bleed: flight.bleed, enter: flight.enter }, { doubles: 1, missed: 1, bleed: { slot: 2, level: 60 }, enter: 78 });
  assert.strictEqual(flight.elsewhere.length, 1);
  assert.strictEqual(flightOf({ passes, frames: [reading(6, [100])], slot: 0, background: 33 }).enter, null, "a bleed above the weakest pass leaves no enter level between");
});

test("weak passes as a drone comes and goes aren't laps, and the enter level is set above them", () => {
  // Laps of 10 s, a weak pass 2 s before each strong one, and a signal that falls to 40 in between.
  const strong = [10, 20, 30, 40].map((seconds) => ({ slot: 0, us: seconds * 1e6, enterUs: (seconds - 0.5) * 1e6, exitUs: (seconds + 0.5) * 1e6, peak: 170 }));
  const passes = strong.flatMap((pass) => [{ ...pass, us: pass.us - 2e6, peak: 80 }, pass]);
  const frames = [15, 25, 35].map((seconds) => ({ us: seconds * 1e6, rssi: [40, 36, 33] }));

  const flight = flightOf({ passes, frames, slot: 0, background: 33 });
  assert.deepStrictEqual({ laps: flight.laps, doubles: flight.doubles, settles: flight.settles }, { laps: [10, 10, 10], doubles: 0, settles: 40 });
  assert.strictEqual(flight.weaker.length, 4);
  assert.ok(flight.enter > 80 && flight.enter < 170, flight.enter);
});

test("the minimum lap is only suspected when the signal fell between the passes", () => {
  const pass = (seconds, inside) => ({ us: seconds * 1e6, enterUs: (seconds - inside / 2) * 1e6, exitUs: (seconds + inside / 2) * 1e6 });

  assert.match(minimumLapVerdict([pass(0, 0.5), pass(2, 0.5), pass(12, 0.5)], 6), /doesn't drop a pass/);
  assert.match(minimumLapVerdict([pass(0, 8), pass(14, 9), pass(34, 9)], 6), /doesn't show a minimum lap/);
  assert.match(minimumLapVerdict([pass(0, 0.5), pass(14, 0.5), pass(34, 0.5)], 6), /may be dropping a pass/);
});

test("a timer slot still inside a crossing is named, as its pass is yet to come", () => {
  const frame = (inMask) => ({ rssi: Array(8).fill(33), inMask });

  assert.match(stillInside([frame(0), frame(0b1001)]), /Timer slots 1, 4 were still inside a crossing/);
  assert.strictEqual(stillInside([frame(0b1001), frame(0)]), "", "a crossing that has ended has sent its pass");
});
