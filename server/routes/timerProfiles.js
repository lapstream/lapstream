"use strict";

const express = require("express");
const { byId, ok, fail } = require("./shared");

// /api/timer-profiles: the profiles, each a named set of levels for all the timers (raceStore/timerProfiles.js,
// docs/design/timing-page.md, "Profiles"). Each change answers with the list. Admin only: no line in access.js.
module.exports = function createTimerProfilesRouter({ raceStore, settingsBox, adapterManager }) {
  const router = express.Router();
  router.use("/api/timer-profiles", express.json());

  // Every profile as `{ id, name, inUse, otherEvents, customThresholds }`: whether the active event is on it, the names of the others
  // that are, and how many pilots have a custom threshold in it.
  function list() {
    const { eventId, raceControlProfile } = settingsBox.current;
    const events = raceStore.eventsOfProfiles();
    return raceStore.listProfiles().map(({ id, name }) => ({
      id,
      name,
      inUse: id === raceControlProfile,
      otherEvents: (events[id] ?? []).filter((event) => event.id !== eventId).map((event) => event.name),
      customThresholds: raceStore.listCustomThresholds(id).length,
    }));
  }

  // Puts the active event on profile `id`, and its timers on the levels there if they are running. Where they can't
  // change now, it stays on the one it was.
  function use(id) {
    const { raceControlProfile: was } = settingsBox.current;
    settingsBox.save({ raceControlProfile: raceStore.getProfile(id).id });
    try {
      adapterManager.useSavedSetups();
    } catch (error) {
      settingsBox.save({ raceControlProfile: was });
      throw error;
    }
  }

  router
    .route("/api/timer-profiles")
    .get((req, res) => ok(res, list()))
    // `{ name }`: a copy of the active event's, which it then uses.
    .post((req, res) => {
      try {
        const { id: from, levels } = raceStore.getProfile(settingsBox.current.raceControlProfile);
        const id = raceStore.saveProfile({ name: req.body?.name, levels });
        raceStore.copyCustomThresholds(from, id);
        try {
          use(id);
        } catch (error) {
          raceStore.deleteProfile(id);
          throw error;
        }
        ok(res, list());
      } catch (error) {
        fail(res, error);
      }
    });

  router.post(
    "/api/timer-profiles/:id/use",
    byId("profile", (id) => {
      use(id);
      return list();
    })
  );

  router
    .route("/api/timer-profiles/:id")
    .patch(
      byId("profile", (id, { name }) => {
        raceStore.renameProfile(id, name);
        // A race staged says which profile it is on.
        adapterManager.databaseChanged();
        return list();
      })
    )
    // `?instead=<id>` is the profile the events on this one go to, needed when there are any.
    .delete(
      byId("profile", (id, body, req) => {
        if (id === settingsBox.current.raceControlProfile) throw Object.assign(new Error("This event is using that profile. Choose another for it before you delete this one."), { status: 409, code: "IN_USE" });
        raceStore.deleteProfile(id, req.query.instead === undefined ? undefined : Number(req.query.instead));
        return list();
      })
    );

  return router;
};
