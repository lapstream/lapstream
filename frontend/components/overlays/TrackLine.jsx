import { useMemo } from "react";
import { colourAlong } from "@/lib/overlayColor";
import { outlinePath, outlinePieces, pointAlong, spotOnOutline } from "@/lib/trackPath";

// The track map's line, drawn the same on air (TrackMapWidget) and in the tracing page's
// Preview. Its colours are presentation attributes rather than overlay CSS, because the admin
// pages never load the overlays' stylesheet; an event's own sheet can still override them, as
// any CSS rule beats an attribute.
//
// A light line on a dark edge, so it holds up over bright video as well as a dark background.
// A dark line on a light edge vanished into a dark background, leaving its two edges reading
// as an outline rather than a track. A thin dark line down its centre makes it read as a road.
//
// The line runs through `LINE_STOPS` from the start round to the finish, a pale desaturated blue
// into pure white: subtle enough to read as a white line at a glance (preferred over the
// cyan-lime-yellow before it), with the step back at the start/finish saying which way it runs.
// Cut into `LINE_PIECES` to colour it; enough that no step between two shows.
const LINE_STOPS = ["#a3b8d0", "#ffffff"];
const LINE_PIECES = 180;
const EDGE = "#0b1120";
const LINE_PX = 21;
const EDGE_PX = 31;
const CENTRE_PX = 2;

// A timing point: a solid line across the track, reaching past both edges.
export const TIMING_POINT_COLOUR = "#ef4444";
const TIMING_POINT_LENGTH_PX = 56;
const TIMING_POINT_WIDTH_PX = 4;

// Direction marks round the loop, as fractions of a lap: evenly spaced, clear of the start.
const CHEVRONS = [0.12, 0.37, 0.62, 0.87];
// An arrowhead wider than the line and on top of it, white on a dark outline. A thin mark
// inside the line, the first try, was lost against it whatever its colour.
const ARROW_HALF_PX = 22;
const ARROW_STROKE_PX = 3;
const ARROWHEAD = `M-13 -${ARROW_HALF_PX}L13 0L-13 ${ARROW_HALF_PX}L-4 0Z`;
// The start/finish line's squares, how many run across the track and along it, and the dark
// border round them that keeps the white squares off the light line. A strip just proud of the
// track's edge and of a marker's dot, so a dot parked on it leaves both ends showing (the 160px
// block before it was out of proportion with the track).
const SQUARE_PX = 6;
const SQUARES_ACROSS = 8;
const SQUARES_ALONG = 2;
const START_EDGE_PX = 2;
// How far anything drawn along the line reaches from it -- a timing point, an arrowhead, the dark edge --
// and how far the start/finish reaches from its centre, whichever way the track runs there:
// what a fit must keep clear of the canvas edges. At scale 1; a scaled line reaches `scale` times as far.
export const LINE_REACH_PX = Math.max(TIMING_POINT_LENGTH_PX / 2, ARROW_HALF_PX + ARROW_STROKE_PX / 2, EDGE_PX / 2);
export const START_REACH_PX = Math.hypot(SQUARES_ACROSS * SQUARE_PX, SQUARES_ALONG * SQUARE_PX) / 2 + START_EDGE_PX;

const degrees = (radians) => (radians * 180) / Math.PI;

// Where a mark sits: on the line at `at`, turned to the direction of travel, drawn `scale` times size.
const placeAt = (at, toPx, scale) => {
  const [x, y] = toPx([at.x, at.y]);
  return `translate(${x} ${y}) rotate(${degrees(at.angle)}) scale(${scale})`;
};

// Marks pointing along the track at `fractions` of a lap, saying which way round it goes. The
// rest of the props are the mark's own path attributes (`d`, `stroke`...), drawn `scale` times size.
export function Chevrons({ outline, toPx, fractions, scale = 1, ...mark }) {
  return fractions.map((fraction) => (
    <path key={fraction} {...mark} transform={placeAt(pointAlong(outline, fraction), toPx, scale)} />
  ));
}

// The timing points ([{ id, at }], `at` [x, y] fractions of the drawing area), each a line across the track
// where it lands on it, drawn `scale` times size.
export function TimingPoints({ outline, toPx, timingPoints, scale = 1 }) {
  return timingPoints.map(({ id, at }) => (
    <line
      key={id}
      className="track-line__timing-point"
      y1={-TIMING_POINT_LENGTH_PX / 2}
      y2={TIMING_POINT_LENGTH_PX / 2}
      stroke={TIMING_POINT_COLOUR}
      strokeWidth={TIMING_POINT_WIDTH_PX}
      transform={placeAt(spotOnOutline(outline, at), toPx, scale)}
    />
  ));
}

// The chequered start/finish line, laid across the track at its start, drawn `scale` times size.
function StartLine({ at, toPx, scale }) {
  const squares = [];
  for (let along = 0; along < SQUARES_ALONG; along++) {
    for (let across = 0; across < SQUARES_ACROSS; across++) {
      squares.push(
        <rect
          key={`${along}-${across}`}
          fill={(along + across) % 2 ? EDGE : "#ffffff"}
          x={(along - SQUARES_ALONG / 2) * SQUARE_PX}
          y={(across - SQUARES_ACROSS / 2) * SQUARE_PX}
          width={SQUARE_PX}
          height={SQUARE_PX}
        />
      );
    }
  }
  return (
    <g className="track-line__start" transform={placeAt(at, toPx, scale)}>
      <rect
        fill={EDGE}
        x={(-SQUARES_ALONG / 2) * SQUARE_PX - START_EDGE_PX}
        y={(-SQUARES_ACROSS / 2) * SQUARE_PX - START_EDGE_PX}
        width={SQUARES_ALONG * SQUARE_PX + 2 * START_EDGE_PX}
        height={SQUARES_ACROSS * SQUARE_PX + 2 * START_EDGE_PX}
      />
      {squares}
    </g>
  );
}

// The track in a `box`-sized SVG ({ w, h }): the line, its `timingPoints`, the marks saying which
// way round it goes (unless `showArrows` is false), and the start/finish line, every width
// `scale` times its size here. `showCentre` false leaves out the dark centre line, for a single
// solid line. `toPx` maps the outline's units to the box.
export default function TrackLine({ outline, toPx, box, timingPoints, scale = 1, showArrows = true, showCentre = true, className = "" }) {
  const d = outlinePath(outline, toPx);
  const pieces = useMemo(() => outlinePieces(outline, toPx, LINE_PIECES), [outline, toPx]);
  return (
    <svg className={className} width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`} aria-hidden="true">
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path className="track-line__edge" d={d} stroke={EDGE} strokeWidth={EDGE_PX * scale} />
        <g className="track-line__line" strokeWidth={LINE_PX * scale}>
          {pieces.map((piece) => (
            <path key={piece.fraction} d={piece.d} stroke={colourAlong(LINE_STOPS, piece.fraction)} />
          ))}
        </g>
        {showCentre && <path className="track-line__centre" d={d} stroke={EDGE} strokeWidth={CENTRE_PX * scale} />}
        <TimingPoints outline={outline} toPx={toPx} timingPoints={timingPoints} scale={scale} />
        {showArrows && (
          <Chevrons outline={outline} toPx={toPx} fractions={CHEVRONS} scale={scale} className="track-line__chevron" d={ARROWHEAD} fill="#ffffff" stroke={EDGE} strokeWidth={ARROW_STROKE_PX} />
        )}
      </g>
      <StartLine at={pointAlong(outline, 0)} toPx={toPx} scale={scale} />
    </svg>
  );
}
