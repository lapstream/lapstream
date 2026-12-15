"use strict";

// Records an FPVGate timer on firmware 1.9.0 for study (docs/timing-hardware-testing.md, stages
// 1 to 4), through its RotorHazard interface (services/fpvgate/capture.js).
//
//   node server/bin/fpvgateCapture.js --timer 192.168.7.1
//
// Not through npm: PowerShell drops npm's `--`, and npm then keeps `--timer` for itself.
//
// Type a request to send it. Slots are numbered from 1, as the timer's own page numbers them.
//   info                           what the timer is: firmware, board, receiver, and each slot's
//                                  frequency and enter and exit levels
//   clock                          the timer's clock (read every 5 seconds as well, which keeps
//                                  the stream coming)
//   slot <n> <MHz> [enter] [exit]  tunes a slot, with its levels (0 to 255) if given
//   off <n>                        switches a slot off
//   test <n>                       a made-up pass on a slot, sent as a real one
// and, sending nothing:
//   levels                         every slot's signal in the last message
// slot and off change the timer's setup, and 1.9.0 saves it, so it outlasts a restart.
//
// Any other line is saved as a note with the time, and Enter on its own as "mark", for "passing
// now". "quit" or Ctrl+C stops. --out names a folder (data/fpvgate-captures unless given, which
// git ignores).
//
// The console shows each pass as it arrives, with how long after its peak by the clock's offset
// from ours. Signal messages and clock reads are only counted there, every 5 seconds; the
// recording keeps every one. Once the stream has sent anything, silence beeps and warns every 5
// seconds.

const path = require("path");
const { captureFpvgate } = require("../services/fpvgate/capture");
const { startRecording, createTicker, readTyped } = require("../services/captureTool");

const DEFAULT_OUT = path.resolve(__dirname, "../../data/fpvgate-captures");
// The timer sends signal 20 times a second, so this is never a working timer.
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

// The timer's 0-based node for the slot typed as `text`.
const nodeOf = (text) => whole(text, "The slot", 1, SLOTS) - 1;

// The requests a typed line can send: the words each takes, the request it makes (its name,
// method, path and body), and whether the timer saves what it changes.
const COMMANDS = {
  info: { words: [0], make: () => ["info", "GET", "/api/rh/info"] },
  clock: { words: [0], make: () => ["clock", "GET", "/api/rh/clock"] },
  slot: {
    words: [2, 3, 4],
    saves: true,
    make: ([slot, mhz, enter, exit]) => [
      `slot ${slot} at ${mhz} MHz`,
      "POST",
      "/api/rh/node",
      {
        node: nodeOf(slot),
        frequency: whole(mhz, "The frequency", 5000, 6000),
        ...(enter === undefined ? {} : { enter: whole(enter, "The enter level", 1, 255) }),
        ...(exit === undefined ? {} : { exit: whole(exit, "The exit level", 0, 254) }),
      },
    ],
  },
  off: { words: [1], saves: true, make: ([slot]) => [`slot ${slot} off`, "POST", "/api/rh/node", { node: nodeOf(slot), frequency: 0 }] },
  test: { words: [1], make: ([slot]) => [`test pass on slot ${slot}`, "POST", `/api/rh/testPass?node=${nodeOf(slot)}`] },
};

// The command a typed line asks for, `request()` giving its request (and throwing on a value it
// can't take), or null when the line is a note.
function commandOf(line) {
  const [word, ...args] = line.trim().split(/\s+/);
  const command = COMMANDS[word?.toLowerCase()];
  return command && command.words.includes(args.length) ? { saves: command.saves, request: () => command.make(args) } : null;
}

// A pass, from its `data`, arriving at `ms` on our clock: its slot and peak, and how long after
// the peak it came, by `offsetMs` (as for describe) once there is one.
function passText({ node, us, peak, rawPeak }, ms, offsetMs) {
  const after = offsetMs === null ? "" : `, ${Math.round(ms - (us / 1000 + offsetMs))} ms after its peak`;
  return `PASS slot ${node + 1}, peak ${peak}${rawPeak === undefined ? "" : ` (raw ${rawPeak})`}${after}`;
}

// The timer's info: what it is, then each slot's frequency and levels.
function infoText({ version, board, radio, minMhz, maxMhz, nodes }) {
  const slots = nodes.map((node, idx) => `${idx + 1}: ${node.frequency || "off"} ${node.enter}/${node.exit}`).join("  ");
  return `${board} on ${version}, radio ${radio}${radio === 2 ? " (C5)" : ""}, ${minMhz} to ${maxMhz} MHz\n          slot: MHz enter/exit  ${slots}`;
}

// One recorded line as the console shows it. `offsetMs` is our clock less the timer's, from the
// last clock read, or null before one.
function describe(line, offsetMs) {
  const time = line.at.slice(11, 23);
  const body = line.data === undefined ? line.text : JSON.stringify(line.data);
  if (line.kind === "event" && line.name === "rhPass" && line.data) return `${time} ${passText(line.data, line.ms, offsetMs)}`;
  if (line.kind === "answer" && line.request === "info" && Array.isArray(line.data?.nodes)) return `${time} ${infoText(line.data)}`;
  if (line.kind === "event") return `${time} ${line.name} ${body}`;
  if (line.kind === "sent") return `${time} sent: ${line.request}`;
  if (line.kind === "answer") return `${time} answer to ${line.request}: ${line.status} ${body}`;
  if (line.kind === "note") return `${time} note: ${line.text}`;
  const { at, ms, kind, ...rest } = line;
  return `${time} ${kind} ${JSON.stringify(rest)}`;
}

// Prints lines as they are recorded, counting signal messages and clock reads instead
// (captureTool's ticker). `levels()` prints the last signal message's levels on demand.
function createConsole() {
  const ticker = createTicker(QUIET_MS);
  let lastSignal = null;
  let offsetMs = null;
  return {
    show(line) {
      if (line.kind === "event") ticker.heard();
      if (line.kind === "clock") {
        offsetMs = line.ms - line.roundTripMs / 2 - line.us / 1000;
        ticker.count("clock");
      } else if (line.kind === "event" && line.name === "rhRssi" && line.data) {
        lastSignal = line;
        ticker.count("rhRssi");
      } else {
        console.log(describe(line, offsetMs));
      }
    },
    levels() {
      if (!lastSignal) return console.log("No signal yet");
      const { rssi, raw } = lastSignal.data;
      console.log(`${lastSignal.at.slice(11, 23)} levels ${rssi.map((level, idx) => `${idx + 1}: ${level}${raw ? ` (raw ${raw[idx]})` : ""}`).join("  ")}`);
    },
    stop: ticker.stop,
  };
}

// Starts the recording and the capture, asks what the timer is, and reads typed lines until
// "quit" or Ctrl+C.
function main() {
  const options = parseArgs(process.argv.slice(2));
  const recording = startRecording(path.resolve(options.out || DEFAULT_OUT), "fpvgate", { timer: options.timer });
  const screen = createConsole();
  const capture = captureFpvgate({ address: options.timer, recording, onLine: screen.show });
  capture.request(...COMMANDS.info.make([]));

  readTyped({
    commandOf,
    run: (command) => {
      capture.request(...command.request());
      if (command.saves) console.log("          (1.9.0 saves this on the timer)");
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
