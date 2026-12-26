import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { inCourseOrder, trackOutline } from "@/lib/trackPath";

// The drawing area's shape with no layout image: a plain 16:9 grid, the canvas's own shape.
const GRID_ASPECT = 16 / 9;
// How long after the last change the track is saved, so a run of clicks is one save.
const SAVE_DELAY_MS = 400;

// Reads a chosen image file as a data URL, with its width over its height.
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("That file is not an image the browser can show"));
      image.onload = () => resolve({ imageData: reader.result, aspect: image.naturalWidth / image.naturalHeight });
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// The traces before each change, for Undo: `remember()` keeps the one in `latest`, and `takeBack()` gives
// the last kept.
function useTraceHistory(latest) {
  const history = useRef([]);
  const [canUndo, setCanUndo] = useState(false);
  const remember = useCallback(() => {
    history.current.push(latest.current.trace);
    setCanUndo(true);
  }, [latest]);
  const takeBack = useCallback(() => {
    const previous = history.current.pop();
    setCanUndo(history.current.length > 0);
    return previous;
  }, []);
  return { canUndo, remember, takeBack };
}

// The Track map view's state: the event's `trace` ({ points, timingPoints }: the traced
// points, and the timing points in course order), the drawing area's shape and its layout image, saved as they change.
// `edit(next, { save })` replaces the trace (a drag passes `save: false` until it ends);
// `remember()` keeps the current trace for Undo before a change. `saveState` is "saved",
// "saving", "unsaved" or "failed". `loadState` is "loading", "loaded" or "failed": only a loaded
// track may be edited, as an edit saves the whole trace over the stored one. `timedPoints` are the
// ids of the timing points races have been timed at.
export default function useTrackEditor(eventId, toast) {
  const [trace, setTrace] = useState({ points: [], timingPoints: [] });
  const [timedPoints, setTimedPoints] = useState([]);
  const [aspect, setAspect] = useState(GRID_ASPECT);
  const [layoutUrl, setLayoutUrl] = useState(null);
  const [loadState, setLoadState] = useState("loading");
  const [saveState, setSaveState] = useState("saved");
  const latest = useRef({ trace, aspect });
  latest.current = { trace, aspect };
  const { canUndo, remember, takeBack } = useTraceHistory(latest);
  const timer = useRef(null);

  useEffect(() => {
    let live = true;
    api
      .get(`/api/events/${eventId}/track`)
      .then((track) => {
        if (!live) return;
        setTrace({ points: track.points, timingPoints: track.timingPoints });
        setTimedPoints(track.timedPoints);
        setAspect(track.aspect ?? GRID_ASPECT);
        setLayoutUrl(track.layout ? `/api/events/${eventId}/track/layout?v=${Date.now()}` : null);
        setLoadState("loaded");
      })
      .catch((err) => {
        if (!live) return;
        setLoadState("failed");
        toast(err.message, "error");
      });
    return () => {
      live = false;
    };
  }, [eventId, toast]);

  const saveSoon = useCallback(() => {
    setSaveState("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaveState("saving");
      try {
        const saved = await api.put(`/api/events/${eventId}/track`, { ...latest.current.trace, aspect: latest.current.aspect });
        setTimedPoints(saved.timedPoints);
        setSaveState("saved");
      } catch (err) {
        setSaveState("failed");
        toast(err.message, "error");
      }
    }, SAVE_DELAY_MS);
  }, [eventId, toast]);

  const edit = useCallback(
    (changed, { save = true } = {}) => {
      const outline = trackOutline(changed.points, latest.current.aspect);
      const next = outline ? { ...changed, timingPoints: inCourseOrder(outline, changed.timingPoints) } : changed;
      latest.current = { ...latest.current, trace: next };
      setTrace(next);
      if (save) saveSoon();
    },
    [saveSoon]
  );

  const undo = useCallback(() => {
    const previous = takeBack();
    if (previous) edit(previous);
  }, [edit, takeBack]);

  // Stores a new layout image and takes its shape for the drawing area. Points keep their
  // fractions, so a layout of another shape stretches what was traced over the old one.
  const chooseLayout = useCallback(
    async (file) => {
      try {
        const { imageData, aspect: imageAspect } = await readImage(file);
        await api.post(`/api/events/${eventId}/track/layout`, { imageData, aspect: imageAspect });
        latest.current = { ...latest.current, aspect: imageAspect };
        setAspect(imageAspect);
        setLayoutUrl(`/api/events/${eventId}/track/layout?v=${Date.now()}`);
      } catch (err) {
        toast(err.message, "error");
      }
    },
    [eventId, toast]
  );

  return { trace, timedPoints, aspect, layoutUrl, loadState, saveState, canUndo, edit, remember, undo, chooseLayout };
}
