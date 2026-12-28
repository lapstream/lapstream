import { useEffect, useMemo, useRef } from "react";
import useBoxSize from "@/hooks/useBoxSize";
import { topHeight } from "../track/courseHeights";
import { SceneLabel, usePlacedLabels } from "../track/SceneLabels";
import { labelsOf } from "../track/labelPlaces";
import { onGround } from "../track/sceneShapes";
import useScene, { NO_3D } from "../track/useScene";
import { buildLeds } from "./ledStrips";

// Enough for an effect to look smooth, and half the work of every frame.
const FRAME_MS = 33;
// The least a gate is drawn, as a share of the plan's shorter side: at its real size on a big field its lights
// could hardly be seen.
const LEAST_GATE = 0.07;

// Three gates in a row, for a course with nothing on it yet.
const SAMPLE = {
  aspect: 16 / 9,
  size: { width: 12, gate: 1.5 },
  obstacles: [0.3, 0.5, 0.7].map((x) => ({ id: String(x), kind: "gate", at: [x, 0.5], orientation: 90, high: 1, raised: 0 })),
};

// `track`'s obstacles and the area they stand on, with gates big enough to see. A track with no size is given one,
// as only the proportions show.
function drawnFrom({ plan, aspect, size }) {
  const { width, gate } = size ?? { width: 100, gate: 0 };
  const shown = Math.max(gate, (LEAST_GATE * width) / Math.max(1, aspect));
  const obstacles = plan.obstacles.map((obstacle) => ({ ...obstacle, raised: gate ? (obstacle.raised * shown) / gate : obstacle.raised }));
  return { aspect, size: { width, gate: shown }, obstacles };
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

// The course by night with its obstacles lit, to look round. `shown` is what they are playing, as ledStrips.js
// paints it, `view` where from, as Course3D's, and `numbered` whether each gate has its number.
export default function LightsPreview({ track, shown, view, numbered, onPick }) {
  const surfaceRef = useRef(null);
  const box = useBoxSize(surfaceRef);
  const { plan, aspect, size } = track;
  const drawn = useMemo(() => (plan.obstacles.length ? drawnFrom({ plan, aspect, size }) : SAMPLE), [plan, aspect, size]);
  const area = useMemo(() => ({ aspect: drawn.aspect, size: drawn.size }), [drawn]);
  const { labels, place, hold } = useNumbers(drawn, area, plan, numbered);
  const made = useScene(surfaceRef, place);
  const scene = made === NO_3D ? null : made;
  const picking = usePickedGate(scene, onPick);
  const leds = useRef(null);

  useEffect(() => {
    if (box) scene?.resize(box.w, box.h);
  }, [scene, box]);
  useEffect(() => {
    if (!scene) return;
    scene.showGround({ area, layout: null, fade: 1, day: false });
    scene.showCourse({ area, plan: { obstacles: drawn.obstacles }, line: { outline: null }, day: false, unlit: true });
    leds.current = buildLeds({ area, obstacles: drawn.obstacles });
    scene.showLeds(leds.current.group);
  }, [scene, area, drawn]);

  useEffect(() => {
    scene?.drawSoon();
  }, [scene, labels]);

  const everything = useRef(null);
  everything.current = () => {
    const { gate } = area.size;
    return drawn.obstacles.flatMap((obstacle) =>
      [0, topHeight(obstacle, gate)].flatMap((height) => [-gate, gate].flatMap((x) => [-gate, gate].map((z) => onGround(area, obstacle.at, height).add({ x, y: 0, z }))))
    );
  };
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
      if (at - last < Math.max(FRAME_MS, 2 * busy) || (still && painted === now.current)) return;
      last = at;
      busy = null;
      painted = now.current;
      leds.current.paint({ ...painted, rule: played }, still ? 0 : Math.max(0, at - began));
      scene.drawSoon();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [scene, rule, drawn]);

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
