import { useRef } from "react";
import { newId } from "@shared/timingPoints.mjs";
import { nearestOnOutline } from "@shared/trackLine.mjs";
import { pointAlong } from "@/lib/trackPath";
import { facingTheLap, obstacleOf, orientationAt, withBendReplaced, withMoved, withPlaced } from "./coursePlan";

// How far the pointer goes, in px, before a press on something is a drag: a click's own wobble isn't one.
const DRAG_FROM_PX = 4;

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

// The mark on the map that was pressed, or null for the line and empty space.
export function markAt(target) {
  const { bend, obstacle, timingPoint } = target.closest("[data-bend], [data-obstacle], [data-timing-point]")?.dataset ?? {};
  if (bend !== undefined) return { kind: "bend", index: Number(bend) };
  if (obstacle !== undefined) return { kind: "obstacle", id: obstacle };
  return timingPoint === undefined ? null : { kind: "timingPoint", id: timingPoint };
}

// Where what is held stands, or null for a timing point, which goes along the line rather than with the pointer.
function heldPlace(plan, held) {
  if (held.kind === "bend") return plan.course[held.index].bend;
  return held.kind === "obstacle" ? obstacleOf(plan, { obstacle: held.id }).at : null;
}

// Those of `turning` that something new or moved at `index` of the course turns: itself and its neighbours.
function turnedAt({ course }, index, turning) {
  const here = [-1, 0, 1].map((step) => course[(index + step + course.length) % course.length].obstacle);
  return turning.filter((id) => here.includes(id));
}

// `plan` with `what` put on the map where it was clicked: at `near` (nearestOnOutline's) on the line, or with
// null for it, at `at` and at the end of the lap. Gives the new plan and what was put there.
function placed({ plan, line, aspect }, what, { near, at, turning }) {
  if (what.kind === "timingPoint") {
    const id = newId();
    return { held: { kind: "timingPoint", id }, plan: { ...plan, loneTimingPoints: [...plan.loneTimingPoints, { id, at }] } };
  }
  const index = near ? line.marks.filter((mark) => mark <= near.span).length : plan.course.length;
  const id = newId();
  const next = withPlaced(plan, what, { index, at, id, orientation: near ? orientationAt(near.angle) : 0 });
  if (!near && what.kind !== "bend") turning.current = [...turning.current, id];
  const turned = near ? (what.kind === "flag" ? [id] : []) : turnedAt(next, index, turning.current);
  return { held: what.kind === "bend" ? { kind: "bend", index } : { kind: "obstacle", id }, plan: facingTheLap(next, turned, aspect) };
}

// The map's pointer. While something is being added a click puts it there: on the line, that far round the
// lap; on a bend, in its place; anywhere else, at the end of the lap. Otherwise a click selects what it is on, and
// dragging moves it, a timing point along the line. Its old place is kept for Undo only once it moves, as a
// click that only selects changes nothing.
//
// Simple and 3D each say where a pointer event is: `pointerAt` as fractions of the drawing area, null off it;
// `pressedAt` what is there, as `held` below; and `lineAt` the place on the line under it (nearestOnOutline's), or
// null. `onMoved(held)` says a drag has ended, for it to be saved. The handlers come back with `click`, for a view
// where a press may be the start of something else.
export default function useMapPointer({ track, editing, pointerAt, pressedAt, lineAt, onMoved }) {
  const drag = useRef(null);
  const { plan, line, aspect, edit, remember } = track;
  const { selected, setSelected, adding, turning } = editing;

  const nearLine = ([x, y]) => nearestOnOutline(line.outline, [x * aspect, y]);
  const onArea = ({ x, y }) => [clamp01(x / aspect), clamp01(y)];

  // Puts `adding` where the press was, over `pressed`, and holds it. Null when nothing is being added, the press
  // was on something already there, or it can't go there.
  const add = (e, pressed) => {
    if (!adding || adding === "menu") return null;
    if (pressed && (pressed.kind !== "bend" || ["bend", "timingPoint"].includes(adding.kind))) return null;
    let put;
    if (pressed) {
      const { angle } = line.outline ? pointAlong(line.outline, line.alongs[pressed.index]) : { angle: 0 };
      const id = newId();
      const next = withBendReplaced(plan, pressed.index, adding, { id, orientation: orientationAt(angle) });
      put = { held: { kind: "obstacle", id }, plan: facingTheLap(next, adding.kind === "flag" ? [id] : [], aspect) };
    } else {
      const here = pointerAt(e);
      const near = lineAt(e);
      if (adding.kind === "timingPoint" && !near) return null;
      put = placed(track, adding, { near, at: near ? onArea(near) : here, turning });
    }
    remember();
    edit(put.plan, { save: false });
    return put;
  };

  // What the side column opens for what is held: the pass of the obstacle already open, or its first, through the
  // gate of the stack that was pressed where the view can tell.
  const selectionOf = (held, { course }) => {
    if (held.kind !== "obstacle") return held;
    const passes = course.flatMap(({ obstacle, level }, index) => (obstacle === held.id ? [{ index, level }] : []));
    const there = held.level ? passes.filter(({ level }) => level === held.level) : passes;
    if (selected?.kind === "pass" && there.some(({ index }) => index === selected.index)) return selected;
    return { kind: "pass", index: (there[0] ?? passes[0]).index };
  };

  // Gives what was put down, as `add` does.
  const press = (e) => {
    const pressed = pressedAt(e);
    const put = add(e, pressed);
    const { held, plan: now } = put ?? { held: pressed, plan };
    setSelected(held && selectionOf(held, now));
    if (!held) return null;
    const here = pointerAt(e);
    const [x, y] = heldPlace(now, held) ?? here;
    drag.current = { ...held, changed: Boolean(put), from: [e.clientX, e.clientY], offset: [x - here[0], y - here[1]] };
    return put;
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    press(e);
    if (drag.current) e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const held = drag.current;
    if (!held) return;
    if (!held.moving) {
      if (Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < DRAG_FROM_PX) return;
      if (!held.changed) remember();
      Object.assign(held, { moving: true, changed: true });
    }
    const here = pointerAt(e);
    if (!here) return;
    const at = held.kind === "timingPoint" ? onArea(nearLine(here)) : here.map((v, axis) => clamp01(v + held.offset[axis]));
    const next = withMoved(plan, held, at);
    const index = held.kind === "obstacle" ? plan.course.findIndex(({ obstacle }) => obstacle === held.id) : held.index;
    // Once adding is done, which way things face has been seen, and only turning one by hand changes it.
    edit(adding && index !== undefined ? facingTheLap(next, turnedAt(next, index, turning.current), aspect) : next, { save: false });
  };

  const onPointerUp = () => {
    const held = drag.current;
    drag.current = null;
    if (held?.changed) onMoved(held);
  };

  // Saves what it put down itself: `plan` is still the one before it, as nothing has been drawn since.
  const click = (e) => {
    const put = press(e);
    drag.current = null;
    if (put) edit(put.plan);
  };

  return { click, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}
