"use strict";

// The demo's made-up pilots and teams, read by services/demoEvent.js, which makes them, by
// routes/demo.js, which gives the pilots their headshots, and by e2e/renderDemoImages.js, which
// draws the teams' logos. Nothing here is anyone real.

const TEAMS = [
  { name: "Ridgeback Racing", color: "#e4572e", logo: "team-ridgeback.png" },
  { name: "Gale Force", color: "#2e86de", logo: "team-gale-force.png" },
  { name: "Lowflyers", color: "#43aa8b", logo: "team-lowflyers.png" },
  { name: "Night Owls", color: "#9b5de5", logo: "team-night-owls.png" },
];

const PILOTS = [
  { callsign: "Afterburn", team: 0 },
  { callsign: "Bandit", team: 1 },
  { callsign: "Comet", team: 2 },
  { callsign: "Drift", team: 3 },
  { callsign: "Ember", team: 0 },
  { callsign: "Flux", team: 1 },
  { callsign: "Glider", team: 2 },
  { callsign: "Havoc", team: 3 },
  { callsign: "Isobar", team: 0 },
  { callsign: "Jinx", team: 1 },
  { callsign: "Kestrel", team: 2 },
  { callsign: "Lumen", team: 3 },
];

// A pilot's headshot file in server/assets/demo-headshots.
const headshotFile = (callsign) => `${callsign.toLowerCase()}.png`;

module.exports = { TEAMS, PILOTS, headshotFile };
