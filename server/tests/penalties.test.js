const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

// Penalties (docs/design/judging-penalties.md): each event's list, the head judge upholding a
// flag with one, and the race director's tick in advisory mode.

const { run, raceStore } = scratchStore("penalties-");

// An event whose session runs one group judged `judging`, with a finished race in its slot
// and a pilot who flew three laps in it.
function judgedRace(name, judging = "advisory") {
  const event = raceStore.createEvent({ name });
  const session = raceStore.listSessions(event.id)[0];
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "Heat 1" });
  run("UPDATE heats SET finishedAt = '2026-10-10T12:00:00Z' WHERE id = @id", { id: heat.id });
  formatWithRaces(raceStore, event.id, session.id, [heat.id], { judging });
  const pilot = raceStore.createPilot({ name: `${name} pilot` });
  [21.5, 20.25, 22].forEach((lapTime, i) =>
    run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)", {
      pilotId: pilot.id,
      heatId: heat.id,
      lapTime,
      lapNumber: i + 1,
    })
  );
  return { event, session, heat, pilot };
}

function flag(race) {
  return raceStore.createJudgingEvent({
    eventId: race.event.id,
    sessionId: race.session.id,
    heatId: race.heat.id,
    pilotId: race.pilot.id,
    reason: "Missed gate",
    lapIdx: 2,
  });
}

test("an event's penalty list says what each one does", () => {
  const { event } = judgedRace("List");
  const cut = raceStore.createPenaltyType(event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  const crash = raceStore.createPenaltyType(event.id, { name: "Unsafe flying", kind: "dq", amount: 5 });
  assert.deepStrictEqual(
    raceStore.listPenaltyTypes(event.id).map(({ name, kind, amount, sortOrder }) => ({ name, kind, amount, sortOrder })),
    [
      { name: "Cut a gate", kind: "laps", amount: 1, sortOrder: 0 },
      { name: "Unsafe flying", kind: "dq", amount: null, sortOrder: 1 },
    ],
    "added to the end; a dq carries no amount"
  );

  assert.throws(() => raceStore.createPenaltyType(event.id, { name: "", kind: "laps", amount: 1 }), /needs a name/);
  assert.throws(() => raceStore.createPenaltyType(event.id, { name: "X", kind: "points" }), /Unknown kind/);
  assert.throws(() => raceStore.createPenaltyType(event.id, { name: "X", kind: "laps" }), /how many laps/);
  assert.throws(() => raceStore.createPenaltyType(event.id, { name: "X", kind: "seconds", amount: 1.5 }), /how many seconds/);
  assert.throws(() => raceStore.createPenaltyType(event.id, { name: "cut a GATE", kind: "lap" }), /already has a penalty/);

  assert.strictEqual(raceStore.updatePenaltyType(cut.id, { amount: 2 }).amount, 2);
  assert.strictEqual(raceStore.updatePenaltyType(crash.id, { name: "Unsafe flying" }).name, "Unsafe flying", "keeping its own name");
  raceStore.deletePenaltyType(crash.id);
  assert.deepStrictEqual(raceStore.listPenaltyTypes(event.id).map((t) => t.name), ["Cut a gate"]);
});

test("a race whose results are locked takes no penalty, and keeps the ones it has", () => {
  const race = judgedRace("Locked", "judged");
  const type = raceStore.createPenaltyType(race.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  const given = raceStore.confirmFlag(flag(race).id, { typeId: type.id });
  const late = flag(race);
  raceStore.setResultsLock(race.session.id, { locked: true });
  assert.throws(() => raceStore.confirmFlag(late.id, { typeId: type.id }), /results are locked/);
  assert.throws(() => raceStore.withdrawPenalty(given.id), /results are locked/);
  raceStore.setResultsLock(race.session.id, { locked: false });
  assert.ok(raceStore.withdrawPenalty(given.id).withdrawnAt);
});

test("upholding a flag gives its pilot a penalty in its race, and closes the flag", () => {
  const race = judgedRace("Confirm");
  const type = raceStore.createPenaltyType(race.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  const raised = flag(race);
  assert.deepStrictEqual(raceStore.underReviewPilotIds(race.heat.id), [String(race.pilot.id)]);

  const penalty = raceStore.confirmFlag(raised.id, { typeId: type.id, decidedBy: "Head judge" });
  assert.strictEqual(penalty.heatId, race.heat.id);
  assert.strictEqual(penalty.pilotId, race.pilot.id);
  assert.strictEqual(penalty.name, "Cut a gate");
  assert.strictEqual(penalty.amount, 1);
  assert.strictEqual(raceStore.getJudgingEvent(raised.id).status, "penalised");
  assert.deepStrictEqual(raceStore.underReviewPilotIds(race.heat.id), [], "decided, so no longer under review");

  raceStore.updatePenaltyType(type.id, { name: "Gate cut", amount: 3 });
  assert.deepStrictEqual(
    raceStore.listPenalties(race.heat.id).map(({ name, amount }) => ({ name, amount })),
    [{ name: "Cut a gate", amount: 1 }],
    "editing the list never rewrites a decision"
  );
});

test("a penalty must come from the race's own event", () => {
  const race = judgedRace("Own list");
  const other = judgedRace("Other list");
  const theirs = raceStore.createPenaltyType(other.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  assert.throws(() => raceStore.confirmFlag(flag(race).id, { typeId: theirs.id }), /this event's list/);
});

test("a struck lap names one the pilot flew, and keeps its time", () => {
  const race = judgedRace("Struck lap");
  const type = raceStore.createPenaltyType(race.event.id, { name: "Short cut", kind: "lap" });
  assert.throws(() => raceStore.confirmFlag(flag(race).id, { typeId: type.id }), /which of the pilot's laps/);
  assert.throws(() => raceStore.confirmFlag(flag(race).id, { typeId: type.id, lapNumber: 9 }), /which of the pilot's laps/);
  const penalty = raceStore.confirmFlag(flag(race).id, { typeId: type.id, lapNumber: 2 });
  assert.strictEqual(penalty.lapNumber, 2);
  assert.strictEqual(penalty.lapTimeMs, 20250);
});

test("withdrawing a penalty keeps it on the record and reopens its flag", () => {
  const race = judgedRace("Withdraw");
  const type = raceStore.createPenaltyType(race.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  const raised = flag(race);
  const penalty = raceStore.confirmFlag(raised.id, { typeId: type.id });

  assert.ok(raceStore.withdrawPenalty(penalty.id).withdrawnAt);
  assert.strictEqual(raceStore.getJudgingEvent(raised.id).status, "flagged");
  assert.deepStrictEqual(raceStore.underReviewPilotIds(race.heat.id), [String(race.pilot.id)]);
  assert.strictEqual(raceStore.listPenalties(race.heat.id).length, 1);
  assert.throws(() => raceStore.withdrawPenalty(penalty.id), /already withdrawn/);
  assert.throws(() => raceStore.setPenaltyEntered(penalty.id), /withdrawn/);
});

test("an advisory race's penalties are a check on its slot until the race director ticks them off", () => {
  const advisory = judgedRace("Advisory count", "advisory");
  const judged = judgedRace("Judged count", "judged");
  const toEnter = (race) =>
    raceStore.evaluateEventFormat(race.event.id).checks.find((check) => check.code === "penalties-to-enter" && check.heatId === race.heat.id)?.text ?? null;
  [advisory, judged].forEach((race) => {
    const type = raceStore.createPenaltyType(race.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
    raceStore.confirmFlag(flag(race).id, { typeId: type.id });
  });

  assert.match(toEnter(advisory), /1 penalty to enter/);
  assert.strictEqual(toEnter(judged), null, "a judged race's penalties are applied here, not entered in the timing system");

  const [penalty] = raceStore.listPenalties(advisory.heat.id);
  assert.ok(raceStore.setPenaltyEntered(penalty.id).enteredAt);
  assert.strictEqual(toEnter(advisory), null);
  assert.strictEqual(raceStore.setPenaltyEntered(penalty.id, false).enteredAt, null, "an untick puts it back");
  assert.match(toEnter(advisory), /1 penalty to enter/);
});

test("a race's results carry its penalties", () => {
  const race = judgedRace("Results");
  const type = raceStore.createPenaltyType(race.event.id, { name: "Cut a gate", kind: "laps", amount: 1 });
  raceStore.confirmFlag(flag(race).id, { typeId: type.id });
  assert.deepStrictEqual(
    raceStore.getHeatResults(race.heat.id).penalties.map(({ pilotName, name }) => ({ pilotName, name })),
    [{ pilotName: "Results pilot", name: "Cut a gate" }]
  );
});
