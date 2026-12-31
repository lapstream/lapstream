"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail, byId } = require("./shared");
const { FormatError } = require("../services/formatError");

// /api/format-templates and /api/format-presets -- the format library: the saved templates and the built-in formats, and
// each opened on the Format page as an event's format is (/api/events/:eventId/format, routes/formats.js). A template can be
// edited there and a built-in format can't, and a template can be a file, to give to someone else. See docs/design/format-graph.md.
module.exports = function createFormatTemplateRouter({ raceStore, formatLibrary, templateService }) {
  const router = express.Router();
  router.use("/api/format-templates", express.json({ limit: "20mb" }));

  const answering = (act) => (req, res) => {
    try {
      ok(res, act(req));
    } catch (error) {
      fail(res, error);
    }
  };

  // Every change to the list answers with it as it now stands.
  const withList = (answer = {}) => ({ ...answer, templates: formatLibrary.listSaved() });

  router.get("/api/format-presets", answering(() => formatLibrary.listBuiltIns()));
  router.get("/api/format-presets/:key/format", answering(({ params }) => templateService.view({ preset: params.key })));
  router.get("/api/format-presets/:key/format/dry-run", answering(({ params, query }) => templateService.dryRunView({ preset: params.key }, query)));

  router.get("/api/format-presets/:key/format/turnouts", answering(({ params, query }) => templateService.turnoutsView({ preset: params.key }, query)));

  router.get("/api/format-templates", answering(() => formatLibrary.listSaved()));

  // Saves a template: an event's current format under a name, a copy of a built-in one, or what is in a file.
  router.post(
    "/api/format-templates",
    answering(({ body = {} }) => {
      if (body.preset != null) return withList({ id: formatLibrary.copyBuiltIn(body.preset) });
      if (body.file != null) return withList({ id: templateService.importFile(body.file, { replace: body.replace === true, keepBoth: body.keepBoth === true }) });
      if (!NUMERIC_ID.test(String(body.eventId))) throw new FormatError("Say which event's format to save.", 400, "BAD_REQUEST");
      return withList({ id: formatLibrary.saveFrom(Number(body.eventId), body.name, { replace: body.replace === true }) });
    })
  );

  // What a file holds, before it is saved.
  router.post("/api/format-templates/file", answering(({ body = {} }) => templateService.lookAtFile(body.file)));
  router.get("/api/format-templates/:id/file", byId("template", (id) => templateService.exportFile(id)));

  router.put(
    "/api/format-templates/:id",
    byId("template", (id, { name, description }) => {
      raceStore.updateFormatTemplate(id, { name, description });
      return withList();
    })
  );

  router.delete(
    "/api/format-templates/:id",
    byId("template", (id) => {
      raceStore.deleteFormatTemplate(id);
      return withList();
    })
  );

  const view = (id) => templateService.view({ id });
  router.get("/api/format-templates/:id/format", byId("template", view));
  router.get("/api/format-templates/:id/format/dry-run", byId("template", (id, body, { query }) => templateService.dryRunView({ id }, query)));
  router.get("/api/format-templates/:id/format/turnouts", byId("template", (id, body, { query }) => templateService.turnoutsView({ id }, query)));
  router.get("/api/format-templates/:id/format/versions", byId("template", (id) => raceStore.listTemplateVersions(id)));

  router.post(
    "/api/format-templates/:id/format/versions/:version/restore",
    byId("template", (id, { baseVersion = null }, { params }) => {
      templateService.restoreVersion(id, params.version, baseVersion);
      return view(id);
    })
  );

  router.post(
    "/api/format-templates/:id/format/edits",
    byId("template", (id, body) => {
      const edit = templateService.edit(id, body);
      return { ...view(id), edit };
    })
  );

  router.put(
    "/api/format-templates/:id/format/layout",
    byId("template", (id, { positions }) => {
      templateService.moveNodes(id, positions);
      return view(id);
    })
  );

  return router;
};
