// Whoever is entered in a format's view, in one discipline and no classes.
const enteredWith = (pilotIds) => ({ pilotIds, disciplines: [{ key: "out", name: null, pilotIds }], classes: [], classOf: {} });

// What the server answers for a format on the Format page, with every part the page reads: one with nothing in it, but for `parts`.
const formatView = (parts = {}) => ({
  eventId: 1,
  version: 1,
  undo: null,
  note: null,
  savedAt: null,
  ownTiming: false,
  graph: { nodes: {}, frames: [] },
  sessions: [],
  entered: enteredWith([]),
  categories: [],
  madeUpPilots: [],
  brackets: [],
  slotRaces: {},
  evaluation: { checks: [], runningOrder: { slots: [], repeats: [], next: null }, nodes: {} },
  ...parts,
});

module.exports = { enteredWith, formatView };
