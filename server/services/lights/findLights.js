"use strict";

const os = require("os");
const { readLight } = require("./wled");

// Finding the WLED lights on the network, by asking every address near this computer's own. WLED also announces
// itself (mDNS), but many venues' Wi-Fi doesn't pass that on.

const AT_ONCE = 64;
// A light on Wi-Fi that is asleep takes most of a second to answer.
const ANSWER_WITHIN_MS = 1500;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

// The addresses beside each of this computer's own on a private network: the 254 that share its first three
// numbers, as a venue's router gives out. Never those of a public one.
function nearbyAddresses(interfaces = os.networkInterfaces()) {
  const own = Object.values(interfaces).flat().filter(({ family, internal, address }) => family === "IPv4" && !internal && PRIVATE.test(address));
  const networks = new Set(own.map(({ address }) => address.slice(0, address.lastIndexOf("."))));
  return [...networks].flatMap((network) => Array.from({ length: 254 }, (_, idx) => `${network}.${idx + 1}`));
}

// The lights that answer at any of `addresses`, as readLight gives them.
async function findLights(addresses) {
  const waiting = [...addresses];
  const found = [];
  const ask = async () => {
    while (waiting.length) {
      const light = await readLight(waiting.shift(), { withinMs: ANSWER_WITHIN_MS }).catch(() => null);
      if (light) found.push(light);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, ask));
  return found;
}

module.exports = { findLights, nearbyAddresses };
