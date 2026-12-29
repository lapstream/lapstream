const test = require("node:test");
const assert = require("node:assert");
const { feedFor } = require("../services/feedView");

const flag = (id, createdBySessionId) => ({ id, pilotId: 7, status: "flagged", createdBy: `Judge ${createdBySessionId}`, createdBySessionId });
const message = {
  status: { ageMs: 0 },
  normalized: { pilots: [], derived: { underReview: ["7"], boards: {}, judgingQueueAll: [flag(1, 10), flag(2, 11)] } },
};

test("an open connection gets no judging queue, but keeps who is under review", () => {
  const { derived } = feedFor(message, null).normalized;
  assert.strictEqual("judgingQueueAll" in derived, false);
  assert.deepStrictEqual(derived.underReview, ["7"]);
  assert.deepStrictEqual(derived.boards, {});
});

test("a judge gets only the flags their own sign-in raised, marked as theirs", () => {
  const { judgingQueueAll } = feedFor(message, { id: 10, level: "judge" }).normalized.derived;
  assert.deepStrictEqual(judgingQueueAll, [{ id: 1, pilotId: 7, status: "flagged", createdBy: "Judge 10", mine: true }]);
});

test("the head judge and an admin get every flag, theirs marked, without session ids", () => {
  for (const level of ["headJudge", "admin"]) {
    const { judgingQueueAll } = feedFor(message, { id: 11, level }).normalized.derived;
    assert.deepStrictEqual(judgingQueueAll.map((f) => [f.id, f.mine]), [[1, false], [2, true]], level);
    assert.ok(judgingQueueAll.every((f) => !("createdBySessionId" in f)), level);
  }
});

test("a message without the queue goes out unchanged", () => {
  const statusOnly = { status: { ageMs: 5 } };
  assert.strictEqual(feedFor(statusOnly, null), statusOnly);
  assert.strictEqual(message.normalized.derived.judgingQueueAll.length, 2, "the original isn't changed");
});

test("race control's status goes to every sign-in for the race bar, and never to an open connection", () => {
  const withRace = { status: { ageMs: 0 }, normalized: { pilots: [], raceControl: { state: "staged" }, derived: {} } };
  assert.strictEqual("raceControl" in feedFor(withRace, null).normalized, false);
  assert.deepStrictEqual(feedFor(withRace, null).normalized.pilots, []);
  assert.deepStrictEqual(feedFor(withRace, { id: 10, level: "judge" }).normalized.raceControl, { state: "staged" });
  const both = { ...withRace, normalized: { ...withRace.normalized, derived: message.normalized.derived } };
  assert.strictEqual("raceControl" in feedFor(both, null).normalized, false);
  assert.strictEqual("judgingQueueAll" in feedFor(both, null).normalized.derived, false);
  assert.deepStrictEqual(feedFor(both, { id: 11, level: "admin" }).normalized.raceControl, { state: "staged" });
});

test("only an admin sees the errors' text and the paths of files; everyone sees that something failed", () => {
  const failed = {
    status: { state: "error", lastError: "ENOENT C:/private/frame.json" },
    normalized: {
      status: { state: "error", lastError: "ENOENT C:/private/frame.json" },
      meta: { adapterMeta: { path: "C:/private/frame.json", producedAt: 5 } },
      derived: { boards: {}, recording: { state: "error", error: "spawn C:/private/ffmpeg.exe ENOENT" }, speech: { listening: 1, file: "C:/private/speech.txt", lines: [] } },
    },
  };
  for (const session of [null, { id: 10, level: "judge" }, { id: 11, level: "headJudge" }]) {
    const seen = feedFor(failed, session);
    assert.doesNotMatch(JSON.stringify(seen), /private/);
    assert.deepStrictEqual([seen.status.state, seen.normalized.status.state, seen.normalized.derived.recording.state], ["error", "error", "error"]);
    assert.strictEqual(seen.normalized.meta.adapterMeta.producedAt, 5);
    assert.strictEqual(seen.normalized.derived.speech.listening, 1);
  }
  assert.strictEqual(feedFor(failed, { id: 12, level: "admin" }), failed);
});
