import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { courseLine } from "@shared/trackLine.mjs";

const EMPTY = { course: [], obstacles: [], loneTimingPoints: [] };
// The drawing area's shape with no layout image: a plain 16:9 grid.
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

// The courses before each change, for Undo: `remember()` keeps the one in `latest`, and `takeBack()` gives
// the last kept.
function useCourseHistory(latest) {
  const history = useRef([]);
  const [canUndo, setCanUndo] = useState(false);
  const remember = useCallback(() => {
    history.current.push(latest.current.plan);
    setCanUndo(true);
  }, [latest]);
  const takeBack = useCallback(() => {
    const previous = history.current.pop();
    setCanUndo(history.current.length > 0);
    return previous;
  }, []);
  return { canUndo, remember, takeBack };
}

// Saves the track in `latest` once its changes pause.
function useSaveSoon(eventId, { latest, setSaveState, setTimedPoints, toast }) {
  const timer = useRef(null);
  return useCallback(() => {
    setSaveState("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaveState("saving");
      try {
        const saved = await api.put(`/api/events/${eventId}/track`, { ...latest.current.plan, aspect: latest.current.aspect });
        setTimedPoints(saved.timedPoints);
        setSaveState("saved");
      } catch (err) {
        setSaveState("failed");
        toast(err.message, "error");
      }
    }, SAVE_DELAY_MS);
  }, [eventId, latest, setSaveState, setTimedPoints, toast]);
}

// The Track page's state: the event's `plan` (its course, server/shared/trackLine.mjs), the `line` worked out
// from it, the drawing area's shape and its layout image, saved as they change. `edit(next, { save })`
// replaces the plan (a drag passes `save: false` until it ends); `remember()` keeps the current one for Undo
// before a change, and `change(next)` does both. `saveState` is "saved", "saving", "unsaved" or "failed".
// `loadState` is "loading", "loaded" or "failed": only a loaded track may be edited, as an edit saves the whole
// course over the stored one. `timedPoints` are the ids of the timing points races have been timed at.
export default function useTrackEditor(eventId, toast) {
  const [plan, setPlan] = useState(EMPTY);
  const [timedPoints, setTimedPoints] = useState([]);
  const [aspect, setAspect] = useState(GRID_ASPECT);
  const [layoutUrl, setLayoutUrl] = useState(null);
  const [loadState, setLoadState] = useState("loading");
  const [saveState, setSaveState] = useState("saved");
  const latest = useRef({ plan, aspect });
  latest.current = { plan, aspect };
  const line = useMemo(() => courseLine(plan, aspect), [plan, aspect]);
  const { canUndo, remember, takeBack } = useCourseHistory(latest);

  useEffect(() => {
    let live = true;
    api
      .get(`/api/events/${eventId}/track`)
      .then((track) => {
        if (!live) return;
        setPlan({ course: track.course, obstacles: track.obstacles, loneTimingPoints: track.loneTimingPoints });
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

  const saveSoon = useSaveSoon(eventId, { latest, setSaveState, setTimedPoints, toast });

  const edit = useCallback(
    (next, { save = true } = {}) => {
      latest.current = { ...latest.current, plan: next };
      setPlan(next);
      if (save) saveSoon();
    },
    [saveSoon]
  );

  const change = useCallback(
    (next) => {
      remember();
      edit(next);
    },
    [edit, remember]
  );

  const undo = useCallback(() => {
    const previous = takeBack();
    if (previous) edit(previous);
  }, [edit, takeBack]);

  // Stores a new layout image and takes its shape for the drawing area. The course keeps its
  // fractions, so a layout of another shape stretches what was drawn over the old one.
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

  return { plan, line, timedPoints, aspect, layoutUrl, loadState, saveState, canUndo, edit, change, remember, undo, chooseLayout };
}
