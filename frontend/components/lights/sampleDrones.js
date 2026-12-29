import { Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import { lineHeights } from "../track/courseHeights";
import { STANDS, STAND_COLOURS, gridOf } from "../track/coursePlan";
import { STAND_APART, onGround, placeOnLine } from "../track/sceneShapes";

// How far behind the start/finish line the drones take off on a track with no starting grid, in gate openings.
const BEHIND_START = 2.6;

// Where each drone takes off, on the starting grid or in a row behind the line's start, just above the ground.
function standsOf({ plan, line, area }) {
  const { gate } = area.size;
  const grid = gridOf(plan);
  const start = placeOnLine({ line, area, heights: line.outline.lengths.map(() => 0) }, 0);
  const next = line.outline.samples[1];
  const ahead = grid
    ? new Vector3(Math.cos((grid.orientation * Math.PI) / 180), 0, Math.sin((grid.orientation * Math.PI) / 180))
    : onGround(area, [next[0] / area.aspect, next[1]]).sub(start).normalize();
  const middle = grid ? onGround(area, grid.at) : start.addScaledVector(ahead, -BEHIND_START * gate);
  return STANDS.map((place) => new Vector3(-ahead.z, 0, ahead.x).multiplyScalar(place * STAND_APART * gate).add(middle).setY(gate * 0.2));
}

// The sample race's drones as a group for the scene, and `fly(drones)`, which puts each where `drones` (dronesAt's) says, or
// hides them all for null. `line` is courseLine's, with an outline. They keep a little apart, as they would on the same line.
export function buildDrones({ plan, line, area }) {
  const { gate, width } = area.size;
  const heights = lineHeights(plan, line, area.size);
  const stands = standsOf({ plan, line, area });
  const shape = new SphereGeometry(Math.max(gate * 0.14, width * 0.003), 14, 10);
  const group = new Group();
  const balls = STAND_COLOURS.map((color) => new Mesh(shape, new MeshBasicMaterial({ color })));
  group.add(...balls);
  const onLine = (laps, idx) => placeOnLine({ line, area, heights }, laps).add({ x: STANDS[idx] * gate * 0.08, y: STANDS[idx] * gate * 0.08, z: 0 });

  function fly(drones) {
    balls.forEach((ball, idx) => {
      const drone = drones?.[idx];
      ball.visible = Boolean(drone);
      if (!drone) return;
      // Away gently, and at full speed by the line.
      ball.position.copy(onLine(drone.laps, idx));
      if (drone.launched < 1) ball.position.lerpVectors(stands[idx], ball.position, drone.launched ** 2);
    });
  }
  fly(null);
  return { group, fly };
}
