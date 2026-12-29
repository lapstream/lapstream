"use strict";

// Slows down guessing passwords (docs/design/logins.md, "Wrong passwords"): after a few wrong ones a
// device waits before each further try, longer every time. Per device and never per level, or a stranger
// could keep the race director out by guessing badly. Kept in memory: a restart forgets it.

const FREE_TRIES = 5;
const FIRST_WAIT_MS = 5 * 1000;
// Short enough that a judge who has forgotten the password isn't shut out of a race.
const LONGEST_WAIT_MS = 60 * 1000;
const FORGET_MS = 15 * 60 * 1000;

const waitAfter = (wrong) => (wrong < FREE_TRIES ? 0 : Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (wrong - FREE_TRIES)));

function tooMany(waitMs) {
  const seconds = Math.ceil(waitMs / 1000);
  const message = `Too many wrong passwords from this device. Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
  return Object.assign(new Error(message), { status: 429, code: "TOO_MANY_TRIES" });
}

function createSignInLimit({ now = Date.now } = {}) {
  const devices = new Map();

  function entryFor(device) {
    devices.forEach((entry, key) => now() - entry.lastMs > FORGET_MS && devices.delete(key));
    if (!devices.has(device)) devices.set(device, { wrong: 0, untilMs: 0, lastMs: now() });
    return devices.get(device);
  }

  return {
    // Runs `signIn` for `device` and answers as it does, or refuses while the device has to wait. A right
    // password doesn't clear the wrong ones, or a judge could sign in between guesses at the admin's.
    async trying(device, signIn) {
      const entry = entryFor(device);
      if (now() < entry.untilMs) throw tooMany(entry.untilMs - now());
      // Counted as wrong until it is known, so tries sent all at once don't each get past.
      entry.wrong += 1;
      entry.lastMs = now();
      entry.untilMs = now() + waitAfter(entry.wrong);
      let wrong = false;
      try {
        return await signIn();
      } catch (error) {
        wrong = error.code === "WRONG_PASSWORD";
        throw error;
      } finally {
        if (!wrong) {
          entry.wrong -= 1;
          entry.untilMs = 0;
        }
      }
    },
  };
}

module.exports = { FREE_TRIES, LONGEST_WAIT_MS, FORGET_MS, createSignInLimit };
