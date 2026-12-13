const { formatWithRaces } = require("./formatFixture");
const { testEvent } = require("./testHarness");

// Puts a race on the live feed of a server from bootServer(): a new heat in the active session,
// judged `judging` on its format group, running, with `pilots` ({ id, mhz }) flying in it. That
// is what a flag is about (services/flagWindow.js). `raceStore` is passed in, as to
// formatWithRaces, so this file loads nothing before bootServer has set the database path.
// Returns the heat.
function runningRace(server, raceStore, { judging = "advisory", pilots }) {
  const event = testEvent(raceStore);
  const session = raceStore.getActiveSession(event.id);
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: `Heat ${judging}` });
  formatWithRaces(raceStore, event.id, session.id, [heat.id], judging === "off" ? {} : { judging });
  server.normalizedStore.setState({
    session: { heatDbId: heat.id, inProgress: true, finished: false, judging },
    pilots: pilots.map(({ id, mhz = null }) => ({ id: String(id), name: `Pilot ${id}`, videoFrequency: mhz })),
  });
  return heat;
}

module.exports = { runningRace };
