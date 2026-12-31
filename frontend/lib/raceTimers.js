import { detectionsOn, flagOf, lanesOf, ownThreshold } from "./raceLanes";

// The timers of a race on the race timeline (docs/design/split-timing.md, decision 5): the start/finish
// timer, whose lanes are the pilots' laps (lanesOf), and each split timer, with lanes of the same shape,
// so one at a time can be worked on in the same way.

// The laps `line`, a pilot's lane at the start/finish line, has them flying: [{ lap, fromMs, untilMs, room }],
// with no `untilMs` for the lap they are on. `room` is where the lap can pass split `split`, [from, until]:
// after the splits before it and before those after.
function lapsPast(split, line, passedAt) {
  const laps = line.flags.map(({ atMs }, idx) => ({ lap: idx + 1, fromMs: atMs, untilMs: line.flags[idx + 1]?.atMs ?? null }));
  return laps.slice(0, line.finishedAtMs === null ? undefined : -1).map((lap) => {
    const passed = passedAt(line.seat.pilotId, lap.lap);
    const before = passed.slice(0, split - 1).findLast((pass) => pass)?.atMs;
    const after = passed.slice(split).find((pass) => pass)?.atMs;
    return { ...lap, room: [before ?? lap.fromMs, after ?? lap.untilMs] };
  });
}

// Split timer `split`'s lanes, in the order of `lines`, the start/finish timer's: as lanesOf's, a flag being the
// one crossing that counts on each lap (`number`), with when its sector began (`fromMs`, null if that was
// missed) and whether that was timed by hand; and the pilot's `laps` (lapsPast). A pilot with no timer slot on
// it has a null `timerSlot`, and no more.
function splitLanes(page, { split, backgrounds }, lines) {
  const timer = page.splits.find((candidate) => candidate.split === split);
  const passOf = ({ score }, pilotId, lap) => score?.pilots.find((pilot) => pilot.pilotId === pilotId)?.passes.find((pass) => pass.lap === lap) ?? null;
  const passedAt = (pilotId, lap) => page.splits.map((candidate) => passOf(candidate, pilotId, lap));
  const peakOf = (crossingId) => timer.crossings.find((crossing) => crossing.id === crossingId)?.peak ?? null;
  return lines.map((line) => {
    const { pilotId } = line.seat;
    const timerSlot = timer.seats.find((seat) => seat.pilotId === pilotId)?.timerSlot ?? null;
    const laps = lapsPast(split, line, passedAt);
    const beganByHand = (lap) => (split === 1 ? line.flags[lap - 1].hand : passedAt(pilotId, lap)[split - 2]?.crossingId === undefined);
    const passes = timer.score?.pilots.find((pilot) => pilot.pilotId === pilotId)?.passes ?? [];
    return {
      seat: line.seat,
      split,
      timerSlot,
      background: backgrounds[timerSlot] ?? null,
      flags: passes.map((pass) => ({
        ...flagOf(pass, { split, label: `S${split}`, number: pass.lap, peak: peakOf(pass.crossingId) }),
        fromMs: pass.sectorFromMs,
        fromHand: beganByHand(pass.lap),
        room: laps.find(({ lap }) => lap === pass.lap).room,
      })),
      detections: detectionsOn(timerSlot, { ...timer, split }),
      laps,
      thresholds: timer.thresholds[timerSlot] ?? [],
      own: ownThreshold(page, pilotId, split),
    };
  });
}

// Each timer of the race on `page`, the start/finish timer first and then the split timers in course
// order: { split (0 for the first), name, type, levels, lanes }.
export function timersOf(page) {
  const { race } = page;
  const lanes = lanesOf(page);
  return [
    { split: 0, name: "Start/finish", type: race.timerName, levels: race.levels, lanes },
    ...race.splits.map((split) => ({ split: split.split, name: `Split ${split.split}`, type: split.name, levels: split.levels, lanes: splitLanes(page, split, lanes) })),
  ];
}

// Each timer's own colour, chosen or not: its line, the fill under it, its flags' poles and tabs, its words, its
// button when chosen, and the dot beside its name. Orange and purple are taken, for what is selected and
// what was timed by hand. A fourth split timer has the first one's again: the labels say which is which.
const LINE = { line: "stroke-signal", area: "fill-signal/10", pole: "stroke-flag", tab: "fill-primary", bar: "fill-flag", text: "fill-signal", dot: "bg-signal", chosen: "bg-primary text-primary-foreground hover:bg-primary" };
const SPLITS = [
  { line: "stroke-split-1", area: "fill-split-1/10", pole: "stroke-split-1", tab: "fill-split-1-bg", bar: "fill-split-1", text: "fill-split-1", dot: "bg-split-1", chosen: "bg-split-1-bg text-primary-foreground hover:bg-split-1-bg" },
  { line: "stroke-split-2", area: "fill-split-2/10", pole: "stroke-split-2", tab: "fill-split-2-bg", bar: "fill-split-2", text: "fill-split-2", dot: "bg-split-2", chosen: "bg-split-2-bg text-primary-foreground hover:bg-split-2-bg" },
  { line: "stroke-split-3", area: "fill-split-3/10", pole: "stroke-split-3", tab: "fill-split-3-bg", bar: "fill-split-3", text: "fill-split-3", dot: "bg-split-3", chosen: "bg-split-3-bg text-primary-foreground hover:bg-split-3-bg" },
];
export const timerColours = (split) => (split === 0 ? LINE : SPLITS[(split - 1) % SPLITS.length]);

// The room a crossing's label needs, so that those of every timer can be read together.
const MARK_ROOM_PX = 50;

// Whether `timers`' crossings sit too close, at `msPerPx`, for the labels of those not being worked on: going by the
// lane they are closest in, on average.
export function crowded(timers, msPerPx) {
  return timers[0].lanes.some((_, idx) => {
    const times = timers.flatMap(({ lanes }) => lanes[idx].flags.map(({ atMs }) => atMs));
    return times.length > 1 && (Math.max(...times) - Math.min(...times)) / (times.length - 1) / msPerPx < MARK_ROOM_PX;
  });
}
