import { useEffect, useMemo, useRef } from "react";
import useBoxSize from "@/hooks/useBoxSize";
import { GATE_SHARE, asTheyStand } from "../track/coursePlan";
import { SceneLabel, usePlacedLabels } from "../track/SceneLabels";
import { labelsOf } from "../track/labelPlaces";
import { wholeCourse } from "../track/sceneShapes";
import useScene, { NO_3D } from "../track/useScene";
import { buildLeds } from "./ledStrips";
import { buildDrones } from "./sampleDrones";

// Enough for an effect to look smooth, and half the work of every frame.
const FRAME_MS = 33;
// Three gates in a row, for a course with nothing on it yet.
const SAMPLE = {
  aspect: 16 / 9,
  size: { width: 12, gate: 1.5 },
  obstacles: [0.3, 0.5, 0.7].map((x) => ({ id: String(x), kind: "gate", at: [x, 0.5], orientation: 90, high: 1, raised: 0 })),
};

// `track`'s obstacles, the area they stand on and its line's outline, all to the scale Layout has them at. A track with
// no size is given one that keeps the proportions of 2D.
function drawnFrom({ plan, line, aspect, size }) {
  return { aspect, size: size ?? { width: 100, gate: (GATE_SHARE * 100) / Math.max(1, aspect) }, obstacles: asTheyStand(plan, line, aspect), outline: line.outline };
}

const CLICK_PX = 4;

// A click on a gate, `onPick({ obstacle, level })`, rather than a drag, which turns the view.
function usePickedGate(scene, onPick) {
  const from = useRef(null);
  return {
    onPointerDown: (e) => {
      // Read now, as the scene takes the pointer over until it is let go.
      from.current = { x: e.clientX, y: e.clientY, number: e.target.closest("[data-obstacle]")?.dataset };
    },
    onPointerUp: (e) => {
      const { x = Infinity, y = Infinity, number } = from.current ?? {};
      from.current = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > CLICK_PX) return;
      const hit = number ? { id: number.obstacle, level: Number(number.level) } : scene?.obstacleAt(e);
      if (hit) onPick({ obstacle: hit.id, level: hit.level });
    },
  };
}

// The gates' numbers in the lap, over the scene.
function useNumbers(drawn, area, plan, wanted) {
  const labels = useMemo(
    () => (wanted ? labelsOf({ plan: { ...plan, obstacles: drawn.obstacles }, line: { outline: null, timingPoints: [] }, area, heights: null }).filter(({ kind }) => kind === "number") : []),
    [drawn, area, plan, wanted]
  );
  return { labels, ...usePlacedLabels(labels) };
}

// The sample race's drones, in the scene: a ref to what puts them where they are now, which the ref `where` says.
function useFlownDrones({ scene, drawn, area, plan, line, where }) {
  const flown = useRef(null);
  useEffect(() => {
    if (!scene || !line.outline) return undefined;
    const { group, fly } = buildDrones({ plan: { ...plan, obstacles: drawn.obstacles }, line, area });
    scene.showDrones(group);
    flown.current = () => fly(where.current());
    return () => {
      flown.current = null;
    };
  }, [scene, drawn, area, plan, line, where]);
  return flown;
}

// The course by night with its obstacles lit, to look round. `shown` is what they are playing, as ledStrips.js
// paints it, `drones()` where the sample race's are (useSampleRace), `view` where from, as Course3D's, and `numbered` whether each gate has its number.
export default function LightsPreview({ track, shown, drones, view, numbered, onPick }) {
  const surfaceRef = useRef(null);
  const box = useBoxSize(surfaceRef);
  const { plan, line, aspect, size } = track;
  const drawn = useMemo(() => (plan.obstacles.length ? drawnFrom({ plan, line, aspect, size }) : SAMPLE), [plan, line, aspect, size]);
  const area = useMemo(() => ({ aspect: drawn.aspect, size: drawn.size }), [drawn]);
  const { labels, place, hold } = useNumbers(drawn, area, plan, numbered);
  const made = useScene(surfaceRef, place);
  const scene = made === NO_3D ? null : made;
  const picking = usePickedGate(scene, onPick);
  const leds = useRef(null);
  const where = useRef(drones);
  where.current = drones;
  const flown = useFlownDrones({ scene, drawn, area, plan, line, where });

  useEffect(() => {
    if (box) scene?.resize(box.w, box.h);
  }, [scene, box]);
  useEffect(() => {
    if (!scene) return;
    scene.showGround({ area, layout: null, fade: 1, day: false, polished: true });
    scene.showCourse({ area, plan: { obstacles: drawn.obstacles }, line: { outline: null }, day: false, bare: true });
    leds.current = buildLeds({ area, obstacles: drawn.obstacles, unlit: getComputedStyle(surfaceRef.current).getPropertyValue("--secondary").trim() });
    scene.showLeds(leds.current.group);
  }, [scene, area, drawn]);

  useEffect(() => {
    scene?.drawSoon();
  }, [scene, labels]);

  const everything = useRef(null);
  everything.current = () => wholeCourse(area, drawn, drawn.obstacles);
  const sized = Boolean(box);
  useEffect(() => {
    if (sized) scene?.look(view.from, everything.current());
  }, [scene, sized, view]);

  const now = useRef(shown);
  now.current = shown;
  const { rule } = shown;
  useEffect(() => {
    if (!scene) return undefined;
    // For someone who has asked their computer for less movement, the colours alone.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const played = still && rule.effect !== "rainbow" ? { ...rule, effect: "steady" } : rule;
    const began = performance.now();
    let frame = null;
    let last = -Infinity;
    // How long the last picture held the browser up. As long again is left for the rest of the page, which a
    // computer with no graphics card would otherwise hardly get to.
    let busy = 0;
    let painted = null;
    const step = (at) => {
      frame = requestAnimationFrame(step);
      busy ??= at - last;
      if (at - last < Math.max(FRAME_MS, 2 * busy) || (still && painted === now.current && !where.current())) return;
      last = at;
      flown.current?.();
      busy = null;
      painted = now.current;
      leds.current.paint({ ...painted, rule: played }, still ? 0 : Math.max(0, at - began));
      scene.drawSoon();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [scene, rule, drawn, flown]);

  return (
    <>
      <div ref={surfaceRef} role="img" aria-label="The lights on the course" className="absolute inset-0 touch-none select-none overflow-hidden" {...picking}>
        {labels.map((label) => (
          <SceneLabel key={label.key} label={label} hold={hold(label.key)} />
        ))}
      </div>
      {made === NO_3D && <p className="absolute inset-x-0 top-1/3 px-6 text-center text-muted-foreground">This browser can&apos;t show 3D, so there is no picture of the lights here. Everything else works.</p>}
      {!plan.obstacles.length && <p className="pointer-events-none absolute inset-x-0 top-16 px-6 text-center text-sm text-muted-foreground">There are no gates on Layout yet, so this shows three as an example.</p>}
    </>
  );
}
