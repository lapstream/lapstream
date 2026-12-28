"use strict";

const express = require("express");
const { NUMERIC_ID, byId, fail, getById, ok } = require("./shared");

// /api/lights, /api/events/:id/look and /api/saved-looks: the WLED lights a club owns, what they do at each event,
// and the looks saved by name (docs/design/track-page.md, "Lights"). Admin only: no line in access.js.
module.exports = function createLightsRouter({ raceStore, lights }) {
  const router = express.Router();
  router.use(["/api/lights", "/api/events/:id/look", "/api/saved-looks"], express.json());

  // The event a request is about, `?event=`: the lights are the club's, but the gate each is on is an event's.
  const eventOf = ({ query }) => (NUMERIC_ID.test(query.event) ? Number(query.event) : null);

  // A route that does `act(req, eventId)`, waiting for it if it asks a light something, and answers with the lights
  // as they now stand, and whatever it gives.
  const lightsRoute = (act) => async (req, res) => {
    try {
      const eventId = eventOf(req);
      const extra = await act(req, eventId);
      ok(res, { ...lights.status(eventId), ...extra });
    } catch (error) {
      fail(res, error);
    }
  };

  router.get("/api/lights", lightsRoute(() => {}));
  // `{ address }` for one light, or nothing for every address nearby.
  router.post("/api/lights/search", lightsRoute(async ({ body }) => ({ found: await lights.search(body?.address) })));
  router.post("/api/lights", lightsRoute(({ body }) => lights.add(body?.address)));
  router.post("/api/lights/flash", lightsRoute(({ body }) => lights.flash(body ?? {})));
  // `{ moment, sampleMs }`, again every few seconds for as long as the page is there.
  router
    .route("/api/lights/preview")
    .put(lightsRoute(({ body }, eventId) => lights.preview(eventId, body ?? {})))
    .delete(lightsRoute(() => lights.endPreview()));
  // `{ by }`, a light in the list, or `{ address }`, one just found.
  router.post("/api/lights/:id/replace", lightsRoute(({ params, body }, eventId) => lights.replace(params.id, body ?? {}, eventId)));
  router
    .route("/api/lights/:id")
    .put(lightsRoute(({ params, body }, eventId) => lights.place(params.id, body?.place ?? null, { at: body?.at, eventId })))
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
