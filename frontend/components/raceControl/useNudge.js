import { useEffect, useRef, useState } from "react";
import { dragRange, editUntilMs, handTime } from "@/lib/raceEdits";

// A run of nudges is sent as one change once the arrows have been left this long, so holding an
// arrow down is one undo, not twenty.
const NUDGE_SETTLE_MS = 700;
const NUDGE_STEP_MS = 50;

// Nudging the selected lap a step either way with the arrows, timed by hand: shown where it has
// got to (`nudge`) until it is saved, and sent as one change once the arrows settle. `move` is
// useRaceEdits's, answering with the flag the lap has become. Every other change has to say what
// becomes of a nudge still waiting to be sent: `sendNudge` before one to another lap, or
// `dropNudge(key)` before one to the same lap, which it gives way to.
export default function useNudge({ page, lanes, serverNow, move, selected }) {
  const [nudge, setNudge] = useState(null);
  // The nudge shown: { timerSlot, key, flag, atMs, sent, move }, `flag` the lap as last saved. A
  // ref, as the timer and a save's answer need it as it is then, not as it was drawn.
  const held = useRef(null);
  const timer = useRef(null);
  const latestSelected = useRef(null);
  latestSelected.current = selected;
  const show = (next) => {
    held.current = next;
    setNudge(next && { ...next });
  };
  const sendNudge = () => {
    clearTimeout(timer.current);
    const nudged = held.current;
    if (!nudged || nudged.sent) return;
    if (nudged.atMs === nudged.flag.atMs) return show(null);
    nudged.sent = true;
    // The lap keeps the selection only if it still has it: another may have been picked since.
    nudged.move(nudged, () => latestSelected.current?.key === nudged.key).then((flag) => {
      const now = held.current;
      if (now === nudged) show(null);
      // Nudged on while it was saving: from here on it is the lap the save made.
      else if (flag && now?.key === nudged.key) show(Object.assign(now, { key: flag.key, flag }));
    });
  };
  // Leaving the page doesn't lose a nudge the timer hadn't sent yet.
  const sendLast = useRef(null);
  sendLast.current = sendNudge;
  useEffect(() => () => sendLast.current(), []);

  return {
    nudge,
    // Whether a nudge is still to be sent, so there is something to take back that isn't a change yet.
    nudgeWaiting: nudge !== null && !nudge.sent,
    sendNudge,
    // Lets go of a nudge of the lap `key`, or with none given of any, if it hasn't been sent.
    // Answers whether it did; a nudge of another lap is sent.
    dropNudge(key = held.current?.key) {
      const dropped = held.current !== null && !held.current.sent && held.current.key === key;
      if (dropped) {
        clearTimeout(timer.current);
        show(null);
      } else sendNudge();
      return dropped;
    },
    // Keeps a nudge from being sent while its flag is held in a drag.
    pauseNudge: () => clearTimeout(timer.current),
    nudgeBy(direction) {
      const lane = selected && lanes.find((candidate) => candidate.timerSlot === selected.timerSlot);
      const idx = lane?.flags.findIndex((flag) => flag.key === selected.key) ?? -1;
      if (idx < 0) return;
      const before = held.current?.key === selected.key ? held.current : null;
      if (!before) sendNudge();
      const flag = before?.flag ?? lane.flags[idx];
      const [from, to] = dragRange(lane, idx, page.toneAtMs, editUntilMs(page, serverNow()));
      const atMs = Math.min(to, Math.max(from, handTime((before ?? flag).atMs + direction * NUDGE_STEP_MS, page.toneAtMs)));
      show({
        ...selected,
        flag: before?.sent ? { ...flag, atMs: before.atMs } : flag,
        atMs,
        sent: false,
        move: (nudged, select) => move(lane, nudged.flag, { atMs: nudged.atMs, how: "hand" }, select),
      });
      clearTimeout(timer.current);
      timer.current = setTimeout(sendNudge, NUDGE_SETTLE_MS);
    },
  };
}
