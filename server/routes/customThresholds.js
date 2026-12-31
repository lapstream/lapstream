"use strict";

const express = require("express");
const { byId, ok } = require("./shared");
const { timersOnCourse } = require("../services/timing/timers");

// How close to each other three or more pilots' custom thresholds are, of the default's height, to say that the default is probably
// what is wrong. A guess, until there are events to go by.
const ALIKE_WITHIN = 0.08;

// `ofDefault` as the page says it: -20 for 20% below the default. Never 0, as one that near is still a threshold of its own.
const percentOf = (ofDefault) => Math.round((ofDefault - 1) * 100) || (ofDefault < 1 ? -1 : 1);

// Which side of the default `customs` all are, "below" or "above", when there are enough of them and they are much the same, or null.
function alikeOf(customs) {
  const all = customs.map(({ ofDefault }) => ofDefault);
  if (all.length < 3 || Math.max(...all) - Math.min(...all) >= ALIKE_WITHIN) return null;
  if (all.every((ofDefault) => ofDefault < 1)) return "below";
  return all.every((ofDefault) => ofDefault > 1) ? "above" : null;
}

// /api/custom-thresholds: the pilots' custom thresholds in the active event's profile (docs/design/timing-page.md, "Custom
// thresholds"), turned on and off and removed. One is made by sending a threshold on the Race control page. Each
// change answers with the list, and goes to the timers at once. Admin only: no line in access.js.
module.exports = function createCustomThresholdsRouter({ raceStore, settingsBox, adapterManager }) {
  const router = express.Router();
  router.use("/api/custom-thresholds", express.json());

  // `{ pilots, alike, approximateOn }`: each pilot by name with how far from the default theirs is; alikeOf's answer; and the names of
  // the event's timers where they are worked out from a usual background, theirs not having been measured.
  function list() {
    const { raceControlProfile, raceControlTimers, raceControlStoppedTimers } = settingsBox.current;
    const customs = raceStore.listCustomThresholds(raceControlProfile);
    const on = customs.filter((custom) => custom.on);
    const pilots = customs.map(({ pilotId, ofDefault, on: isOn }) => {
      const pilot = raceStore.getPilot(pilotId);
      return { pilotId, name: pilot.nickname || pilot.name, percent: percentOf(ofDefault), on: isOn };
    });
    const unmeasured = timersOnCourse(raceControlTimers, settingsBox.timerSetup, raceControlStoppedTimers).filter(({ needsBackground, setup }) => needsBackground && setup.timerSlots.some(({ inUse, background }) => inUse && background === null));
    return { pilots: pilots.sort((a, b) => a.name.localeCompare(b.name)), alike: alikeOf(on), approximateOn: on.length ? unmeasured.map(({ name }) => name) : [] };
  }

  // Changes the one pilot `id` has, `next(custom)` giving it as it is to be, or null for none.
  const changing = (next) =>
    byId("pilot", (pilotId, body) => {
      const { raceControlProfile } = settingsBox.current;
      const custom = raceStore.listCustomThresholds(raceControlProfile).find((candidate) => candidate.pilotId === pilotId);
      if (!custom) throw Object.assign(new Error("That pilot has no custom threshold in this profile."), { status: 404, code: "NOT_FOUND" });
      raceStore.saveCustomThreshold(raceControlProfile, pilotId, next(custom, body));
      adapterManager.customThresholdsChanged();
      return list();
    });

  router.get("/api/custom-thresholds", (req, res) => ok(res, list()));
  router
    .route("/api/custom-thresholds/:id")
    // `{ on }`: used or not, keeping its number.
    .patch(
      changing((custom, { on }) => {
        if (typeof on !== "boolean") throw new Error("Say whether the custom threshold is on");
        return { ...custom, on };
      })
    )
    .delete(changing(() => null));

  return router;
};
