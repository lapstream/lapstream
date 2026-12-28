import { useRef } from "react";
import { SAMPLES_PER_SPAN } from "@shared/trackLine.mjs";
import { pointAlong } from "@/lib/trackPath";
import { TIMING_POINT_COLOUR } from "../overlays/TrackLine";
import { FRAME, openingHeight, topHeight } from "./courseHeights";
import { numbersOn } from "./coursePlan";
import { onGround } from "./sceneShapes";

// What the page puts over the scene, each `{ key, at }` with what it is and, for a press, its data attributes: a
// number at each opening flown, a handle on each bend and lone timing point. An opening's number also has `sides`,
// the two edges of its gate: it goes past whichever is further right on the screen, so as not to cover the gate.
export function labelsOf({ plan, line, area, heights }) {
  const { gate } = area.size;
  const heightAt = (mark) => heights?.[mark * SAMPLES_PER_SPAN] ?? gate;
  const numbers = plan.obstacles.flatMap((obstacle) => {
    const angle = (obstacle.orientation * Math.PI) / 180;
    const reach = gate * (0.5 + FRAME);
    return Array.from({ length: obstacle.high }, (_, idx) => {
      const at = onGround(area, obstacle.at, obstacle.kind === "flag" ? topHeight(obstacle, gate) : openingHeight(obstacle, idx + 1, gate));
      const sides = obstacle.kind === "flag" ? null : [-reach, reach].map((far) => at.clone().add({ x: -Math.sin(angle) * far, y: 0, z: Math.cos(angle) * far }));
      const start = plan.course[0]?.obstacle === obstacle.id && plan.course[0].level === idx + 1;
      return { key: `${obstacle.id}:${idx + 1}`, kind: "number", at, sides, id: obstacle.id, level: idx + 1, text: numbersOn(plan, obstacle.id, idx + 1).join(", "), start };
    }).filter(({ text }) => text);
  });
  const bends = plan.course.flatMap(({ bend }, index) => (bend ? [{ key: `bend ${index}`, kind: "bend", index, at: onGround(area, bend, line.outline ? heightAt(line.marks[index]) : gate / 2) }] : []));
  const timingPoints = line.timingPoints.flatMap(({ id, along }, idx) => {
    if (!plan.loneTimingPoints.some((point) => point.id === id)) return [];
    const { x, y } = pointAlong(line.outline, along);
    return [{ key: `point ${id}`, kind: "timingPoint", id, text: idx + 1, at: onGround(area, [x / area.aspect, y]) }];
  });
  return [...bends, ...numbers, ...timingPoints];
}

// Keeps `labels` over their places as the view turns: `hold(key)` is the ref of each one's element, and `place` puts
// them all where they go, for the scene to call each time it draws.
export function usePlacedLabels(labels) {
  const nodes = useRef(new Map());
  const place = ({ toScreen }) =>
    labels.forEach((label) => {
      const node = nodes.current.get(label.key);
      if (!node) return;
      const transform = labelTransform(label, toScreen);
      node.style.visibility = transform ? "visible" : "hidden";
      node.style.transform = transform ?? "";
    });
  const hold = (key) => (node) => {
    if (node) nodes.current.set(key, node);
    else nodes.current.delete(key);
  };
  return { place, hold };
}

// Where `label` goes on the screen, as a CSS transform, or null while it is behind the camera. `toScreen` is the
// scene's.
function labelTransform({ kind, at, sides }, toScreen) {
  const places = (sides ?? [at]).map(toScreen);
  if (places.includes(null)) return null;
  const [x, y] = places.reduce((right, place) => (place[0] > right[0] ? place : right));
  if (sides) return `translate(${x + 5}px, ${y}px) translateY(-50%)`;
  return `translate(${x}px, ${y}px) translate(-50%, ${kind === "number" ? "-110%" : "-50%"})`;
}

const LABEL = "absolute left-0 top-0 flex cursor-grab items-center justify-center rounded-full font-semibold leading-none";

export function SceneLabel({ label, selected, hold }) {
  const { kind, id, index, level, text, start } = label;
  if (kind === "bend") {
    return <span ref={hold} data-bend={index} className={`${LABEL} h-2.5 w-2.5 ring-2 ${selected ? "bg-selected ring-selected" : `ring-primary ${index ? "bg-card" : "bg-white"}`} after:absolute after:-inset-2`} />;
  }
  if (kind === "timingPoint") {
    return (
      <span ref={hold} data-timing-point={id} className={`${LABEL} h-6 w-6 text-xs text-white ring-white ${selected ? "ring-4" : "ring-2"}`} style={{ background: TIMING_POINT_COLOUR }}>
        {text}
      </span>
    );
  }
  return (
    <span ref={hold} data-obstacle={id} data-level={level} className={`${LABEL} h-[18px] px-1.5 text-xs ${selected ? "bg-selected text-black" : "bg-secondary text-foreground"}`}>
      {start ? `S/F · ${text}` : text}
    </span>
  );
}

// Which label is of what is `selected`.
export function isSelected({ kind, id, index, level }, selected, { course }) {
  if (kind === "bend") return selected?.kind === "bend" && selected.index === index;
  if (kind === "timingPoint") return selected?.id === id;
  const pass = selected?.kind === "pass" ? course[selected.index] : null;
  return pass?.obstacle === id && pass.level === level;
}
