"use strict";

const { computeEventRecords, computeSectorRecords } = require("./raceDeltas");
const { buildBoards } = require("./boards");
const { recentLines } = require("./commentary/commentaryService");

// What the feed takes from the database for the active event, as store patches. The server
// publishes them at boot, under every store reset and whenever the database changes under them
// (index.js); the replay harness (bin/replayIngest.js) wires its stores the same way, so a
// replay starts from what the server would.
function createDatabaseState({ raceStore, judgingQueueState }) {
  // The boards from the database alone, with no source running, as a store patch.
  //
  // The boards overlays read normally arrive with each frame from whichever adapter is
  // live. Between heats, before an event, or with the timing system off there are no
  // frames, so a leaderboard sat blank all the way through the parts of the day it is most
  // wanted -- while every figure it needs was already in the database.
  //
  // The races already in their slots are the whole story in that state: nothing is flying,
  // so there is no live figure to join them. Once an adapter starts, its frames overwrite this.
  function standingsState() {
    const standings = raceStore.getStandings();
    // With the movement heat, as the adapters pass it: without it the boards' ▲/▼
    // movement blanks in exactly the between-heats state this path exists for.
    const { liveBoard, boards, brackets, teamBoards, seeding } = buildBoards({
      inputs: raceStore.getBoardInputs({ movementHeatId: raceStore.getMovementHeatId() }),
      standings,
    });
    return {
      standings,
      derived: {
        liveBoard,
        boards,
        brackets,
        teamBoards,
        seeding,
        // Names alone, for the overlays' options. Who is in one stays off the feed but for the leaderboards asked for
        // (categoryBoards.js).
        categories: raceStore.listCategories().map(({ id, name }) => ({ id, name })),
        // Records too: they are the same database figures the board is built from, and a
        // "fastest lap of the event" that sat blank between heats and before the day's
        // first race would be blank for most of the time it is wanted. Standings are the
        // whole story here -- nothing is flying, so there is no live figure to correct
        // them with.
        eventRecords: computeEventRecords({ standings }),
        sectorRecords: computeSectorRecords({ standings }),
        // Emphatically NOT records: a battle is a fight in the race happening now, and
        // there is no race here. Cleared rather than left, or switching event would show
        // the previous one's last heat as a live contest.
        battles: [],
        throughGap: null,
        // The last finished heat, for the recap board. Database-sourced like the two
        // above, so it belongs on this path: it changes when a heat finishes, or when its
        // result is typed in, imported or restored -- never per frame.
        lastRace: raceStore.getLastRaceRecap(),
      },
    };
  }

  // The event row's own fields the overlays read. `id` is the key its overlay CSS is stored
  // under (/media/overlayCss), `overlayTheme` the built-in theme that CSS is laid over, and
  // `overlayThemeValues` the values picked on its Colours view, between the two.
  function eventFields(event) {
    if (!event) return { id: null, name: null, organiser: null, location: null, overlayTheme: "default", overlayThemeValues: {} };
    const { id, name, organiser, location, overlayTheme, overlayThemeValues } = event;
    return { id, name: name || null, organiser: organiser || null, location: location || null, overlayTheme, overlayThemeValues };
  }

  // The active event as a store patch.
  //
  // `event` describes the EVENT and is owned entirely by the database -- the timing feed
  // knows nothing about it. (Its `Race.Name` is the race/class, which lives on `session`.)
  // Organiser and location are branding for the pilot grid's title block and are edited on
  // the Events admin screen; both are null until someone fills them in. `track` is the
  // line worked out from its course, with its timing points, null until it has the three points a loop needs. `logo`
  // (null with none) and `sponsors` are the images the overlays draw, uploaded on the event's
  // Images view (routes/branding.js), each as { src, alt, w, h }: `src` a path under the server's
  // /media, versioned so a replaced image loads afresh, and `w` and `h` its natural size, read
  // from the file, so a layout can be sized before the images arrive. `sceneImage` is the event's
  // own scene picture as { src }, null when the overlays draw the theme's.
  function eventState(event) {
    const judgingEnabled = raceStore.eventUsesJudging(event?.id);
    const track = raceStore.getEventTrack(event?.id);
    const logo = raceStore.getEventLogo(event?.id);
    const scene = raceStore.getEventSceneImage(event?.id);
    const image = (kind, id, { width, height, updatedAt }, alt) => ({ src: `/media/${kind}?id=${id}&v=${encodeURIComponent(updatedAt)}`, alt, w: width, h: height });
    return {
      event: {
        judgingEnabled,
        ...eventFields(event),
        track: track?.points.length >= 3 ? { points: track.points, timingPoints: track.timingPoints, aspect: track.aspect } : null,
        logo: logo ? image("eventLogo", event.id, logo, event.name) : null,
        sponsors: raceStore.listSponsors(event?.id).map((sponsor) => image("sponsorLogo", sponsor.id, sponsor, sponsor.name)),
        sceneImage: scene ? { src: `/media/eventScene?id=${event.id}&v=${encodeURIComponent(scene.updatedAt)}` } : null,
        // The Dashboard offers the demo while the active event has none.
        hasFormat: event ? raceStore.getFormat(event.id) != null : false,
      },
      capabilities: { judging: judgingEnabled },
    };
  }

  // The active session's name, `session.sessionName`, and the next heat it runs, as a store
  // patch.
  //
  // This is the operator's own name for the block of racing -- "Qualifying", "Finals" --
  // set on the Format page and held in the `sessions` table. It is deliberately a
  // different field from `session.name`, which is the timing feed's `Race.Name` (the
  // race/class label, "FPV" or "Pro"). Both are names, but they answer different questions,
  // so neither can stand in for the other: the title block's detail line reads
  // "Qualifying - Round 6 - Heat 6/6", where only the first part comes from here.
  //
  // Pushed on a session or event change rather than resolved per tick, because it changes
  // when an operator edits the sessions and at no other time -- a database read on every
  // frame would be paying a per-second cost for a value that is stable for hours.
  // `session` is merged key-by-key by the store (it is not a SNAPSHOT_PATH), so the field
  // survives the figures' per-frame `session` patch, which never mentions it.
  //
  // Publish it from every path that can change which session is active, or rename one:
  // event activation, session activation and the format's edits. Miss one and
  // the overlays keep showing the previous name until the server restarts.
  function sessionState() {
    const eventId = raceStore.resolveEventId();
    const session = eventId ? raceStore.getActiveSession(eventId) : null;
    return {
      session: { sessionName: session?.name || null },
      // Which session is active decides whose running order the next-heat graphic reads, so
      // this changes with the sessions even though no race has run.
      derived: { nextHeat: activeNextHeat() },
    };
  }

  // The next heat off the active session's running order, or null when the question cannot be
  // answered -- the format doesn't run this session, or the next race can't be named yet.
  //
  // Null is a real answer here, not a missing one: the overlay renders nothing rather than
  // guessing, because a gap on air beats the wrong six faces. `derived.nextHeat` is listed in
  // the store's SNAPSHOT_PATHS so that null actually lands instead of merging into the
  // previous heat.
  function activeNextHeat() {
    const eventId = raceStore.resolveEventId();
    const sessionId = eventId ? raceStore.resolveActiveSessionId(eventId) : null;
    return sessionId ? raceStore.getNextHeat(sessionId) : null;
  }

  // Everything the feed takes from the database for the active event, as store patches: the
  // event, its judging queue, the active session, the standings and the latest commentary.
  function databaseState() {
    const activeId = raceStore.resolveEventId();
    return [
      eventState(activeId ? raceStore.getEvent(activeId) : null),
      judgingQueueState(activeId),
      sessionState(),
      standingsState(),
      { derived: { commentary: recentLines(raceStore, activeId) } },
    ];
  }

  return { databaseState, standingsState, eventState };
}

module.exports = { createDatabaseState };
