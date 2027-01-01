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

// The changes to the plan in `latest`, and the courses before each for Undo (useTrackEditor says what each does).
function useCourseChanges({ latest, setPlan, saveSoon }) {
  const history = useRef([]);
  const [canUndo, setCanUndo] = useState(false);
  const remember = useCallback(() => {
    history.current.push(latest.current.plan);
    setCanUndo(true);
  }, [latest]);

  const edit = useCallback(
    (next, { save = true } = {}) => {
      latest.current = { ...latest.current, plan: next };
      setPlan(next);
      if (save) saveSoon();
    },
    [latest, saveSoon, setPlan]
  );

  const change = useCallback(
    (next) => {
      remember();
      edit(next);
    },
    [edit, remember]
  );

  const undo = useCallback(() => {
    const previous = history.current.pop();
    setCanUndo(history.current.length > 0);
    if (previous) edit(previous);
  }, [edit]);

  return { canUndo, remember, edit, change, undo };
}

// The last save of a track whose page has gone. All tracks waits for it, so that its list has what was just drawn.
let leaving = Promise.resolve();
export const trackSaved = () => leaving;

// Saves the track in `latest` once its changes pause, or at once when the page goes: a save left to wait could land on top
// of a track chosen on the next page.
function useSaveSoon(eventId, { latest, setSaveState, setTimedPoints, setSavedAs, toast }) {
  const timer = useRef(null);
  const sent = useRef(Promise.resolve());
  const save = useCallback(() => {
    timer.current = null;
    setSaveState("saving");
    sent.current = api
      .put(`/api/events/${eventId}/track`, { ...latest.current.plan, aspect: latest.current.aspect, size: latest.current.size })
      .then((saved) => {
        setTimedPoints(saved.timedPoints);
        setSavedAs(saved.savedAs);
        setSaveState("saved");
      })
      .catch((err) => {
        setSaveState("failed");
        toast(err.message, "error");
      });
  }, [eventId, latest, setSaveState, setTimedPoints, setSavedAs, toast]);
  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        save();
      }
      leaving = sent.current;
    },
    [save]
  );
  return useCallback(() => {
    setSaveState("unsaved");
    clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_DELAY_MS);
  }, [save, setSaveState]);
}

// Stores a new layout image and takes its shape for the drawing area. The course keeps its
// fractions, so a layout of another shape stretches what was drawn over the old one.
function useChooseLayout(eventId, { latest, setAspect, setLayoutUrl, readSavedAs, toast }) {
  return useCallback(
    async (file) => {
      try {
        const { imageData, aspect } = await readImage(file);
        await api.post(`/api/events/${eventId}/track/layout`, { imageData, aspect });
        latest.current = { ...latest.current, aspect };
        setAspect(aspect);
        setLayoutUrl(`/api/events/${eventId}/track/layout?v=${Date.now()}`);
        await readSavedAs();
      } catch (err) {
        toast(err.message, "error");
      }
    },
    [eventId, latest, setAspect, setLayoutUrl, readSavedAs, toast]
  );
}

// The Track page's state: the event's `plan` (its course, server/shared/trackLine.mjs), the `line` worked out
// from it, the drawing area's shape, its real `size` (`{ width, gate }` in metres, null until given) and its layout
// image, saved as they change. `edit(next, { save })` replaces the plan (a drag passes `save: false` until it ends);
// `remember()` keeps the current one for Undo before a change, and `change(next)` does both. `saveState` is "saved", "saving", "unsaved" or "failed".
// `loadState` is "loading", "loaded" or "failed": only a loaded track may be edited, as an edit saves the whole
// course over the stored one. `timedPoints` are the ids of the timing points races have been timed at.
// `savedAs` is the saved track this one was last saved as or copied from, `{ id, name, changed }`, or null, and
// `readSavedAs()` asks the server again once that may be different. With `onEmpty`, an event found to have nothing drawn calls that
// instead of loading, which clearing the course later doesn't.
export default function useTrackEditor(eventId, toast, { onEmpty }) {
  const [plan, setPlan] = useState(EMPTY);
  const [timedPoints, setTimedPoints] = useState([]);
  const [aspect, setAspect] = useState(GRID_ASPECT);
  const [size, setSize] = useState(null);
  const [layoutUrl, setLayoutUrl] = useState(null);
  const [loadState, setLoadState] = useState("loading");
  const [saveState, setSaveState] = useState("saved");
  const [savedAs, setSavedAs] = useState(null);
  const latest = useRef({ plan, aspect, size });
  latest.current = { plan, aspect, size };
  const line = useMemo(() => courseLine(plan, aspect), [plan, aspect]);

  // As it was when the page opened.
  const whenEmpty = useRef(onEmpty);

  useEffect(() => {
    let live = true;
    api
      .get(`/api/events/${eventId}/track`)
      .then((track) => {
        if (!live) return;
        if (whenEmpty.current && !track.layout && !track.course.length && !track.obstacles.length) {
          whenEmpty.current();
          return;
        }
        setPlan({ course: track.course, obstacles: track.obstacles, loneTimingPoints: track.loneTimingPoints });
        setTimedPoints(track.timedPoints);
        setAspect(track.aspect ?? GRID_ASPECT);
        setSize(track.size);
        setSavedAs(track.savedAs);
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

  const saveSoon = useSaveSoon(eventId, { latest, setSaveState, setTimedPoints, setSavedAs, toast });

  const { canUndo, remember, edit, change, undo } = useCourseChanges({ latest, setPlan, saveSoon });

  // The size isn't among the course's changes, so Undo leaves it.
  const giveSize = useCallback(
    (next) => {
      latest.current = { ...latest.current, size: next };
      setSize(next);
      saveSoon();
    },
    [saveSoon]
  );

  const readSavedAs = useCallback(async () => setSavedAs((await api.get(`/api/events/${eventId}/track`)).savedAs), [eventId]);
  const chooseLayout = useChooseLayout(eventId, { latest, setAspect, setLayoutUrl, readSavedAs, toast });

  return { plan, line, timedPoints, aspect, size, layoutUrl, loadState, saveState, savedAs, readSavedAs, canUndo, edit, change, remember, undo, giveSize, chooseLayout };
}
