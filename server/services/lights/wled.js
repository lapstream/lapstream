"use strict";

const http = require("http");
const { CHASE_BLOCK, EFFECTS, SWEEP_TAIL, rgbOf, wledSpeed } = require("../../shared/looks.mjs");

// What is said to a WLED controller, over its JSON API (https://kno.wled.ge/interfaces/json-api/). It takes one
// request at a time, so the caller sends the next once this one is answered.

const ANSWER_WITHIN_MS = 2000;
// Far more than the state and info of any controller.
const MAX_ANSWER_BYTES = 200_000;
const ADDRESS = /^([a-z\d](?:[a-z\d.-]*[a-z\d])?)(?::(\d{1,5}))?$/i;

// One request to `address`, a host with an optional port, answered with its JSON. Each is a connection of its own,
// closed after: a controller has room for only a few.
function request(address, path, { body, withinMs = ANSWER_WITHIN_MS } = {}) {
  const [, host, port = 80] = ADDRESS.exec(address) ?? [];
  if (!host) return Promise.reject(new Error(`${address} isn't a network address`));
  const sent = body && JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port, path, method: sent ? "POST" : "GET", agent: false, signal: AbortSignal.timeout(withinMs), headers: sent ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(sent) } : {} },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (part) => {
          text += part;
          if (text.length > MAX_ANSWER_BYTES) req.destroy(new Error("Too long an answer for a light"));
        });
        res.on("error", reject);
        res.on("end", () => {
          if (res.statusCode !== 200) return reject(new Error(`The light answered ${res.statusCode}`));
          try {
            return resolve(JSON.parse(text));
          } catch {
            return reject(new Error("The light's answer couldn't be read"));
          }
        });
      }
    );
    req.on("error", reject);
    req.end(sent);
  });
}

// The controller at `address`: its hardware address as `id`, its name, LEDs and seconds since it started, and the
// `state` it is in. Throws when what answers isn't WLED.
async function readLight(address, options) {
  const { state, info } = (await request(address, "/json/si", options)) ?? {};
  if (info?.brand !== "WLED" || !/^[\da-f]{12}$/i.test(info.mac) || !Array.isArray(state?.seg)) throw new Error(`What answers at ${address} isn't a WLED light`);
  return { id: info.mac.toLowerCase(), address, name: String(info.name ?? "").slice(0, 60), leds: Number(info.leds?.count) || 0, uptimeS: Number(info.uptime) || 0, state };
}

const sendState = (address, state) => request(address, "/json/state", { body: state });

// In every message: change at once, and don't pass it on to the lights this one is set to sync with, as each
// is told for itself.
const AT_ONCE = { tt: 0, udpn: { nn: true } };

const LENGTHS = {
  blink: () => 128,
  chase: () => (CHASE_BLOCK - 1) * 16,
  sweep: (leds) => Math.min(255, Math.round(leds * SWEEP_TAIL * 2)),
};

// The message that has the light last read as `state` play `rule`, as if it had begun `elapsedMs` ago, which keeps
// every light in step. Each segment is named, as a controller only offers the message to the ones selected in its
// own app. Its brightness is left as it was set there.
function playing(rule, { state, elapsedMs }) {
  const segment = {
    on: true,
    frz: false,
    fx: EFFECTS[rule.effect].fx,
    sx: wledSpeed(rule),
    pal: 0,
    col: [rgbOf(rule.colour), rgbOf(rule.to), [0, 0, 0]],
  };
  return {
    ...AT_ONCE,
    on: true,
    tb: Math.max(0, Math.round(elapsedMs)),
    // A playlist running on the controller would go on to its next entry over this.
    ...(state.pl > 0 ? { playlist: {} } : {}),
    seg: state.seg.map(({ id, len }) => ({ id, ...segment, ix: LENGTHS[rule.effect]?.(len) ?? 128 })),
  };
}

// The message that puts a light back as it was when it was read as `state`.
const restoring = ({ on, seg }) => ({ ...AT_ONCE, on, seg: seg.map(({ id, on: lit, frz, fx, sx, ix, pal, col }) => ({ id, on: lit, frz, fx, sx, ix, pal, col })) });

const OFF = { ...AT_ONCE, on: false };
const FLASH = { effect: "blink", colour: "#ffffff", to: "#000000", speed: 100 };

module.exports = { FLASH, OFF, playing, readLight, restoring, sendState };
