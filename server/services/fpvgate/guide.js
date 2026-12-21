"use strict";

// The FPVGate capture tool's guided run (services/captureGuide.js): what its steps run with, and
// the steps of docs/timing-hardware-testing.md that need no transmitter, as they work out on this
// timer's API (the steps with drones are in droneSteps.js). Each measures what the doc's step
// asks and says what it found.
//
// FPVGate differences that shape the steps: switching a timer slot off is parking it, at frequency
// 0, so stage 2's steps 2 and 3 are one step here; its one receiver has one gain, which the timer
// takes only with a timer slot beside it; and every change it takes is confirmed by a `slot`
// message (services/fpvgate/driver.js).

// Long enough for a change to show in the signal before it is measured.
const SETTLE_S = 2;
// After an HTTP answer, for a `slot` message that comes just after it.
const CONFIRM_GRACE_S = 0.3;
// The guided run's steps park and swap across all of these.
const TIMER_SLOTS = 8;

const round = (value) => Math.round(value * 10) / 10;
const perSecond = (count, seconds) => round(count / seconds);
const named = (indexes) => `timer slot${indexes.length > 1 ? "s" : ""} ${indexes.map((idx) => idx + 1).join(", ")}`;
const byTimerSlot = (values) => values.map((value, idx) => `${idx + 1}: ${value}`).join(", ");
const shifted = (mhz, radio) => (mhz + 5 <= radio.maxMhz ? mhz + 5 : mhz - 5);
// A timer slot's setup as `POST /api/v1/slots` takes it, leaving its pilot's name alone.
const setupOf = ({ slot, frequencyMhz, enabled, enter, exit }) => ({ slot, frequencyMhz, enabled, enter, exit });
const isMessage = (line, type, connection) => line.kind === "message" && line.connection === connection && line.data?.type === type;
// The first connection closing or going quiet; a request that failed is a `failed` line too.
const isLost = (line) => !line.connection && (line.kind === "closed" || (line.kind === "failed" && line.to === "timer"));

// Each timer slot's mean level over `frames` (each `{ ms, rssi }`), to one decimal place.
function meansOf(frames) {
  const width = frames[0]?.rssi.length ?? 0;
  return Array.from({ length: width }, (_, idx) => round(frames.reduce((sum, frame) => sum + frame.rssi[idx], 0) / frames.length));
}

// `frames` cut into windows of `seconds` each, by our clock.
function windowsOf(frames, seconds) {
  const windows = new Map();
  for (const frame of frames) {
    const key = Math.floor((frame.ms - frames[0].ms) / (seconds * 1000));
    windows.set(key, [...(windows.get(key) ?? []), frame]);
  }
  return [...windows.values()];
}

// The furthest any timer slot's average over a `seconds` window of `frames` strays from its
// average over all of them: how long an average must be to be steady.
function strayOf(frames, seconds) {
  if (!frames.length) return 0;
  const overall = meansOf(frames);
  let worst = 0;
  for (const window of windowsOf(frames, seconds)) {
    meansOf(window).forEach((mean, idx) => {
      worst = Math.max(worst, Math.abs(mean - overall[idx]));
    });
  }
  return round(worst);
}

// Whether a background belongs to the timer slot or to the frequency, from the means of the
// timer slots with the lowest and highest backgrounds before their frequencies were swapped and
// after; `wander` is how far such a mean strays on its own.
function swapVerdict({ before: [low, high], after: [lowAfter, highAfter], wander }) {
  if (high - low <= 2 * wander) return "the two were too close together to tell";
  const withFrequency = Math.abs(lowAfter - high) + Math.abs(highAfter - low);
  const withTimerSlot = Math.abs(lowAfter - low) + Math.abs(highAfter - high);
  return withFrequency < withTimerSlot ? "a background goes with the frequency" : "a background stays with the timer slot";
}

// The timer's clock against ours, from `pongs` (recorded pong lines) of the latest boot: the
// slope of a straight line through the timer's time against ours at each round trip's midpoint,
// using the quicker half of the round trips, whose midpoints are surest. Null with under a minute
// of them.
function driftOf(pongs) {
  const boot = pongs.at(-1)?.data.bootId;
  const usable = pongs.filter((pong) => pong.data.bootId === boot && typeof pong.roundTripMs === "number" && typeof pong.data.us === "number");
  if (usable.length < 3) return null;
  const median = usable.map((pong) => pong.roundTripMs).sort((a, b) => a - b)[Math.floor(usable.length / 2)];
  const points = usable.filter((pong) => pong.roundTripMs <= median).map((pong) => ({ ours: pong.ms - pong.roundTripMs / 2, timers: pong.data.us / 1000 }));
  const spanMs = points.at(-1).ours - points[0].ours;
  if (spanMs < 60000) return null;
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [oursMean, timersMean] = [mean(points.map((point) => point.ours)), mean(points.map((point) => point.timers))];
  const slope = points.reduce((sum, point) => sum + (point.ours - oursMean) * (point.timers - timersMean), 0) / points.reduce((sum, point) => sum + (point.ours - oursMean) ** 2, 0);
  return { spanMs, aheadMs: (slope - 1) * spanMs, ppm: (slope - 1) * 1e6 };
}

// What a step on `capture` runs with while `signal` holds, given the lines the capture records
// through `listen`: waits shortened by `scale`, the timer's requests, and the signal it sends.
function stepContext({ capture, listen, scale, signal }) {
  const aborted = () => new Error("skipped");
  // The first line `match` takes within `seconds`, or null; with no `match`, null after
  // `seconds`. Rejects once the step is aborted.
  const waitFor = (seconds, match = () => false) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) return reject(aborted());
      let timer = null;
      let stop = null;
      const finish = (settle, value) => {
        clearTimeout(timer);
        stop();
        signal.removeEventListener("abort", onAbort);
        settle(value);
      };
      const onAbort = () => finish(reject, aborted());
      timer = setTimeout(() => finish(resolve, null), seconds * 1000 * scale);
      stop = listen((line) => match(line) && finish(resolve, line));
      return signal.addEventListener("abort", onAbort, { once: true });
    });
  const wait = (seconds) => waitFor(seconds);
  // Every line `keep` takes over `seconds`.
  async function gather(seconds, keep) {
    const got = [];
    const stop = listen((line) => keep(line) && got.push(line));
    try {
      await wait(seconds);
    } finally {
      stop();
    }
    return got;
  }
  // The timer's answer to a GET of `/api/v1/<what>`, an error when there is none.
  async function get(what) {
    const line = await capture.request(what, "GET", `/api/v1/${what}`);
    if (line.kind === "failed" || line.status !== 200) throw new Error(`no answer to ${what}: ${line.message ?? line.status}`);
    return line;
  }
  // A `POST /api/v1/slots` of `body`, as the request named `name`: its status, the timer's
  // refusal if it gave one, and the `slot` messages that confirmed it for the timer slots in it.
  async function write(name, body) {
    const slots = new Set((body.slots ?? []).map((entry) => entry.slot));
    const confirmed = [];
    const stop = listen((line) => isMessage(line, "slot") && slots.has(line.data.slot) && confirmed.push(line));
    try {
      const line = await capture.request(name, "POST", "/api/v1/slots", body);
      await wait(CONFIRM_GRACE_S);
      return { status: line.status ?? "none", refusal: line.data?.error ?? line.message, confirmed };
    } finally {
      stop();
    }
  }
  // The passes from now until `count` have come on timer slot `slot` (0-based), or until
  // `quietS` seconds go by with none there: every timer slot's, each with `arrivedMs`, when it
  // came by our clock.
  async function passesUntil({ slot, count, quietS }) {
    const got = [];
    const stop = listen((line) => isMessage(line, "pass") && got.push({ ...line.data, arrivedMs: line.ms }));
    const onSlot = () => got.filter((pass) => pass.slot === slot).length;
    try {
      let heard = true;
      while (heard && onSlot() < count) heard = Boolean(await waitFor(quietS, (line) => isMessage(line, "pass") && line.data.slot === slot));
    } finally {
      stop();
    }
    return got;
  }
  // Every `type` message from now until the returned function is called, which gives them.
  function collect(type) {
    const got = [];
    const stop = listen((line) => isMessage(line, type) && got.push(line.data));
    signal.addEventListener("abort", stop, { once: true });
    return () => {
      stop();
      return got;
    };
  }
  return {
    wait,
    waitFor,
    get,
    write,
    collect,
    passesUntil,
    send: (name, message) => capture.send(name, message),
    frames: async (seconds, connection) => (await gather(seconds, (line) => isMessage(line, "rssi", connection))).map((line) => ({ ms: line.ms, rssi: line.data.rssi, inMask: line.data.inMask })),
    count: async (seconds, type, connection) => (await gather(seconds, (line) => isMessage(line, type, connection))).length,
    subscribe: (hz) => capture.resubscribe(hz),
    another: (options) => capture.connectAnother(options),
  };
}

// The guided run's side of `capture`: `feed(line)` takes every line the capture records, `begin()`
// reads the setup each step that changes it is put back to (`putBack()`) and resolves with the
// timer's info, and `contextFor(signal)` is what a step runs with. `rssiHz` is the tool's own
// rate, also put back; `scale` shortens every wait, for tests; `expectQuiet(on)` tells the
// console a silence is meant.
function createFpvgateContext({ capture, rssiHz, scale = 1, expectQuiet = () => {} }) {
  const listeners = new Set();
  const pongs = [];
  let start = null;
  let heardSignal;
  const signalHeard = new Promise((resolve) => {
    heardSignal = resolve;
  });
  const listen = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    feed(line) {
      if (isMessage(line, "pong")) pongs.push(line);
      if (isMessage(line, "rssi")) heardSignal();
      for (const listener of [...listeners]) listener(line);
    },
    async begin() {
      const line = await capture.request("info", "GET", "/api/v1/info");
      const info = line.data;
      if (!info?.radio?.gain || !Array.isArray(info.slots)) throw new Error(`the timer's info has no radio or timer slots: ${line.status ?? line.message}`);
      if (info.slots.length !== TIMER_SLOTS) throw new Error(`the guided steps are for ${TIMER_SLOTS} timer slots, and this timer has ${info.slots.length}`);
      const timeout = new Promise((resolve) => {
        setTimeout(resolve, 10000 * scale, "none").unref();
      });
      if ((await Promise.race([signalHeard, timeout])) === "none") throw new Error("no signal has come from the timer in 10 seconds");
      start = info;
      return info;
    },
    async putBack() {
      const line = await capture.request("put the setup back", "POST", "/api/v1/slots", { slots: start.slots.map(setupOf), gain: start.radio.gain.value });
      capture.resubscribe(rssiHz);
      if (line.status !== 200) throw new Error(`the timer answered ${line.status ?? line.message}`);
    },
    contextFor: (signal) => ({ ...stepContext({ capture, listen, scale, signal }), start, pongs, expectQuiet }),
  };
}

// How long each timer slot spent inside a crossing over `frames`, by their `inMask` (bit n set
// while timer slot n+1 is between enter and exit).
function insideOf(frames) {
  const shares = Array.from({ length: TIMER_SLOTS }, (_, idx) => frames.filter((frame) => (frame.inMask >> idx) & 1).length / frames.length);
  if (!shares.some((share) => share > 0)) return "no timer slot inside a crossing";
  return `time inside a crossing by timer slot ${byTimerSlot(shares.map((share) => `${Math.round(share * 100)}%`))}`;
}

// How many `passes` there were, and the longest from enter to exit.
function passesOf(passes) {
  if (!passes.length) return "no passes";
  const longest = Math.max(...passes.map((pass) => (pass.exitUs - pass.enterUs) / 1e6));
  return `${passes.length} pass${passes.length > 1 ? "es" : ""}${Number.isFinite(longest) ? `, the longest ${round(longest)} s from enter to exit` : ""}`;
}

// The setup of every timer slot and the gain, from an info answer, as `write` changes them.
const setupNow = ({ data }) => data.slots.map((slot) => ({ ...slot, gain: data.radio.gain.value }));
// How the timer took a write: its answer, and whether a `slot` message confirmed it.
const answered = ({ status, refusal, confirmed }) => `answered ${status}${refusal ? ` "${refusal}"` : ""}, ${confirmed.length ? "confirmed by a slot message" : "with no slot message"}`;

// A write of `body` to timer slot 1 named `what`, read back and reported: as sent, when every
// field of `expect` reads back as it, or as it reads.
async function tryOnSlot1({ write, get, found }, what, body, expect) {
  const result = await write(what, body);
  const now = setupNow(await get("info"))[0];
  const asSent = Object.entries(expect).every(([key, value]) => now[key] === value);
  found(`${what}: ${answered(result)}; reads back ${asSent ? "as sent" : `${now.frequencyMhz} MHz, ${now.enabled ? "on" : "off"}, enter ${now.enter}, exit ${now.exit}, gain ${now.gain}`}.`);
}

const ALONE_STEPS = [
  {
    stage: 1,
    step: 1,
    title: "What it is",
    takesSeconds: 2,
    before: ["Reads what the timer says it is."],
    async run({ start, get, found, say }) {
      const { data: diagnostics } = await get("diagnostics");
      const { radio } = start;
      found(`Firmware ${start.version} on ${start.board}, timing API schema ${start.schemaVersion}; its C5 on ${diagnostics.c5Version}.`);
      found(`${radio.nodesMax} timer slots, ${radio.minMhz} to ${radio.maxMhz} MHz, levels 0 to ${radio.rssiMax} (raw to ${radio.rawMax}); gain ${radio.gain.value}, from ${radio.gain.min} to ${radio.gain.max}.`);
      say("Type anything the timer's own page shows that isn't here, and it is saved as a note.");
    },
  },
  {
    stage: 1,
    step: 2,
    title: "Two connections",
    takesSeconds: 20,
    before: ["Opens a second connection beside this one for 10 seconds, as a second client would, and", "counts what each hears."],
    async run({ count, another, waitFor, get, found }) {
      const before = await count(5, "rssi");
      const second = another();
      try {
        if (!(await waitFor(5, (line) => line.connection === "second" && line.kind === "connected"))) return found("A second connection couldn't be made.");
        const [first, other, lost] = await Promise.all([count(10, "rssi"), count(10, "rssi", "second"), waitFor(10, isLost)]);
        const { linkedClients } = (await get("diagnostics")).data;
        found(`With both open, this one heard ${perSecond(first, 10)} signal messages a second (${perSecond(before, 5)} before), the second ${perSecond(other, 10)}.`);
        found(lost ? `This one was ${lost.kind === "closed" ? "closed" : "lost"} while the second was open.` : "Neither was closed.");
        if (linkedClients) found(`The timer counted ${linkedClients.ws} WebSocket clients.`);
      } finally {
        second.close();
      }
      return found(`Once the second closed, this one heard ${perSecond(await count(5, "rssi"), 5)} a second.`);
    },
  },
  {
    stage: 1,
    step: 3,
    title: "The clock",
    takesSeconds: 5,
    before: ["Reads the timer's clock five times, a second apart. Its drift is worked out near the", "end of the run, from the pings in between."],
    async run({ get, wait, found }) {
      const readings = [];
      for (let reading = 0; reading < 5; reading += 1) {
        if (reading) await wait(1);
        readings.push(await get("clock"));
      }
      const { data: diagnostics } = await get("diagnostics");
      const [first, last] = [readings[0], readings.at(-1)];
      const sinceStartS = round(last.data.us / 1e6);
      found(`Its clock is in microseconds: ${sinceStartS} s, against an uptime of ${diagnostics.uptimeS} s, so it counts ${Math.abs(sinceStartS - diagnostics.uptimeS) < 5 ? "from power-on" : "from something other than power-on"}.`);
      found(`Its readings ${readings.every((line) => line.data.us % 1000 === 0) ? "are whole milliseconds" : "go to the microsecond"}.`);
      found(`Across the five, its clock moved ${round((last.data.us - first.data.us) / 1000)} ms while ours moved ${round(last.ms - first.ms)} ms.`);
    },
  },
  {
    stage: 1,
    step: 4,
    title: "The signal stream",
    takesSeconds: 30,
    before: ["Counts the signal a new connection gets by default, then this one's at 20, 50, past the", "timer's most, and paused."],
    changes: true,
    async run({ start, count, another, waitFor, subscribe, wait, found }) {
      const fresh = another({ subscribe: false });
      try {
        const hello = await waitFor(5, (line) => isMessage(line, "hello", "second"));
        found(`A new connection that doesn't subscribe gets ${perSecond(await count(5, "rssi", "second"), 5)} a second (its hello says ${hello?.data.rssiHz}).`);
      } finally {
        fresh.close();
      }
      for (const hz of [20, 50, start.radio.maxRssiHz + 10, 0]) {
        subscribe(hz);
        const reply = waitFor(6, (line) => line.kind === "message" && !line.connection && !["rssi", "pong", "slot"].includes(line.data?.type));
        // Awaited below; this keeps a skip during the wait from leaving its rejection unhandled.
        reply.catch(() => {});
        await wait(1);
        const got = await count(5, "rssi");
        const answer = await reply;
        found(`Asked for ${hz} a second: ${perSecond(got, 5)}${answer ? `, and it answered ${JSON.stringify(answer.data)}` : ""}.`);
      }
    },
  },
  {
    stage: 1,
    step: 5,
    title: "A timer slot's setup",
    takesSeconds: 3,
    before: ["Changes timer slot 1's frequency, its enter level and the gain in turn, reading each back,", "then tries an enter at its exit, a frequency past the receiver's range, and parking."],
    changes: true,
    async run(context) {
      const { radio, slots } = context.start;
      const [own, gain] = [slots[0], radio.gain.value + 5 <= radio.gain.max ? radio.gain.value + 5 : radio.gain.value - 5];
      const near = shifted(own.frequencyMhz, radio);
      await tryOnSlot1(context, `Frequency ${near} MHz`, { slots: [{ slot: 0, frequencyMhz: near }] }, { frequencyMhz: near });
      await tryOnSlot1(context, `Enter ${own.enter + 5}`, { slots: [{ slot: 0, enter: own.enter + 5 }] }, { enter: own.enter + 5 });
      await tryOnSlot1(context, `Gain ${gain}, beside a bare timer slot 1`, { slots: [{ slot: 0 }], gain }, { gain });
      await tryOnSlot1(context, `Enter ${own.exit}, at its exit`, { slots: [{ slot: 0, enter: own.exit }] }, { enter: own.exit });
      await tryOnSlot1(context, `${radio.maxMhz + 28} MHz, past the receiver's ${radio.maxMhz}`, { slots: [{ slot: 0, frequencyMhz: radio.maxMhz + 28 }] }, { frequencyMhz: radio.maxMhz + 28 });
      await tryOnSlot1(context, "Frequency 0, parking it", { slots: [{ slot: 0, frequencyMhz: 0 }] }, { frequencyMhz: 0 });
    },
  },
  {
    stage: 1,
    step: 6,
    title: "Changes sent together, and sent fast",
    takesSeconds: 65,
    before: ["Sends two timer slots' changes in one request, then two requests at once, then ten changes", "one after another, and checks a minute later that the timer still answers."],
    changes: true,
    async run({ start, write, get, count, wait, say, found }) {
      const [one, two] = start.slots;
      const moved = [one, two].map((slot) => ({ slot: slot.slot, frequencyMhz: shifted(slot.frequencyMhz, start.radio) }));
      const together = await write("two timer slots in one request", { slots: moved });
      let now = setupNow(await get("info"));
      found(`Two timer slots in one request: answered ${together.status}, ${together.confirmed.length} slot messages; ${moved.filter((sent) => now[sent.slot].frequencyMhz === sent.frequencyMhz).length} of 2 read back as sent.`);

      const back = [one, two].map((slot) => ({ slot: slot.slot, frequencyMhz: slot.frequencyMhz }));
      const atOnce = await Promise.all(back.map((sent) => write(`timer slot ${sent.slot + 1} at once`, { slots: [sent] })));
      now = setupNow(await get("info"));
      found(`Two requests at once: answered ${atOnce.map((result) => result.status).join(" and ")}; ${back.filter((sent) => now[sent.slot].frequencyMhz === sent.frequencyMhz).length} of 2 read back as sent.`);

      const direction = one.enter + 10 <= start.radio.rssiMax ? 1 : -1;
      const fast = [];
      for (let change = 1; change <= 10; change += 1) fast.push(await write(`enter ${one.enter + change * direction}`, { slots: [{ slot: 0, enter: one.enter + change * direction }] }));
      now = setupNow(await get("info"));
      found(`Ten changes, each as soon as the last was answered: ${fast.filter((result) => result.status === 200).length} answered 200, ${fast.filter((result) => result.confirmed.length).length} confirmed; enter reads back ${now[0].enter}, the last sent ${one.enter + 10 * direction}.`);

      say("Waiting a minute, to see it still answers.");
      await wait(55);
      const signal = await count(5, "rssi");
      await get("info");
      found(`A minute later it still answers, and sends ${perSecond(signal, 5)} signal messages a second.`);
    },
  },
  {
    stage: 2,
    step: 1,
    title: "A minute of quiet",
    takesSeconds: 60,
    before: ["With every transmitter off, records a minute of signal and works out how much each timer", "slot wanders, and how long an average must be to be steady."],
    async run({ frames, found }) {
      const minute = await frames(60);
      if (!minute.length) return found("No signal came in the minute.");
      const spreads = meansOf(minute).map((_, idx) => Math.max(...minute.map((frame) => frame.rssi[idx])) - Math.min(...minute.map((frame) => frame.rssi[idx])));
      found(`Backgrounds over the minute, by timer slot: ${byTimerSlot(meansOf(minute))}.`);
      found(`Lowest to highest reading, by timer slot: ${byTimerSlot(spreads)}.`);
      return found(`Averages over 1, 2, 5 and 10 seconds stayed within ${[1, 2, 5, 10].map((seconds) => strayOf(minute, seconds)).join(", ")} of the minute's.`);
    },
  },
  {
    stage: 2,
    step: "2 and 3",
    title: "Timer slots parked",
    takesSeconds: 150,
    before: ["Switching a timer slot off on FPVGate is parking it, at frequency 0. Parks timer slot 1,", "then 8, then 4, each for 30 seconds, then six together, and reads what the others do."],
    changes: true,
    async run({ start, write, get, frames, wait, found }) {
      const base = meansOf(await frames(10));
      const scanRate = async () => (await get("diagnostics")).data.scanRateHz;
      const baseScan = await scanRate();
      for (const parked of [[0], [TIMER_SLOTS - 1], [3], [2, 3, 4, 5, 6, 7]]) {
        await write(`park ${named(parked)}`, { slots: parked.map((slot) => ({ slot, frequencyMhz: 0 })) });
        await wait(SETTLE_S);
        const scan = await scanRate();
        const during = meansOf(await frames(30));
        await write(`unpark ${named(parked)}`, { slots: parked.map((slot) => setupOf(start.slots[slot])) });
        await wait(SETTLE_S);
        const others = base.map((_, idx) => idx).filter((idx) => !parked.includes(idx));
        const moves = others.map((idx) => round(during[idx] - base[idx]));
        const most = moves.reduce((best, move, idx) => (Math.abs(move) > Math.abs(moves[best]) ? idx : best), 0);
        found(`With ${named(parked)} parked, reading ${parked.map((idx) => during[idx]).join(", ")}, the others moved by at most ${moves[most]} (timer slot ${others[most] + 1}); the C5 scanned ${scan} records a second, ${baseScan} with none parked.`);
      }
    },
  },
  {
    stage: 2,
    step: 4,
    title: "Two timer slots swap frequencies",
    takesSeconds: 30,
    before: ["Swaps the frequencies of the timer slots with the lowest and highest backgrounds for 15", "seconds, to see whether a background belongs to the timer slot or to the frequency."],
    changes: true,
    async run({ start, write, frames, wait, found }) {
      const baseFrames = await frames(10);
      const base = meansOf(baseFrames);
      const [low, high] = [base.indexOf(Math.min(...base)), base.indexOf(Math.max(...base))];
      const [lowMhz, highMhz] = [start.slots[low].frequencyMhz, start.slots[high].frequencyMhz];
      await write(`swap ${named([low, high])}`, { slots: [{ slot: low, frequencyMhz: highMhz }, { slot: high, frequencyMhz: lowMhz }] });
      await wait(SETTLE_S);
      const after = meansOf(await frames(15));
      const verdict = swapVerdict({ before: [base[low], base[high]], after: [after[low], after[high]], wander: strayOf(baseFrames, 5) });
      found(`Timer slot ${low + 1} (${base[low]} at ${lowMhz} MHz) and ${high + 1} (${base[high]} at ${highMhz} MHz), swapped, read ${after[low]} and ${after[high]}: ${verdict}.`);
    },
  },
  {
    stage: 2,
    step: 5,
    title: "Gain, without a drone",
    takesSeconds: 55,
    before: [
      "Sets the gain to its lowest, a middle and its highest for 10 seconds each, then back, to see",
      "whether the backgrounds move with it and whether it sets off crossings with no transmitter on.",
      "Its effect on a drone's peaks needs a transmitter.",
    ],
    changes: true,
    async run({ start, write, frames, collect, wait, found }) {
      const { value, min, max } = start.radio.gain;
      for (const gain of [value, min, Math.round((min + max) / 2), max]) {
        const passes = collect("pass");
        await write(`gain ${gain}`, { slots: [{ slot: 0 }], gain });
        await wait(SETTLE_S);
        const got = await frames(10);
        found(`Gain ${gain}: backgrounds by timer slot ${byTimerSlot(meansOf(got))}; ${insideOf(got)}; ${passesOf(passes())}.`);
      }
      // A crossing the highest gain holds open ends, and comes in as a pass, only once the gain
      // is back down, so those passes are counted here rather than left to arrive between steps.
      const passes = collect("pass");
      await write(`gain ${value}, back`, { slots: [{ slot: 0 }], gain: value });
      await wait(SETTLE_S + 1);
      found(`Back at gain ${value}: ${passesOf(passes())}.`);
    },
  },
  {
    stage: 1,
    step: 3,
    title: "The clock's drift",
    before: ["Works out the clock's drift from the pings since the run began, at once."],
    startsItself: true,
    async run({ pongs, found }) {
      const drift = driftOf(pongs);
      if (!drift) return found("Not enough pings yet to tell: it needs a few minutes of them.");
      return found(`Over ${round(drift.spanMs / 60000)} minutes of pings, the timer's clock ran ${Math.abs(Math.round(drift.ppm))} parts per million ${drift.ppm >= 0 ? "fast" : "slow"} of ours (${round(drift.aheadMs)} ms in that time).`);
    },
  },
  {
    stage: 1,
    step: 9,
    title: "Switched off and on",
    before: [
      "Raises timer slot 1's enter by 3 without saving it, then asks you to switch the timer off and",
      "on again, and reads what it kept. It comes last, as a restart starts the timer's clock again.",
      "It waits up to 2 minutes for the timer to go, then up to 5 for it to come back.",
    ],
    changes: true,
    async run({ start, write, get, waitFor, expectQuiet, say, found }) {
      const own = start.slots[0];
      await write("enter 3 higher, not saved", { slots: [{ slot: 0, enter: own.enter + 3 }] });
      const { data: before } = await get("info");
      say("Switch the timer off now (unplug its USB cable, if that is its power), wait 10 seconds, and switch it on again.");
      expectQuiet(true);
      let hello;
      try {
        const gone = await waitFor(120, isLost);
        if (!gone) return found("The timer didn't go within 2 minutes.");
        say("It's gone. Switch it on again after 10 seconds.");
        hello = await waitFor(300, (line) => isMessage(line, "hello"));
        if (!hello) return found("The timer didn't come back within 5 minutes.");
        found(`It was back ${Math.round((hello.ms - gone.ms) / 1000)} s after it went.`);
      } finally {
        expectQuiet(false);
      }
      const { data: after } = await get("info");
      const enter = after.slots[0].enter;
      found(`Its boot id ${after.bootId === before.bootId ? "is the same" : "changed"}; its clock reads ${round(after.us / 1e6)} s (${round(before.us / 1e6)} before); pass numbers are at ${after.latestPassSeq} (${before.latestPassSeq} before).`);
      found(`Timer slot 1's enter is ${enter}: ${enter === own.enter + 3 ? "it kept the unsaved change" : enter === own.enter ? "back to its saved setup" : "neither the saved nor the unsaved"}; gain ${after.radio.gain.value}.`);
      return found(`A new connection's hello says ${hello.data.rssiHz} signal messages a second, so a client sets its own rate on every connection.`);
    },
  },
];

module.exports = { ALONE_STEPS, createFpvgateContext, swapVerdict, driftOf, SETTLE_S, round, byTimerSlot, meansOf, windowsOf, isMessage };
