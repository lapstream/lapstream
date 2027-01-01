"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail, byId } = require("./shared");
const { FormatError } = require("../services/formatError");

// /api/formats lists every format there is, and /api/saved-formats and /api/format-presets are the saved and the
// built-in ones, each opened on the Format page as an event's format is (/api/events/:eventId/format,
// routes/formats.js). A saved format can be edited there and a built-in format can't, and a saved format can be a file,
// to give to someone else. See docs/design/format-graph.md.
module.exports = function createSavedFormatRouter({ raceStore, formatLibrary, savedFormatService, raceCounts }) {
  const router = express.Router();
  router.use("/api/saved-formats", express.json({ limit: "20mb" }));

  const answering = (act) => async (req, res) => {
    try {
      ok(res, await act(req));
    } catch (error) {
      fail(res, error);
    }
  };

  function savedFrom({ preset, file, eventId, name, replace, keepBoth }) {
    if (preset != null) return formatLibrary.copyBuiltIn(preset);
    if (file != null) return savedFormatService.importFile(file, { replace: replace === true, keepBoth: keepBoth === true });
    if (!NUMERIC_ID.test(String(eventId))) throw new FormatError("Say which event's format to save.", 400, "BAD_REQUEST");
    return formatLibrary.saveFrom(Number(eventId), name, { replace: replace === true });
  }

  router.get("/api/formats", answering(() => formatLibrary.list()));

  // How many races one of them makes for some number of pilots, the format named as for building one from it.
  router.get(
    "/api/formats/races",
    answering(({ query: { pilots, savedFormatId, preset, eventId } }) => raceCounts.count({ pilots, savedFormatId, preset, eventId }))
  );

  router.get("/api/format-presets/:key/format", answering(({ params }) => savedFormatService.view({ preset: params.key })));
  router.get("/api/format-presets/:key/format/dry-run", answering(({ params, query }) => savedFormatService.dryRunView({ preset: params.key }, query)));

  router.get("/api/format-presets/:key/format/turnouts", answering(({ params, query }) => savedFormatService.turnoutsView({ preset: params.key }, query)));

  // Saves a format by name: an event's current one, a copy of a built-in one, or what is in a file. Answers with the
  // name too, as it can be one that wasn't taken.
  router.post(
    "/api/saved-formats",
    answering(({ body = {} }) => {
      const id = savedFrom(body);
      return { id, name: raceStore.getSavedFormat(id).name };
    })
  );

  // What a file holds, before it is saved.
  router.post("/api/saved-formats/file", answering(({ body = {} }) => savedFormatService.lookAtFile(body.file)));
  router.post("/api/saved-formats/file/races", answering(({ body: { file = "", pilots } = {} }) => raceCounts.count({ file, pilots })));
  router.get("/api/saved-formats/:id/file", byId("saved format", (id) => savedFormatService.exportFile(id)));

  router.put(
    "/api/saved-formats/:id",
    byId("saved format", (id, { name, description }) => {
      raceStore.updateSavedFormat(id, { name, description });
      return { id };
    })
  );

  router.delete(
    "/api/saved-formats/:id",
    byId("saved format", (id) => {
      raceStore.deleteSavedFormat(id);
      return { id };
    })
  );

  const view = (id) => savedFormatService.view({ id });
  router.get("/api/saved-formats/:id/format", byId("saved format", view));
  router.get("/api/saved-formats/:id/format/dry-run", byId("saved format", (id, body, { query }) => savedFormatService.dryRunView({ id }, query)));
  router.get("/api/saved-formats/:id/format/turnouts", byId("saved format", (id, body, { query }) => savedFormatService.turnoutsView({ id }, query)));
  router.get("/api/saved-formats/:id/format/versions", byId("saved format", (id) => raceStore.listSavedFormatVersions(id)));

  router.post(
    "/api/saved-formats/:id/format/versions/:version/restore",
    byId("saved format", (id, { baseVersion = null }, { params }) => {
      savedFormatService.restoreVersion(id, params.version, baseVersion);
      return view(id);
    })
  );

  router.post(
    "/api/saved-formats/:id/format/edits",
    byId("saved format", (id, body) => {
      const edit = savedFormatService.edit(id, body);
      return { ...view(id), edit };
    })
  );

  router.put(
    "/api/saved-formats/:id/format/layout",
    byId("saved format", (id, { positions }) => {
      savedFormatService.moveNodes(id, positions);
      return view(id);
    })
  );

  return router;
};
