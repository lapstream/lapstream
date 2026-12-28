import { useEffect, useMemo, useRef, useState } from "react";
import { nearestOnOutline } from "@shared/trackLine.mjs";
import useBoxSize from "@/hooks/useBoxSize";
import { lineHeights } from "./courseHeights";
import { createCourseScene, loadLayout } from "./courseScene";
import { SceneLabel, isSelected, labelTransform, labelsOf } from "./SceneLabels";
import { onGround } from "./sceneShapes";
import useMapPointer, { clamp01, markAt } from "./useMapPointer";
import useMovedTimer from "./useMovedTimer";

// How near the line, in px, a click is on it, and how far a press goes before it is a drag, as on the plan.
const LINE_REACH_PX = 14;
const CLICK_PX = 4;

// The scene in `surfaceRef`, for as long as the view is there: null before it is made, and "none" where the browser
// can't do 3D. `onDraw` is called with it each time it draws.
function useScene(surfaceRef, onDraw) {
  const [scene, setScene] = useState(null);
  const draw = useRef(onDraw);
  draw.current = onDraw;
  useEffect(() => {
    let made = null;
    try {
      made = createCourseScene({ surface: surfaceRef.current, onDraw: () => draw.current(made) });
    } catch {
      setScene("none");
      return undefined;
    }
    setScene(made);
    return () => made.dispose();
  }, [surfaceRef]);
  return scene;
}

// The layout image at `url` as the scene's ground wants it, once it has loaded.
function useLayout(url) {
  const [layout, setLayout] = useState(null);
  useEffect(() => {
    if (!url) return undefined;
    const texture = loadLayout(url, setLayout);
    return () => {
      setLayout(null);
      texture.dispose();
    };
  }, [url]);
  return layout;
}

// The course in 3D, to look round and to change as on the plan. `track` is useTrackEditor's with its size given,
// `editing` useCourseEditing's, `day` its colours, and `view` where to look from, `{ from, asked }`: each new
// `asked` puts the camera there again.
export default function Course3D({ track, editing, fade, day, view }) {
  const { plan, line, aspect, size, layoutUrl } = track;
  const { selected, adding } = editing;
  const surfaceRef = useRef(null);
  const nodes = useRef(new Map());
  const box = useBoxSize(surfaceRef);
  const area = useMemo(() => ({ aspect, size }), [aspect, size]);
  const heights = useMemo(() => (line.outline ? lineHeights(plan, line, size.gate) : null), [plan, line, size.gate]);
  const labels = useMemo(() => labelsOf({ plan, line, area, heights }), [plan, line, area, heights]);

  const place = (made) =>
    labels.forEach((label) => {
      const node = nodes.current.get(label.key);
      if (!node) return;
      const transform = labelTransform(label, made.toScreen);
      node.style.visibility = transform ? "visible" : "hidden";
      node.style.transform = transform ?? "";
    });
  const made = useScene(surfaceRef, place);
  const scene = made === "none" ? null : made;
  const layout = useLayout(layoutUrl);
  const selectedId = selected?.kind === "pass" ? plan.course[selected.index]?.obstacle : null;

  useEffect(() => {
    if (box) scene?.resize(box.w, box.h);
  }, [scene, box]);
  useEffect(() => {
    scene?.showGround({ area, layout, fade, day });
  }, [scene, area, layout, fade, day]);
  useEffect(() => {
    scene?.showCourse({ area, plan, line, heights, selectedId, day });
  }, [scene, area, plan, line, heights, selectedId, day]);

  // Looks at the whole course, or the whole plan while there is little on it. Only when asked, so that a change to
  // the course never moves the view.
  const everything = useRef(null);
  everything.current = () => (line.outline ? line.outline.samples.map(([x, y]) => onGround(area, [x / aspect, y])) : [[0, 0], [1, 1]].map((corner) => onGround(area, corner)));
  const sized = Boolean(box);
  useEffect(() => {
    if (sized) scene?.look(view.from, everything.current());
  }, [scene, sized, size, view]);

  const pointer = useScenePointer({ track, editing, scene, area, heights, labels });
  return (
    <>
      <div
        ref={surfaceRef}
        role="img"
        aria-label="The course in 3D"
        className={`absolute inset-0 touch-none select-none overflow-hidden ${adding ? "cursor-crosshair" : ""}`}
        {...pointer.handlers}
      >
        {labels.map((label) => (
          <SceneLabel
            key={label.key}
            label={label}
            selected={isSelected(label, selected, plan)}
            hold={(node) => {
              if (node) nodes.current.set(label.key, node);
              else nodes.current.delete(label.key);
            }}
          />
        ))}
      </div>
      {made === "none" && <p className="absolute inset-x-0 top-1/3 px-6 text-center text-muted-foreground">This browser can&apos;t show 3D. You can still draw the track in Simple.</p>}
      {pointer.question}
    </>
  );
}

// The pointer over the scene: on an obstacle or a handle it is the map's (useMapPointer); anywhere else a click is,
// and a drag turns the view. Gives the handlers, and the question about a moved timer.
function useScenePointer({ track, editing, scene, area, heights, labels }) {
  const { line } = track;
  const { onMoved, question } = useMovedTimer(track, editing);
  // The height of what is held, so that it stays under the pointer.
  const grip = useRef(0);
  const from = useRef(null);

  const pointerAt = (e) => {
    const at = scene?.groundAt(e, grip.current);
    return at ? [clamp01(at.x / area.size.width + 0.5), clamp01((at.z * area.aspect) / area.size.width + 0.5)] : null;
  };
  // What is under the pointer, with the height it was taken hold of at.
  const under = (e) => {
    const mark = markAt(e.target);
    if (!mark) {
      const hit = scene?.obstacleAt(e);
      return hit ? { held: { kind: "obstacle", id: hit.id, level: hit.level }, height: hit.height } : { held: null, height: 0 };
    }
    const level = Number(e.target.closest("[data-level]")?.dataset.level) || undefined;
    const label = labels.find(({ kind, id, index }) => (mark.kind === "bend" ? kind === "bend" && index === mark.index : id === mark.id));
    return { held: level ? { ...mark, level } : mark, height: label?.at.y ?? 0 };
  };
  const lineAt = (e) => {
    if (!line.outline || !scene) return null;
    const r = e.currentTarget.getBoundingClientRect();
    const near = line.outline.samples.reduce(
      (best, sample, idx) => {
        const px = scene.toScreen(onGround(area, [sample[0] / area.aspect, sample[1]], heights[idx]));
        const distance = px ? Math.hypot(px[0] - (e.clientX - r.left), px[1] - (e.clientY - r.top)) : Infinity;
        return distance < best.distance ? { sample, distance } : best;
      },
      { sample: null, distance: LINE_REACH_PX }
    );
    return near.sample && nearestOnOutline(line.outline, near.sample);
  };
  const { click, handlers } = useMapPointer({ track, editing, pointerAt, pressedAt: (e) => under(e).held, lineAt, onMoved });

  return {
    question,
    handlers: {
      ...handlers,
      // Before the camera's own handler sees the press, which would turn the view as well.
      onPointerDownCapture: (e) => {
        const { held, height } = under(e);
        grip.current = height;
        from.current = held || e.button !== 0 ? null : [e.clientX, e.clientY];
        if (scene) scene.controls.enabled = !held || e.button !== 0;
      },
      onPointerDown: (e) => {
        if (!from.current) handlers.onPointerDown(e);
      },
      onPointerUp: (e) => {
        const clicked = from.current && Math.hypot(e.clientX - from.current[0], e.clientY - from.current[1]) < CLICK_PX;
        from.current = null;
        if (clicked && pointerAt(e)) click(e);
        else handlers.onPointerUp(e);
        if (scene) scene.controls.enabled = true;
      },
    },
  };
}
