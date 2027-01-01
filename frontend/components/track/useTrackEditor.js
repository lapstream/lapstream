import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { courseLine } from "@shared/trackLine.mjs";

// The drawing area's shape with no layout image: a plain 16:9 grid.
const GRID_ASPECT = 16 / 9;
const EMPTY = { plan: { course: [], obstacles: [], loneTimingPoints: [] }, aspect: GRID_ASPECT, size: null, layout: null };

const isBlank = ({ plan, layout }) => !layout && Object.values(plan).every((things) => !things.length);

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

// What is on the map, and the changes to it: `draw` makes one, and `start` begins again from a whole drawing. The rest are
// useTrackEditor's.
function useDrawing() {
  const [drawing, setDrawing] = useState(EMPTY);
  const latest = useRef(drawing);
  const history = useRef([]);
  const [canUndo, setCanUndo] = useState(false);

  // By `latest`, as a drag makes several between one drawing of the page and the next.
  const draw = useCallback((changes) => {
    latest.current = { ...latest.current, ...changes };
    setDrawing(latest.current);
  }, []);
  const start = useCallback(
    (next) => {
      history.current = [];
      setCanUndo(false);
      draw(next);
    },
    [draw]
  );
  const remember = useCallback(() => {
    history.current.push(latest.current.plan);
    setCanUndo(true);
  }, []);
  const edit = useCallback((plan) => draw({ plan }), [draw]);
  const change = useCallback(
    (plan) => {
      remember();
      edit(plan);
    },
    [edit, remember]
  );
  const undo = useCallback(() => {
    const plan = history.current.pop();
    setCanUndo(history.current.length > 0);
    if (plan) edit(plan);
  }, [edit]);

  return { drawing, latest, draw, start, canUndo, remember, edit, change, undo };
}

// What the server has of a track (GET /api/tracks/:id), as what is on the map and what goes with it.
function opened({ course, obstacles, loneTimingPoints, points: _, aspect, size, layout, ...stored }) {
  const url = `/api/tracks/${stored.id}/layout?v=${Date.now()}`;
  return { drawn: { plan: { course, obstacles, loneTimingPoints }, aspect, size, layout: layout ? { url } : null }, stored };
}

// What a save sends of the drawing: the layout image only when it is a new one.
const sent = ({ plan, aspect, size, layout }) => ({ ...plan, aspect, size, ...(layout?.imageData && { imageData: layout.imageData }) });

// The Track page's state, for the track the server has at `path`, or a new one with none. `isKept` is set where the page's
// address has just changed to that of the track on the map, which Save as does, so that it isn't read again.
//
// The track is its `plan` (the course, server/shared/trackLine.mjs), with the `line` worked out from it, the drawing
// area's `aspect`, its real `size` (`{ width, gate }` in metres, null until given) and its `layoutUrl`. `stored` is what
// else the server has of it, `{ id, name, events, timedPoints, nextName }`, or null for one never saved.
//
// `edit(next)` replaces the plan; `remember()` keeps the current one for Undo before a change, and `change(next)` does
// both. Nothing is saved until `save()`, over the track, or `saveAs(name, useAt)`, as a new one for the events `useAt` to
// use. Each resolves to what the server then has, and throws where it was refused. `isChanged` is whether there is
// anything to save, and `unsaved` a ref of the same that a save clears at once. `loadState` is "loading", "loaded" or "failed".
export default function useTrackEditor(path, { isKept, toast }) {
  const { drawing, latest, draw, start, canUndo, remember, edit, change, undo } = useDrawing();
  const [saved, setSaved] = useState(EMPTY);
  const [stored, setStored] = useState(null);
  const [loadState, setLoadState] = useState("loading");
  const isStored = useRef(false);

  useEffect(() => {
    if (isKept && isStored.current) return undefined;
    const take = (drawn, track) => {
      isStored.current = Boolean(track);
      start(drawn);
      setSaved(drawn);
      setStored(track);
    };
    take(EMPTY, null);
    if (!path) {
      setLoadState("loaded");
      return undefined;
    }
    let live = true;
    setLoadState("loading");
    api.get(path).then(
      (track) => {
        if (!live) return;
        if (track) {
          const { drawn, stored: rest } = opened(track);
          take(drawn, rest);
        }
        setLoadState("loaded");
      },
      (error) => {
        if (!live) return;
        setLoadState("failed");
        toast(error.message, "error");
      }
    );
    return () => {
      live = false;
    };
  }, [path, isKept, start, toast]);

  const isChanged = Object.keys(EMPTY).some((part) => drawing[part] !== saved[part]) && !(stored === null && isBlank(drawing));
  const unsaved = useRef(false);
  unsaved.current = isChanged;

  // Keeps what is on the map as it is, and not as the server answers it, so that Undo still goes back from there.
  const keep = useCallback(
    async (saving) => {
      const { stored: rest } = opened(await saving);
      // Sent once is enough for a new layout image.
      if (latest.current.layout) draw({ layout: { url: latest.current.layout.url } });
      unsaved.current = false;
      isStored.current = true;
      setSaved(latest.current);
      setStored(rest);
      return rest;
    },
    [draw, latest]
  );
  const id = stored?.id;
  const save = useCallback(() => keep(api.put(`/api/tracks/${id}`, sent(latest.current))), [id, keep, latest]);
  const saveAs = useCallback((name, useAt) => keep(api.post("/api/tracks", { ...sent(latest.current), name, useAt, ...(id && { from: id }) })), [id, keep, latest]);

  // Neither of these is among the course's changes, so Undo leaves them.
  const giveSize = useCallback((size) => draw({ size }), [draw]);
  // The course keeps its fractions, so a layout of another shape stretches what was drawn over the old one.
  const chooseLayout = useCallback(
    async (file) => {
      try {
        const { imageData, aspect } = await readImage(file);
        draw({ aspect, layout: { url: imageData, imageData } });
      } catch (error) {
        toast(error.message, "error");
      }
    },
    [draw, toast]
  );

  const { plan, aspect, size, layout } = drawing;
  const line = useMemo(() => courseLine(plan, aspect), [plan, aspect]);
  return { plan, line, aspect, size, layoutUrl: layout?.url ?? null, stored, timedPoints: stored?.timedPoints ?? [], loadState, isChanged, unsaved, save, saveAs, canUndo, edit, change, remember, undo, giveSize, chooseLayout };
}
