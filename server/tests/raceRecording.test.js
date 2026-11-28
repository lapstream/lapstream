const test = require("node:test");
const assert = require("node:assert");
const createRaceRecordingService = require("../services/raceRecording");

// Recording switched on, with an ffmpeg path that is no real executable: a probe fails at
// once with ENOENT, which is how these tests see whether ffmpeg was run at all.
const RECORDING_ON = {
  recordingEnabled: true,
  recordingFfmpegPath: "not-a-real-ffmpeg-for-tests",
  recordingInputArgs: "-f dshow -i video=x",
};

// A service whose store fails the test if a recording is ever created.
function createService() {
  return createRaceRecordingService({
    raceStore: {
      createRecording() {
        throw new Error("no recording should be created");
      },
      updateRecording() {},
    },
  });
}

test("recording switched on at an event without judging runs no ffmpeg", async () => {
  const service = createService();
  await service.applySettings(RECORDING_ON);
  const status = service.getStatus();
  assert.strictEqual(status.state, "no-judging");
  assert.strictEqual(status.judgingEvent, false);
  assert.strictEqual(status.error, null);
});

test("judging switched on probes ffmpeg, and switched off forgets the result", async () => {
  const service = createService();
  await service.applySettings(RECORDING_ON);

  await service.setJudgingEvent(true);
  let status = service.getStatus();
  assert.strictEqual(status.state, "error");
  assert.match(status.error, /ENOENT/);

  await service.setJudgingEvent(false);
  status = service.getStatus();
  assert.strictEqual(status.state, "no-judging");
  assert.strictEqual(status.error, null);
});

test("recording switched off at a judging event reads off", async () => {
  const service = createService();
  await service.setJudgingEvent(true);
  await service.applySettings({ ...RECORDING_ON, recordingEnabled: false });
  assert.strictEqual(service.getStatus().state, "off");
  assert.strictEqual(service.getStatus().error, null);
});

test("no race is recorded at an event without judging", async () => {
  const service = createService();
  await service.applySettings(RECORDING_ON);
  assert.strictEqual(await service.startRecording({ eventId: 1 }), null);
});
