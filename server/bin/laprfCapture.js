"use strict";

// Records a LapRF timer for study (docs/ideas/laprf.md, "At the club: a capture session").
//
//   node server/bin/laprfCapture.js direct --timer 192.168.1.50
//   node server/bin/laprfCapture.js relay --timer 192.168.1.50
//
// Not through npm: PowerShell drops npm's `--`, and npm then keeps `--timer` for itself.
//
// direct  connects to the timer and records what it sends. Type a request to send it:
//           version            the firmware and protocol versions
//           time               the timer's clock
//           ping <n>           a number the timer sends back, to time the round trip
//           rf                 every slot's frequency, gain and threshold
//           freq <slot> <MHz>  switches a slot on at a frequency (changes the timer's setup)
//           off <slot> [MHz]   switches a slot off, with its frequency if given (changes the
//                              timer's setup)
//           threshold <slot> <codes>  a slot's detection threshold (changes the timer's setup)
//           gain <slot> <0-63> a slot's gain (changes the timer's setup)
//           settings           the name, status interval and minimum lap time; a V1 sends only
//                              the name
//           minlap <ms>        the minimum lap time (changes the timer's setup); 0 gets the
//                              current value back instead, and seems not to set it
//           resend <from> <until>  passings by number, sent again
//           status <ms>        a status record every <ms> (1000 if not given)
//           rssi <ms> | off    signal-strength statistics every <ms>, or off
//         and, sending nothing:
//           levels             every slot's signal in the last status record
// relay   another timing program connects here instead of to the timer (point its decoder at
//           this PC, 127.0.0.1); everything passes through both ways and is recorded. It sends
//           nothing of its own.
//
// In either, any other line is saved as a note with the time, and Enter on its own as "mark",
// for "passing slot 1 now". "quit" or Ctrl+C stops. Options: --port (the timer's, 5403),
// --listen and --listen-host (the relay's, 5403 on 127.0.0.1), --out (a folder; data/laprf-captures
// unless given, which git ignores).
//
// The console shows each record decoded as it arrives, so a fault shows while the timer is
// still to hand. Signal-strength and status records are only counted there, every 5 seconds,
// as they arrive several times a second; the recording keeps every one. Once the timer has
// sent anything, silence beeps and warns every 5 seconds: it is the first sign of a timer that
// has hung, and the only one of a timer serving another client (laprf.md).

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { requests } = require("../services/laprf/protocol");
const { createRecording, captureDirect, captureRelay } = require("../services/laprf/capture");

const DEFAULT_OUT = path.resolve(__dirname, "../../data/laprf-captures");
const COUNTED = new Set(["rssi", "status"]);
// Longer than the timer's default status interval (2 s), so a working timer never trips it.
const QUIET_MS = 5000;

// `--name value` pairs and the mode, from the command line.
function parseArgs(argv) {
  const [mode, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!rest[i].startsWith("--") || rest[i + 1] === undefined) throw new Error(`Can't read "${rest[i]}"`);
    options[rest[i].slice(2)] = rest[i + 1];
  }
  if (!["direct", "relay"].includes(mode)) throw new Error("Say direct or relay first");
  if (!options.timer) throw new Error("Give the timer's address: --timer 192.168.1.50");
  return { mode, ...options };
}

// A whole number from `text` between `min` and `max`, or an error naming `what`.
function whole(text, what, min, max) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}`);
  return value;
}

// The requests a typed line can send: the words it takes, and the request it makes.
const COMMANDS = {
  version: { words: [0], make: () => ["version", requests.version()] },
  time: { words: [0], make: () => ["time", requests.time()] },
  ping: { words: [1], make: ([n]) => [`ping ${n}`, requests.ping(whole(n, "The ping", 0, 4294967295))] },
  rf: { words: [0], make: () => ["rf setup", requests.rfSetup()] },
  status: {
    words: [0, 1],
    make: ([ms = "1000"]) => [`status every ${ms} ms`, requests.statusInterval(whole(ms, "The interval", 1, 65535))],
  },
  rssi: {
    words: [0, 1],
    make: ([ms = "1000"]) =>
      ms === "off" ? ["rssi off", requests.rssiStream(0)] : [`rssi every ${ms} ms`, requests.rssiStream(whole(ms, "The interval", 1, 60000))],
  },
  freq: {
    words: [2],
    make: ([slot, mhz]) => [`slot ${slot} at ${mhz} MHz`, requests.setSlot(whole(slot, "The slot", 1, 8), whole(mhz, "The frequency", 5000, 6000))],
  },
  off: {
    words: [1, 2],
    make: ([slot, mhz]) => [
      `slot ${slot} off${mhz ? ` at ${mhz} MHz` : ""}`,
      requests.slotOff(whole(slot, "The slot", 1, 8), mhz ? whole(mhz, "The frequency", 5000, 6000) : null),
    ],
  },
  threshold: {
    words: [2],
    make: ([slot, codes]) => [
      `slot ${slot} threshold ${codes}`,
      requests.setThreshold(whole(slot, "The slot", 1, 8), whole(codes, "The threshold", 1, 4000)),
    ],
  },
  gain: {
    words: [2],
    make: ([slot, gain]) => [`slot ${slot} gain ${gain}`, requests.setGain(whole(slot, "The slot", 1, 8), whole(gain, "The gain", 0, 63))],
  },
  settings: { words: [0], make: () => ["settings", requests.settings()] },
  minlap: { words: [1], make: ([ms]) => [`minimum lap ${ms} ms`, requests.minLap(whole(ms, "The minimum lap", 0, 600000))] },
  resend: {
    words: [2],
    make: ([from, until]) => [
      `passings ${from} to ${until} again`,
      requests.resend(whole(from, "From", 0, 4294967295), whole(until, "Until", 0, 4294967295)),
    ],
  },
};

// The request a typed line asks for, or null when the line is a note.
function commandOf(line) {
  const [word, ...args] = line.trim().split(/\s+/);
  const command = COMMANDS[word?.toLowerCase()];
  return command && command.words.includes(args.length) ? () => command.make(args) : null;
}

// One recorded line as the console shows it.
function describe(line) {
  const time = line.at.slice(11, 23);
  if (line.kind === "record") {
    if (!line.fields) return `${time} ${line.from} ${line.error}: ${line.hex}`;
    const valueOf = (f) => (f.size === 0 ? "(empty)" : `${f.value ?? f.hex}${f.unexpectedSize ? "(odd size)" : ""}`);
    const fields = line.fields
      .map((f) => (f.error ? `!${f.error} ${f.hex}` : `${f.name || `0x${f.signature.toString(16)}`}=${valueOf(f)}`))
      .join(" ");
    const problems = [!line.crcOk && "CRC MISMATCH", !line.lengthOk && "LENGTH MISMATCH"].filter(Boolean);
    const ours = ["time", "network"].includes(line.name) ? ` (our clock ${line.ms.toFixed(1)} ms)` : "";
    return `${time} ${line.from} ${line.name || `type ${line.type}`} ${fields}${ours}${problems.length ? `  [${problems.join(", ")}]` : ""}`;
  }
  if (line.kind === "junk") return `${time} ${line.from}: bytes outside any record ${line.hex}`;
  if (line.kind === "sent") return `${time} sent: ${line.request}`;
  if (line.kind === "note") return `${time} note: ${line.text}`;
  const { at, ms, kind, ...rest } = line;
  return `${time} ${kind} ${JSON.stringify(rest)}`;
}

// Each slot's signal in a status record, as "1: 963  2: 1001 ...": each `rssi` field follows the
// `slot` it is for.
function levelsOf(status) {
  const levels = [];
  let slot = null;
  for (const field of status.fields) {
    if (field.name === "slot") slot = field.value;
    else if (field.name === "rssi" && slot !== null) levels.push(`${slot}: ${Math.round(field.value)}`);
  }
  return levels.join("  ");
}

// Prints lines as they are recorded, counting the frequent kinds instead and printing the
// counts every 5 seconds. A record that fails its checks is always printed. Warns, with a
// beep, while the timer has been quiet for longer than QUIET_MS. `levels()` prints the last
// status record's signal on demand.
function createConsole() {
  const counts = new Map();
  let heardAt = null;
  let lastStatus = null;
  const timer = setInterval(() => {
    if (counts.size) console.log(`          ${[...counts].map(([name, n]) => `${name} ${n}`).join(", ")} in the last 5 s`);
    counts.clear();
    const quiet = heardAt === null ? 0 : Date.now() - heardAt;
    if (quiet > QUIET_MS) console.log(`\x07*** NOTHING FROM THE TIMER FOR ${Math.round(quiet / 1000)} s ***`);
  }, 5000);
  return {
    show(line) {
      if (line.kind === "record" && line.from === "timer") heardAt = Date.now();
      if (line.kind === "record" && line.name === "status" && line.fields) lastStatus = line;
      if (line.kind === "record" && COUNTED.has(line.name) && line.crcOk && line.lengthOk) {
        counts.set(line.name, (counts.get(line.name) || 0) + 1);
      } else {
        console.log(describe(line));
      }
    },
    levels() {
      console.log(lastStatus ? `${lastStatus.at.slice(11, 23)} levels ${levelsOf(lastStatus)}` : "No status record yet");
    },
    stop: () => clearInterval(timer),
  };
}

// Starts the recording and the mode, and reads typed lines until "quit" or Ctrl+C.
function main() {
  const options = parseArgs(process.argv.slice(2));
  const out = path.resolve(options.out || DEFAULT_OUT);
  fs.mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const recording = createRecording(path.join(out, `laprf-${options.mode}-${stamp}.ndjson`));
  const screen = createConsole();
  recording.write({ kind: "started", mode: options.mode, timer: options.timer, node: process.version });
  console.log(`Recording to ${recording.file}`);

  const port = Number(options.port || 5403);
  const onLine = screen.show;
  const direct = options.mode === "direct" ? captureDirect({ host: options.timer, port, recording, onLine }) : null;
  const relay =
    options.mode === "relay"
      ? captureRelay({ host: options.timer, port, listenHost: options["listen-host"], listenPort: Number(options.listen || 5403), recording, onLine })
      : null;
  relay?.on("listening", () => console.log(`Waiting for the timing software on ${options["listen-host"] || "127.0.0.1"}:${relay.address().port}`));
  relay?.on("error", (error) => console.log(`The relay can't listen: ${error.message}`));

  const input = readline.createInterface({ input: process.stdin });
  const stop = () => {
    recording.write({ kind: "stopped" });
    direct?.close();
    relay?.close();
    screen.stop();
    input.close();
    recording.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  input.on("line", (text) => {
    if (text.trim().toLowerCase() === "quit") return stop();
    if (text.trim().toLowerCase() === "levels") return screen.levels();
    const command = commandOf(text);
    if (!command) return screen.show(recording.write({ kind: "note", text: text.trim() || "mark" }));
    if (!direct) return console.log("The relay sends nothing of its own; that line wasn't saved. Anything else is a note.");
    try {
      direct.send(...command());
    } catch (error) {
      console.log(error.message);
    }
  });
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
