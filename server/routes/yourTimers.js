"use strict";

const express = require("express");
const { byId, ok } = require("./shared");
const { TIMERS_AT_AN_ADDRESS, cleanAddress } = require("../services/settings");
const { refuseWhileTiming } = require("../services/settingsBox");
const { givesId, sameTimerTwice } = require("../services/timing/timers");

// /api/timers: your timers, for every event (raceStore/yourTimers.js, docs/design/timing-page.md, "Your timers"). One is added
// with the settings that put it on the course. Admin only: no line in access.js.
module.exports = function createYourTimersRouter({ raceStore, settingsBox, adapterManager }) {
  const router = express.Router();
  router.use("/api/timers", express.json());

  // Every timer, each with the names of the events it is used at, and for each type of timer what the next one is
  // called until it is named (`nextName`), and whether that gives way to an ID of its own (`givesId`).
  router.get("/api/timers", (req, res) => {
    const events = raceStore.eventsOfTimers();
    const types = Object.keys(TIMERS_AT_AN_ADDRESS).map((type) => [type, { nextName: raceStore.nextTimerName(type), givesId: givesId(type) }]);
    ok(res, { timers: raceStore.listTimers().map((timer) => ({ ...timer, events: events[timer.id] ?? [] })), types: Object.fromEntries(types) });
  });

  function known(id) {
    const timer = raceStore.getTimer(id);
    if (!timer) throw Object.assign(new Error("That timer isn't in your list of timers"), { status: 404, code: "NOT_FOUND" });
    return timer;
  }

  // Timing that is running found the timer at its address, so it can't change until it stops.
  function move(id, sent) {
    const address = cleanAddress(sent);
    if (!address) throw new Error("Give the timer's address");
    const { current } = settingsBox;
    if (current.source === "race-control" && current.raceControlTimers.some((timer) => timer.id === id)) {
      refuseWhileTiming(current, "its timers' addresses can't change");
      const twice = sameTimerTwice(current.raceControlTimers.map((timer) => (timer.id === id ? { ...timer, address } : timer)));
      if (twice) throw new Error(twice);
    }
    raceStore.moveTimer(id, address);
  }

  router
    .route("/api/timers/:id")
    // `{ name }` or `{ address }`, or both. Its name can change at any time.
    .patch(
      byId("timer", (id, { name, address }) => {
        known(id);
        if (address !== undefined) move(id, address);
        if (name !== undefined) raceStore.nameTimer(id, name);
        adapterManager.timerNamed();
        return raceStore.getTimer(id);
      })
    )
    .delete(
      byId("timer", (id) => {
        known(id);
        raceStore.deleteTimer(id);
        return { id };
      })
    );

  return router;
};
