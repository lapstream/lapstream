import { useEffect, useMemo, useState } from "react";
import { trackOutline } from "@shared/trackLine.mjs";
import { fitOutline, outlinePath, pointAlong } from "@/lib/trackPath";
import { api } from "@/lib/api";

// The thumbnail's size and its clear space round the loop, in px.
const W = 200;
const H = 120;
const PAD = { top: 12, right: 12, bottom: 12, left: 12 };

// The event's track, drawn small on the Dashboard: just the line, with the start/finish as a
// dot. The on-air drawing (TrackLine) sizes its marks for a full screen, so at this size its
// start/finish would swamp the loop. Nothing until three points make a loop.
export default function TrackThumb({ eventId }) {
  const [track, setTrack] = useState(null);
  useEffect(() => {
    api
      .get(`/api/events/${eventId}/track`)
      .then(setTrack)
      .catch(() => setTrack(null));
  }, [eventId]);

  const drawn = useMemo(() => {
    if (!(track?.points?.length >= 3)) return null;
    const outline = trackOutline(track.points, track.aspect || 16 / 9);
    if (!outline) return null;
    const toPx = fitOutline(outline, W, H, PAD);
    const start = pointAlong(outline, 0);
    return { d: outlinePath(outline, toPx), start: toPx([start.x, start.y]) };
  }, [track]);

  if (!drawn) return null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="shrink-0 rounded-md bg-field" role="img" aria-label="The track">
      <path d={drawn.d} fill="none" stroke="var(--signal)" strokeWidth={3} strokeLinejoin="round" />
      <circle cx={drawn.start[0]} cy={drawn.start[1]} r={5} fill="#ffffff" stroke="var(--field)" strokeWidth={2} />
    </svg>
  );
}
