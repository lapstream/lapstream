import { pointAlong } from "@/lib/trackPath";
import { TIMING_POINT_COLOUR } from "../overlays/TrackLine";

// How big an obstacle is drawn, as a share of the drawing area's shorter side: a sign for it, as a course has
// no size in metres.
const GATE = { across: 0.05, along: 0.009 };
const TUNNEL = { across: 0.045, along: 0.12 };
const FLAG_RADIUS = 0.009;
const HOLD_RADIUS = 0.03;
// The dark edge that keeps a mark in sight on any layout image.
const EDGE = { stroke: "rgb(0 0 0 / 0.65)", strokeWidth: 3, paintOrder: "stroke" };

const sized = (share, side, least) => Math.max(least, share * side);
const gateLength = (side) => sized(GATE.across, side, 24);

function StartLabel({ x, y }) {
  return (
    <text x={x} y={y} dy="0.35em" textAnchor="middle" fontSize={12} fontWeight={700} pointerEvents="none" className="fill-white" {...EDGE}>
      S/F
    </text>
  );
}

// An obstacle's shape seen from above, flown left to right before it is turned.
function Shape({ kind, side, selected }) {
  const fill = selected ? "fill-selected" : "fill-foreground";
  if (kind === "flag") return <circle r={sized(FLAG_RADIUS, side, 6)} className={fill} {...EDGE} />;
  const [along, across] = kind === "gate" ? [sized(GATE.along, side, 6), gateLength(side)] : [sized(TUNNEL.along, side, 40), sized(TUNNEL.across, side, 20)];
  const box = { x: -along / 2, y: -across / 2, width: along, height: across, rx: 2 };
  if (kind === "gate") return <rect {...box} className={fill} {...EDGE} />;
  return <rect {...box} className={`fill-card ${selected ? "stroke-selected" : "stroke-foreground"}`} fillOpacity={0.8} strokeWidth={3} />;
}

// Where an obstacle's number goes from its middle, in px, clear of the line: on a flag's inner side, and past the
// end of a gate that is further from the `others`, their middles from its own.
function besideIt({ kind, orientation }, side, others) {
  const turn = (orientation * Math.PI) / 180;
  if (kind === "flag") return [-Math.cos(turn) * 20, -Math.sin(turn) * 20];
  const end = [-Math.sin(turn), Math.cos(turn)].map((v) => v * (gateLength(side) / 2 + 14));
  const room = ([x, y]) => Math.min(...others.map(([ox, oy]) => Math.hypot(ox - x, oy - y)));
  const other = end.map((v) => -v);
  return room(other) > room(end) ? other : end;
}

function Numbers({ numbers, selected }) {
  const label = numbers.join(", ");
  const width = 12 + label.length * 7;
  return (
    <>
      <rect x={-width / 2} y={-9} width={width} height={18} rx={9} className={selected ? "fill-selected" : "fill-secondary"} stroke="rgb(0 0 0 / 0.5)" />
      <text dy="0.35em" textAnchor="middle" fontSize={12} fontWeight={600} className={selected ? "fill-black" : "fill-foreground"}>
        {label}
      </text>
    </>
  );
}

// The obstacles, then over them all their numbers: each one's places in the flying order (`numbersOf`), and S/F
// on the one at the start/finish. `toPx` maps a [x, y] fraction of the drawing area onto the map, whose shorter side
// is `side` px.
export function ObstacleMarks({ obstacles, numbersOf, startId, selectedId, toPx, side }) {
  const at = (obstacle, [dx, dy] = [0, 0]) => {
    const [x, y] = toPx(obstacle.at);
    return `translate(${x + dx} ${y + dy})`;
  };
  const othersFrom = (obstacle) => {
    const [x, y] = toPx(obstacle.at);
    return obstacles.filter((other) => other !== obstacle).map((other) => toPx(other.at)).map(([ox, oy]) => [ox - x, oy - y]);
  };
  return (
    <>
      {obstacles.map((obstacle) => (
        <g key={obstacle.id} data-obstacle={obstacle.id} transform={at(obstacle)} className="cursor-grab">
          <circle r={sized(HOLD_RADIUS, side, 16)} fill="transparent" />
          <g transform={`rotate(${obstacle.orientation})`}>
            <Shape kind={obstacle.kind} side={side} selected={obstacle.id === selectedId} />
          </g>
        </g>
      ))}
      {obstacles.map((obstacle) => {
        const beside = besideIt(obstacle, side, othersFrom(obstacle));
        return (
          <g key={obstacle.id} data-obstacle={obstacle.id} transform={at(obstacle, beside)} className="cursor-grab">
            <Numbers numbers={numbersOf(obstacle.id)} selected={obstacle.id === selectedId} />
            {obstacle.id === startId && <StartLabel x={-2 * beside[0]} y={-2 * beside[1]} />}
          </g>
        );
      })}
    </>
  );
}

// The bends, small, as nobody flies through one; the one at the start/finish is white and says so.
export function BendMarks({ course, selectedIndex, toPx }) {
  return course.map(({ bend }, idx) => {
    if (!bend) return null;
    const [x, y] = toPx(bend);
    const selected = idx === selectedIndex;
    return (
      <g key={idx} data-bend={idx} className="cursor-grab">
        <circle cx={x} cy={y} r={11} fill="transparent" />
        <circle cx={x} cy={y} r={selected ? 8 : idx ? 5 : 7} strokeWidth={2} className={`${selected ? "stroke-selected" : "stroke-primary"} ${idx ? "fill-card" : "fill-white"}`} />
        {idx === 0 && <StartLabel x={x + 20} y={y - 14} />}
      </g>
    );
  });
}

// A handle on each timing point that is on the line by itself, to select and drag it by, with its number in
// the order the lap meets them, as the Timing page calls it. One on an obstacle moves with that.
export function TimingPointHandles({ line, alone, selectedId, toPx }) {
  return line.timingPoints.map(({ id, along }, idx) => {
    if (!alone.some((point) => point.id === id)) return null;
    const { x, y } = pointAlong(line.outline, along);
    const [cx, cy] = toPx([x / line.outline.aspect, y]);
    return (
      <g key={id} data-timing-point={id} className="cursor-grab">
        <circle cx={cx} cy={cy} r={11} fill={TIMING_POINT_COLOUR} stroke="#ffffff" strokeWidth={id === selectedId ? 4 : 2} />
        <text x={cx} y={cy} dy="0.35em" textAnchor="middle" fontSize={12} fontWeight={700} className="fill-white">
          {idx + 1}
        </text>
      </g>
    );
  });
}
