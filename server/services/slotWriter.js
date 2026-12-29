"use strict";

// Sets the timer slots of a timer with an `enter` and an `exit` level, FPVGate and RotorHazard's
// receivers, for its driver.
// All that is waiting to go is sent together, one request at a time: a request for each change, 14 at
// once at a six-pilot race's staging, left some unanswered by an FPVGate after three seconds, where
// one for them all is confirmed within 0.12 (docs/design/race-log.md). It also keeps an older
// change from landing after a newer one.

// How long a driver gives a request to be answered.
const ANSWER_WITHIN_MS = 3000;
// A request with no answer is sent again, as the LapRF driver's records are.
const SENDS = 2;

// The timers' own `slot` (0-based) for the driver interface's `timerSlot` (1-based, as every driver's
// is), both naming one timer slot.
const slotOf = (timerSlot) => timerSlot - 1;
const timerSlotOf = (slot) => slot + 1;

// The `exit` that goes with `enter`: `percent` below it, rounded down, and at least one level
// below, as the timer takes no `enter` that isn't above its `exit`.
const exitOf = (enter, percent) => Math.min(enter - 1, Math.floor((enter * (100 - percent)) / 100));

// Whether a timer slot's setup as the timer has it (`got`) is what was sent it (`wanted`,
// undefined for a timer slot the timer isn't meant to have, which was sent nothing).
const isAsSent = (wanted, got) => Object.entries(wanted ?? {}).every(([field, value]) => got[field] === value);

// The body of the request for a batch (createWaiting's `take`), each value as last `wanted`. A gain needs
// a timer slot beside it, or it is refused, so alone it goes with slot 0 and nothing to change on it.
function bodyOf({ changes, gain }, wanted, wantedGain) {
  const slots = changes.map(([slot, names]) => ({ slot, ...Object.fromEntries([...names].map((name) => [name, wanted[slot][name]])) }));
  return { slots: slots.length ? slots : [{ slot: 0 }], ...(gain && { gain: wantedGain }) };
}

// What is waiting to go to the timer: the names of the fields changed on each `slot`, and whether
// its gain is. Values aren't kept here, so each is sent as last set.
function createWaiting() {
  let fields = new Map();
  let gain = false;
  return {
    change: (slot, names) => fields.set(slot, new Set([...(fields.get(slot) ?? []), ...names])),
    changeGain: () => (gain = true),
    has: (slot) => fields.has(slot),
    any: () => gain || fields.size > 0,
    // All of it, as a batch: `changes` ([slot, names] each) and `gain`.
    take() {
      const batch = { changes: [...fields], gain };
      fields = new Map();
      gain = false;
      return batch;
    },
  };
}

// What race control wants every timer slot set to, each `enter` with its `exit` from the timer's one
// percentage, and an FPVGate's one gain, sent as they change and checked against the `slot` line
// the timer confirms each with. `send(body)` sends the timer a request ({ slots: [{ slot, ... }],
// gain }) and resolves "taken", "refused" (it changes nothing) or "unanswered". `isConnected()`
// reads the driver's connection as it is when a request is made; nothing is sent while it is down,
// as `setUp()` sends it all once back. A timer slot out of use is tuned to `outOfUseMhz`.
function createSlotWriter({ send, isConnected, health, timerSlots, outOfUseMhz }) {
  const wanted = Array.from({ length: timerSlots }, () => ({}));
  let wantedGain = null;
  let exitBelowPercent = null;
  const waiting = createWaiting();
  // The slots in the request on its way, and each slot's setup as the timer last confirmed it since
  // it was last sent anything.
  let onItsWay = [];
  const confirmed = new Map();
  let sending = false;

  const isSet = (slot) => confirmed.has(slot) && isAsSent(wanted[slot], confirmed.get(slot));
  const refused = (slot) => health("refused", { timerSlot: timerSlotOf(slot), wanted: wanted[slot], got: confirmed.get(slot) ?? null });

  // A slot with a change waiting or on its way isn't as the timer will have it, so isn't checked yet.
  function check(slot) {
    if (waiting.has(slot) || onItsWay.includes(slot)) return;
    if (confirmed.has(slot) && !isSet(slot)) refused(slot);
  }

  async function request(batch) {
    onItsWay = batch.changes.map(([slot]) => slot);
    onItsWay.forEach((slot) => confirmed.delete(slot));
    const answer = await send(bodyOf(batch, wanted, wantedGain));
    onItsWay = [];
    return answer;
  }

  // The timer refuses the whole of a batch for one bad entry, a channel it can't tune to, so each
  // goes again on its own.
  async function sendApart({ changes, gain }) {
    if (changes.length + gain === 1) return changes.forEach(([slot]) => refused(slot));
    for (const change of changes) await sendBatch({ changes: [change], gain: false });
    if (gain) await sendBatch({ changes: [], gain });
  }

  // What of an unanswered `batch` is to go again: not what the timer confirmed anyway, nor a slot
  // changed since, whose fields go with its newer change.
  function leftOf({ changes, gain }) {
    const unset = changes.filter(([slot]) => !isSet(slot));
    unset.filter(([slot]) => waiting.has(slot)).forEach(([slot, names]) => waiting.change(slot, names));
    return { changes: unset.filter(([slot]) => !waiting.has(slot)), gain };
  }

  // A batch sent, and again if it isn't answered.
  async function sendBatch(batch, sends = 1) {
    const answer = await request(batch);
    if (!isConnected()) return;
    if (answer === "refused") return sendApart(batch);
    if (answer === "taken") return batch.changes.forEach(([slot]) => check(slot));
    const left = leftOf(batch);
    if (!left.changes.length && !left.gain) return;
    if (sends < SENDS) return sendBatch(left, sends + 1);
    left.changes.forEach(([slot]) => health("unanswered", { timerSlot: timerSlotOf(slot) }));
  }

  async function sendWaiting() {
    if (sending) return;
    sending = true;
    while (isConnected() && waiting.any()) await sendBatch(waiting.take());
    sending = false;
  }
  // Once whatever is making changes has made them all, so a race's staging goes as one request.
  const sendSoon = () => queueMicrotask(sendWaiting);

  function change(slot, fields) {
    Object.assign(wanted[slot], fields);
    waiting.change(slot, Object.keys(fields));
    sendSoon();
  }

  return {
    setFrequency: (timerSlot, mhz) => change(slotOf(timerSlot), { frequencyMhz: mhz ?? outOfUseMhz }),
    // Sets `enter`, with its `exit`. Until `setExitBelow` there is no `exit` to send with it, and
    // a null percentage would read as 0%, so it throws.
    setThreshold(timerSlot, value) {
      if (exitBelowPercent === null) throw new Error("The timer's exit percentage has to be set before any enter is sent");
      change(slotOf(timerSlot), { enter: value, exit: exitOf(value, exitBelowPercent) });
    },
    // The percentage every `exit` sits below its `enter`, for the whole timer, from the timer's
    // setup: every `enter` sent already goes again with its new `exit`, at once.
    setExitBelow(percent) {
      exitBelowPercent = percent;
      wanted.forEach(({ enter }, slot) => enter !== undefined && change(slot, { enter, exit: exitOf(enter, percent) }));
    },
    // The timer's one receiver's gain; null leaves it as the timer has it. One sent before stays
    // until the timer is rebooted with no saved profile taking it over.
    setGain(receiver, gain) {
      wantedGain = gain;
      if (gain === null) return;
      waiting.changeGain();
      sendSoon();
    },
    // Everything race control has sent the timer, sent again: neither timer saves our changes, so
    // one that restarts comes back with its own setup.
    setUp() {
      wanted.forEach((sent, slot) => Object.keys(sent).length && waiting.change(slot, Object.keys(sent)));
      if (wantedGain !== null) waiting.changeGain();
      sendSoon();
    },
    // Takes a timer slot's setup as the timer says it now is.
    confirm(timerSlot, got) {
      confirmed.set(slotOf(timerSlot), got);
      check(slotOf(timerSlot));
    },
  };
}

module.exports = { ANSWER_WITHIN_MS, createSlotWriter };
