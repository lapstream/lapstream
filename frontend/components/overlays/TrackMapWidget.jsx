import { useEffect, useMemo, useRef, useState } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { PILOT_NAME_MODES, pilotDisplayName } from "@/lib/pilotName";
import { trackOutline } from "@shared/trackLine.mjs";
import { fitOutline, pointAlong } from "@/lib/trackPath";
import useBoxSize from "@/hooks/useBoxSize";
import useTrackMotion from "@/hooks/useTrackMotion";
import { identityStyle } from "@/lib/overlayColor";
import { useRace } from "./RaceDataProvider";
import TrackLine, { LINE_REACH_PX, START_REACH_PX } from "./TrackLine";

// The track map: the event's track as a loop, and a dot per pilot going round it with
// their code beside it.
//
// The line is the feed's `event.track`, worked out from the course on the event's Track page and drawn by
// TrackLine there too, so the line drawn is the line on air. Markers move as the distance
// bar's do (hooks/useTrackMotion.js): a position is laps completed plus a fraction of the
// current one, and the map draws only the fraction, so each lap winds round the loop again.
// See docs/track-map-calculations.md.

// Clear space between the furthest a marker reaches and the canvas edge.
const EDGE_MARGIN_PX = 12;
// How far a marker reaches from its dot's centre (`right`, to its label's far end; `half`, half
// its label's height) until the markers have been measured.
const FIRST_REACH = { right: 200, half: 40 };

// How far the markers reach from their centres, measured, so the loop is fitted with room for
// the widest: dot and label sizes are the stylesheet's (`--track-map-dot-scale`,
// `--track-map-label-scale`) and a label's text the pilot's, so none is known here. Each part of a
// marker is measured, so a map without labels is fitted to its dots. Remeasured as they change
// size, fonts arriving included.
function useMarkerReach(nodesRef, markerKey) {
  const [reach, setReach] = useState(FIRST_REACH);
  useEffect(() => {
    const parts = [...nodesRef.current.values()].flatMap((node) => [...node.children]);
    if (!parts.length) return undefined;
    const observer = new ResizeObserver(() => {
      const right = Math.max(...parts.map((el) => el.offsetLeft + el.offsetWidth));
      const half = Math.max(...parts.map((el) => el.offsetHeight)) / 2;
      setReach((was) => (Math.abs(was.right - right) < 1 && Math.abs(was.half - half) < 1 ? was : { right, half }));
    });
    parts.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [nodesRef, markerKey]);
  return reach;
}

// A dot per pilot, and their name in `pilotName` beside it unless that is "off", on the start
// line until the frame loop moves them, greys them (`--stale`) and hides a finisher once home.
// Their nodes go into `nodesRef`.
function TrackMarkers({ pilots, pilotName, outline, toPx, nodesRef }) {
  const start = pointAlong(outline, 0);
  const [x, y] = toPx([start.x, start.y]);
  return pilots.map((pilot, idx) => {
    return (
      <div
        key={pilot.id}
        className="overlay-identity track-map__marker"
        // Roster order keeps the stacking steady as places change; the stylesheet puts a
        // ghosted marker behind every racing one.
        style={{
          "--stack": idx + 1,
          ...identityStyle(pilot),
          transform: `translate(${x}px, ${y}px)`,
        }}
        ref={(el) => {
          if (el) nodesRef.current.set(pilot.id, el);
          else nodesRef.current.delete(pilot.id);
        }}
      >
        <span className="track-map__dot" />
        {pilotName !== "off" && <span className="track-map__label">{pilotDisplayName(pilot, pilotName)}</span>}
      </div>
    );
  });
}

// The track map as a mountable widget. Takes its feed from the page's <RaceDataProvider> and
// its options from props, never from the URL (several widgets can share one query string).
// `scale` sizes the line and the markers together, for a slot far smaller than a quadrant.
export default function TrackMapWidget({ pilotName = "code", showArrows = true, showCentreLine = true, scale = 1, className = "" }) {
  const { data, serverNow } = useRace();
  const normalized = data?.normalized || data || null;
  const track = normalized?.event?.track || null;
  // Every feed tick is a new object; the line only changes when the course does.
  const trackKey = track ? JSON.stringify(track) : "";
  const drawn = useMemo(() => (trackKey ? JSON.parse(trackKey) : null), [trackKey]);
  const outline = useMemo(() => (drawn ? trackOutline(drawn.points, drawn.aspect) : null), [drawn]);

  const boxRef = useRef(null);
  const box = useBoxSize(boxRef);
  // One DOM node per marker, moved by the frame loop and measured.
  const nodesRef = useRef(new Map());
  const { roster } = useTrackMotion(normalized, serverNow, (pilotId, { position, ghost, params: p }) => {
    const node = nodesRef.current.get(pilotId);
    if (!node || !toPx) return;
    // A pilot who has finished leaves the track once their marker reaches the line.
    const home = p.finished && position >= p.totalLaps;
    node.style.display = home ? "none" : "";
    if (home) return;
    const at = pointAlong(outline, position - Math.floor(position));
    const [x, y] = toPx([at.x, at.y]);
    node.style.transform = `translate(${x}px, ${y}px)`;
    node.classList.toggle("track-map__marker--stale", ghost);
  });

  // Labels sit to the right of their dots, so the loop keeps a label's width clear on the
  // right and half its height on every other side (which also clears the dot), and never less
  // than the timing points and arrows reach. A finisher's hidden marker measures nothing.
  const reach = useMarkerReach(nodesRef, `${Boolean(outline && box)}|${scale}|${roster.map((p) => pilotDisplayName(p, pilotName)).join("|")}|${pilotName}`);
  const toPx = useMemo(() => {
    if (!outline || !box) return null;
    const lineReach = LINE_REACH_PX * scale;
    const side = Math.max(reach.half, lineReach) + EDGE_MARGIN_PX;
    const right = Math.max(reach.right, lineReach) + EDGE_MARGIN_PX;
    const start = pointAlong(outline, 0);
    return fitOutline(outline, box.w, box.h, { top: side, right, bottom: side, left: side }, [
      { at: [start.x, start.y], radius: START_REACH_PX * scale + EDGE_MARGIN_PX },
    ]);
  }, [outline, box, reach, scale]);

  return (
    <div className={`overlay-widget overlay-widget--track-map ${className}`.trim()}>
      <div className="track-map" ref={boxRef} style={{ "--track-map-scale": scale }}>
        {toPx && (
          <>
            <TrackLine className="track-map__svg" outline={outline} toPx={toPx} box={box} timingPoints={drawn.timingPoints} scale={scale} showArrows={showArrows} showCentre={showCentreLine} />

            <TrackMarkers pilots={roster} pilotName={pilotName} outline={outline} toPx={toPx} nodesRef={nodesRef} />
          </>
        )}
        {!track && <div className="track-map__notice">No track drawn for this event</div>}
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo/track-map. `off` is a mode here,
// as on the pilot grid: the name select is the map's only control over its labels.
export function paramsToProps(params) {
  const pilotName = params.get("pilotname");
  return {
    pilotName: pilotName === "off" || PILOT_NAME_MODES.includes(pilotName) ? pilotName : "code",
    showArrows: getBoolParam(params, "arrows", true),
  };
}
