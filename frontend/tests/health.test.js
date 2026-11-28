import { describe, expect, it } from "vitest";
import { healthReadings, healthSummary } from "../lib/health";

// The page's live feed as useRaceData gives it, with `normalized` merged over a running source.
const race = (normalized = {}, link = {}) => ({
  data: {
    normalized: {
      source: { type: "race-control" },
      status: { state: "connected", lastUpdateMs: 1, lastError: null },
      event: {},
      derived: {},
      ...normalized,
    },
  },
  connectionStatus: "connected",
  wsAge: 0,
  serverAge: 0,
  ...link,
});
const keys = (readings) => readings.map((r) => r.key);

describe("healthReadings", () => {
  it("shows nothing while nothing is on", () => {
    expect(healthReadings(race({ source: { type: null } }))).toEqual([]);
    expect(healthSummary([])).toBeNull();
  });

  it("shows the link once it drops, even with no source", () => {
    const readings = healthReadings(race({ source: { type: null } }, { connectionStatus: "disconnected" }));
    expect(readings).toMatchObject([{ key: "link", level: "bad", text: "Server link lost" }]);
  });

  it("lists the source, the link, judging and recording while each is on", () => {
    const readings = healthReadings(race({ event: { judgingEnabled: true }, derived: { recording: { state: "idle" } } }));
    expect(keys(readings)).toEqual(["source", "link", "judging", "recording"]);
    expect(readings[0].text).toBe("Race control connected");
  });

  it("never lets an old feed or a quiet link make a problem, as race control is quiet between races", () => {
    const readings = healthReadings(race({}, { wsAge: 120_000, serverAge: 120_000 }));
    expect(readings.map((r) => r.level)).toEqual(["ok", "ok"]);
    expect(readings[0].detail).toBe("Last update 120 s ago.");
    expect(readings[1].detail).toBe("Last message 120 s ago.");
  });

  it("makes a source's error bad, whatever its state", () => {
    const [source] = healthReadings(race({ status: { state: "connected", lastUpdateMs: 1, lastError: "Timed out" } }));
    expect(source).toMatchObject({ level: "bad", detail: "Timed out. Last update 0 s ago." });
  });

  it("counts the flags only for a sign-in sent every judge's", () => {
    const queue = [{ status: "flagged" }, { status: "accepted" }];
    const judged = race({ event: { judgingEnabled: true }, derived: { judgingQueueAll: queue } });
    expect(healthReadings(judged, { seesEveryFlag: true })[2].detail).toBe("2 flags, 1 waiting.");
    expect(healthReadings(judged)[2].detail).toBeUndefined();
  });
});

describe("healthSummary", () => {
  it("names the source while all is well", () => {
    expect(healthSummary(healthReadings(race({ event: { judgingEnabled: true } })))).toEqual({ level: "ok", text: "Race control connected", others: 0 });
  });

  it("names the worst problem, and counts the others", () => {
    const readings = healthReadings(race({ status: { state: "stale", lastUpdateMs: 1 }, derived: { recording: { state: "error", error: "ffmpeg exited" } } }));
    expect(healthSummary(readings)).toEqual({ level: "bad", text: "Recording failed", others: 1 });
  });

  it("names the first reading when no source runs", () => {
    const readings = healthReadings(race({ source: { type: null }, event: { judgingEnabled: true } }));
    expect(healthSummary(readings)).toEqual({ level: "ok", text: "Judging on", others: 0 });
  });
});
