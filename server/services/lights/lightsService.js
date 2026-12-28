"use strict";

const { waitingOn } = require("../clock");
const { findLights, nearbyAddresses } = require("./findLights");
const { createLightLink } = require("./lightLink");
const { createNowPlaying } = require("./nowPlaying");
const { readLight } = require("./wled");

// How often each light is asked whether it is still there.
const CHECK_MS = 5000;

const notInList = () => Object.assign(new Error("That light isn't in the list."), { status: 404, code: "NOT_FOUND" });

// The light at an address someone gave, or throws saying what is there in words.
async function lightAt(address) {
  try {
    return await readLight(String(address ?? "").trim());
  } catch (error) {
    if (error.message.includes("isn't a")) throw error;
    throw new Error(`Nothing answered at ${address}. Check that the light is on, and on the same network as this computer.`);
  }
}

// The club's lights, every one in use playing what nowPlaying says (docs/design/track-page.md, 11 and 13). Nothing
// in the race waits for them. `nearby()` gives the addresses a search asks.
function createLightsService({ raceStore, normalizedStore, clock, nearby = nearbyAddresses }) {
  const links = new Map();
  const timers = waitingOn(clock);
  let searching = null;
  const playing = createNowPlaying({ raceStore, normalizedStore, clock, onChange: () => links.forEach((link) => link.play()) });

  const listed = (id) => raceStore.listLights().find((light) => light.id === id);

  function link({ id, address }) {
    const made = createLightLink({
      id,
      address,
      clock,
      wanted: () => (listed(id)?.place ? playing.current() : null),
      onRead: ({ name, leds }) => {
        const kept = listed(id);
        if (kept && links.get(id) === made && (kept.name !== name || kept.leds !== leds)) raceStore.saveLight({ id, name, address, leds });
      },
    });
    links.set(id, made);
    return made;
  }

  function linkTo(id) {
    if (!links.has(id)) throw notInList();
    return links.get(id);
  }

  // Keeps a light that has answered, in the list already or not, at the address it answered on.
  function keep(light) {
    raceStore.saveLight(light);
    if (links.get(light.id)?.address !== light.address) link(light);
    links.get(light.id).check();
  }

  raceStore.listLights().forEach(link);
  timers.every(CHECK_MS, () => links.forEach((each) => each.check()));

  return {
    status: () => ({ lights: raceStore.listLights().map((light) => ({ ...light, ...links.get(light.id).status() })), ...playing.status() }),
    refresh: playing.refresh,
    show: playing.show,
    // Asks every address nearby, or only `address`. Those in the list already are found again if the router has
    // moved them; the rest come back for someone to add.
    async search(address) {
      const found = address ? [await lightAt(address)] : await (searching ??= findLights(nearby()).finally(() => (searching = null)));
      found.filter((light) => links.has(light.id) && links.get(light.id).address !== light.address).forEach(keep);
      return found.filter(({ id }) => !links.has(id)).map(({ id, name, address: at, leds }) => ({ id, name, address: at, leds }));
    },
    async add(address) {
      keep(await lightAt(address));
    },
    // Flashes the light `id`, or one just found at `address`, which isn't in the list.
    async flash({ id, address }) {
      if (id) return void linkTo(id).flash();
      const light = await lightAt(address);
      createLightLink({ id: light.id, address: light.address, clock, wanted: () => null, onRead: () => {} }).flash();
    },
    place(id, place) {
      raceStore.placeLight(id, place);
      if (place) linkTo(id).play();
      else linkTo(id).off();
    },
    remove(id) {
      const gone = linkTo(id);
      raceStore.removeLight(id);
      links.delete(id);
      gone.off();
    },
  };
}

module.exports = { createLightsService };
