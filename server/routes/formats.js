"use strict";

const express = require("express");
const { FormatError } = require("../services/formatError");
const { NUMERIC_ID, ok, fail, typedEntries } = require("./shared");

// /api/events/:eventId/format -- an event's format graph. Read it, save it (every save is a new
// version), build it from a template, edit its structure one change at a time, move its nodes,
// play it forward with made-up results, save it as a template (/api/format-templates), and
// the live controls on it: line-up edits, locking a session's results, keep or take a late change, a pilot's
// channel, stop a session, pin the next race, put a race in its slot by hand, pick which of a slot's races
// counts, type a race in, dismiss a check, and clear the feed-gap warning. A race's own place:
// take it out of its slot (/api/heats/:id/slot).
// See docs/design/format-graph.md.
module.exports = function createFormatRouter(deps) {
  const { raceStore, formatService, resultsLock, scoringAgain, syncDatabaseState, feedOutage, adapterManager } = deps;
  const router = express.Router();
  router.use("/api/events/:eventId/format", express.json({ limit: "20mb" }));
  router.use("/api/heats/:id/slot", express.json());
  router.use("/api/format-templates", express.json());

  // The event in the URL. Throws a FormatError, 404 when the event doesn't exist.
  function eventIdFrom(req) {
    if (!NUMERIC_ID.test(String(req.params.eventId))) throw new FormatError("Missing event id");
    const eventId = Number(req.params.eventId);
    if (!raceStore.getEvent(eventId)) throw new FormatError("Event not found", 404, "NOT_FOUND");
    return eventId;
  }

  // The view the page draws, with the feed gap beside it: a race that finished while the feed
  // was down never reached a slot, and the running order still offers it as next.
  const pageView = (eventId) => {
    const view = formatService.view(eventId);
    return view && { ...view, feedGap: feedOutage ? feedOutage.current() : null };
  };

  // Every write answers with the whole view, so the page redraws from what the server worked out.
  // Any of them can change the boards, the race after this one and whether the active event is
  // judged (its groups decide), so the database's state is pushed straight away rather than
  // waiting for a race to carry it. `rulesChanged` is the groups whose flown races are now on other
  // rules than theirs, for the page to ask about (docs/design/scoring-again.md). One that would move
  // results that are locked is refused.
  const write = (fn) => (req, res) => {
    try {
      const eventId = eventIdFrom(req);
      const { answer, groups } = resultsLock.guarded(eventId, () => scoringAgain.watching(eventId, () => fn(eventId, req.body || {}, req.params)));
      syncDatabaseState();
      ok(res, { ...pageView(eventId), ...(answer || {}), rulesChanged: groups });
    } catch (error) {
      fail(res, error);
    }
  };

  // A write on one race's place in the format, which answers its event's view as `write` does.
  // `fn` takes the race's id and the body, and answers the race's event.
  const raceWrite = (fn) => (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.id))) throw new FormatError("Missing race id");
      const heatId = Number(req.params.id);
      const eventId = resultsLock.guarded(raceStore.getHeat(heatId)?.eventId, () => fn(heatId, req.body || {}));
      syncDatabaseState();
      ok(res, pageView(eventId));
    } catch (error) {
      fail(res, error);
    }
  };

  router.get("/api/events/:eventId/format", (req, res) => {
    try {
      const view = pageView(eventIdFrom(req));
      if (!view) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
      ok(res, view);
    } catch (error) {
      fail(res, error);
    }
  });

  // A GET: the dry run plays the format forward but saves nothing.
  router.get("/api/events/:eventId/format/dry-run", (req, res) => {
    try {
      ok(res, formatService.dryRunView(eventIdFrom(req), req.query || {}));
    } catch (error) {
      fail(res, error);
    }
  });

  router.get("/api/events/:eventId/format/versions", (req, res) => {
    try {
      ok(res, raceStore.listFormatVersions(eventIdFrom(req)));
    } catch (error) {
      fail(res, error);
    }
  });

  router.put(
    "/api/events/:eventId/format",
    write((eventId, body) => {
      formatService.saveGraph(eventId, body.graph, { baseVersion: body.baseVersion ?? null, note: body.note || null });
    })
  );

  router.post(
    "/api/events/:eventId/format/versions/:version/restore",
    write((eventId, body, params) => {
      formatService.restoreVersion(eventId, params.version, body.baseVersion ?? null);
    })
  );

  router.post(
    "/api/events/:eventId/format/template",
    write((eventId, { preset, templateId, discipline, answers, baseVersion }) => ({
      edit: formatService.createFromTemplate(eventId, { preset, templateId, discipline }, answers ?? {}, baseVersion ?? null),
    }))
  );

  // What building from one would ask about the event's disciplines and classes, for the page to put before it does.
  router.get("/api/events/:eventId/format/template", (req, res) => {
    try {
      ok(res, formatService.templateQuestions(eventIdFrom(req), { preset: req.query.preset, templateId: req.query.templateId, discipline: req.query.discipline }));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post(
    "/api/events/:eventId/format/edits",
    write((eventId, body) => ({ edit: formatService.editStructure(eventId, body) }))
  );

  // Positions only change the canvas, so nothing is pushed to the overlays.
  router.put("/api/events/:eventId/format/layout", (req, res) => {
    try {
      const eventId = eventIdFrom(req);
      formatService.moveNodes(eventId, (req.body || {}).positions);
      ok(res, pageView(eventId));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post(
    "/api/events/:eventId/format/nodes/:nodeId/lineups",
    write((eventId, body, params) => {
      formatService.editLineups(eventId, params.nodeId, body);
    })
  );

  router.post(
    "/api/events/:eventId/format/lineups/undo",
    write((eventId, { step }) => {
      formatService.undoLast(eventId, step);
    })
  );

  router.post(
    "/api/events/:eventId/format/nodes/:nodeId/lineups/:lineup/keep",
    write((eventId, body, params) => {
      formatService.keepLineup(eventId, params.nodeId, Number(params.lineup));
    })
  );

  router.post(
    "/api/events/:eventId/format/nodes/:nodeId/lineups/:lineup/use-new",
    write((eventId, body, params) => {
      formatService.useNewLineup(eventId, params.nodeId, Number(params.lineup));
    })
  );

  // Whether race control has a race of this line-up under way: counting down, racing, or over and not
  // yet finalised. Never while another source runs.
  function isFlying(eventId, groupId, li) {
    let flying;
    try {
      flying = adapterManager.raceControl().flying();
    } catch {
      return false;
    }
    const [flyingGroup, , flyingLi] = flying ? flying.slotKey.split(":") : [];
    return flying?.eventId === eventId && flyingGroup === groupId && Number(flyingLi) === li;
  }

  router.put(
    "/api/events/:eventId/format/nodes/:nodeId/lineups/:lineup/channels",
    write((eventId, body, params) => {
      const li = Number(params.lineup);
      if (isFlying(eventId, params.nodeId, li)) throw new FormatError("This line-up is racing now. Change its channels once the race is finalised, or before a re-run.", 409, "RACING");
      return { channelResult: formatService.giveChannel(eventId, params.nodeId, li, body) };
    })
  );

  router.post(
    "/api/events/:eventId/format/frames/:frameId/stop",
    write((eventId, body, params) => ({ stopped: formatService.stopSession(eventId, params.frameId, body.mode) }))
  );

  router.delete(
    "/api/events/:eventId/format/frames/:frameId/stop",
    write((eventId, body, params) => {
      formatService.resumeSession(eventId, params.frameId);
    })
  );

  // Locks a session's results, or unlocks them, as whoever is signed in. Not a `write`, which would
  // hold them as they were.
  const setLock = (act) => (req, res) => {
    try {
      const eventId = eventIdFrom(req);
      const lockResult = act(eventId, req.params.frameId, req.signedIn?.name ?? null);
      syncDatabaseState();
      ok(res, { ...pageView(eventId), lockResult });
    } catch (error) {
      fail(res, error);
    }
  };
  router.post("/api/events/:eventId/format/frames/:frameId/lock", setLock(resultsLock.lock));
  router.delete("/api/events/:eventId/format/frames/:frameId/lock", setLock(resultsLock.unlock));

  router.put(
    "/api/events/:eventId/format/next",
    write((eventId, body) => {
      formatService.pinSlot(eventId, body.slot);
    })
  );

  router.delete(
    "/api/events/:eventId/format/next",
    write((eventId) => {
      formatService.unpin(eventId);
    })
  );

  // The built-in formats to start from, which ship with the app.
  router.get("/api/format-presets", (req, res) => {
    try {
      ok(res, formatService.listBuiltIns());
    } catch (error) {
      fail(res, error);
    }
  });

  // Saved templates, shared by every event. Saving takes an event's current format; each
  // answer is the list as it now stands.
  router.get("/api/format-templates", (req, res) => {
    try {
      ok(res, formatService.listTemplates());
    } catch (error) {
      fail(res, error);
    }
  });

  router.post("/api/format-templates", (req, res) => {
    try {
      const body = req.body || {};
      if (!NUMERIC_ID.test(String(body.eventId))) throw new FormatError("Say which event's format to save.", 400, "BAD_REQUEST");
      const id = formatService.saveTemplate(Number(body.eventId), body.name, { replace: body.replace === true });
      ok(res, { id, templates: formatService.listTemplates() });
    } catch (error) {
      fail(res, error);
    }
  });

  router.put("/api/format-templates/:id", (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.id))) throw new FormatError("Missing template id");
      raceStore.renameFormatTemplate(Number(req.params.id), (req.body || {}).name);
      ok(res, { templates: formatService.listTemplates() });
    } catch (error) {
      fail(res, error);
    }
  });

  router.delete("/api/format-templates/:id", (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.id))) throw new FormatError("Missing template id");
      raceStore.deleteFormatTemplate(Number(req.params.id));
      ok(res, { templates: formatService.listTemplates() });
    } catch (error) {
      fail(res, error);
    }
  });

  // The operator has checked the order after a feed gap.
  router.delete(
    "/api/events/:eventId/format/feed-gap",
    write(() => {
      if (feedOutage) feedOutage.acknowledge();
    })
  );

  // Move…'s Undo: races back where the move's `undo` says, picks and marker with them.
  router.put(
    "/api/events/:eventId/format/placements",
    write((eventId, body) => {
      formatService.restorePlacements(eventId, body.placements);
    })
  );

  // Move…: the race into a slot, with the races after it when asked. With `preview`, answers what
  // would change and changes nothing; otherwise its event's view, with `undo`.
  router.put("/api/heats/:id/slot", (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.id))) throw new FormatError("Missing race id");
      const body = req.body || {};
      const heatId = Number(req.params.id);
      const move = () => formatService.moveRace(heatId, { slotKey: body.slotKey, bringAfter: body.bringAfter === true, preview: body.preview === true });
      const answer = resultsLock.guarded(raceStore.getHeat(heatId)?.eventId, move);
      if (answer.preview) {
        ok(res, answer.preview);
        return;
      }
      syncDatabaseState();
      ok(res, { ...pageView(answer.eventId), undo: answer.undo });
    } catch (error) {
      fail(res, error);
    }
  });

  // Take out: the race leaves its slot, a leftover. Answers its event's view.
  router.delete(
    "/api/heats/:id/slot",
    raceWrite((heatId) => formatService.takeOut(heatId))
  );

  // Move…'s list: the slots a race can go in, ranked, each with its evidence. Its first three are
  // a leftover's best guesses.
  router.get("/api/heats/:id/places", (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.id))) throw new FormatError("Missing race id");
      ok(res, formatService.places(Number(req.params.id)));
    } catch (error) {
      fail(res, error);
    }
  });

  // Not a race, and its undo. Each answers the race's event's view.
  router.post(
    "/api/heats/:id/not-a-race",
    raceWrite((heatId) => formatService.markNotARace(heatId, true))
  );
  router.delete(
    "/api/heats/:id/not-a-race",
    raceWrite((heatId) => formatService.markNotARace(heatId, false))
  );

  router.put(
    "/api/events/:eventId/format/slots/:slotKey/counting",
    write((eventId, body, params) => {
      formatService.countRace(eventId, params.slotKey, body.heatId);
    })
  );

  // Enter results by hand: a typed-in race in the slot, its results the body PUT
  // /api/heats/:id/result takes. Answers the view with the new race's `heatId`.
  router.post(
    "/api/events/:eventId/format/slots/:slotKey/races",
    write((eventId, body, params) => formatService.enterResults(eventId, params.slotKey, typedEntries(body)))
  );

  router.post(
    "/api/events/:eventId/format/checks/dismiss",
    write((eventId, body) => {
      formatService.dismissCheck(eventId, String(body.code || ""), String(body.subject || ""));
    })
  );

  return router;
};
