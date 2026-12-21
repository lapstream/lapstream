"use strict";

// Records an FPVGate timer for study (docs/timing-hardware-testing.md, stages 1 to 4), through
// the timing API of firmware 1.9.1 (services/fpvgate/capture.js).
//
//   node server/bin/fpvgateCapture.js --timer 192.168.7.1 [--rssi-hz 20]
//
// Not through npm: PowerShell drops npm's `--`, and npm then keeps `--timer` for itself.
//
// It asks first whether drones are to hand, and takes a guided run of the steps for the timer alone
// (services/fpvgate/guide.js) or with drones (services/fpvgate/droneSteps.js) one at a time: Enter
// starts each, "s" skips it, "r" goes back one, "q" stops and quits. The run with drones checks
// first that timer slots 1 and 4 are on its drones' channels. Once a run is done it records and
// you type, as below, and 1 or 2 starts a run again; typed commands and notes work during a
// guided run too.
//
// Type a request to send it. Timer slots are numbered from 1, as the timer's own page numbers
// them; the API numbers them from 0, as the recording shows.
//   info | clock | race | diagnostics   GET /api/v1/<that>
//   health                         asks on the WebSocket
//   slot <n> <MHz> [enter] [exit]  tunes a timer slot, with its levels (0 to 255) if given
//   enter <n> <level>              a timer slot's enter level alone, as the driver sends it
//   off <n>                        switches a timer slot off
//   gain <g>                       the receiver's gain, beside a bare timer slot 1, as the timer
//                                  refuses a gain with no timer slot
//   test <n> [peak]                a made-up pass on a timer slot (peak 120 unless given)
//   replay <seq>                   asks for the passes after `seq` again
//   rate <hz>                      signal this many times a second (1 to 50; 0 pauses it)
//   get <path>                     GET any path
//   post <path> <json>             POST any path, with a JSON body
//   ws <json>                      sends any message on the WebSocket
// and, sending nothing:
//   levels                         every timer slot's signal in the last message
// Nothing is saved on the timer unless a body says "persist":true, so a restart undoes it all.
// Values the timer may refuse, such as an enter at or below exit, are sent as typed: its answer
// is what a step wants to see.
//
// Any other line is saved as a note with the time, and Enter on its own as "mark", for "passing
// now". "quit" (or "q") or Ctrl+C stops. --out names a folder (data/fpvgate-captures unless given, which
// git ignores).
//
// The console shows every message but signal and pongs, which are only counted there, every 5
// seconds; the recording keeps every one. During a guided run it shows only passes and the timer
// going, as the run does the talking. A pass shows how long after its `us` it arrived, by the
// clock's offset from ours. Once the timer has sent anything, silence beeps and warns every 5
// seconds.

const path = require("path");
const { captureFpvgate } = require("../services/fpvgate/capture");
const { ALONE_STEPS, createFpvgateContext } = require("../services/fpvgate/guide");
const { DRONE_STEPS, channelsMissing } = require("../services/fpvgate/droneSteps");
const { createGuide } = require("../services/captureGuide");
const { startRecording, createTicker, readTyped } = require("../services/captureTool");

const DEFAULT_OUT = path.resolve(__dirname, "../../data/fpvgate-captures");
// The driver's rate (services/fpvgate/driver.js).
const DEFAULT_RSSI_HZ = 20;
// Signal comes at least once a second unless paused, so this is never a working timer.
const QUIET_MS = 3000;
const SLOTS = 8;

// `--name value` pairs from the command line.
function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--") || argv[i + 1] === undefined) throw new Error(`Can't read "${argv[i]}"`);
    options[argv[i].slice(2)] = argv[i + 1];
  }
  if (!options.timer) throw new Error("Give the timer's address: --timer 192.168.7.1");
  return options;
}

// A whole number from `text` between `min` and `max`, or an error naming `what`.
function whole(text, what, min, max) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}`);
  return value;
}

// The API's 0-based slot for the timer slot typed as `text`.
const slotOf = (text) => whole(text, "The timer slot", 1, SLOTS) - 1;
const level = (text, what) => whole(text, what, 0, 255);

// JSON typed on a line, or an error saying it isn't.
function json(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Not JSON: ${text}`);
  }
}

const get = (what) => ({ http: () => [what, "GET", `/api/v1/${what}`] });
const slots = (name, entries, extra = {}) => [name, "POST", "/api/v1/slots", { slots: entries, ...extra }];

// The requests a typed line can send: the words each takes after its own, and the request it
// makes, over HTTP (its name, method, path and body), on the WebSocket (its name and message), or
// as a new subscription (`rate`). `rest` is the rest of the line, for JSON with spaces in it.
const COMMANDS = {
  info: { words: [0], ...get("info") },
  clock: { words: [0], ...get("clock") },
  race: { words: [0], ...get("race") },
  diagnostics: { words: [0], ...get("diagnostics") },
  health: { words: [0], ws: () => ["health", { cmd: "health" }] },
  slot: {
    words: [2, 3, 4],
    http: ([slot, mhz, enter, exit]) =>
      slots(`timer slot ${slot} at ${mhz} MHz`, [
        {
          slot: slotOf(slot),
          frequencyMhz: whole(mhz, "The frequency", 5000, 6000),
          ...(enter === undefined ? {} : { enter: level(enter, "The enter level") }),
          ...(exit === undefined ? {} : { exit: level(exit, "The exit level") }),
        },
      ]),
  },
  enter: { words: [2], http: ([slot, value]) => slots(`timer slot ${slot} enter ${value}`, [{ slot: slotOf(slot), enter: level(value, "The enter level") }]) },
  off: { words: [1], http: ([slot]) => slots(`timer slot ${slot} off`, [{ slot: slotOf(slot), frequencyMhz: 0 }]) },
  gain: { words: [1], http: ([gain]) => slots(`gain ${gain}`, [{ slot: 0 }], { gain: whole(gain, "The gain", 0, 255) }) },
  test: {
    words: [1, 2],
    http: ([slot, peak = "120"]) => [`test pass on timer slot ${slot}`, "POST", "/api/v1/passes/test", { slot: slotOf(slot), peak: level(peak, "The peak") }],
  },
  replay: { words: [1], ws: ([since]) => [`replay since ${since}`, { op: "replay", since: whole(since, "The sequence number", 0, Number.MAX_SAFE_INTEGER) }] },
  rate: { words: [1], rate: ([hz]) => whole(hz, "The rate", 0, 50) },
  get: { words: [1], http: ([where]) => [`get ${where}`, "GET", where] },
  post: { words: "rest", http: (_, rest) => [`post ${rest.split(/\s+/)[0]}`, "POST", rest.split(/\s+/)[0], json(rest.replace(/^\S+\s+/, ""))] },
  ws: { words: "rest", ws: (_, rest) => ["ws", json(rest)] },
};

// The command a typed line asks for, or null when the line is a note. Its `http`, `ws` or `rate`
// gives what to send, throwing on a value it can't take.
function commandOf(line) {
  const [word, ...args] = line.trim().split(/\s+/);
  const command = COMMANDS[word?.toLowerCase()];
  const rest = line.trim().slice(word.length).trim();
  if (!command || (command.words === "rest" ? !rest : !command.words.includes(args.length))) return null;
  const { http, ws, rate } = command;
  return { http: http && (() => http(args, rest)), ws: ws && (() => ws(args, rest)), rate: rate && (() => rate(args)) };
}

// A pass message, arriving at `ms` on our clock: its timer slot and peak, and how long
// after its `us` it came, by `offsetMs` (as for describe) once there is one.
function passText({ seq, slot, us, peak, rawPeak }, ms, offsetMs) {
  const after = offsetMs === null || typeof us !== "number" ? "" : `, ${Math.round(ms - (us / 1000 + offsetMs))} ms after its us`;
  return `PASS ${seq ?? "?"} on timer slot ${slot + 1}, peak ${peak}${rawPeak === undefined ? "" : ` (raw ${rawPeak})`}${after}`;
}

// One recorded line as the console shows it. `offsetMs` is our clock less the timer's, from the
// last pong, or null before one.
function describe(line, offsetMs) {
  const time = line.at.slice(11, 23);
  const body = line.data === undefined ? line.text : JSON.stringify(line.data);
  if (line.kind === "message") {
    if (line.data?.type === "pass") return `${time} ${passText(line.data, line.ms, offsetMs)}`;
    return `${time} ${line.data?.type ?? "message"} ${body}`;
  }
  if (line.kind === "sent") return `${time} sent: ${line.request}`;
  if (line.kind === "answer") return `${time} answer to ${line.request}: ${line.status} ${body}`;
  if (line.kind === "note") return `${time} note: ${line.text}`;
  const { at, ms, kind, ...rest } = line;
  return `${time} ${kind} ${JSON.stringify(rest)}`;
}

// Prints lines as they are recorded, counting signal messages and pongs instead (captureTool's
// ticker). `levels()` prints the last signal message's levels on demand. While `guided()`, the
// guided run does the talking: only passes show, and the timer going, once until it is back,
// unless `expectQuiet(true)` says a silence is meant. A pass while no `stepRunning()` says so, as
// under the next step's heading it would look like that step had started.
function createConsole({ guided, stepRunning }) {
  const ticker = createTicker(QUIET_MS);
  let lastSignal = null;
  let offsetMs = null;
  let lost = false;
  let quietMeant = false;

  function showGuided(line, type) {
    if (line.connection) return;
    if (type === "pass") console.log(`${describe(line, offsetMs)}${stepRunning() ? "" : ", while no step is running"}`);
    if (line.kind === "connected") {
      if (lost && !quietMeant) console.log(`${line.at.slice(11, 23)} The timer is back.`);
      lost = false;
    }
    if (!lost && (line.kind === "closed" || (line.kind === "failed" && line.to === "timer"))) {
      lost = true;
      if (!quietMeant) console.log(`${line.at.slice(11, 23)} The timer stopped answering. Type a note of what brings it back (stage 1, step 10).`);
    }
  }

  return {
    show(line) {
      const type = line.kind === "message" ? line.data?.type : undefined;
      if (line.kind === "message") ticker.heard();
      if (type === "pong" && !line.connection && typeof line.roundTripMs === "number" && typeof line.data.us === "number") offsetMs = line.ms - line.roundTripMs / 2 - line.data.us / 1000;
      if (type === "rssi" && !line.connection) lastSignal = { at: line.at, ...line.data };
      if (guided()) return showGuided(line, type);
      if (type === "pong" || type === "rssi") return ticker.count(type);
      return console.log(describe(line, offsetMs));
    },
    levels() {
      if (!lastSignal) return console.log("No signal yet");
      const { rssi = [], raw } = lastSignal;
      return console.log(`${lastSignal.at.slice(11, 23)} levels ${rssi.map((value, idx) => `${idx + 1}: ${value}${raw ? ` (raw ${raw[idx]})` : ""}`).join("  ")}`);
    },
    expectQuiet(on) {
      quietMeant = on;
      ticker.mute(on);
    },
    stop: ticker.stop,
  };
}

const OPENING = [
  "",
  "Testing with drones, or the timer alone?",
  "  1  the timer alone, every transmitter off: guided, about 10 minutes",
  "  2  with two drones, on R1 and R4: guided, about half an hour",
  "  3  neither: it records, and you type the commands",
  "Type 1, 2 or 3 and Enter. Commands and notes work whichever you choose, and once a guided run",
  "is done you can start the other.",
];

// The guided runs, by the number typed for each: its steps, and why it can't start on the timer
// whose info is given, or null when it can.
const RUNS = {
  1: { steps: ALONE_STEPS, cantStart: () => null },
  2: { steps: DRONE_STEPS, cantStart: channelsMissing },
};

// Starts the recording and the capture, asks whether this is a guided run, and reads typed lines
// until "quit", "q" or Ctrl+C.
function main() {
  const options = parseArgs(process.argv.slice(2));
  const rssiHz = options["rssi-hz"] === undefined ? DEFAULT_RSSI_HZ : whole(options["rssi-hz"], "--rssi-hz", 0, 50);
  const recording = startRecording(path.resolve(options.out || DEFAULT_OUT), "fpvgate", { timer: options.timer, api: "v1", rssiHz });
  let guide = null;
  // "choosing" until 1, 2 or 3 is typed, "guided" during a run, and "free" otherwise: only
  // "free" shows every line.
  let mode = "choosing";
  const screen = createConsole({ guided: () => mode !== "free", stepRunning: () => Boolean(guide?.isRunning()) });
  let context = null;
  const onLine = (line) => {
    screen.show(line);
    context?.feed(line);
  };
  const capture = captureFpvgate({ address: options.timer, recording, rssiHz, onLine });
  context = createFpvgateContext({ capture, rssiHz, expectQuiet: screen.expectQuiet });
  capture.request(...COMMANDS.info.http([]));
  console.log(OPENING.join("\n"));

  const typed = readTyped({
    answer(text) {
      if (guide) return guide.answer(text);
      const choice = text.trim();
      if (mode === "choosing" && choice === "3") {
        mode = "free";
        console.log("Recording: type a command or a note, or q to quit.");
        return true;
      }
      if (mode === "guided" || !RUNS[choice]) return false;
      mode = "guided";
      startGuide(RUNS[choice]);
      return true;
    },
    commandOf,
    run: (command) => {
      if (command.http) capture.request(...command.http());
      if (command.ws) capture.send(...command.ws());
      if (command.rate) capture.resubscribe(command.rate());
    },
    levels: screen.levels,
    note: (text) => screen.show(recording.write({ kind: "note", text })),
    stop: async () => {
      await guide?.stop();
      recording.write({ kind: "stopped" });
      capture.close();
      screen.stop();
      recording.close();
    },
  });

  // A guided `run`, from the setup the timer has now, which every step that changes it puts back.
  async function startGuide(run) {
    let why;
    try {
      why = run.cantStart(await context.begin());
    } catch (error) {
      why = `The guided run can't start: ${error.message}.`;
    }
    if (why) {
      mode = "free";
      return console.log(`${why} Recording meanwhile: type a command or a note, 1 or 2 to try a guided run again, or q to quit.`);
    }
    guide = createGuide({
      steps: run.steps,
      contextFor: context.contextFor,
      putBack: context.putBack,
      write: (entry) => recording.write(entry),
      print: (text) => console.log(text),
      onEnd: ({ stopped }) => {
        guide = null;
        mode = "free";
        if (stopped) return typed.end();
        return console.log("\nEvery step is done. Recording goes on: type a command or a note, 1 or 2 for another guided run, or q to quit.");
      },
    });
    return guide.begin();
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
