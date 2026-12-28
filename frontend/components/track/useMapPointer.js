import { useRef } from "react";
import { newId } from "@shared/timingPoints.mjs";
import { nearestOnOutline } from "@shared/trackLine.mjs";
import { pointAlong } from "@/lib/trackPath";
import { facingTheLap, indexOnLine, obstacleOf, orientationAt, turnedAt, withMoved, withPlaced, withPointReplaced } from "./coursePlan";

// How far the pointer goes, in px, before a press on something is a drag: a click's own wobble isn't one.
export const DRAG_FROM_PX = 4;

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

// The mark on the map that was pressed, or null for the line and empty space.
export function markAt(target) {
  const { controlPoint, obstacle, timingPoint } = target.closest("[data-control-point], [data-obstacle], [data-timing-point]")?.dataset ?? {};
  if (controlPoint !== undefined) return { kind: "controlPoint", index: Number(controlPoint) };
  if (obstacle !== undefined) return { kind: "obstacle", id: obstacle };
  return timingPoint === undefined ? null : { kind: "timingPoint", id: timingPoint };
}

// Where what is held stands, or null for a timing point, which goes along the line rather than with the pointer.
function heldPlace(plan, held) {
  if (held.kind === "controlPoint") return plan.course[held.index].controlPoint;
  return held.kind === "obstacle" ? obstacleOf(plan, { obstacle: held.id }).at : null;
}

// Whether `what` can be put on `pressed`, which is already there: an obstacle in the place of a control point, or a control
// point over or beside an obstacle.
const goesOn = (what, pressed) =>
  pressed.kind === "controlPoint" ? !["controlPoint", "timingPoint", "grid"].includes(what.kind) : pressed.kind === "obstacle" && what.kind === "controlPoint";

// `plan` with `what` put on the map where it was clicked: at `near` (nearestOnOutline's) on the line, or with
// null for it, at `at` and at `index` of the course. Gives the new plan and what was put there.
function placed({ plan, line, aspect }, what, { near, at, turning, index: elsewhere }) {
  if (what.kind === "timingPoint") {
    const id = newId();
    return { held: { kind: "timingPoint", id }, plan: { ...plan, loneTimingPoints: [...plan.loneTimingPoints, { id, at }] } };
  }
  if (what.kind === "grid") {
    // It faces the way the lap starts.
    const start = line.outline ? pointAlong(line.outline, 0).angle : 0;
    const id = newId();
    return { held: { kind: "obstacle", id }, plan: withPlaced(plan, what, { at, id, orientation: orientationAt(start) }) };
  }
  const index = near ? indexOnLine(line, near) : elsewhere;
  const id = newId();
  const next = withPlaced(plan, what, { index, at, id, orientation: near ? orientationAt(near.angle) : 0 });
  if (!near && what.kind !== "controlPoint") turning.current = [...turning.current, id];
  const turned = near ? (what.kind === "flag" ? [id] : []) : turnedAt(next, index, turning.current);
  return { held: what.kind === "controlPoint" ? { kind: "controlPoint", index } : { kind: "obstacle", id }, plan: facingTheLap(next, turned, aspect) };
}

// What the side column opens for what is held: the pass of the obstacle already open (`selected`), or its first, through
// the gate of the stack that was pressed where the view can tell. One that isn't part of the lap is itself.
function selectionOf(held, { course }, selected) {
  if (held.kind !== "obstacle") return held;
  const passes = course.flatMap(({ obstacle, level }, index) => (obstacle === held.id ? [{ index, level }] : []));
  const there = held.level ? passes.filter(({ level }) => level === held.level) : passes;
  if (selected?.kind === "pass" && there.some(({ index }) => index === selected.index)) return selected;
  const pass = there[0] ?? passes[0];
  return pass ? { kind: "pass", index: pass.index } : { kind: "obstacle", id: held.id };
}

// What `placed` needs to put a control point on the obstacle `held`. Nothing goes before the start: that is the end of
// the lap.
function onObstacle(held, plan, selected) {
  const { kind, index } = selectionOf(held, plan, selected);
  return { near: null, at: heldPlace(plan, held), index: (kind === "pass" && index) || plan.course.length };
}

// The map's pointer. While something is being added a click puts it there: on the line, that far round the
// lap; on a control point, in its place; anywhere else, at the end of the lap. A control point goes on an obstacle, just
// before it in the lap, and anywhere else, after what is open in the list. `added` then says whether there are more to come.
// Otherwise a click selects what it is on, and dragging moves it, a timing point along the line. Its old place is
// kept for Undo only once it moves, as a click that only selects changes nothing.
//
// 2D and 3D each say where a pointer event is: `pointerAt` as fractions of the drawing area, null off it;
// `pressedAt` what is there, as `held` below; and `lineAt` the place on the line under it (nearestOnOutline's), or
// null. `onMoved(held)` says a drag has ended, for it to be saved. The handlers come back with `click`, for a view
// where a press may be the start of something else.
export default function useMapPointer({ track, editing, pointerAt, pressedAt, lineAt, onMoved }) {
  const drag = useRef(null);
  const { plan, line, aspect, edit, remember } = track;
  const { selected, setSelected, adding, turning } = editing;

  const nearLine = ([x, y]) => nearestOnOutline(line.outline, [x * aspect, y]);
  const onArea = ({ x, y }) => [clamp01(x / aspect), clamp01(y)];

  // What `placed` needs to put `adding` where the press was.
  const onTheMap = (e) => {
    // The grid stays where it is put, however near the line that is.
    const near = adding.kind === "grid" ? null : lineAt(e);
    const last = plan.course.length - 1;
    const after = adding.kind === "controlPoint" ? (selected?.index ?? last) : last;
    return { near, at: near ? onArea(near) : pointerAt(e), index: after + 1 };
  };

  // Puts `adding` where the press was, over `pressed`, and holds it. Null when nothing is being added, the press
  // was on something already there, or it can't go there.
  const add = (e, pressed) => {
    if (!adding || adding === "menu") return null;
    if (pressed && !goesOn(adding, pressed)) return null;
    let put;
    if (pressed?.kind === "controlPoint") {
      const { angle } = line.outline ? pointAlong(line.outline, line.alongs[pressed.index]) : { angle: 0 };
      const id = newId();
      const next = withPointReplaced(plan, pressed.index, adding, { id, orientation: orientationAt(angle) });
      put = { held: { kind: "obstacle", id }, plan: facingTheLap(next, adding.kind === "flag" ? [id] : [], aspect) };
    } else {
      const where = pressed ? onObstacle(pressed, plan, selected) : onTheMap(e);
      if (adding.kind === "timingPoint" && !where.near) return null;
      put = placed(track, adding, { ...where, turning });
    }
    remember();
    edit(put.plan, { save: false });
    return put;
  };

  // Gives what was put down, as `add` does.
  const press = (e) => {
    const pressed = pressedAt(e);
    const put = add(e, pressed);
    const { held, plan: now } = put ?? { held: pressed, plan };
    setSelected(held && selectionOf(held, now, selected));
    if (!held) return null;
    const here = pointerAt(e);
    const [x, y] = heldPlace(now, held) ?? here;
    drag.current = { ...held, isNew: Boolean(put), changed: Boolean(put), from: [e.clientX, e.clientY], offset: [x - here[0], y - here[1]] };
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
    edit(adding && index >= 0 ? facingTheLap(next, turnedAt(next, index, turning.current), aspect) : next, { save: false });
  };

  const onPointerUp = () => {
    const held = drag.current;
    drag.current = null;
    if (held?.isNew) editing.added();
    if (held?.changed) onMoved(held);
  };

  // Saves what it put down itself: `plan` is still the one before it, as nothing has been drawn since.
  const click = (e) => {
    const put = press(e);
    drag.current = null;
    if (!put) return;
    edit(put.plan);
    editing.added();
  };

  return { click, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}
