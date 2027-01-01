const { NOBODY } = require("../formatEngine");
const { fitLineups } = require("../formatEngine/fitLineups");
const { dealAfresh } = require("../formatEngine/lateEntries");
const { NEW_EVENT_RULES, sharedRuleErrors } = require("../formatEngine/raceRules");
const { withoutBackgrounds } = require("../timing/timerSetup");
const { lastRaceAt } = require("./utils");

// The race director's estimated lap time, coerced to whole milliseconds or null.
//
// Anything unparseable, zero or negative becomes null rather than throwing: it is an
// optional convenience field, and a bad value should leave the pace cascade with no
// seed rather than stop the event being saved. Values are sanity-capped at ten
// minutes, which is far beyond any real FPV lap and catches a seconds/milliseconds
// mix-up entered by hand.
const MAX_ESTIMATED_LAP_MS = 10 * 60 * 1000;

function normalizeEstimatedLapTimeMs(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_ESTIMATED_LAP_MS) return null;
  return Math.round(n);
}

// The event-wide default for "best N consecutive laps". N is the club's yardstick and
// the key a pilot's personal best is compared at, so it barely changes within an event
// and is set here once; a session may still override it. Falls back to 3 -- the near
// universal club standard -- rather than null, so the resolution chain always ends in a
// usable number. See docs/design/ranking-modes.md.
const DEFAULT_SCORING_LAPS = 3;

function normalizeScoringLaps(value) {
  if (value === null || value === undefined || value === "") return DEFAULT_SCORING_LAPS;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_SCORING_LAPS;
}

// The built-in overlay themes an event can use: frontend/styles/overlays/themes/<key>.css, and
// "default", which is tokens.css alone. frontend/lib/overlayThemes.js lists the same keys.
const OVERLAY_THEMES = ["default", "green-and-gold", "light"];

const COLOUR = /^#[0-9a-f]{6}$/;
const lengthUpTo = (maximum) => (value) => {
  const pixels = /^(\d{1,2})px$/.exec(value)?.[1];
  return pixels != null && Number(pixels) <= maximum;
};

// The theme values the Colours view's customiser may set (tokens.css's `--overlay-<name>`), each
// with its check. Only these reach the overlays' stylesheet, and only in these shapes, so a value
// can't carry CSS of its own. Results and pace groups are validated sets, left to the theme.
const OVERLAY_THEME_VALUES = {
  ground: (value) => COLOUR.test(value),
  panel: (value) => COLOUR.test(value),
  text: (value) => COLOUR.test(value),
  accent: (value) => COLOUR.test(value),
  positive: (value) => COLOUR.test(value),
  warning: (value) => COLOUR.test(value),
  danger: (value) => COLOUR.test(value),
  "state-staging": (value) => COLOUR.test(value),
  "state-finished": (value) => COLOUR.test(value),
  "keyline-width": lengthUpTo(12),
  radius: lengthUpTo(24),
};

// The picked values as stored: the whole set replaces the last, so a value left out goes back
// to the theme's.
function checkOverlayThemeValues(values) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Overlay theme values must be an object");
  Object.entries(values).forEach(([name, value]) => {
    const check = OVERLAY_THEME_VALUES[name];
    if (!check) throw new Error(`Not a theme value the overlays take: ${name}`);
    if (typeof value !== "string" || !check(value.toLowerCase())) throw new Error(`Not a usable value for ${name}: ${value}`);
  });
  return JSON.stringify(Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.toLowerCase()])));
}

function checkOverlayTheme(value) {
  if (!OVERLAY_THEMES.includes(value)) throw new Error(`Unknown overlay theme: ${value}`);
  return value;
}

// One of the race rules the event sets for every group without its own; blank goes back to a new
// event's.
const raceRule = (field) => (value) => {
  const rule = value === null || value === "" ? NEW_EVENT_RULES[field] : value;
  const [error] = sharedRuleErrors({ ...NEW_EVENT_RULES, [field]: rule }, "The event");
  if (error) throw new Error(error);
  return rule;
};
const channelsRule = raceRule("channelsMhz");

const trimmedOrNull = (value) => (value || "").trim() || null;

// The event's settings updateEvent writes as given, each through its own normalising.
const EVENT_FIELDS = {
  // Whether race control checks each pilot is seen on their channel before the start.
  checkPads: (value) => (value ? 1 : 0),
  overlayTheme: checkOverlayTheme,
  overlayThemeValues: checkOverlayThemeValues,
  estimatedLapTimeMs: normalizeEstimatedLapTimeMs,
  scoringLaps: normalizeScoringLaps,
  channelsMhz: (value) => {
    const channels = channelsRule(value);
    return channels && JSON.stringify(channels);
  },
  minLapSeconds: raceRule("minLapSeconds"),
  countdown: raceRule("countdown"),
  organiser: trimmedOrNull,
  location: trimmedOrNull,
  spokenName: trimmedOrNull,
  spokenOrganiser: trimmedOrNull,
  spokenLocation: trimmedOrNull,
};

module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;

  function resolveEventId(preferredId = null) {
    if (preferredId) return Number(preferredId);
    const active = get(
      `
        SELECT id, name, isActive
        FROM events
        WHERE isActive = 1
        LIMIT 1
      `
    );
    return active?.id || null;
  }

  // The row with its stored JSON read back.
  const withJsonRead = (event) => event && { ...event, channelsMhz: JSON.parse(event.channelsMhz), overlayThemeValues: JSON.parse(event.overlayThemeValues) };

  function getEvent(id) {
    if (!id) return null;
    return withJsonRead(
      get(
        `
          SELECT id, name, spokenName, organiser, spokenOrganiser, location, spokenLocation, estimatedLapTimeMs, scoringLaps, channelsMhz, minLapSeconds, countdown, isActive, checkPads, overlayTheme, overlayThemeValues, createdAt
          FROM events
          WHERE id = @id
        `,
        { id }
      )
    );
  }

  // How event `id` is timed, as it was saved, or null while nothing has been chosen; settings.readTiming
  // reads it. Not one of the event's fields, as the events are open to read and this holds the timers'
  // addresses.
  function getEventTiming(id) {
    const saved = get("SELECT timing FROM events WHERE id = @id", { id })?.timing;
    return saved ? JSON.parse(saved) : null;
  }

  const setEventTiming = (id, timing) => run("UPDATE events SET timing = @timing WHERE id = @id", { id, timing: timing && JSON.stringify(timing) });

  // Every event, the active one first, each saying whether any of its races is judged (its
  // format's groups decide; see eventUsesJudging), and what it came to: how many pilots are entered, how many races
  // have finished, when the last of them did, and its track's name.
  function listEvents() {
    return query(
      `
        SELECT id, name, spokenName, organiser, spokenOrganiser, location, spokenLocation, estimatedLapTimeMs, scoringLaps, channelsMhz, minLapSeconds, countdown, isActive, checkPads, overlayTheme, overlayThemeValues, createdAt,
               EXISTS (SELECT 1 FROM format_versions WHERE eventId = events.id) AS hasFormat,
               (SELECT COUNT(*) FROM event_entrants n WHERE n.eventId = events.id) AS pilots,
               (SELECT COUNT(h.finishedAt) FROM heats h WHERE h.eventId = events.id AND h.notARace = 0) AS races,
               ${lastRaceAt("events.id")} AS lastRaceAt,
               (SELECT name FROM tracks WHERE id = events.trackId) AS trackName
        FROM events
        ORDER BY isActive DESC, createdAt DESC
      `
    ).map((event) => ({ ...withJsonRead(event), hasFormat: Boolean(event.hasFormat), judgingEnabled: ctx.store.eventUsesJudging(event.id) }));
  }

  const setActiveEvent = transaction((id) => {
    if (!id) throw new Error("Event id is required");
    const exists = getEvent(id);
    if (!exists) throw new Error("Event not found");
    run("UPDATE events SET isActive = 0");
    run("UPDATE events SET isActive = 1 WHERE id = @id", { id });
    return getEvent(id);
  });

  const createEvent = transaction((payload = {}) => {
    const name = (payload.name || "").trim();
    // Optional branding. Empty string is stored as null so consumers can test for a value
    // rather than trimming again.
    const organiser = (payload.organiser || "").trim() || null;
    const location = (payload.location || "").trim() || null;
    const spoken = (field) => (payload[field] || "").trim() || null;
    const estimatedLapTimeMs = normalizeEstimatedLapTimeMs(payload.estimatedLapTimeMs);
    const scoringLaps = normalizeScoringLaps(payload.scoringLaps);
    const makeActive = payload.isActive === true;
    if (!name) throw new Error("Event name is required");

    if (makeActive) {
      run("UPDATE events SET isActive = 0");
    }

    const res = run(
      `
        INSERT INTO events (name, spokenName, organiser, spokenOrganiser, location, spokenLocation, estimatedLapTimeMs, scoringLaps, isActive)
        VALUES (@name, @spokenName, @organiser, @spokenOrganiser, @location, @spokenLocation, @estimatedLapTimeMs, @scoringLaps, @isActive)
      `,
      {
        name,
        spokenName: spoken("spokenName"),
        organiser,
        spokenOrganiser: spoken("spokenOrganiser"),
        location,
        spokenLocation: spoken("spokenLocation"),
        estimatedLapTimeMs,
        scoringLaps,
        isActive: makeActive ? 1 : 0,
      }
    );

    if (makeActive || !resolveEventId()) {
      run("UPDATE events SET isActive = 0 WHERE id != @id", { id: res.lastInsertRowid });
      run("UPDATE events SET isActive = 1 WHERE id = @id", { id: res.lastInsertRowid });
    }

    // Every event carries at least one session, created active with default settings.
    // Races that start attach to whichever session is active -- the operator changes the
    // format on this one, or adds and activates another, rather than the feed spawning
    // sessions with defaults mid-event.
    ctx.store.createSession(res.lastInsertRowid, {
      name: "Session 1",
      orderNumber: 1,
      isActive: true,
    });

    ctx.store.saveEntered(res.lastInsertRowid, NOBODY);

    return getEvent(res.lastInsertRowid);
  });

  const updateEvent = transaction((id, payload = {}) => {
    if (!id) throw new Error("Event id is required");
    const existing = getEvent(id);
    if (!existing) throw new Error("Event not found");

    const updates = [];
    const params = { id };
    if (payload.name !== undefined) {
      updates.push("name = @name");
      params.name = (payload.name || "").trim();
    }
    if (payload.isActive === true) {
      run("UPDATE events SET isActive = 0");
      updates.push("isActive = 1");
    } else if (payload.isActive === false) {
      updates.push("isActive = 0");
    }
    Object.entries(EVENT_FIELDS).forEach(([field, normalize]) => {
      if (payload[field] === undefined) return;
      updates.push(`${field} = @${field}`);
      params[field] = normalize(payload[field]);
    });

    if (updates.length) {
      run(`UPDATE events SET ${updates.join(", ")} WHERE id = @id`, params);
    }

    if (payload.isActive === true) {
      run("UPDATE events SET isActive = 0 WHERE id != @id", { id });
    }

    return getEvent(id);
  });

  // Event `id`, with everything it holds. The active one leaves no event active: none is made
  // active in its place, as which event comes next is the user's choice.
  const deleteEvent = transaction((id) => {
    if (!id) throw new Error("Event id is required");
    if (!getEvent(id)) throw new Error("Event not found");

    // Through deleteHeat, the one list of what belongs to a heat.
    query("SELECT id FROM heats WHERE eventId = @eventId", { eventId: id }).forEach((h) => ctx.store.deleteHeat(h.id));
    // Aliases are scoped to the event and reference it without a cascade, so they block the
    // delete. They are worth nothing once the event is gone -- each one records how a
    // driver in THAT event's feed mapped onto a pilot.
    run("DELETE FROM pilot_aliases WHERE eventId = @eventId", { eventId: id });
    run("DELETE FROM sessions WHERE eventId = @eventId", { eventId: id });
    run("DELETE FROM events WHERE id = @id", { id });
    return true;
  });

  // A copy of event `id`, to set up another like it: "<name> (copy)", not active,
  // with its settings, timing, penalty list, sessions, entrants, format, the same track, the lights' look and
  // which gate each is on, logo and sponsors; its timers' backgrounds are measured again, as the copy may be
  // somewhere else. Nothing it recorded comes: races, results, line-up locks, flags, recordings, commentary nor
  // pilot aliases. Its files (overlay CSS, logo and sponsors'
  // images) are the route's to copy.
  const duplicateEvent = transaction((id) => {
    const from = getEvent(id);
    if (!from) throw new Error("Event not found");
    const { name, organiser, location, spokenName, spokenOrganiser, spokenLocation, estimatedLapTimeMs, scoringLaps, channelsMhz, minLapSeconds, countdown, checkPads, overlayTheme, overlayThemeValues } = from;
    const copy = createEvent({ name: `${name} (copy)`, organiser, location, spokenName, spokenOrganiser, spokenLocation, estimatedLapTimeMs, scoringLaps });
    updateEvent(copy.id, { channelsMhz, minLapSeconds, countdown, checkPads: Boolean(checkPads), overlayTheme, overlayThemeValues });
    const timing = getEventTiming(id);
    setEventTiming(copy.id, timing && { ...timing, raceControlTimerSetups: withoutBackgrounds(timing.raceControlTimerSetups) });

    // The session createEvent makes takes the first's place, so the copy's sessions are the
    // original's, in its order, without those of a format it had before.
    const format = ctx.store.getFormat(id);
    const inFormat = format && new Set((format.graph.frames || []).map((frame) => Number(frame.sessionId)));
    const [made] = ctx.store.listSessions(copy.id);
    const sessionIds = new Map(
      ctx.store
        .listSessions(id)
        .filter((session) => !inFormat || inFormat.has(session.id))
        .map(({ id: sessionId, name: sessionName, raceType }, idx) => [
          sessionId,
          idx === 0 ? ctx.store.updateSession(made.id, { name: sessionName, raceType }).id : ctx.store.createSession(copy.id, { name: sessionName, orderNumber: idx + 1, raceType }).id,
        ])
    );
    const entered = ctx.store.getEntered(id);
    ctx.store.saveEntered(copy.id, entered);
    if (format) {
      const copied = { ...format.graph, frames: (format.graph.frames || []).map((frame) => ({ ...frame, sessionId: frame.sessionId == null ? null : sessionIds.get(Number(frame.sessionId)) })) };
      const handChanges = ctx.store.getHandChanges(id);
      // A race the copy doesn't have may have kept the original's line-ups from changing.
      Object.values(handChanges).forEach(dealAfresh);
      const { graph } = fitLineups(copied, { entered, handChanges });
      ctx.store.saveHandChanges(copy.id, handChanges);
      ctx.store.saveFormatVersion(copy.id, graph, { note: `Copied from ${name}`, origin: format });
    }

    ctx.store.listPenaltyTypes(id).forEach(({ name: penalty, kind, amount }) => ctx.store.createPenaltyType(copy.id, { name: penalty, kind, amount }));
    const track = ctx.store.getEventTrack(id);
    if (track) ctx.store.useTrack(copy.id, track.id);
    ctx.store.setEventLook(copy.id, ctx.store.getEventLook(id));
    ctx.store.copyLightGates(id, copy.id);
    ctx.store.copyBranding(id, copy.id);
    return getEvent(copy.id);
  });

  // The active event, or null when none is. Nothing makes one up: a race or a route finding none
  // has none, and says so (docs/design/timing-page.md, "A fresh install has no events").
  function getActiveEvent() {
    const activeId = resolveEventId();
    return activeId ? getEvent(activeId) : null;
  }

  return {
    resolveEventId,
    getEvent,
    getEventTiming,
    setEventTiming,
    listEvents,
    setActiveEvent,
    createEvent,
    updateEvent,
    deleteEvent,
    duplicateEvent,
    getActiveEvent,
  };
};
