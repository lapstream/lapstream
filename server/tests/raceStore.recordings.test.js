const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");

const { raceStore } = scratchStore("recordings-store-");

function makeEvent() {
  return raceStore.createEvent({ name: `Recordings Event ${Date.now()}-${Math.random()}`, isActive: true });
}

test("createRecording/getActiveRecording round-trip, and getActiveRecording sees only in-progress rows", () => {
  const event = makeEvent();
  const startedAtMs = Date.now();

  const created = raceStore.createRecording({
    eventId: event.id,
    sessionId: null,
    roundLabel: "3",
    heatLabel: "Heat 2",
    startedAtMs,
    fileName: "2026-09-11_143205_event-heat2.mp4",
    filePath: `race-recordings/${event.id}/2026-09-11_143205_event-heat2.mp4`,
    status: "recording",
  });

  assert.ok(created?.id, "createRecording should return the new row");
  assert.strictEqual(created.status, "recording");
  assert.strictEqual(created.startedAtMs, startedAtMs);

  const active = raceStore.getActiveRecording(event.id);
  assert.strictEqual(active?.id, created.id, "the in-progress recording should be the active one");

  raceStore.updateRecording(created.id, { status: "complete", endedAtMs: startedAtMs + 60000 });

  assert.ok(
    !raceStore.getActiveRecording(event.id),
    "a completed recording is no longer the active one"
  );

  const fetched = raceStore.getRecording(created.id);
  assert.strictEqual(fetched.status, "complete");
  assert.strictEqual(fetched.endedAtMs, startedAtMs + 60000);
});

test("updateRecording marks an abort without disturbing other fields", () => {
  const event = makeEvent();
  const created = raceStore.createRecording({
    eventId: event.id,
    startedAtMs: Date.now(),
    fileName: "abort-test.mp4",
    status: "recording",
  });

  const updated = raceStore.updateRecording(created.id, { hadAbort: true });
  assert.strictEqual(updated.hadAbort, 1);
  assert.strictEqual(updated.status, "recording", "unrelated fields are untouched");
});

test("listRecordings filters by event and orders newest first", () => {
  const event = makeEvent();
  const other = makeEvent();

  const first = raceStore.createRecording({ eventId: event.id, startedAtMs: 1000, fileName: "a.mp4" });
  const second = raceStore.createRecording({ eventId: event.id, startedAtMs: 2000, fileName: "b.mp4" });
  raceStore.createRecording({ eventId: other.id, startedAtMs: 1500, fileName: "c.mp4" });

  const list = raceStore.listRecordings({ eventId: event.id });
  assert.deepStrictEqual(
    list.map((r) => r.id),
    [second.id, first.id],
    "newest recording first, scoped to the requested event"
  );
});

test("createJudgingEvent stores recordingId and markerOffsetMs", () => {
  const event = makeEvent();
  const pilot = raceStore.createPilot({ name: "Recording Marker Pilot" });
  const recording = raceStore.createRecording({
    eventId: event.id,
    startedAtMs: 100000,
    fileName: "marker-test.mp4",
  });

  const flag = raceStore.createJudgingEvent({
    eventId: event.id,
    pilotId: pilot.id,
    timestamp: 112000,
    reason: "Missed Gate",
    recordingId: recording.id,
    markerOffsetMs: 12000,
  });

  assert.strictEqual(flag.recordingId, recording.id);
  assert.strictEqual(flag.markerOffsetMs, 12000);

  const fetched = raceStore.getJudgingEvent(flag.id);
  assert.strictEqual(fetched.recordingId, recording.id);
  assert.strictEqual(fetched.markerOffsetMs, 12000);
});

test("createJudgingEvent leaves recordingId/markerOffsetMs null when there is no active recording", () => {
  const event = makeEvent();
  const pilot = raceStore.createPilot({ name: "No Recording Pilot" });

  const flag = raceStore.createJudgingEvent({
    eventId: event.id,
    pilotId: pilot.id,
    timestamp: Date.now(),
    reason: "Off-course",
  });

  assert.strictEqual(flag.recordingId, null);
  assert.strictEqual(flag.markerOffsetMs, null);
});
