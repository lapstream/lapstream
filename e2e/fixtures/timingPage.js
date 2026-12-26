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
// What a timer listed has beyond its type and setup, unless a test says otherwise: not numbered, as a
// virtual one after the first is, not stopped by itself, and at no timing point.
const LISTED = { number: null, stopped: false, timingPoint: null };
// The virtual LapRF on the start/finish line, as race control's timers are listed.
const virtualTimer = (timerSlots = timerSlotsOf(BACKGROUNDS), receivers = receiversOf()) => ({
  key: "virtual",
  type: "virtual",
  address: null,
  role: "Start/finish line",
  setup: { timerSlots, receivers },
  ...LISTED,
  ...LAPRF_FIELDS,
});
// A LapRF at `address`, its backgrounds not measured.
const laprfTimer = (address, role = "Start/finish line") => ({
  key: `laprf ${address}`,
  type: "laprf",
  address,
  role,
  setup: { timerSlots: timerSlotsOf(BACKGROUNDS.map(() => null)), receivers: receiversOf() },
  ...LISTED,
  ...LAPRF_FIELDS,
});

// A timer of `type` at `address`, at its `shape`'s starting values, its `backgrounds` measured.
const measuredTimer = (type, address, shape, backgrounds) => {
  const setup = blankSetup(shape, { backgrounds });
  return {
    key: `${type} ${address}`,
    type,
    address,
    role: "Start/finish line",
    setup: { ...setup, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, measuredAtMs: Date.now() - 60_000 })) },
    ...LISTED,
    timerSlotFields: shape.timerSlotFields,
    receiverFields: shape.receiverFields,
    timerFields: shape.timerFields,
  };
};
// An FPVGate on a USB cable, a NaeTime timer at the address it comes with, and a RotorHazard timer.
const fpvgateTimer = () => measuredTimer("fpvgate", "192.168.7.1", FPVGATE_SHAPE, [33, 34, 31, 35, 32, 33, 34, 32]);
const naetimeTimer = () => measuredTimer("naetime", "192.168.1.4", NAETIME_SHAPE, [4100, 3950, 4020, 4210, 3890, 4005, 4130, 3970]);
const rotorhazardTimer = () => measuredTimer("rotorhazard", "192.168.1.20", ROTORHAZARD_SHAPE, [33, 35, 31, 36, 34, 32, 35, 33]);

// Race control's timers answered as `timers`, each read, at an event with no track map unless its
// `timingPoints` are given.
async function answerTimers(page, timers, timingPoints = null) {
  await page.route("**/api/race-control/timers", (route) => route.fulfill({ json: { data: { timers, timingPoints, measureMs: 5000 }, error: null } }));
}

module.exports = { STOPPED, RUNNING, answerSettings, answerTimers, fpvgateTimer, laprfTimer, naetimeTimer, receiversOf, rotorhazardTimer, timerSlotsOf, virtualTimer };
