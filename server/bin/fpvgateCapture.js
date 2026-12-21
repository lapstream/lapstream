"use strict";

// Records an FPVGate timer for study (docs/timing-hardware-testing.md, stages 1 to 4), through
// the timing API of firmware 1.9.1 (services/fpvgate/capture.js).
//
//   node server/bin/fpvgateCapture.js --timer 192.168.7.1 [--rssi-hz 20]
//
// Not through npm: PowerShell drops npm's `--`, and npm then keeps `--timer` for itself.
//
// Type a request to send it. Timer slots are numbered from 1, as the timer's own page numbers
// them; the API numbers them from 0, as the recording shows.
//   info | clock | race | diagnostics   GET /api/v1/<that>
//   health                         asks on the WebSocket
//   slot <n> <MHz> [enter] [exit]  tunes a timer slot, with its levels (0 to 255) if given
//   enter <n> <level>              a timer slot's enter level alone, as the driver sends it
//   off <n>                        switches a timer slot off
//   gain <g>                       the receiver's gain on its own, with no timer slot beside it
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
// now". "quit" or Ctrl+C stops. --out names a folder (data/fpvgate-captures unless given, which
// git ignores).
//
// The console shows every message but signal and pongs, which are only counted there, every 5
// seconds; the recording keeps every one. A pass shows how long after its `us` it arrived, by the
// clock's offset from ours. Once the timer has sent anything, silence beeps and warns every 5
// seconds.

const path = require("path");
const { captureFpvgate } = require("../services/fpvgate/capture");
const { eventOf } = require("../services/fpvgate/driver");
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
  gain: { words: [1], http: ([gain]) => [`gain ${gain} alone`, "POST", "/api/v1/slots", { gain: whole(gain, "The gain", 0, 255) }] },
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

// A pass, from its `fields`, arriving at `ms` on our clock: its timer slot and peak, and how long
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
    const { name, fields } = eventOf(line.data);
    if (name === "pass") return `${time} ${passText(fields, line.ms, offsetMs)}`;
    return `${time} ${name ?? "message"} ${body}`;
  }
  if (line.kind === "sent") return `${time} sent: ${line.request}`;
  if (line.kind === "answer") return `${time} answer to ${line.request}: ${line.status} ${body}`;
  if (line.kind === "note") return `${time} note: ${line.text}`;
  const { at, ms, kind, ...rest } = line;
  return `${time} ${kind} ${JSON.stringify(rest)}`;
}

// Prints lines as they are recorded, counting signal messages and pongs instead (captureTool's
// ticker). `levels()` prints the last signal message's levels on demand.
function createConsole() {
  const ticker = createTicker(QUIET_MS);
  let lastSignal = null;
  let offsetMs = null;
  return {
    show(line) {
      const { name, fields } = line.kind === "message" ? eventOf(line.data) : {};
      if (line.kind === "message") ticker.heard();
      if (name === "pong") {
        if (typeof line.roundTripMs === "number" && typeof fields.us === "number") offsetMs = line.ms - line.roundTripMs / 2 - fields.us / 1000;
        ticker.count("pong");
      } else if (name === "rssi") {
        lastSignal = { at: line.at, ...fields };
        ticker.count("rssi");
      } else {
        console.log(describe(line, offsetMs));
      }
    },
    levels() {
      if (!lastSignal) return console.log("No signal yet");
      const { rssi = [], raw } = lastSignal;
      console.log(`${lastSignal.at.slice(11, 23)} levels ${rssi.map((value, idx) => `${idx + 1}: ${value}${raw ? ` (raw ${raw[idx]})` : ""}`).join("  ")}`);
    },
    stop: ticker.stop,
  };
}

// Starts the recording and the capture, asks what the timer is, and reads typed lines until
// "quit" or Ctrl+C.
function main() {
  const options = parseArgs(process.argv.slice(2));
  const rssiHz = options["rssi-hz"] === undefined ? DEFAULT_RSSI_HZ : whole(options["rssi-hz"], "--rssi-hz", 0, 50);
  const recording = startRecording(path.resolve(options.out || DEFAULT_OUT), "fpvgate", { timer: options.timer, api: "v1", rssiHz });
  const screen = createConsole();
  const capture = captureFpvgate({ address: options.timer, recording, rssiHz, onLine: screen.show });
  capture.request(...COMMANDS.info.http([]));

  readTyped({
    commandOf,
    run: (command) => {
      if (command.http) capture.request(...command.http());
      if (command.ws) capture.send(...command.ws());
      if (command.rate) capture.resubscribe(command.rate());
    },
    levels: screen.levels,
    note: (text) => screen.show(recording.write({ kind: "note", text })),
    stop: () => {
      recording.write({ kind: "stopped" });
      capture.close();
      screen.stop();
      recording.close();
    },
  });
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
