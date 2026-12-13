const { createFrameIngest } = require("./frameIngest");
const { seededRandom, drawLapMs, drawHoleshotMs } = require("../raceDraws");

function makeRng(seedOption) {
  if (seedOption === "random" || seedOption === "" || seedOption === undefined || seedOption === null) {
    return { rng: Math.random, seedUsed: `random-${Date.now()}` };
  }
  const parsed = Number(seedOption);
  const seed = Number.isFinite(parsed) ? parsed : 42;
  return { rng: seededRandom(seed), seedUsed: seed };
}

// How long a finished race's results stay up before the mock starts the next race.
const RESULTS_HOLD_MS = 15000;

// Raceband R1-R8, the frequencies a club heat actually runs on, assigned round-robin by seat:
// the colours then differ across a six-pilot grid, and the channel-colour fallback gets
// exercised without a live feed.
const MOCK_FREQUENCIES = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];

// A simulated timing system (docs/normalized-schema.md, "Sources and the race frame"): it races the next race in the
// active session's running order and states it as race frames, which the frame ingest records
// and works every figure out from, as it does any timing system's. Only the simulation is here: lap
// plans, sectors, holeshots, speed traps, pit stops and its own running order. Its pilot list
// is our running order's, so an entrant's `ref` is our pilot id; pilots are matched by
// callsign, as any timing system's are. One closure over the race being simulated; its steps
// are functions of their own.
function createMockAdapter({ normalizedStore, raceStore, ws, state, options = {} }) {
  const tickMs = Number(options.mockUpdateMs) || 1500;
  const configuredSplits = Number(options.mockSplitCount);
  const splitCount = !Number.isNaN(configuredSplits) && configuredSplits > 0 ? configuredSplits : 3;
  const effectiveSplitCount = splitCount <= 1 ? 0 : splitCount;
  const lapLimit = Number(options.mockRaceLaps) || 10;
  const { rng: random, seedUsed } = makeRng(options.mockSeed);
  const ingest = createFrameIngest({ normalizedStore, raceStore, ws, state });
  let timer = null;
  let raceFinished = false;
  let lastTickAt = null;
  // Wall-clock instant the race started, set on its first tick: the frame's common start.
  let raceStartedAt = null;

  // One race's line-up, from the pilots' records, as the timing system's pilot list. The
  // channel is a seat in this race, not an attribute of a pilot, so it is assigned per race,
  // as a timing system sends it per pilot per race.
  function rosterOf(pilotIds) {
    const resolved = [];
    pilotIds.forEach((pilotId, idx) => {
      let pilot;
      try {
        pilot = raceStore.getPilot(pilotId);
      } catch (err) {
        pilot = null;
      }
      if (!pilot?.id) return;
      resolved.push({
        id: pilot.id,
        callsign: pilot.nickname || null,
        name: pilot.name || null,
        number: pilot.code || String(100 + idx + 1),
        frequencyMhz: MOCK_FREQUENCIES[idx % MOCK_FREQUENCIES.length],
      });
    });
    return resolved;
  }

  // The race being run: the next race in the active session's running order, raced by its
  // line-up. `nextRaceAtMs` is when the next race starts once this one has taken the flag; null
  // while it runs, and once the running order has run out.
  let race = null;
  let pilots = [];
  let nextRaceAtMs = null;

  // Mutable race state
  let totals = {};
  let lapsByPilot = {};
  let progressByPilot = {};
  // Each pilot's holeshot, as ms after the green flag. The timing line sits downtrack of
  // the grid, so a pilot is not on track until they reach it -- a timing system's own start for
  // each pilot (an entrant's `startedAtMs`).
  //
  // The mock has to model this or the overlays' grid handling is undemoable without a
  // live feed. One pilot is given NO holeshot at all: a DNS, sat on the grid all race. That
  // is the case the ghosted-marker treatment exists for, and the 2026-08-29 captures had
  // one in two of five heats, so it is normal rather than exotic.
  let holeshotByPilot = {};
  let holeshotsAssigned = false;

  // Clears the race state for a new race. The seed's sequence runs on, so each race of a
  // seeded run differs and the run as a whole repeats.
  function resetRace() {
    totals = {};
    lapsByPilot = {};
    progressByPilot = {};
    holeshotByPilot = {};
    holeshotsAssigned = false;
    raceFinished = false;
    raceStartedAt = null;
    lastTickAt = null;
  }

  // Sets up the next race in the active session's running order: its number and name, its
  // line-up, and the rules a timing system is set up with before the start -- how it starts
  // and how far it runs. False when there is no race to run.
  function beginRace() {
    const event = raceStore.getActiveEvent();
    const sessionId = event?.id ? raceStore.resolveActiveSessionId(event.id) : null;
    const next = sessionId ? raceStore.getNextHeat(sessionId) : null;
    const roster = next ? rosterOf(next.pilots.map((p) => p.pilotId)) : [];
    if (!roster.length) return false;
    const rules = raceStore.resolveSessionFormat(event.id, sessionId, { slotKey: next.slot, pilotIds: roster.map((p) => p.id) });
    race = {
      ref: { round: next.roundNumber, heat: next.heatInRound },
      // As a timing system labels its race: the line-up's own name, beside its round.
      label: next.nameInRound,
      headsUp: rules.startType === "heads_up",
      // The last lap anyone is started on: the distance the format's group sets, or
      // `mockRaceLaps` for an open one, which has no finish and would otherwise run forever.
      finishLaps: rules.raceDistance ?? lapLimit,
    };
    pilots = roster;
    resetRace();
    return true;
  }

  function assignHoleshots() {
    if (holeshotsAssigned) return;
    holeshotsAssigned = true;
    const dnsIdx = pilots.length > 3 ? Math.floor(random() * pilots.length) : -1;
    pilots.forEach((p, idx) => {
      if (idx === dnsIdx) return; // never crosses the line
      holeshotByPilot[p.id] = drawHoleshotMs(random);
    });
  }

  // Whether the pilot has reached the line yet.
  function isAway(pilotId, now) {
    return Number.isFinite(holeshotByPilot[pilotId]) && now >= raceStartedAt + holeshotByPilot[pilotId];
  }

  // `totalMs` split into `count` sectors, each with its running total. `runUpMs` goes on the
  // first sector: the run from the grid, in a heads-up race's lap 1.
  function splitIntoSectors(totalMs, count, runUpMs) {
    if (!count || count <= 0) return [];
    const ratios = Array.from({ length: count }).map(() => 0.7 + (random() - 0.5) * 0.2);
    const sum = ratios.reduce((s, r) => s + r, 0) || 1;
    const sectors = ratios.map((r, idx) => ({
      idx: idx + 1,
      sectorTimeMs: Math.max(500, (r / sum) * totalMs),
    }));
    const diff = totalMs - sectors.reduce((s, seg) => s + seg.sectorTimeMs, 0);
    sectors[sectors.length - 1].sectorTimeMs += diff;
    sectors[0].sectorTimeMs += runUpMs;
    let cumulative = 0;
    return sectors.map((s) => {
      cumulative += s.sectorTimeMs;
      return { ...s, cumulativeMs: cumulative };
    });
  }

  function randomSpeedTraps(lapIdx) {
    if (random() > 0.45) return [];
    const trapCount = Math.max(1, Math.floor(random() * 4));
    return Array.from({ length: trapCount }).map((_, idx) => ({
      trapNumber: idx + 1,
      lapStart: lapIdx,
      lapFinish: lapIdx,
      speedKph: Math.round((20 + random() * 20) * 1000) / 1000,
    }));
  }

  function randomPitStops(lapIdx) {
    if (random() > 0.12) return [];
    return [
      {
        stopNumber: 1,
        lapStart: lapIdx,
        lapFinish: lapIdx,
        timeMs: Math.round((2 + random() * 60) * 1000),
      },
    ];
  }

  // Plans the pilot's next lap and lists it, or null when they have none to start: the race's
  // distance is run, or (lap 1) they haven't reached the line. In a heads-up race lap 1 runs from
  // the tone, so the run from the grid is part of it, as timing systems time it; in qualifying each
  // pilot's lap 1 runs from their own start.
  function startLap(pilotId, now) {
    const nextLapIdx = (totals[pilotId]?.laps ?? 0) + 1;
    if (nextLapIdx > race.finishLaps) return null;
    if (nextLapIdx === 1 && !isAway(pilotId, now)) return null;
    const lapMs = drawLapMs(random);
    const runUpMs = nextLapIdx === 1 && race.headsUp ? holeshotByPilot[pilotId] : 0;
    const sectors = splitIntoSectors(lapMs, effectiveSplitCount, runUpMs);
    (lapsByPilot[pilotId] ||= []).push({ idx: nextLapIdx, lapTimeMs: null, sectors: [], speedTraps: [], pitStops: [] });
    return { lapIdx: nextLapIdx, targetMs: lapMs + runUpMs, elapsedMs: 0, sectors, emittedCount: 0 };
  }

  // Moves a pilot on by `deltaMs`: banks the sectors they pass, and completes their lap and
  // starts the next. Lap 1 runs from when its clock started, not from this tick, and a lap ends
  // part way through a tick, what it ran over going to the next: the laps then add up to the
  // mock's own clock, which the track markers are placed by.
  function advance(pilotId, now, deltaMs) {
    const current = totals[pilotId] || { laps: 0, totalTimeMs: 0 };
    totals[pilotId] = current;
    let plan = progressByPilot[pilotId];
    if (!plan) {
      plan = startLap(pilotId, now);
      if (!plan) return;
      progressByPilot[pilotId] = plan;
      if (plan.lapIdx === 1) {
        const clockFrom = race.headsUp ? raceStartedAt : raceStartedAt + holeshotByPilot[pilotId];
        plan.elapsedMs = now - clockFrom - deltaMs;
      }
    }
    plan.elapsedMs += deltaMs;
    const lap = lapsByPilot[pilotId].find((entry) => entry.idx === plan.lapIdx);
    while (plan.emittedCount < plan.sectors.length && plan.elapsedMs >= plan.sectors[plan.emittedCount].cumulativeMs) {
      const { idx, sectorTimeMs } = plan.sectors[plan.emittedCount];
      lap.sectors.push({ idx, sectorTimeMs });
      plan.emittedCount += 1;
    }
    if (plan.elapsedMs < plan.targetMs) return;

    const laps = current.laps + 1;
    totals[pilotId] = { laps, totalTimeMs: current.totalTimeMs + plan.targetMs };
    lap.lapTimeMs = plan.targetMs;
    lap.speedTraps = randomSpeedTraps(plan.lapIdx);
    lap.pitStops = randomPitStops(plan.lapIdx);
    delete progressByPilot[pilotId];
    if (laps < race.finishLaps) {
      const nextPlan = startLap(pilotId, now);
      if (nextPlan) {
        nextPlan.elapsedMs = plan.elapsedMs - plan.targetMs;
        progressByPilot[pilotId] = nextPlan;
      }
    }
  }

  // The mock's own running order, as a timing system states one: `[{ pilotId, laps,
  // position }]`, leader first. Pilots nothing separates yet, as on the grid, stay in seat order.
  function runningOrder(now) {
    return pilots
      .map(({ id: pilotId }) => {
        const entry = totals[pilotId];
        const progress = progressByPilot[pilotId];
        // Tie-break on race time at the pilot's most recent timing-boundary crossing
        // (lap line or sector timer), using the planned cumulative sector time rather
        // than the tick-observed clock: earlier crossing ranks ahead. Using the live
        // elapsedMs instead would rank by how long they've been in the current lap,
        // which inverts the order (the earliest finisher has been in it longest), and
        // tick-quantized observation times tie pilots who crossed in the same tick.
        const inLapMs =
          progress && progress.emittedCount > 0
            ? progress.sectors[progress.emittedCount - 1].cumulativeMs
            : 0;
        const progressFraction =
          progress && progress.targetMs
            ? Math.min(1, progress.elapsedMs / progress.targetMs)
            : 0;
        const sectorFraction =
          progress && effectiveSplitCount > 0
            ? Math.min(effectiveSplitCount, progress.emittedCount || 0) / effectiveSplitCount
            : progressFraction;
        return {
          pilotId,
          laps: entry.laps,
          effectiveTimeMs: entry.totalTimeMs + inLapMs,
          distanceScore: entry.laps + sectorFraction,
          // Everything above scores zero until the first sector timer, so without this a
          // pilot who is flying ties with those still sat on the grid, and the stable sort
          // hands the lead to whoever is seated first.
          started: isAway(pilotId, now),
        };
      })
      .sort((a, b) => {
        if (a.started !== b.started) return a.started ? -1 : 1; // on track beats on the grid
        if (a.distanceScore !== b.distanceScore) return b.distanceScore - a.distanceScore; // farther along first
        if (a.laps === b.laps) return a.effectiveTimeMs - b.effectiveTimeMs;
        return b.laps - a.laps;
      })
      .map(({ pilotId, laps }, idx) => ({ pilotId, laps, position: idx + 1 }));
  }

  // Whether the race has reached its distance: a qualifier once its leader has, a heads-up race
  // once everyone who started has, as a real one ends. Ending a heads-up race on the leader
  // would leave the rest short of the distance, which reads as did-not-finish.
  function flagFalls(order) {
    if (!race.headsUp) return order[0]?.laps >= race.finishLaps;
    const starters = Object.entries(totals).filter(([pilotId]) => Number.isFinite(holeshotByPilot[pilotId]));
    return starters.length > 0 && starters.every(([, entry]) => entry.laps >= race.finishLaps);
  }

  // A pilot's race so far as the frame's entrant: the laps they have completed, then the one
  // they are on with the sectors banked so far, their speed traps, pit stops and totals. A pilot
  // who never left the grid did not start. Qualifying states each pilot's own start once they
  // reach the line, as timing systems do; a heads-up race has only the common one.
  function entrantOf(pilot, position, now) {
    const laps = lapsByPilot[pilot.id] || [];
    const completed = laps.filter((lap) => lap.lapTimeMs !== null);
    const current = totals[pilot.id];
    return {
      ref: pilot.id,
      callsign: pilot.callsign,
      name: pilot.name,
      number: pilot.number,
      frequencyMhz: pilot.frequencyMhz,
      position,
      startedAtMs: !race.headsUp && isAway(pilot.id, now) ? raceStartedAt + holeshotByPilot[pilot.id] : null,
      scoredLaps: current.laps,
      totalSeconds: current.laps ? current.totalTimeMs / 1000 : null,
      didNotStart: !Number.isFinite(holeshotByPilot[pilot.id]),
      laps: laps.map((lap) => ({
        number: lap.idx,
        seconds: lap.lapTimeMs === null ? null : lap.lapTimeMs / 1000,
        counts: lap.lapTimeMs !== null,
        sectors: lap.sectors.map((s) => ({ number: s.idx, seconds: s.sectorTimeMs / 1000 })),
      })),
      speedTraps: completed.flatMap((lap) =>
        lap.speedTraps.map((t) => ({ number: t.trapNumber, lapStart: t.lapStart, lapFinish: t.lapFinish, kph: t.speedKph }))
      ),
      pitStops: completed.flatMap((lap) =>
        lap.pitStops.map((p) => ({ number: p.stopNumber, lapStart: p.lapStart, lapFinish: p.lapFinish, seconds: p.timeMs / 1000 }))
      ),
    };
  }

  // The race as a frame, its entrants in the mock's running order. Green from its first tick,
  // checkered from the flag until the next race: the mock has no staging.
  function frameOf(order, now) {
    const byId = new Map(pilots.map((pilot) => [pilot.id, pilot]));
    return {
      source: { kind: "mock" },
      race: { ref: race.ref, label: race.label, className: "Mock", state: raceFinished ? "finished" : "racing", startedAtMs: raceStartedAt },
      entrants: order.map(({ pilotId, position }) => entrantOf(byId.get(pilotId), position, now)),
    };
  }

  function tick() {
    const now = Date.now();
    if (nextRaceAtMs !== null && now >= nextRaceAtMs) {
      nextRaceAtMs = null;
      if (!beginRace()) console.log("[mock] the running order has run out; holding the last race");
    }
    if (raceStartedAt === null) {
      raceStartedAt = now;
      assignHoleshots();
    }
    const deltaMs = lastTickAt ? now - lastTickAt : tickMs;
    lastTickAt = now;
    if (!raceFinished) pilots.forEach((p) => advance(p.id, now, deltaMs));

    const order = runningOrder(now);
    if (!raceFinished && flagFalls(order)) {
      raceFinished = true;
      nextRaceAtMs = now + RESULTS_HOLD_MS;
    }
    // Recorded once: the frame never changes after the flag.
    const frame = frameOf(order, now);
    ingest.frame(frame, { contentKey: JSON.stringify(frame), lastUpdateMs: now, isActive: true, adapterMeta: {} });
    ingest.publish({ ageMs: 0, isActive: true });
  }

  function start() {
    // The mock races the event's format: with no race to run in the active session there is
    // nothing to simulate.
    if (!beginRace()) {
      ingest.setStatus({
        state: "error",
        lastUpdateMs: Date.now(),
        lastError: "No race to run: the mock races the next race in the active session's running order. Set one up on the Format page.",
      });
      // Sent, because nothing else will be: a source that never ticks never broadcasts, and
      // the reason is the one thing the admin needs to see.
      ws.broadcast({ status: { ageMs: null, isActive: false }, normalized: normalizedStore.getState() });
      console.warn("[mock] no race to run in the active session; not starting");
      return { stop };
    }
    ingest.setStatus({ state: "connecting", lastUpdateMs: null, lastError: null });
    console.log(`[mock] starting with seed: ${seedUsed}`);
    timer = setInterval(tick, tickMs);
    tick(); // immediate first update
    return { stop };
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    ingest.stop();
  }

  return { start, stop, getStatus: ingest.getStatus, arriving: ingest.arriving };
}

module.exports = createMockAdapter;
