import { useState } from "react";
import { clampView, extentOf, liveView, zoomView } from "@/lib/raceTimeline";

// The part of the race the timeline shows (`view`, ms on the server's clock) and what moves it.
// It follows the race live until it is zoomed, moved or shown a part of the race (`show`); Fit
// goes back to following, which once the race is over, or before its tone, is the whole of it.
// The race's tone and end, and now.
export default function useTimelineView({ toneAtMs, endAtMs, nowMs, live }) {
  const [following, setFollowing] = useState(true);
  const [fixed, setFixed] = useState(null);
  const times = { toneAtMs, endAtMs, nowMs };
  const extent = extentOf(times);
  const view = following || !fixed ? liveView(times) : clampView(fixed, extent);
  const racing = live && toneAtMs !== null && endAtMs === null;
  const moveTo = (next) => {
    setFixed(clampView(next, extent));
    setFollowing(false);
  };
  return {
    view,
    extent,
    racing,
    // Before the tone the lanes show the last 15 seconds, and nothing moves them.
    movable: toneAtMs !== null,
    following: following && racing,
    fit() {
      setFollowing(true);
      setFixed(null);
    },
    follow() {
      setFollowing(true);
    },
    zoom(factor, atMs = (view[0] + view[1]) / 2) {
      moveTo(zoomView(view, factor, atMs, extent));
    },
    pan(deltaMs) {
      moveTo([view[0] + deltaMs, view[1] + deltaMs]);
    },
    centreOn(atMs) {
      const half = (view[1] - view[0]) / 2;
      moveTo([atMs - half, atMs + half]);
    },
    show: moveTo,
  };
}
