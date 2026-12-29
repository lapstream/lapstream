import { TIMING_POINT_COLOUR, pointAlong } from "@/lib/trackPath";
import { GATE_SHARE, STANDS } from "./coursePlan";

// How big an obstacle is drawn, as a share of the drawing area's shorter side: a sign for it, as a course has
// no size in metres.
const GATE = { across: GATE_SHARE, along: 0.009 };
const TUNNEL = { across: 0.045, along: 0.12 };
const FLAG_RADIUS = 0.009;
const STAND = 0.012;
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

// A dive gate from above, `wide` px across: its frame round the opening in its top, with a bar along the side it has to be
// flown through, `way` (openings.mjs), where there is one.
function DiveShape({ way, wide, selected }) {
  const thick = Math.max(3, wide * 0.12);
  const [stroke, fill] = selected ? ["stroke-selected", "fill-selected"] : ["stroke-foreground", "fill-foreground"];
  const square = { x: (thick - wide) / 2, y: (thick - wide) / 2, width: wide - thick, height: wide - thick, rx: 2 };
  return (
    <>
      <rect {...square} fill="none" stroke={EDGE.stroke} strokeWidth={thick + 3} />
      <rect {...square} className={`fill-card ${stroke}`} fillOpacity={0.5} strokeWidth={thick} />
      {way !== undefined && <rect x={wide / 2 + 3} y={-wide / 2} width={thick * 1.4} height={wide} rx={2} transform={`rotate(${way * 90})`} className={fill} {...EDGE} />}
    </>
  );
}

// An obstacle's shape seen from above, flown left to right before it is turned.
function Shape({ obstacle, side, selected }) {
  const { kind } = obstacle;
  const fill = selected ? "fill-selected" : "fill-foreground";
  if (kind === "flag") return <circle r={sized(FLAG_RADIUS, side, 6)} className={fill} {...EDGE} />;
  if (kind === "grid") {
    const wide = sized(STAND, side, 7);
    return (
      <>
        {STANDS.map((place) => (
          <rect key={place} x={-wide / 2} y={(place * 1.5 - 0.5) * wide} width={wide} height={wide} rx={1.5} className={fill} {...EDGE} />
        ))}
        <path d={`M${wide * 1.3} ${-wide}L${wide * 2.9} 0L${wide * 1.3} ${wide}Z`} className={fill} {...EDGE} />
      </>
    );
  }
  if (kind === "dive") return <DiveShape way={obstacle.side} wide={gateLength(side)} selected={selected} />;
  const [along, across] = kind === "gate" ? [sized(GATE.along, side, 6), gateLength(side)] : [sized(TUNNEL.along, side, 40), sized(TUNNEL.across, side, 20)];
  const box = { x: -along / 2, y: -across / 2, width: along, height: across, rx: 2 };
  if (kind === "gate") return <rect {...box} className={fill} {...EDGE} />;
  return <rect {...box} className={`fill-card ${selected ? "stroke-selected" : "stroke-foreground"}`} fillOpacity={0.8} strokeWidth={3} />;
}

// Where an obstacle's number goes from its middle, in px, clear of the line: on a flag's inner side, and past the
// end of a gate that is further from the `others`, their middles from its own. On a dive gate the ends are those the side it has
// to be flown through isn't at.
function besideIt({ kind, orientation, side: way = 0 }, side, others) {
  const turn = ((orientation + way * 90) * Math.PI) / 180;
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
// on the one at the start/finish. One that isn't part of the lap has none, and is fainter. `toPx` maps a [x, y] fraction of the drawing area onto the map, whose shorter side
// is `side` px at this `zoom`. They grow with the map, but how near one a press takes hold of it doesn't, so that two close
// together can be told apart by zooming in.
export function ObstacleMarks({ obstacles, numbersOf, startId, selectedId, toPx, side, zoom }) {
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
          <circle r={sized(HOLD_RADIUS, side / zoom, 16)} fill="transparent" />
          <g transform={`rotate(${obstacle.orientation})`} opacity={numbersOf(obstacle.id).length || obstacle.kind === "grid" || obstacle.id === selectedId ? 1 : 0.55}>
            <Shape obstacle={obstacle} side={side} selected={obstacle.id === selectedId} />
          </g>
        </g>
      ))}
      {obstacles.map((obstacle) => {
        const numbers = numbersOf(obstacle.id);
        if (!numbers.length) return null;
        const beside = besideIt(obstacle, side, othersFrom(obstacle));
        return (
          <g key={obstacle.id} data-obstacle={obstacle.id} transform={at(obstacle, beside)} className="cursor-grab">
            <Numbers numbers={numbers} selected={obstacle.id === selectedId} />
            {obstacle.id === startId && <StartLabel x={-2 * beside[0]} y={-2 * beside[1]} />}
          </g>
        );
      })}
    </>
  );
}

// The control points, small, as nobody flies through one; the one at the start/finish is white and says so.
export function ControlPointMarks({ course, selectedIndex, toPx }) {
  return course.map(({ controlPoint }, idx) => {
    if (!controlPoint) return null;
    const [x, y] = toPx(controlPoint);
    const selected = idx === selectedIndex;
    return (
      <g key={idx} data-control-point={idx} className="cursor-grab">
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
