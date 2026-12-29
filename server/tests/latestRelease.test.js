const test = require("node:test");
const assert = require("node:assert");
const { manualClock } = require("../services/clock");
const { createLatestRelease } = require("../services/latestRelease");

const HOUR_MS = 3600_000;

// The latest release as read with GitHub answering `answer.tag`, or not at all while it is null.
function onGitHub(t, tag) {
  const answer = { tag };
  const github = t.mock.method(globalThis, "fetch", async () => {
    if (answer.tag === null) throw new TypeError("fetch failed");
    return { json: async () => ({ tag_name: answer.tag }) };
  });
  const clock = manualClock(0);
  const later = (ms) => clock.runUntil(clock.now() + ms);
  return { answer, later, asked: () => github.mock.callCount(), read: createLatestRelease({ clock }).read };
}

test("GitHub is asked for the latest release once a day, however many pages read it", async (t) => {
  const { answer, asked, later, read } = onGitHub(t, "v1.2.0");
  assert.strictEqual(asked(), 0, "not until something reads it");
  const [first] = await Promise.all([read(), read()]);
  assert.strictEqual(first.version, "1.2.0");
  assert.match(first.url, /^https:\/\/github\.com\/.*v1\.2\.0$/);
  answer.tag = "v1.3.0";
  later(HOUR_MS);
  assert.strictEqual((await read()).version, "1.2.0");
  assert.strictEqual(asked(), 1);
  later(24 * HOUR_MS);
  assert.strictEqual((await read()).version, "1.3.0");
});

test("with no internet the latest release isn't known, and it is asked for again later the same day", async (t) => {
  const { answer, asked, later, read } = onGitHub(t, null);
  assert.strictEqual(await read(), null);
  assert.strictEqual(await read(), null);
  assert.strictEqual(asked(), 1, "not at every read");
  answer.tag = "v1.2.0";
  later(2 * HOUR_MS);
  assert.strictEqual((await read()).version, "1.2.0");
});

test("an answer that names no release, such as GitHub's refusal, is no release", async (t) => {
  const { answer, later, read } = onGitHub(t, undefined);
  assert.strictEqual(await read(), null);
  answer.tag = "v1.2.0/../../elsewhere";
  later(2 * HOUR_MS);
  assert.strictEqual(await read(), null);
});
