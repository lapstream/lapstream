import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { changesInForce, dragRange, editUntilMs, handTime, moveOps, placeOps, placeProblem, removeOps, replacedBy, snapTarget } from "@/lib/raceEdits";
import { undoText } from "@/lib/raceLanes";
import { timersOf } from "@/lib/raceTimers";
import { useToast } from "../Toast";
import useNudge from "./useNudge";

// A drag shorter than this is a click: it selects the flag rather than moving it.
const DRAG_PX = 3;

// The lane on `timerSlot`, and the index of the flag `key` in it (-1 with none).
const laneIn = (lanes, timerSlot) => lanes.find((lane) => lane.timerSlot === timerSlot);
const flagIn = (lane, key) => lane?.flags.findIndex((flag) => flag.key === key) ?? -1;

// Dragging a flag: picked up at `x` px, it moves only once dragged past a few pixels, held
// between its neighbours, and pulled by the magnet (`targetAt`); let go, it is moved (`move`), or
// selected if it never moved. A nudge waiting to be sent (useNudge) waits for the drag, which it
// gives way to if they are of the same lap.
function useFlagDrag({ page, lanes, serverNow, targetAt, move, onSelect, sendNudge, dropNudge, pauseNudge }) {
  const [drag, setDrag] = useState(null);
  return {
    drag,
    startDrag(timerSlot, key, x) {
      pauseNudge();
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
      if (!drag.moved) {
        sendNudge();
        return onSelect({ timerSlot: drag.timerSlot, key: drag.key });
      }
      dropNudge(drag.key);
      const lane = laneIn(lanes, drag.timerSlot);
      move(lane, lane.flags[flagIn(lane, drag.key)], drag.target);
    },
  };
}

// Sends the race director's changes one at a time: one made while another is saving waits for it,
// and is made to the lap as that left it. `send(bodyOf, made)` posts `bodyOf(flagNow)` and shows the
// race it gives; a refusal is said on the page. `flagNow(flag)` is a flag as it is by then. `made`
// says which lap the change makes: at `atMs` for `pilotId` on `timerSlot` of the timer `split`, from the flag `from` if it
// moves one, and selected if `select()`. Answers with that lap's flag, null if there is none.
function useSendChange({ page, setPage, onSelect, setNotice }) {
  const last = useRef(Promise.resolve());
  // Flags moved by the changes saving now, by their key before.
  const moved = useRef(new Map());
  const flagNow = (flag) => moved.current.get(flag.key) ?? flag;

  async function post(bodyOf, made) {
    try {
      const race = await api.post(`/api/race-control/races/${page.heatId}/changes`, bodyOf(flagNow));
      setPage(race);
      if (!made) return null;
      const lane = timersOf(race)
        .find((timer) => timer.split === made.split)
        ?.lanes.find((candidate) => candidate.seat.pilotId === made.pilotId);
      const flag = lane?.flags.find((candidate) => Math.abs(candidate.atMs - made.atMs) < 1) ?? null;
      if (flag && made.from) moved.current.set(made.from.key, flag);
      if (flag && made.select()) onSelect({ timerSlot: made.timerSlot, key: flag.key });
      return flag;
    } catch (error) {
      setNotice(error.message);
      return null;
    }
  }

  return function send(bodyOf, made = null) {
    setNotice(null);
    const sent = last.current.then(() => post(bodyOf, made));
    last.current = sent;
    sent.then(() => last.current === sent && moved.current.clear());
    return sent;
  };
}

// Moves `lane`'s pilot onto the spare `timerSlot` before the start, off one giving trouble.
function useMoveToSpare({ setPage, setNotice }) {
  const toast = useToast();
  return function moveTo(lane, timerSlot) {
    setNotice(null);
    api
      .post("/api/race-control/commands", { kind: "seat", pilotId: lane.seat.pilotId, timerSlot })
      .then((next) => {
        setPage(next);
        toast(`${lane.seat.callsign || lane.seat.name} moved to timer slot ${timerSlot}`, "success");
      })
      .catch((error) => setNotice(error.message));
  };
}

// What undoing does next, for the Undo buttons' hover: takes back a nudge not sent yet, else the
// change `nextUndo`.
function undoTitle(nudgeWaiting, nextUndo, page) {
  if (nudgeWaiting) return "Undo: put the lap back where it was (Ctrl+Z)";
  return nextUndo ? `${undoText(nextUndo, page, false)} (Ctrl+Z)` : "Nothing to undo";
}

// The race director's changes on the Race control page (lib/raceEdits.js), each sent to race
// control as one change (`POST /api/race-control/races/:heatId/changes`) and the race shown as it
// comes back (`setPage`). A live race can be changed once its tone has sounded; one read back,
// once it has been finalised, and neither once its results are `locked`. `serverNow()` is the server's clock; `selected` and `onSelect` the
// timeline's selection, which follows a lap moved or made. `timer` is the one worked on (lib/raceTimers.js), a
// crossing of a split timer being changed as a lap is, and `store` its signal.
export default function useRaceEdits({ page, setPage, live, locked, timer, store, serverNow, selected, onSelect }) {
  const { split, lanes, levels } = timer;
  const [magnet, setMagnet] = useState(true);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState(null);
  const moveTo = useMoveToSpare({ setPage, setNotice });
  const editable = !locked && page.heatId !== null && (live ? page.state === "racing" || page.state === "ended" : page.finalised === true);

  // The ops of a change to what this timer timed.
  const here = (ops) => (split ? ops.map((op) => ({ ...op, split })) : ops);
  const send = useSendChange({ page, setPage, onSelect, setNotice });

  // Where the magnet pulls `atMs` in `lane` within `range`; off, exactly there, timed by hand.
  function targetAt(lane, atMs, msPerPx, range, self = null) {
    const snapped = magnet ? snapTarget({ lane, store, background: lane.background, peakAbove: levels.peakAbove, atMs, msPerPx, range, self }) : null;
    return snapped ?? { atMs: handTime(atMs, page.toneAtMs), how: "hand" };
  }

  // Moves a counted lap to `target`, then selects it if `select()`: nothing to send when it goes
  // back to its own crossing.
  async function move(lane, flag, target, select = () => true) {
    const { pilotId } = lane.seat;
    if (!moveOps(flag, pilotId, target).length) return flag;
    return send((flagNow) => ({ ops: here(moveOps(flagNow(flag), pilotId, target)) }), { split, timerSlot: lane.timerSlot, pilotId, atMs: target.atMs, from: flag, select });
  }

  const { nudge, nudgeBy, nudgeWaiting, sendNudge, dropNudge, pauseNudge } = useNudge({ page, lanes, serverNow, move, selected });

  // Places a lap in `lane` at `target`, then selects it if `select()`. At a split, it takes the place of the
  // crossing that lap already has there.
  function placeLap(lane, target, select = () => true) {
    const replaced = replacedBy(lane, target.atMs);
    if (replaced) {
      dropNudge(replaced.key);
      return move(lane, replaced, target, select);
    }
    sendNudge();
    const { pilotId } = lane.seat;
    return send(() => ({ ops: here(placeOps(pilotId, target)) }), { split, timerSlot: lane.timerSlot, pilotId, atMs: target.atMs, select });
  }

  // The change Undo takes back next; none while a nudge waits to be sent, as it takes that back.
  const nextUndo = nudgeWaiting ? null : (changesInForce(page.changes).at(-1) ?? null);
  return {
    editable,
    magnet,
    toggleMagnet: () => setMagnet((on) => !on),
    adding,
    setAdding: (on) => setAdding(editable && on),
    notice,
    setNotice,
    canUndo: editable && (nudgeWaiting || nextUndo !== null),
    nextUndo,
    undoTitle: undoTitle(nudgeWaiting, nextUndo, page),
    undo: () => dropNudge() || send(() => ({ undo: true })),
    ...useFlagDrag({ page, lanes, serverNow, targetAt, move, onSelect, sendNudge, dropNudge, pauseNudge }),
    nudge,
    nudgeBy,
    // Takes a counted lap away: its crossing stops counting, or its hand lap goes.
    remove(timerSlot, key) {
      const lane = laneIn(lanes, timerSlot);
      const flag = lane?.flags[flagIn(lane, key)];
      if (!flag) return;
      dropNudge(key);
      send((flagNow) => ({ ops: here(removeOps(flagNow(flag))) }));
    },
    // Marks one of the race's checks fine, by its key: looked at and found right.
    markFine(key) {
      sendNudge();
      send(() => ({ ops: [{ op: "fine", check: key }] }));
    },
    moveTo,
    // Counts a detection race control left out.
    count(timerSlot, detection) {
      placeLap(laneIn(lanes, timerSlot), { crossingId: detection.crossingId, atMs: detection.atMs });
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
      placeLap(lane, target);
    },
    // A lap typed into the table at `atMs` in `timerSlot`'s lane: the flag `key` moved there, or a
    // new lap with no `key`. Selected once made, unless `select` is false, as when Tab has moved
    // the cursor on.
    typeLap(timerSlot, key, atMs, select = true) {
      const lane = laneIn(lanes, timerSlot);
      const target = { atMs, how: "typed" };
      if (!key) return placeLap(lane, target, () => select);
      dropNudge(key);
      move(lane, lane.flags[flagIn(lane, key)], target, () => select);
    },
  };
}
