const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { startWledStandIn } = require("./wledStandIn");

const { raceStore } = scratchStore("lights-");
const { createStore } = require("../services/normalizedStore");
const { manualClock } = require("../services/clock");
const { createLightsService } = require("../services/lights/lightsService");
const { nearbyAddresses } = require("../services/lights/findLights");
const { EFFECTS, FINISH_MS, START_MS, STARTER_LOOK, wledSpeed } = require("../shared/looks.mjs");

// The lights following a race (docs/design/track-page.md, 11 and 13), told over real connections to stand-ins, with
// the clock moved by hand.

async function until(check, what) {
  for (let tries = 0; tries < 300; tries += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Never happened: ${what}`);
}

const event = raceStore.createEvent({ name: "Lit", isActive: true });
const { moments } = STARTER_LOOK;
// Which moment of `look` a light is playing, by its effect, speed and first colour.
const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const plays = (light, rule) => light.state.on && light.state.seg.every(({ fx, sx, col }) => fx === EFFECTS[rule.effect].fx && sx === wledSpeed(rule) && String(col[0]) === String(rgb(rule.colour)));

// A service on `lights` (stand-ins), each added and playing "between races".
async function serviceWith(t, lights) {
  raceStore.listLights().forEach(({ id }) => raceStore.removeLight(id));
  const clock = manualClock(1_000_000);
  const store = createStore();
  store.setState({ event: { id: event.id }, raceFlags: { state: "idle" } });
  const service = createLightsService({ raceStore, normalizedStore: store, clock, nearby: () => lights.map(({ address }) => address) });
  t.after(() => Promise.all(lights.map((light) => light.stop())));
  for (const { address } of lights) await service.add(address);
  await until(() => lights.every((light) => plays(light, moments.idle)), "every light starts between races");
  return { service, clock, race: (state) => store.setState({ raceFlags: { state } }) };
}

test("the lights go through a race with it, and hold the start and the finish for a while", async (t) => {
  const light = await startWledStandIn();
  const { clock, race } = await serviceWith(t, [light]);
  const is = (moment) => until(() => plays(light, moments[moment]), moment);
  race("staging");
  await is("ready");
  race("arming");
  await is("countdown");
  race("racing");
  await is("start");
  clock.runUntil(clock.now() + START_MS);
  await is("racing");
  race("finished");
  await is("finish");
  clock.runUntil(clock.now() + FINISH_MS);
  await is("idle");
  race("staging");
  race("arming");
  race("staging");
  await is("ready");
});

test("every segment is told, all at once, and a playlist running on the light is stopped", async (t) => {
  const light = await startWledStandIn({ segments: 3 });
  light.state.pl = 4;
  await serviceWith(t, [light]);
  const [message] = light.told;
  assert.deepStrictEqual(message.seg.map(({ id }) => id), [0, 1, 2]);
  assert.deepStrictEqual(message.playlist, {});
  assert.deepStrictEqual([message.tt, message.udpn], [0, { nn: true }], "at once, and not passed on to others");
  assert.strictEqual(message.bri, undefined, "its brightness is its own");
});

test("a light that was off, busy or restarted is told again, in step with the rest", async (t) => {
  const [steady, other] = await Promise.all([startWledStandIn({ mac: "000000000001" }), startWledStandIn({ mac: "000000000002" })]);
  const { service, clock, race } = await serviceWith(t, [steady, other]);
  const answering = (light) => service.status().lights.find(({ id }) => id === light.id).answering;
  other.busy = true;
  race("staging");
  await until(() => plays(steady, moments.ready), "one busy light holds up no other");
  await until(() => answering(other) === false, "it is known not to answer");
  other.busy = false;
  clock.runUntil(clock.now() + 5000);
  await until(() => plays(other, moments.ready) && answering(other), "it catches up");
  assert.strictEqual(steady.told.at(-1).tb, 0);
  assert.strictEqual(other.told.at(-1).tb, 5000, "as far through as the rest are");

  const toldBefore = other.told.length;
  steady.restart();
  clock.runUntil(clock.now() + 5000);
  await until(() => plays(steady, moments.ready), "one that restarted");
  assert.strictEqual(other.told.length, toldBefore, "one that didn't is left alone");
});

test("a light is asked one thing at a time, however fast the look changes", async (t) => {
  const light = await startWledStandIn();
  const { service } = await serviceWith(t, [light]);
  t.after(() => raceStore.setEventLook(event.id, STARTER_LOOK));
  const told = light.told.length;
  const rules = Array.from({ length: 20 }, (_, idx) => ({ effect: "steady", colour: `#0000${(idx + 16).toString(16)}`, to: "#000000", speed: 50 }));
  rules.forEach((idle) => {
    raceStore.setEventLook(event.id, { name: "Trying", moments: { ...moments, idle } });
    service.refresh();
  });
  await until(() => plays(light, rules.at(-1)), "the last one is played");
  assert.strictEqual(light.most, 1);
  assert.ok(light.told.length - told < 5, "the ones in between are passed over");
});

test("flashing puts the light back, and a race takes it back at once", async (t) => {
  const light = await startWledStandIn();
  const { service, clock, race } = await serviceWith(t, [light]);
  const flashing = () => light.state.seg[0].fx === EFFECTS.blink.fx;
  service.flash({ id: light.id });
  await until(flashing, "it flashes");
  clock.runUntil(clock.now() + 3000);
  await until(() => plays(light, moments.idle), "it goes back to the look");
  service.flash({ id: light.id });
  await until(flashing, "it flashes again");
  race("staging");
  await until(() => plays(light, moments.ready), "the race comes first");

  // One not in use shows its own colours again, as Lapstream leaves it alone.
  service.place(light.id, null);
  await until(() => !light.state.on, "off once it is out of use");
  light.restart();
  const own = JSON.stringify(light.state);
  service.flash({ id: light.id });
  await until(flashing, "one out of use flashes too");
  clock.runUntil(clock.now() + 3000);
  await until(() => JSON.stringify(light.state) === own, "its own colours come back");
  race("arming");
  clock.runUntil(clock.now() + 5000);
  await until(() => service.status().lights[0].answering, "it is still asked after");
  assert.strictEqual(JSON.stringify(light.state), own);
});

test("a moment can be tried on the lights between races, and never during one", async (t) => {
  const light = await startWledStandIn();
  const { service, clock, race } = await serviceWith(t, [light]);
  service.show(event.id, "racing");
  await until(() => plays(light, moments.racing), "it is shown");
  clock.runUntil(clock.now() + 10_000);
  await until(() => plays(light, moments.idle), "and then over");
  service.show(event.id, "racing");
  race("staging");
  await until(() => plays(light, moments.ready), "a race ends it");
  assert.throws(() => service.show(event.id, "finish"), /A race is on/);
  assert.throws(() => service.show(event.id, "lunch"), /A moment is one of/);
});

test("a search finds new lights, and those in the list the router has moved", async (t) => {
  const [kept, fresh] = await Promise.all([startWledStandIn({ mac: "00000000000a" }), startWledStandIn({ mac: "00000000000b", name: "Tunnel", leds: 240 })]);
  const { service } = await serviceWith(t, [kept]);
  t.after(() => fresh.stop());
  assert.deepStrictEqual(await service.search(), [], "the one in the list isn't new");
  assert.deepStrictEqual(await service.search(fresh.address), [{ id: fresh.id, name: "Tunnel", address: fresh.address, leds: 240 }]);

  await kept.stop();
  const moved = await startWledStandIn({ mac: kept.id });
  t.after(() => moved.stop());
  assert.deepStrictEqual(await service.search(moved.address), []);
  await until(() => plays(moved, moments.idle), "it is told at its new address");
  assert.strictEqual(service.status().lights[0].address, moved.address);
  await assert.rejects(service.search("127.0.0.1:1"), /Nothing answered/);
  await assert.rejects(service.search("not an address"), /isn't a network address/);
});

test("a search asks only the private networks this computer is on", () => {
  const on = (address, over = {}) => [{ family: "IPv4", internal: false, address, ...over }];
  const asked = nearbyAddresses({ wifi: on("192.168.1.40"), lan: on("10.0.5.2"), same: on("192.168.1.41"), loop: on("127.0.0.1", { internal: true }), mobile: on("81.2.69.160") });
  assert.strictEqual(asked.length, 2 * 254);
  assert.ok(asked.includes("192.168.1.254") && asked.includes("10.0.5.1"));
});

test("no effect flashes three times a second, at any speed", () => {
  // WLED's own sum for how long a blink takes (FX.cpp, blink).
  const { effect, speed } = { effect: "blink", speed: 100 };
  assert.ok((255 - wledSpeed({ effect, speed })) * 20 > 1000 / 3);
});
