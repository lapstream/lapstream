"use strict";

const express = require("express");
const { NUMERIC_ID, byId, fail, getById, ok } = require("./shared");

// /api/lights, /api/events/:id/look and /api/saved-looks: the WLED lights a club owns, what they do at each event,
// and the looks saved by name (docs/design/track-page.md, "Lights"). Admin only: no line in access.js.
module.exports = function createLightsRouter({ raceStore, lights }) {
  const router = express.Router();
  router.use(["/api/lights", "/api/events/:id/look", "/api/saved-looks"], express.json());

  // A route that does `act(req)`, waiting for it if it asks a light something, and answers with what it gives, or
  // with the lights as they now stand.
  const lightsRoute = (act) => async (req, res) => {
    try {
      ok(res, (await act(req)) ?? lights.status());
    } catch (error) {
      fail(res, error);
    }
  };

  router.get("/api/lights", lightsRoute(() => null));
  // `{ address }` for one light, or nothing for every address nearby.
  router.post("/api/lights/search", lightsRoute(async ({ body }) => ({ found: await lights.search(body?.address), ...lights.status() })));
  router.post("/api/lights", lightsRoute(({ body }) => lights.add(body?.address)));
  router.post("/api/lights/flash", lightsRoute(({ body }) => lights.flash(body ?? {})));
  router.post("/api/lights/show", lightsRoute(({ body }) => lights.show(Number(body?.eventId), body?.moment)));
  router
    .route("/api/lights/:id")
    .put(lightsRoute(({ params, body }) => lights.place(params.id, body?.place ?? null)))
    .delete(lightsRoute(({ params }) => lights.remove(params.id)));

  router
    .route("/api/events/:id/look")
    .get(getById({ get: raceStore.getEventLook, list: (req, res) => fail(res, "Missing event id"), notFound: "Event not found" }))
    .put(
      byId("event", (id, body) => {
        const look = raceStore.setEventLook(id, body);
        lights.refresh();
        return look;
      })
    );

  const looks = () => ({ looks: raceStore.listSavedLooks() });
  router
    .route("/api/saved-looks")
    .get((req, res) => ok(res, raceStore.listSavedLooks()))
    // `{ eventId, name, replace }` saves that event's look.
    .post((req, res) => {
      try {
        const { eventId, name, replace } = req.body || {};
        if (!NUMERIC_ID.test(String(eventId))) throw new Error("Say which event's look to save.");
        ok(res, { id: raceStore.saveLookAs(Number(eventId), name, { replace: replace === true }), ...looks() });
      } catch (error) {
        fail(res, error);
      }
    });
  router
    .route("/api/saved-looks/:id")
    .put(
      byId("saved look", (id, { name }) => {
        raceStore.renameSavedLook(id, name);
        return looks();
      })
    )
    .delete(
      byId("saved look", (id) => {
        raceStore.deleteSavedLook(id);
        return looks();
      })
    );

  return router;
};
