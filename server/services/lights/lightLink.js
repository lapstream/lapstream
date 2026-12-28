"use strict";

const { FLASH, OFF, playing, readLight, restoring, sendState } = require("./wled");

const FLASH_MS = 3000;

// The connection to one light, `{ id, address }`. `wanted()` is what it should be playing, `{ rule, sinceMs }`, or
// null for a light Lapstream leaves alone. Nothing here throws or is waited for: a light that doesn't answer is
// told again once it does. `onRead(light)` is given what it says of itself each time it is asked.
//   - `play()` tells it what is wanted, unless it was told that already;
//   - `check()` asks whether it is still there, and tells it again if it has been away or has restarted;
//   - `flash()` flashes it, then puts it back; and `off()` turns it off.
function createLightLink({ id, address, clock, wanted, onRead }) {
  let read = null;
  let told = null;
  let heardAtMs = null;
  let failed = false;
  let playWaiting = false;
  let turn = Promise.resolve();
  let flashing = false;
  let cancelFlash = () => {};

  // Does `job` once those before it are done, as a controller takes one request at a time.
  const inTurn = (job) => {
    turn = turn.then(job).then(
      () => {
        failed = false;
        heardAtMs = clock.now();
      },
      () => {
        failed = true;
        told = null;
      }
    );
    return turn;
  };

  async function ask() {
    const light = await readLight(address);
    if (light.id !== id) throw new Error(`Another light has the address ${address}`);
    // It starts up showing its own colours.
    if (failed || (read && light.uptimeS < read.uptimeS)) told = null;
    read = light;
    onRead(light);
  }

  async function tell() {
    const want = wanted();
    if (!want) return;
    const key = JSON.stringify(want);
    if (key === told) return;
    if (!read) await ask();
    await sendState(address, playing(want.rule, { state: read.state, elapsedMs: clock.now() - want.sinceMs }));
    told = key;
  }

  // Over a flash too: the race matters more.
  function play() {
    if (playWaiting) return turn;
    playWaiting = true;
    return inTurn(() => {
      playWaiting = false;
      endFlash();
      return tell();
    });
  }

  const check = () =>
    inTurn(async () => {
      await ask();
      if (!flashing) await tell();
    });

  function endFlash() {
    cancelFlash();
    flashing = false;
  }

  // What to put back is what it showed before the first of several flashes.
  let before = null;
  function flash() {
    return inTurn(async () => {
      await ask();
      if (!flashing) before = read.state;
      endFlash();
      flashing = true;
      await sendState(address, playing(FLASH, { state: before, elapsedMs: 0 }));
      told = null;
      cancelFlash = clock.schedule(() => {
        flashing = false;
        if (wanted()) play();
        else inTurn(() => sendState(address, restoring(before)));
      }, FLASH_MS);
    });
  }

  const off = () =>
    inTurn(() => {
      endFlash();
      told = null;
      return sendState(address, OFF);
    });

  return { address, play, check, flash, off, status: () => ({ answering: heardAtMs === null && !failed ? null : !failed, heardAtMs }) };
}

module.exports = { createLightLink };
