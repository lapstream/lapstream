function formatToTenth(value) {
  if (!Number.isFinite(value)) return null;
  return Number(value).toFixed(1);
}

function buildSpeedTrapCallout({ pilotId, lapIdx, trapNumber, speedKph }, now, ttlMs) {
  if (!Number.isFinite(speedKph)) return null;
  const valueDisplay = formatToTenth(speedKph);
  return {
    id: `${pilotId}-speedTrap-${lapIdx}-${trapNumber ?? "x"}-${now}`,
    type: "speedTrap",
    label: trapNumber ? `Trap ${trapNumber}` : "Speed Trap",
    value: speedKph,
    unit: "kph",
    display: `${valueDisplay} kph`,
    lapIdx,
    createdAt: now,
    expiresAt: now + ttlMs,
  };
}

function buildPitStopCallout({ pilotId, lapIdx, stopNumber, timeMs }, now, ttlMs) {
  if (!Number.isFinite(timeMs)) return null;
  const valueSeconds = timeMs / 1000;
  const valueDisplay = formatToTenth(valueSeconds);
  return {
    id: `${pilotId}-pitStop-${lapIdx}-${stopNumber ?? "x"}-${now}`,
    type: "pitStop",
    label: "Pit Stop",
    value: valueSeconds,
    unit: "s",
    display: `${valueDisplay}s`,
    lapIdx,
    createdAt: now,
    expiresAt: now + ttlMs,
  };
}

function createCalloutTracker({ ttlMs = 5000 } = {}) {
  let seen = new Set();
  let calloutsByPilot = {};
  let lastSessionId = null;
  // Every pilot id we have ever handed back in a published map. Deliberately NOT
  // cleared by reset(): the normalized store still holds whatever we last published,
  // so after a session change or a source restart we still owe those pilots an
  // explicit clear. See withClears() for why that matters.
  let publishedPilotIds = new Set();

  function isNewerEntry(candidate, current, numberKey) {
    if (!current) return true;
    const candFinish = Number.isFinite(candidate?.lapFinish) ? candidate.lapFinish : -Infinity;
    const currFinish = Number.isFinite(current?.lapFinish) ? current.lapFinish : -Infinity;
    if (candFinish !== currFinish) return candFinish > currFinish;
    const candStart = Number.isFinite(candidate?.lapStart) ? candidate.lapStart : -Infinity;
    const currStart = Number.isFinite(current?.lapStart) ? current.lapStart : -Infinity;
    if (candStart !== currStart) return candStart > currStart;
    const candNum = Number.isFinite(candidate?.[numberKey]) ? candidate[numberKey] : -Infinity;
    const currNum = Number.isFinite(current?.[numberKey]) ? current[numberKey] : -Infinity;
    return candNum > currNum;
  }

  function reset() {
    seen = new Set();
    calloutsByPilot = {};
  }

  // Build the map to publish: the currently active callouts, plus an explicit empty
  // array for every pilot we have published before who no longer has any.
  //
  // The explicit empty is the whole point. normalizedStore.setState() recursively
  // merges rather than replaces, so a pilot key simply *dropped* from the map keeps
  // its old callouts in the store forever — the overlay would show a speed trap that
  // expired minutes ago. Dropping a key means "unchanged", never "gone".
  function withClears() {
    const next = {};
    publishedPilotIds.forEach((pilotId) => {
      next[pilotId] = [];
    });
    Object.entries(calloutsByPilot).forEach(([pilotId, callouts]) => {
      next[pilotId] = callouts;
      publishedPilotIds.add(pilotId);
    });
    return next;
  }

  function shouldEmit(normalized) {
    const isStaging = normalized?.raceFlags?.state === "staging";
    const isRacing =
      normalized?.raceFlags?.state === "racing" || normalized?.session?.inProgress;
    return isRacing && !isStaging;
  }

  function cleanup(now) {
    const next = {};
    Object.entries(calloutsByPilot).forEach(([pilotId, callouts]) => {
      const active = (callouts || []).filter((c) => (c?.expiresAt ?? 0) > now);
      if (active.length) next[pilotId] = active;
    });
    calloutsByPilot = next;
  }

  // Expire stale callouts, raise any new ones, and return the map to publish.
  //
  // Always returns a map that is safe to publish as-is: callers must hand the whole
  // result to setState, since the empty arrays it contains are what actually clear
  // expired callouts from the overlay.
  //
  // Once racing stops, callouts already on screen are left to live out their TTL —
  // only *new* ones stop being raised — so a trap set on the final lap isn't yanked
  // away the instant the race is flagged finished.
  function update(normalized) {
    const now = Date.now();
    if (!normalized) {
      cleanup(now);
      return withClears();
    }
    const sessionId = normalized?.session?.id || null;
    if (sessionId !== lastSessionId) {
      reset();
      lastSessionId = sessionId;
    }

    cleanup(now);

    if (!shouldEmit(normalized)) {
      return withClears();
    }

    const laps = Array.isArray(normalized?.laps) ? normalized.laps : [];
    const latestSpeedTrap = {};
    const latestPitStop = {};

    laps.forEach((lap) => {
      const pilotId = String(lap?.pilotId ?? "");
      if (!pilotId) return;
      const lapIdx = lap?.idx ?? lap?.lapIdx ?? lap?.lapNumber ?? null;

      (lap?.speedTraps || []).forEach((trap, idx) => {
        const trapNumber = trap?.trapNumber ?? trap?.speedTrapNumber ?? idx + 1;
        const speedKph = trap?.speedKph ?? trap?.speedTrapKPH ?? null;
        const lapFinish =
          Number(trap?.lapFinish ?? trap?.lapNumberFinish ?? lapIdx ?? null) || null;
        const lapStart =
          Number(trap?.lapStart ?? trap?.lapNumberStart ?? lapFinish ?? null) || null;
        const candidate = {
          pilotId,
          lapIdx,
          lapStart,
          lapFinish,
          trapNumber,
          speedKph,
        };
        if (isNewerEntry(candidate, latestSpeedTrap[pilotId], "trapNumber")) {
          latestSpeedTrap[pilotId] = candidate;
        }
      });

      (lap?.pitStops || []).forEach((stop, idx) => {
        const stopNumber = stop?.stopNumber ?? stop?.pitStopNumber ?? idx + 1;
        const timeMs =
          stop?.timeMs ??
          (Number.isFinite(stop?.pitStopTimeSeconds) ? stop.pitStopTimeSeconds * 1000 : null);
        const lapFinish =
          Number(stop?.lapFinish ?? stop?.lapNumberFinish ?? lapIdx ?? null) || null;
        const lapStart =
          Number(stop?.lapStart ?? stop?.lapNumberStart ?? lapFinish ?? null) || null;
        const candidate = {
          pilotId,
          lapIdx,
          lapStart,
          lapFinish,
          stopNumber,
          timeMs,
        };
        if (isNewerEntry(candidate, latestPitStop[pilotId], "stopNumber")) {
          latestPitStop[pilotId] = candidate;
        }
      });
    });

    Object.values(latestSpeedTrap).forEach((entry) => {
      const keyLap = entry.lapIdx ?? entry.lapFinish ?? entry.lapStart ?? "x";
      const key = `${entry.pilotId}|${keyLap}|speedTrap|${entry.trapNumber ?? "x"}`;
      if (seen.has(key)) return;
      const callout = buildSpeedTrapCallout(
        {
          pilotId: entry.pilotId,
          lapIdx: entry.lapIdx ?? entry.lapFinish ?? entry.lapStart ?? null,
          trapNumber: entry.trapNumber ?? null,
          speedKph: entry.speedKph ?? null,
        },
        now,
        ttlMs
      );
      if (!callout) return;
      seen.add(key);
      const existing = calloutsByPilot[entry.pilotId] || [];
      calloutsByPilot[entry.pilotId] = existing.filter((c) => c.type !== "speedTrap");
      calloutsByPilot[entry.pilotId].push(callout);
    });

    Object.values(latestPitStop).forEach((entry) => {
      const keyLap = entry.lapIdx ?? entry.lapFinish ?? entry.lapStart ?? "x";
      const key = `${entry.pilotId}|${keyLap}|pitStop|${entry.stopNumber ?? "x"}`;
      if (seen.has(key)) return;
      const callout = buildPitStopCallout(
        {
          pilotId: entry.pilotId,
          lapIdx: entry.lapIdx ?? entry.lapFinish ?? entry.lapStart ?? null,
          stopNumber: entry.stopNumber ?? null,
          timeMs: entry.timeMs ?? null,
        },
        now,
        ttlMs
      );
      if (!callout) return;
      seen.add(key);
      const existing = calloutsByPilot[entry.pilotId] || [];
      calloutsByPilot[entry.pilotId] = existing.filter((c) => c.type !== "pitStop");
      calloutsByPilot[entry.pilotId].push(callout);
    });

    return withClears();
  }

  return { update, reset };
}

module.exports = { createCalloutTracker };
