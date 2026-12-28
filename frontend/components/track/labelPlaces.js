import { SAMPLES_PER_PLACE } from "@shared/trackLine.mjs";
import { pointAlong } from "@/lib/trackPath";
import { FRAME, openingHeight, topHeight } from "./courseHeights";
import { numbersOn } from "./coursePlan";
import { onGround } from "./sceneShapes";

// What the page puts over the scene, each `{ key, at }` with what it is and, for a press, its data attributes: a
// number at each opening flown, a handle on each control point and lone timing point. An opening's number also has `sides`,
// the two edges of its gate: it goes past whichever is further right on the screen, so as not to cover the gate.
export function labelsOf({ plan, line, area, heights }) {
  const { gate } = area.size;
  const heightAt = (mark) => heights?.[mark * SAMPLES_PER_PLACE] ?? gate;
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
  const controlPoints = plan.course.flatMap(({ controlPoint }, index) => (controlPoint ? [{ key: `controlPoint ${index}`, kind: "controlPoint", index, at: onGround(area, controlPoint, line.outline ? heightAt(line.marks[index]) : gate / 2) }] : []));
  const timingPoints = line.timingPoints.flatMap(({ id, along }, idx) => {
    if (!plan.loneTimingPoints.some((point) => point.id === id)) return [];
    const { x, y } = pointAlong(line.outline, along);
    return [{ key: `point ${id}`, kind: "timingPoint", id, text: idx + 1, at: onGround(area, [x / area.aspect, y]) }];
  });
  return [...controlPoints, ...numbers, ...timingPoints];
}

// Where `label` goes on the screen, as a CSS transform, or null while it is behind the camera. `toScreen` is the
// scene's.
export function labelTransform({ kind, at, sides }, toScreen) {
  const places = (sides ?? [at]).map(toScreen);
  if (places.includes(null)) return null;
  const [x, y] = places.reduce((right, place) => (place[0] > right[0] ? place : right));
  if (sides) return `translate(${x + 5}px, ${y}px) translateY(-50%)`;
  return `translate(${x}px, ${y}px) translate(-50%, ${kind === "number" ? "-110%" : "-50%"})`;
}
