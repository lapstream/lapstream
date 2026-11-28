"use strict";

// The demo's made-up pilots and teams, read by services/demoEvent.js, which makes them, by
// routes/demo.js, which gives the pilots their headshots, and by e2e/renderDemoImages.js, which
// draws the teams' logos. Nothing here is anyone real.
//
// A pilot's `paceMs` is the centre of their lap time on the demo track.

const TEAMS = [
  { name: "Ridgeback Racing", color: "#e4572e", logo: "team-ridgeback.png" },
  { name: "Gale Force", color: "#2e86de", logo: "team-gale-force.png" },
  { name: "Lowflyers", color: "#43aa8b", logo: "team-lowflyers.png" },
  { name: "Night Owls", color: "#9b5de5", logo: "team-night-owls.png" },
];

const PILOTS = [
  { callsign: "Afterburn", team: 0, paceMs: 31800 },
  { callsign: "Bandit", team: 1, paceMs: 33600 },
  { callsign: "Comet", team: 2, paceMs: 32400 },
  { callsign: "Drift", team: 3, paceMs: 35400 },
  { callsign: "Ember", team: 0, paceMs: 34200 },
  { callsign: "Flux", team: 1, paceMs: 32100 },
  { callsign: "Glider", team: 2, paceMs: 36600 },
  { callsign: "Havoc", team: 3, paceMs: 33000 },
  { callsign: "Isobar", team: 0, paceMs: 37800 },
  { callsign: "Jinx", team: 1, paceMs: 34800 },
  { callsign: "Kestrel", team: 2, paceMs: 33300 },
  { callsign: "Lumen", team: 3, paceMs: 35700 },
];

// A pilot's headshot file in server/assets/demo-headshots.
const headshotFile = (callsign) => `${callsign.toLowerCase()}.png`;

module.exports = { TEAMS, PILOTS, headshotFile };
