"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { FREE_TRIES, LONGEST_WAIT_MS, FORGET_MS, createSignInLimit } = require("../services/signInLimit");

const wrong = async () => {
  throw Object.assign(new Error("That password isn't right"), { code: "WRONG_PASSWORD" });
};
const right = async () => "signed in";

// A limit on a clock the test moves, and what a try from a device came to: "signed in" or its error's code.
function limited() {
  let atMs = 1_000_000;
  const limit = createSignInLimit({ now: () => atMs });
  return {
    pass: (ms) => (atMs += ms),
    tryIt: (device, signIn) => limit.trying(device, signIn).catch((error) => error.code),
  };
}

async function guessUntilWaiting({ tryIt }, device) {
  for (let i = 0; i < FREE_TRIES; i += 1) assert.strictEqual(await tryIt(device, wrong), "WRONG_PASSWORD");
  assert.strictEqual(await tryIt(device, right), "TOO_MANY_TRIES");
}

test("after a few wrong passwords a device waits, even with the right one, and another device doesn't", async () => {
  const limit = limited();
  await guessUntilWaiting(limit, "a");
  assert.strictEqual(await limit.tryIt("b", right), "signed in");
  limit.pass(LONGEST_WAIT_MS);
  assert.strictEqual(await limit.tryIt("a", right), "signed in");
});

test("signing in between guesses doesn't start the count again", async () => {
  const limit = limited();
  await guessUntilWaiting(limit, "a");
  limit.pass(LONGEST_WAIT_MS);
  assert.strictEqual(await limit.tryIt("a", right), "signed in");
  assert.strictEqual(await limit.tryIt("a", wrong), "WRONG_PASSWORD");
  assert.strictEqual(await limit.tryIt("a", wrong), "TOO_MANY_TRIES");
});

test("guesses sent all at once don't each get past, and right passwords never count", async () => {
  const limit = limited();
  const answers = await Promise.all(Array.from({ length: FREE_TRIES * 4 }, () => limit.tryIt("a", wrong)));
  assert.strictEqual(answers.filter((answer) => answer === "WRONG_PASSWORD").length, FREE_TRIES);
  for (let i = 0; i < FREE_TRIES * 4; i += 1) assert.strictEqual(await limit.tryIt("b", right), "signed in");
});

test("the wrong ones are forgotten in time", async () => {
  const limit = limited();
  await guessUntilWaiting(limit, "a");
  limit.pass(FORGET_MS + 1);
  await guessUntilWaiting(limit, "a");
});
