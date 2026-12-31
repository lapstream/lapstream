// What the Timing page is given in a test or for a picture: the settings, answered here and never
// sent on, and race control's timers as the server lists them.
const { FPVGATE_SHAPE, LAPRF_SHAPE, NAETIME_SHAPE, ROTORHAZARD_SHAPE, blankSetup } = require("../../server/services/timing/timerSetup");

// The settings route answered here: `over` on top of the server's own, for an active event unless it
// says otherwise, and every POST merged in and kept in `saved`.
async function answerSettings(page, over, saved = []) {
  let settings = null;
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "POST") {
      const sent = route.request().postDataJSON();
      saved.push(sent);
      settings = { ...settings, ...sent };
    } else {
      settings = { ...(await (await route.fetch()).json()).data, eventId: 1, ...over };
    }
    await route.fulfill({ json: { data: settings, error: null } });
  });
  return saved;
}

const STOPPED = { sourceEnabled: false, sourcePaused: false };
const RUNNING = { sourceEnabled: true, sourcePaused: false };
const BACKGROUNDS = [843, 969, 908, 909, 859, 954, 1009, 947];

// Eight timer slots in use at a threshold of 800, with these backgrounds, timer slot 1's measured
// at `measuredAtMs`.
const timerSlotsOf = (backgrounds, measuredAtMs = null) => backgrounds.map((background, idx) => ({ inUse: true, threshold: 800, background, measuredAtMs: idx === 0 ? measuredAtMs : null }));
// A LapRF's eight receivers, one for each timer slot, at these gains (null for the timer's own).
const receiversOf = (gains = Array(8).fill(null)) => gains.map((gain) => ({ gain }));
const LAPRF_FIELDS = { timerSlotFields: LAPRF_SHAPE.timerSlotFields, receiverFields: LAPRF_SHAPE.receiverFields, timerFields: LAPRF_SHAPE.timerFields };
// What a timer listed has beyond its type and setup, unless a test says otherwise: not stopped by itself, at no
// timing point, with no ID of its own, and measured at the gain it has.
const LISTED = { measureAgain: false, stopped: false, timingPoint: null, reportedId: null, willTakeId: false };
// One of your timers of each type, as an event names it.
const YOURS = {
  laprf: { id: 1, name: "LapRF 1", type: "laprf", address: "192.168.1.10" },
  rotorhazard: { id: 2, name: "RotorHazard timer 1", type: "rotorhazard", address: "192.168.1.20" },
  fpvgate: { id: 3, name: "FPVGate 1", type: "fpvgate", address: "192.168.7.1" },
  naetime: { id: 4, name: "NaeTime timer 1", type: "naetime", address: "192.168.1.4" },
};
const listedAs = (timer) => ({ key: `timer ${timer.id}`, ...timer });

// Your timers answered as `timers`, each at no event unless it gives its `events`, the next of each type numbered 1.
async function answerYourTimers(page, timers = []) {
  const types = Object.fromEntries(Object.entries(YOURS).map(([type, { name }]) => [type, { nextName: name, givesId: type === "fpvgate" }]));
  const listed = timers.map((timer) => ({ reportedId: null, nameTyped: true, events: [], ...timer }));
  await page.route("**/api/timers", (route) => route.fulfill({ json: { data: { timers: listed, types }, error: null } }));
}

// The list at `path` answered as `first`, each change to it kept in the list returned, as `[method, path, body]`, the path from after
// `path`: `onChange(change)` gives what is answered after it.
async function answerChanging(page, path, first, onChange) {
  const changes = [];
  let listed = first;
  await page.route(`**${path}**`, (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      changes.push([request.method(), request.url().split(path)[1], request.postDataJSON()]);
      listed = onChange(changes.at(-1));
    }
    return route.fulfill({ json: { data: listed, error: null } });
  });
  return changes;
}

const DEFAULT_PROFILE = { id: 1, name: "Default", inUse: true, otherEvents: [], customThresholds: 0 };
// The profiles, the one an event starts on unless they are given.
const answerProfiles = (page, profiles = [DEFAULT_PROFILE], onChange = () => profiles) => answerChanging(page, "/api/timer-profiles", profiles, onChange);

const NO_CUSTOM_THRESHOLDS = { pilots: [], alike: null, approximateOn: [] };
// The pilots' custom thresholds, as GET /api/custom-thresholds gives them.
const answerCustomThresholds = (page, list = NO_CUSTOM_THRESHOLDS, onChange = () => list) => answerChanging(page, "/api/custom-thresholds", list, onChange);

// The virtual LapRF on the start/finish line, as race control's timers are listed.
const virtualTimer = (timerSlots = timerSlotsOf(BACKGROUNDS), receivers = receiversOf()) => ({
  key: "virtual",
  id: null,
  name: "Virtual LapRF",
  type: "virtual",
  address: null,
  role: "Start/finish line",
  setup: { timerSlots, receivers },
  ...LISTED,
  ...LAPRF_FIELDS,
});
// Your LapRF, its backgrounds not measured.
const laprfTimer = (role = "Start/finish line") => ({
  ...listedAs(YOURS.laprf),
  role,
  setup: { timerSlots: timerSlotsOf(BACKGROUNDS.map(() => null)), receivers: receiversOf() },
  ...LISTED,
  ...LAPRF_FIELDS,
});

// Your timer of `type`, at its `shape`'s starting values, its `backgrounds` measured.
const measuredTimer = (type, shape, backgrounds) => {
  const setup = blankSetup(shape, { backgrounds });
  return {
    ...listedAs(YOURS[type]),
    role: "Start/finish line",
    setup: { ...setup, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, measuredAtMs: Date.now() - 60_000 })) },
    ...LISTED,
    timerSlotFields: shape.timerSlotFields,
    receiverFields: shape.receiverFields,
    timerFields: shape.timerFields,
  };
};
// An FPVGate on a USB cable, a NaeTime timer at the address it comes with, and a RotorHazard timer.
const fpvgateTimer = () => ({ ...measuredTimer("fpvgate", FPVGATE_SHAPE, [33, 34, 31, 35, 32, 33, 34, 32]), willTakeId: true });
const naetimeTimer = () => measuredTimer("naetime", NAETIME_SHAPE, [4100, 3950, 4020, 4210, 3890, 4005, 4130, 3970]);
const rotorhazardTimer = () => measuredTimer("rotorhazard", ROTORHAZARD_SHAPE, [33, 35, 31, 36, 34, 32, 35, 33]);

// Race control's timers answered as `timers`, each read, at an event with no track map unless its
// `timingPoints` are given, their levels those of the profile `profileOf()` gives as each is read.
async function answerTimers(page, timers, timingPoints = null, profileOf = () => DEFAULT_PROFILE.id) {
  await page.route("**/api/race-control/timers", (route) => route.fulfill({ json: { data: { timers, profile: profileOf(), timingPoints, measureMs: 5000 }, error: null } }));
}

module.exports = { STOPPED, RUNNING, YOURS, DEFAULT_PROFILE, answerCustomThresholds, answerProfiles, answerSettings, answerTimers, answerYourTimers, fpvgateTimer, laprfTimer, naetimeTimer, receiversOf, rotorhazardTimer, timerSlotsOf, virtualTimer };
