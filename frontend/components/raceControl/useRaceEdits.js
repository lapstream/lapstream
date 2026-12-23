import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { changesInForce, dragRange, editUntilMs, handTime, moveOps, placeOps, placeProblem, removeOps, snapTarget } from "@/lib/raceEdits";
import { undoText } from "@/lib/raceLanes";
import { useToast } from "../Toast";

// A run of nudges is sent as one change once the arrows have been left this long, so holding an
// arrow down is one undo, not twenty.
const NUDGE_SETTLE_MS = 700;
const NUDGE_STEP_MS = 50;
// A drag shorter than this is a click: it selects the flag rather than moving it.
const DRAG_PX = 3;

// The lane on `timerSlot`, and the index of the flag `key` in it (-1 with none).
const laneIn = (lanes, timerSlot) => lanes.find((lane) => lane.timerSlot === timerSlot);
const flagIn = (lane, key) => lane?.flags.findIndex((flag) => flag.key === key) ?? -1;

// Dragging a flag: picked up at `x` px, it moves only once dragged past a few pixels, held
// between its neighbours, and pulled by the magnet (`targetAt`); let go, it is moved (`move`), or
// selected if it never moved.
function useFlagDrag({ page, lanes, serverNow, targetAt, move, onSelect }) {
  const [drag, setDrag] = useState(null);
  return {
    drag,
    startDrag(timerSlot, key, x) {
      setDrag({ timerSlot, key, startX: x, moved: false, target: null });
    },
    dragTo(atMs, x, msPerPx) {
      setDrag((current) => {
        if (!current || (!current.moved && Math.abs(x - current.startX) < DRAG_PX)) return current;
        const lane = laneIn(lanes, current.timerSlot);
        const idx = flagIn(lane, current.key);
        const range = dragRange(lane, idx, page.toneAtMs, editUntilMs(page, serverNow()));
        const clamped = Math.min(range[1], Math.max(range[0], atMs));
        return { ...current, moved: true, target: targetAt(lane, clamped, msPerPx, range, lane.flags[idx]) };
      });
    },
    endDrag() {
      setDrag(null);
      if (!drag) return;
      if (!drag.moved) return onSelect({ timerSlot: drag.timerSlot, key: drag.key });
      const lane = laneIn(lanes, drag.timerSlot);
      move(lane, lane.flags[flagIn(lane, drag.key)], drag.target);
    },
  };
}

// Nudging the selected lap a step either way with the arrows, timed by hand: shown where it has
// got to, and sent as one change (`move`) once the arrows settle.
function useNudge({ page, lanes, serverNow, move, selected }) {
  const [nudge, setNudge] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const settle = (pending) => {
    const lane = laneIn(lanes, pending.timerSlot);
    const flag = lane?.flags[flagIn(lane, pending.key)];
    setNudge(null);
    if (flag && pending.atMs !== flag.atMs) move(lane, flag, { atMs: pending.atMs, how: "hand" });
  };
  return {
    nudge,
    nudgeBy(direction) {
      const lane = selected && laneIn(lanes, selected.timerSlot);
      const idx = flagIn(lane, selected?.key);
      if (idx < 0) return;
      const range = dragRange(lane, idx, page.toneAtMs, editUntilMs(page, serverNow()));
      const from = nudge?.key === selected.key ? nudge.atMs : lane.flags[idx].atMs;
      const pending = { ...selected, atMs: Math.min(range[1], Math.max(range[0], handTime(from + direction * NUDGE_STEP_MS, page.toneAtMs))) };
      setNudge(pending);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => settle(pending), NUDGE_SETTLE_MS);
    },
  };
}

// The race director's changes on the Race control page (lib/raceEdits.js), each sent to race
// control as one change (`POST /api/race-control/races/:heatId/changes`) and the race shown as it
// comes back (`setPage`). A live race can be changed once its tone has sounded; one read back,
// once it has been finalised, and neither once its results are `locked`. `serverNow()` is the server's clock; `selected` and `onSelect` the
// timeline's selection, which follows a lap moved or made.
export default function useRaceEdits({ page, setPage, live, locked, lanes, store, serverNow, selected, onSelect }) {
  const toast = useToast();
  const [magnet, setMagnet] = useState(true);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState(null);
  const editable = !locked && page.heatId !== null && (live ? page.state === "racing" || page.state === "ended" : page.finalised === true);

  // Sends one change, shows the race it gives, and selects the lap made at `selectAtMs` in
  // `timerSlot`'s lane, if any. A refusal is said on the page.
  function send(body, { timerSlot = null, selectAtMs = null } = {}) {
    setNotice(null);
    return api
      .post(`/api/race-control/races/${page.heatId}/changes`, body)
      .then((race) => {
        setPage(race);
        if (selectAtMs === null) return;
        const pilotId = laneIn(lanes, timerSlot).seat.pilotId;
        const pass = race.score.pilots.find((pilot) => pilot.pilotId === pilotId)?.passes.find((candidate) => Math.abs(candidate.atMs - selectAtMs) < 1);
        if (pass) onSelect({ timerSlot, key: pass.crossingId !== undefined ? `crossing:${pass.crossingId}` : `hand:${pass.handLapId}` });
      })
      .catch((error) => setNotice(error.message));
  }

  // Where the magnet pulls `atMs` in `lane` within `range`; off, exactly there, timed by hand.
  function targetAt(lane, atMs, msPerPx, range, self = null) {
    const snapped = magnet ? snapTarget({ lane, store, background: lane.background, peakAbove: page.race.levels.peakAbove, atMs, msPerPx, range, self }) : null;
    return snapped ?? { atMs: handTime(atMs, page.toneAtMs), how: "hand" };
  }

  // Moves a counted lap to `target`, then selects it unless `select` is false: nothing to send
  // when it goes back to its own crossing.
  function move(lane, flag, target, select = true) {
    const ops = moveOps(flag, lane.seat.pilotId, target);
    if (ops.length) send({ ops }, { timerSlot: lane.timerSlot, selectAtMs: select ? target.atMs : null });
  }

  // The change Undo takes back next.
  const nextUndo = changesInForce(page.changes).at(-1) ?? null;
  return {
    editable,
    magnet,
    toggleMagnet: () => setMagnet((on) => !on),
    adding,
    setAdding: (on) => setAdding(editable && on),
    notice,
    setNotice,
    canUndo: editable && nextUndo !== null,
    nextUndo,
    // What undoing does next, for the Undo buttons' hover.
    undoTitle: nextUndo ? `${undoText(nextUndo, page, false)} (Ctrl+Z)` : "Nothing to undo",
    undo: () => send({ undo: true }),
    ...useFlagDrag({ page, lanes, serverNow, targetAt, move, onSelect }),
    ...useNudge({ page, lanes, serverNow, move, selected }),
    // Takes a counted lap away: its crossing stops counting, or its hand lap goes.
    remove(timerSlot, key) {
      const lane = laneIn(lanes, timerSlot);
      const flag = lane?.flags[flagIn(lane, key)];
      if (flag) send({ ops: removeOps(flag) });
    },
    // Marks one of the race's checks fine, by its key: looked at and found right.
    markFine(key) {
      send({ ops: [{ op: "fine", check: key }] });
    },
    // Moves `lane`'s pilot onto the spare `timerSlot` before the start, off one giving trouble.
    moveTo(lane, timerSlot) {
      setNotice(null);
      api
        .post("/api/race-control/commands", { kind: "seat", pilotId: lane.seat.pilotId, timerSlot })
        .then((next) => {
          setPage(next);
          toast(`${lane.seat.callsign || lane.seat.name} moved to timer slot ${timerSlot}`, "success");
        })
        .catch((error) => setNotice(error.message));
    },
    // Counts a detection race control left out.
    count(timerSlot, detection) {
      send({ ops: placeOps(null, { crossingId: detection.crossingId }) }, { timerSlot, selectAtMs: detection.atMs });
    },
    // Places a lap at `atMs` in `timerSlot`'s lane: a detection near it counted, the top of a peak
    // near it, or there, timed by hand.
    place(timerSlot, atMs, msPerPx) {
      const lane = laneIn(lanes, timerSlot);
      const untilMs = editUntilMs(page, serverNow());
      const target = targetAt(lane, atMs, msPerPx, [page.toneAtMs, untilMs]);
      const problem = placeProblem(lane, target.atMs, page.toneAtMs, untilMs);
      setAdding(false);
      if (problem) return setNotice(problem);
      send({ ops: placeOps(lane.seat.pilotId, target) }, { timerSlot, selectAtMs: target.atMs });
    },
    // A lap typed into the table at `atMs` in `timerSlot`'s lane: the flag `key` moved there, or a
    // new lap with no `key`. Selected once made, unless `select` is false, as when Tab has moved
    // the cursor on.
    typeLap(timerSlot, key, atMs, select = true) {
      const lane = laneIn(lanes, timerSlot);
      const target = { atMs, how: "typed" };
      if (key) return move(lane, lane.flags[flagIn(lane, key)], target, select);
      send({ ops: placeOps(lane.seat.pilotId, target) }, { timerSlot, selectAtMs: select ? atMs : null });
    },
  };
}
