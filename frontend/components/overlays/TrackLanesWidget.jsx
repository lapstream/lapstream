import { useRef } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import useTrackMotion from "@/hooks/useTrackMotion";
import { identityStyle } from "@/lib/overlayColor";
import { useRace } from "./RaceDataProvider";

// One lane per pilot: a dot running left to right along a thin rail, trailing a fill in
// the pilot's own colour.
//
// The sibling of TrackBarWidget, not a replacement — both are registered and either can be
// dropped into a scene. They answer the same question ("how far round is everyone") with
// opposite trade-offs, which is why both exist:
//
//   - `track-bar` stacks every pilot on ONE rail. Compact enough to sit in a lower third,
//     and gaps between pilots read directly as distance on track. Markers collide and
//     have to be stacked and side-alternated to stay legible, which is most of that file.
//   - `track-lanes` (this one) gives every pilot their own rail. Nothing ever overlaps, a
//     pilot always occupies the same row, and the coloured fill makes the field's spread
//     readable from across a room. Costs vertical space that grows with the pilot count.
//
// The roster, the axis and the motion are shared with track-bar, deliberately
// (hooks/useTrackMotion.js). On a one-lap axis (a long race) the lead lap sits in the lap
// line row and each lane's right-hand label is its pilot's lap, whatever the label options say.

// Where the labels sit. Hiding lives HERE rather than in the name mode, so there is
// exactly one control that means "off" instead of two that can disagree.
const LABEL_POSITIONS = ["both", "left", "off"];

// Column width per mode, applied to every lane at once (see --lane-label-width in the
// stylesheet) rather than sized per label. Sizing to content would let a lane with a long
// nickname start its rail further right than its neighbours.
//
// A full name costs the rails real length -- twice over with labels at both ends -- which
// is the trade for offering it. Anything longer than its column is trimmed, never allowed
// to push a lane out of register with the others.
const LABEL_WIDTHS = { code: "3.25rem", nickname: "7.5rem", full: "9rem" };
// The lap number's column on a one-lap axis: two digits, three for a very long race.
const LAP_LABEL_WIDTH = "2.75rem";

// The two label columns, as widths. Each end is sized independently so "left only" gives
// its rail the whole right-hand side back rather than leaving a gutter where the second
// label used to be. Both are set on the root, so every lane, the lap line labels and the
// gridlines share one answer and stay in register.
function labelColumns(mode, position, oneLap) {
  const width = LABEL_WIDTHS[mode] ?? LABEL_WIDTHS.code;
  return {
    left: position === "off" ? "0rem" : width,
    right: oneLap ? LAP_LABEL_WIDTH : position === "both" ? width : "0rem",
  };
}

// A ref callback keeping `map` holding this pilot's node while it is mounted.
function keep(map, pilotId) {
  return (node) => {
    if (node) map.set(pilotId, node);
    else map.delete(pilotId);
  };
}

// One pilot's lane: their name, the rail the frame loop moves their dot and fill along, and at
// the right either their name again or, on a one-lap axis, their lap (`lap` not null).
// `nodes` are the widget's maps of lane, fill and dot nodes, which the frame loop writes to.
function Lane({ pilot, label, labelpos, lap, nodes }) {
  return (
    <div className="overlay-identity track-lanes__lane" style={identityStyle(pilot)} ref={keep(nodes.lanes, pilot.id)}>
      {labelpos !== "off" && (
        <span className="track-lanes__code track-lanes__code--left">{pilotDisplayName(pilot, label)}</span>
      )}
      <div className="track-lanes__rail">
        <span className="track-lanes__fill" ref={keep(nodes.fills, pilot.id)} />
        <span className="track-lanes__dot" ref={keep(nodes.dots, pilot.id)} />
      </div>
      {lap !== null ? (
        <span className="overlay-figure track-lanes__code track-lanes__code--right track-lanes__lap">{lap}</span>
      ) : (
        labelpos === "both" && (
          <span className="track-lanes__code track-lanes__code--right">{pilotDisplayName(pilot, label)}</span>
        )
      )}
    </div>
  );
}

// The lane rails as a mountable widget.
//
// Takes its feed from the page's shared <RaceDataProvider> and its options from props --
// never from the URL, because on a composite page one query string is shared by every
// widget mounted on it.
export default function TrackLanesWidget({
  // The lanes' own panel, distinct from the page background the canvas draws.
  showBackdrop = true,
  // Which of the pilot's names each lane label reads.
  label = "code",
  labelpos = "both",
  showLapLines = true,
  className = "",
}) {
  const { data, serverNow } = useRace();
  const normalized = data?.normalized || data || null;

  // Three DOM nodes per pilot: the lane, which the frame loop ghosts, and its dot and the
  // fill behind it.
  const lanesRef = useRef(new Map());
  const dotsRef = useRef(new Map());
  const fillsRef = useRef(new Map());
  const { roster, axis, lapLines, raceLap, lapByPilot } = useTrackMotion(normalized, serverNow, (pilotId, { fraction, ghost }) => {
    lanesRef.current.get(pilotId)?.classList.toggle("track-lanes__lane--idle", ghost);
    // The dot and its trailing fill are driven from ONE value, so the fill always ends
    // exactly under the dot. Deriving the fill from anything else -- the lap count, a
    // separate eased value -- lets the two drift apart by a frame, which reads as the dot
    // detaching from its own trail.
    const pct = fraction * 100;
    const dot = dotsRef.current.get(pilotId);
    if (dot) dot.style.left = `${pct}%`;
    const fill = fillsRef.current.get(pilotId);
    if (fill) fill.style.width = `${pct}%`;
  });
  const columns = labelColumns(label, labelpos, axis === "lap");

  return (
    <div className={`overlay-widget overlay-widget--track-lanes ${className}`.trim()}>
      <div
        className={showBackdrop ? "overlay-panel track-lanes track-lanes--background" : "overlay-panel track-lanes"}
        style={{ "--lane-label-width": columns.left, "--lane-label-width-right": columns.right }}
      >
        <div className="track-lanes__inner">
          {showLapLines && (
            <div className="track-lanes__lap-lines">
              {/* Labels sit in their own row above the lanes, and the gridlines below run
                  the full height, so the lap lines are stated once rather than repeated
                  on all five rails. */}
              {lapLines.map((line, idx) => (
                <div key={idx} className="track-lanes__lap-line-label" style={{ left: `${line.at * 100}%` }}>
                  {line.label}
                </div>
              ))}
              {raceLap && <div className="overlay-figure track-lanes__race-lap">{raceLap}</div>}
            </div>
          )}

          <div className="track-lanes__lanes">
            {showLapLines && (
              <div className="track-lanes__grid" aria-hidden="true">
                {lapLines.map((line, idx) => (
                  <span key={idx} className="track-lanes__gridline" style={{ left: `${line.at * 100}%` }} />
                ))}
              </div>
            )}

            {roster.map((pilot) => (
              <Lane
                key={pilot.id}
                pilot={pilot}
                label={label}
                labelpos={labelpos}
                lap={lapByPilot ? (lapByPilot[pilot.id] ?? "") : null}
                nodes={{ lanes: lanesRef.current, fills: fillsRef.current, dots: dotsRef.current }}
              />
            ))}
          </div>

          {/* Kept, unlike track-bar's: this graphic IS its lanes, so with no roster there
              is nothing on screen at all and the canvas's own notice would be the only
              thing distinguishing an empty widget from a broken one. */}
          {!roster.length && <div className="track-lanes__notice">Awaiting pilots&hellip;</div>}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo.
export function paramsToProps(params) {
  const labelpos = params.get("labelpos");
  return {
    showBackdrop: getBoolParam(params, "bg", true),
    label: resolvePilotNameMode(params.get("label"), "code"),
    labelpos: LABEL_POSITIONS.includes(labelpos) ? labelpos : "both",
    showLapLines: getBoolParam(params, "laplines", true),
  };
}
