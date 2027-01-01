import { memo, useMemo } from "react";
import { fitOutline, outlinePath } from "@/lib/trackPath";

// Half a gate's width on the screen, in px, and the other marks beside it.
const GATE = 11;
const MARKS = {
  gate: <rect x={-GATE * 0.16} y={-GATE} width={GATE * 0.32} height={GATE * 2} rx={1.1} className="fill-foreground" />,
  flag: <circle r={GATE * 0.3} className="fill-foreground" />,
  tunnel: <rect x={-GATE * 1.6} y={-GATE} width={GATE * 3.2} height={GATE * 2} rx={1.5} className="fill-field stroke-foreground" strokeWidth={2} />,
  dive: <rect x={-GATE} y={-GATE} width={GATE * 2} height={GATE * 2} rx={1.5} className="fill-field stroke-foreground" strokeWidth={2.5} />,
};

// A track as the All tracks page draws it, from its `line` as the server lists it: small, with a dot at the start/finish,
// or `large`, with its gates and flags. Empty until the course makes a loop.
function TrackPicture({ track: { line, aspect, obstacles }, large = false, label }) {
  const [width, height, pad] = large ? [356, 236, 24] : [200, 128, 14];
  const drawn = useMemo(() => {
    // In the outline's units, as wide as the drawing area's shape makes them.
    const wide = ([x, y]) => [x * aspect, y];
    const samples = line.map(wide);
    if (!samples.length) return null;
    const toPx = fitOutline({ samples }, width, height, { top: pad, right: pad, bottom: pad, left: pad });
    return { d: outlinePath({ samples }, toPx), start: toPx(samples[0]), marks: obstacles.map(({ at, ...rest }) => ({ ...rest, at: toPx(wide(at)) })) };
  }, [line, aspect, obstacles, width, height, pad]);

  const named = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full" {...named}>
      {drawn && <path d={drawn.d} fill="none" stroke={large ? "var(--primary)" : "var(--signal)"} strokeWidth={large ? 2.6 : 2.4} strokeLinejoin="round" />}
      {drawn && !large && <circle cx={drawn.start[0]} cy={drawn.start[1]} r={4.5} fill="#ffffff" stroke="var(--field)" strokeWidth={2} />}
      {large &&
        drawn?.marks.map(({ kind, at, orientation }, idx) => (
          <g key={idx} transform={`translate(${at[0]} ${at[1]}) rotate(${orientation})`}>
            {MARKS[kind]}
          </g>
        ))}
    </svg>
  );
}

// Typing in the search draws the list again at each key, and a hundred pictures needn't be.
export default memo(TrackPicture);
