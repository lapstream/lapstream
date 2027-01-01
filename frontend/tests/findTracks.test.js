import { describe, expect, test } from "vitest";
import { findTracks, keyOf } from "../components/track/findTracks";
import { titleOf } from "../lib/findByEvent";

// Finding a track on the All tracks page: what the search goes by, and the orders.

const at = (id, name, location, lastRaceAt) => ({ id, name, location, lastRaceAt, changed: false });
const WEDNESDAY = at(1, "Whoop night", "Sports hall", "2026-03-11T12:00:00.000Z");
const LEAGUE = at(2, "Winter League, round 2", "Indoor arena", "2026-11-14T12:00:00.000Z");
const CLUB = at(3, "November club day", "Village green", "2026-11-08T12:00:00.000Z");
const TO_COME = at(4, "Spring Open", "Showground", null);

const HALL = { savedTrackId: 7, name: "Hall eight", lapMetres: 80, events: [LEAGUE, WEDNESDAY] };
const OWN = { savedTrackId: null, name: null, lapMetres: 172, events: [CLUB] };
const PLANNED = { savedTrackId: null, name: null, lapMetres: null, events: [TO_COME] };
const UNUSED = { savedTrackId: 8, name: "Bow tie", lapMetres: 66, events: [] };
const ALL = [UNUSED, PLANNED, HALL, OWN];

const titles = (options) => findTracks(ALL, { find: "", show: "all", sort: "flown", eventId: null, ...options }).map(({ track }) => titleOf(track));

describe("findTracks", () => {
  test("lists the latest flown first, then those not flown yet, by name", () => {
    expect(titles()).toEqual(["Hall eight", "November club day", "Bow tie", "Spring Open"]);
  });

  test("puts the event's own track first, as it may not have been flown yet", () => {
    expect(titles({ eventId: 4 })[0]).toBe("Spring Open");
    expect(titles({ eventId: 4, sort: "name" })[0], "but not when asked for another order").toBe("Bow tie");
  });

  test("finds a track by the event, the place or the month it was flown, and says which", () => {
    const march = findTracks(ALL, { find: "march 2026", show: "all", sort: "flown", eventId: null });
    expect(march).toEqual([{ track: HALL, by: WEDNESDAY, matched: true }]);
    expect(titles({ find: "VILLAGE" })).toEqual(["November club day"]);
    expect(titles({ find: "hall arena" }), "its name and a place together").toEqual(["Hall eight"]);
    expect(titles({ find: "march village" }), "never two events' words together").toEqual([]);
  });

  test("a track found by its own name is listed by when it was last flown", () => {
    expect(findTracks(ALL, { find: "eight", show: "all", sort: "flown", eventId: null })).toEqual([{ track: HALL, by: LEAGUE, matched: false }]);
  });

  test("shows those saved by name, or only those kept with an event", () => {
    expect(titles({ show: "saved" })).toEqual(["Hall eight", "Bow tie"]);
    expect(titles({ show: "event" })).toEqual(["November club day", "Spring Open"]);
  });

  test("orders by lap length either way, with a track of no known size last", () => {
    expect(titles({ sort: "short" })).toEqual(["Bow tie", "Hall eight", "November club day", "Spring Open"]);
    expect(titles({ sort: "long" })).toEqual(["November club day", "Hall eight", "Bow tie", "Spring Open"]);
    expect(titles({ sort: "most" })[0]).toBe("Hall eight");
  });
});

test("a track keeps its key when another event races on it", () => {
  const shared = { ...OWN, events: [CLUB, TO_COME] };
  expect(keyOf(shared)).toBe(keyOf({ ...shared, events: [TO_COME, CLUB] }));
  expect(keyOf(HALL)).not.toBe(keyOf(OWN));
});
