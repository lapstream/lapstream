import { describe, expect, test } from "vitest";
import { findEvents } from "../components/events/findEvents";

// Finding an event on the All events page: what the search goes by, and how the list is split up.

const event = (id, name, lastRaceAt = null, over = {}) => ({ id, name, location: null, organiser: null, isActive: 0, lastRaceAt, ...over });
const ALL = [
  event(3, "November club day", "2026-11-08T12:00:00.000Z", { location: "Quarry field" }),
  event(1, "Whoop night", "2025-03-11T12:00:00.000Z", { location: "Sports hall", organiser: "The whoopers" }),
  event(5, "Spring Open"),
  event(4, "Winter League", "2026-11-14T12:00:00.000Z", { isActive: 1 }),
  event(2, "Autumn Cup", "2026-10-10T12:00:00.000Z"),
  event(6, "Summer Open"),
];
const listed = (find, events = ALL) => findEvents(events, find).map(({ heading, items }) => [heading, ...items.map(({ name }) => name)]);

describe("findEvents", () => {
  test("lists the active event, those still to race with the newest first, and then each year's, the latest raced first", () => {
    expect(listed("")).toEqual([
      ["The active event", "Winter League"],
      ["Not raced yet", "Summer Open", "Spring Open"],
      ["2026", "November club day", "Autumn Cup"],
      ["2025", "Whoop night"],
    ]);
  });

  test("finds one by its name, place, organiser and when it raced, in any order and any case", () => {
    expect(listed("QUARRY november")).toEqual([["2026", "November club day"]]);
    expect(listed("march 2025")).toEqual([["2025", "Whoop night"]]);
    expect(listed("whoopers")).toEqual([["2025", "Whoop night"]]);
    expect(listed("whoop november")).toEqual([]);
  });
});
