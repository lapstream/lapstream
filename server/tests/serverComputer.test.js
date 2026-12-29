"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { isServerComputer, networkAddresses } = require("../services/serverComputer");

const interfaces = () => ({
  loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
  wifi: [{ address: "192.0.2.10", family: "IPv4", internal: false }, { address: "fe80::1", family: "IPv6", internal: false }],
  timer: [{ address: "198.51.100.4", family: "IPv4", internal: false }],
  unplugged: [{ address: "169.254.8.8", family: "IPv4", internal: false }],
});

test("the server's computer is known by any of its own addresses", () => {
  const isIt = (address) => isServerComputer(address, interfaces);
  for (const own of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "192.0.2.10", "::ffff:192.0.2.10", "fe80::1%12"]) assert.ok(isIt(own), own);
  for (const other of ["192.0.2.11", "::ffff:192.0.2.1", "fe80::2", "", undefined]) assert.ok(!isIt(other), String(other));
});

test("other computers are given its address on each network it is on, and none it gave itself", () => {
  assert.deepStrictEqual(networkAddresses(interfaces), ["192.0.2.10", "198.51.100.4"]);
});
