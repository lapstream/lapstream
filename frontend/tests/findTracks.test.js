import { describe, expect, test } from "vitest";
import { findTracks, isUsedAt } from "../components/track/findTracks";

// Finding a track on the All tracks page: what the search goes by, and the orders.

const at = (id, name, location, lastRaceAt, usesIt = true) => ({ id, name, location, lastRaceAt, usesIt });
const WEDNESDAY = at(1, "Whoop night", "Sports hall", "2026-03-11T12:00:00.000Z");
const LEAGUE = at(2, "Winter League, round 2", "Indoor arena", "2026-11-14T12:00:00.000Z");
const CLUB = at(3, "November club day", "Village green", "2026-11-08T12:00:00.000Z");
const TO_COME = at(4, "Spring Open", "Showground", null);

const HALL = { id: 7, name: "Hall eight", lapMetres: 80, events: [LEAGUE, WEDNESDAY] };
const FIELD = { id: 9, name: "Long field", lapMetres: 172, events: [CLUB] };
const PLANNED = { id: 10, name: "Spring layout", lapMetres: null, events: [TO_COME] };
const UNUSED = { id: 8, name: "Bow tie", lapMetres: 66, events: [] };
const ALL = [UNUSED, PLANNED, HALL, FIELD];

const find = (options) => findTracks(ALL, { find: "", sort: "flown", eventId: null, ...options });
const names = (options) => find(options).map(({ track }) => track.name);

describe("findTracks", () => {
  test("lists the latest flown first, then those not flown yet, by name", () => {
    expect(names()).toEqual(["Hall eight", "Long field", "Bow tie", "Spring layout"]);
  });

  test("puts the event's own track first, as it may not have been flown yet", () => {
    expect(names({ eventId: 4 })[0]).toBe("Spring layout");
    expect(names({ eventId: 4, sort: "name" })[0], "but not when asked for another order").toBe("Bow tie");
  });

  test("a track the event flew and then changed from is not the one it uses", () => {
    const flownBefore = { ...UNUSED, events: [{ ...TO_COME, usesIt: false }] };
    expect(isUsedAt(flownBefore, 4)).toBe(false);
    expect(isUsedAt(PLANNED, 4)).toBe(true);
  });

  test("finds a track by the event, the place or the month it was flown, and says which", () => {
    expect(find({ find: "march 2026" })).toEqual([{ track: HALL, by: WEDNESDAY, matched: true }]);
    expect(names({ find: "VILLAGE" })).toEqual(["Long field"]);
    expect(names({ find: "hall arena" }), "its name and a place together").toEqual(["Hall eight"]);
    expect(names({ find: "march village" }), "never two events' words together").toEqual([]);
  });

  test("a track found by its own name is listed by when it was last flown", () => {
    expect(find({ find: "eight" })).toEqual([{ track: HALL, by: LEAGUE, matched: false }]);
  });

  test("orders by lap length either way, with a track of no known size last", () => {
    expect(names({ sort: "short" })).toEqual(["Bow tie", "Hall eight", "Long field", "Spring layout"]);
    expect(names({ sort: "long" })).toEqual(["Long field", "Hall eight", "Bow tie", "Spring layout"]);
    expect(names({ sort: "most" })[0]).toBe("Hall eight");
  });
});
