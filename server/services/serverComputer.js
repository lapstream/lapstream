"use strict";

const os = require("node:os");

// An address as Node may give it, plain: an IPv4 one without its IPv6 wrapping, and no network's name after it.
const plain = (address) => String(address ?? "").replace(/^::ffff:/i, "").replace(/%.*$/, "").toLowerCase();

const isLoopback = (address) => address === "::1" || address.startsWith("127.");

// Whether a request from `address` came from the computer the server runs on. Its own addresses on the network
// count too, as its browser may have the page open by the link meant for other devices.
function isServerComputer(address, interfaces = os.networkInterfaces) {
  const from = plain(address);
  return isLoopback(from) || Object.values(interfaces()).flat().some((own) => plain(own.address) === from);
}

module.exports = { isServerComputer };
