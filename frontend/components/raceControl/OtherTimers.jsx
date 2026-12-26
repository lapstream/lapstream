import { cn } from "@/lib/utils";
import { LANE_TABS, formatRaceTime, signalPaths } from "@/lib/raceTimeline";
import { timerColours } from "@/lib/raceTimers";

// The timers not being worked on, in one pilot's lane of the race timeline (LanePlot): faint, in their own
// colours, behind the one that is. Each is { split, name, levels, lane, store }.

// One timer's signal as a faint line, for a pilot with a timer slot on it.
function OtherLine({ timer, view, width, top, plot, crowded }) {
  const { split, levels, lane, store } = timer;
  const signal = lane.timerSlot === null ? null : signalPaths(store, lane.timerSlot - 1, view, width, { top, plot, signal: levels.signal });
  if (!signal) return null;
  return <path data-other-line={split} d={signal.line} className={cn("pointer-events-none fill-none", timerColours(split).line)} strokeOpacity={crowded ? 0.4 : 0.6} />;
}

// Every one of `others`' lines, `plot` being the lane's: { view, width, top, plot }.
export const OtherLines = ({ others, crowded, plot }) => others.map((other) => <OtherLine key={other.split} timer={other} crowded={crowded} {...plot} />);

// One timer's crossings: a small mark above the lane with its label, left out where they would crowd; down the
// whole lane when the lines are left out (`lines`). Clicking one chooses its timer and selects it.
function TimerMarks({ timer, lane, x, width, plotBottom, toneAtMs, lines, crowded, onChoose }) {
  const colours = timerColours(timer.split);
  return lane.flags.map((flag) => {
    const mx = x(flag.atMs);
    if (mx < -20 || mx > width + 20) return null;
    return (
      <g key={flag.key} data-other-mark={`${timer.split}:${flag.label}`} className="cursor-pointer" onClick={() => onChoose(timer.split, { timerSlot: lane.timerSlot, key: flag.key })}>
        <title>{`${timer.name}: ${formatRaceTime(flag.atMs - toneAtMs, 2)}. Click to work on this timer`}</title>
        <line x1={mx} x2={mx} y1={LANE_TABS - 7} y2={lines ? LANE_TABS + 1 : plotBottom} className={cn("pointer-events-none", colours.line)} strokeOpacity={lines ? 0.8 : 0.35} />
        {!crowded && (
          <text x={mx} y={16} textAnchor="middle" className={cn("font-cond text-[13px] font-semibold", colours.text)}>
            {flag.label}
          </text>
        )}
        <rect x={mx - 9} y={0} width={18} height={LANE_TABS} fill="transparent" />
      </g>
    );
  });
}

// Every one of `others`' crossings, as TimerMarks draws them.
export const OtherMarks = ({ others, ...drawn }) => others.map((other) => <TimerMarks key={other.split} timer={other} lane={other.lane} {...drawn} />);
