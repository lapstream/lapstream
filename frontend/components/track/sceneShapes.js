import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, Path, PlaneGeometry, Shape, ShapeGeometry, TubeGeometry, Vector3,
} from "three";
import { TIMING_POINT_COLOUR, pointAlong } from "@/lib/trackPath";
import { FRAME, openingHeight, topHeight } from "./courseHeights";

// What the 3D view's scene is made of. The ground is y = 0, with the plan's middle at the origin, its right
// along x and its foot towards z, all in metres.

// How long a tunnel is, in gate openings.
export const TUNNEL_LENGTH = 3;
const ARROWS = 14;
const DEGREES = Math.PI / 180;

// Where [x, y] fractions of a drawing area are on the ground, and the outline's units (x 0..aspect) likewise, at
// `height`. `size` is the track's.
export const onGround = ({ size, aspect }, [x, y], height = 0) => new Vector3((x - 0.5) * size.width, height, ((y - 0.5) * size.width) / aspect);
const fromOutline = (area, [x, y], height) => onGround(area, [x / area.aspect, y], height);

// Turns what is flown along x to an obstacle's orientation, clockwise from above.
const facing = (mesh, orientation) => {
  mesh.rotation.y = -orientation * DEGREES;
  return mesh;
};

const lit = (color) => new MeshLambertMaterial({ color, side: DoubleSide });

// A square opening `gate` across in its frame, flown along x, its middle at the origin.
function frameGeometry(gate) {
  const bar = gate * FRAME;
  const square = (path, half) => path.moveTo(-half, -half).lineTo(half, -half).lineTo(half, half).lineTo(-half, half).closePath();
  const shape = square(new Shape(), gate / 2 + bar);
  shape.holes.push(square(new Path(), gate / 2));
  return new ExtrudeGeometry(shape, { depth: bar, bevelEnabled: false }).translate(0, 0, -bar / 2).rotateY(Math.PI / 2);
}

// A bar from [x, y, z] `long` metres along one axis.
function bar(material, [w, h, d], [x, y, z]) {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

// The gates of a stack, on legs when they are off the ground.
function gateParts({ high, raised }, gate, frame, material) {
  const thick = gate * FRAME;
  const frames = Array.from({ length: high }, (_, idx) => {
    const mesh = new Mesh(frame, material);
    mesh.userData.level = idx + 1;
    mesh.position.y = openingHeight({ raised }, idx + 1, gate);
    return mesh;
  });
  const legs = raised > 0 ? [-1, 1].map((side) => bar(material, [thick, raised, thick], [0, raised / 2, (side * (gate + thick)) / 2])) : [];
  return [...frames, ...legs];
}

// Hoops with a bar along each corner.
function tunnelParts(obstacle, gate, frame, material) {
  const length = gate * TUNNEL_LENGTH;
  const thick = gate * FRAME;
  const middle = openingHeight(obstacle, 1, gate);
  const hoops = [-0.5, -1 / 6, 1 / 6, 0.5].map((share) => {
    const mesh = new Mesh(frame, material);
    mesh.position.set(share * length, middle, 0);
    return mesh;
  });
  const reach = (gate + thick) / 2;
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([up, side]) => bar(material, [length, thick, thick], [0, middle + up * reach, side * reach]));
  return [...hoops, ...corners];
}

// A feather flag, its sail to the side the line isn't on.
function flagParts(obstacle, gate, _frame, material) {
  const tall = topHeight(obstacle, gate);
  const pole = new Mesh(new CylinderGeometry(gate * 0.05, gate * 0.05, tall, 8), material);
  pole.position.y = tall / 2;
  const sail = new Shape().moveTo(0, tall * 0.3).lineTo(0, tall).quadraticCurveTo(-gate * 0.55, tall, -gate * 0.5, tall * 0.78).lineTo(0, tall * 0.3);
  return [pole, new Mesh(new ShapeGeometry(sail), material)];
}

const PARTS = { gate: gateParts, tunnel: tunnelParts, flag: flagParts };

// What a press on an obstacle lands on, wider than what is drawn: a box round each opening, so that a press on a
// stack says which of its gates.
function pickBoxes(obstacle, gate) {
  const { id, kind, high } = obstacle;
  const material = new MeshBasicMaterial({ visible: false });
  if (kind === "flag") return [Object.assign(bar(material, [gate, topHeight(obstacle, gate), gate], [0, gate, 0]), { userData: { id, level: 1 } })];
  return Array.from({ length: high }, (_, idx) => {
    const box = bar(material, [kind === "tunnel" ? gate * TUNNEL_LENGTH : gate * 0.5, gate * (1 + FRAME), gate * (1 + 2 * FRAME)], [0, openingHeight(obstacle, idx + 1, gate), 0]);
    box.userData = { id, level: idx + 1 };
    return box;
  });
}

// A stripe across the ground under the line at `along` round the lap.
function groundStripe(area, outline, along, color) {
  const { x, y, angle } = pointAlong(outline, along);
  const { gate } = area.size;
  const mesh = new Mesh(new PlaneGeometry(gate * 0.2, gate * 1.6).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color }));
  mesh.position.copy(fromOutline(area, [x, y], 0.03));
  mesh.rotation.y = -angle;
  return mesh;
}

// The line as a tube at its heights, with arrows the way it is flown, and its shadow on the ground, which shows how
// high it is. For someone `flying` it, it is thin, as they are right over it, and has no arrows to go through.
function lineParts({ area, line: { outline }, heights, colours, flying }) {
  const places = outline.samples.map((sample, idx) => fromOutline(area, sample, heights[idx]));
  // A quarter of the samples draw the same curve; the last is the first again.
  const curve = new CatmullRomCurve3(places.filter((_, idx) => idx % 4 === 0 && idx < places.length - 1), true);
  curve.arcLengthDivisions = 1000;
  const thick = flying ? area.size.gate * 0.02 : Math.max(area.size.gate * 0.03, area.size.width * 0.0016);
  const colour = new MeshBasicMaterial({ color: colours.line });
  const tube = new Mesh(new TubeGeometry(curve, 900, thick, 6, true), colour);
  const head = new ConeGeometry(thick * 3, thick * 9, 10);
  const arrows = Array.from({ length: flying ? 0 : ARROWS }, (_, idx) => {
    const along = (idx + 0.5) / ARROWS;
    const mesh = new Mesh(head, new MeshBasicMaterial({ color: colours.arrow }));
    mesh.position.copy(curve.getPointAt(along));
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), curve.getTangentAt(along));
    return mesh;
  });
  const shadow = new Line(new BufferGeometry().setFromPoints(places.map(({ x, z }) => new Vector3(x, 0.02, z))), new LineBasicMaterial({ color: colours.shadow, transparent: true, opacity: 0.5 }));
  return [tube, shadow, ...arrows];
}

// The course: its line, once it is a loop, and what stands on it, the obstacle `selectedId` in its own colour.
// Gives the group, the boxes a press is looked for in, and what stands there by obstacle (`stands`, a Map by id).
export function buildCourse({ area, plan, line, heights, selectedId, colours, flying = false }) {
  const group = new Group();
  const { gate } = area.size;
  const frame = frameGeometry(gate);
  const stands = new Map();
  const picks = plan.obstacles.flatMap((obstacle) => {
    const stood = facing(new Group(), obstacle.orientation);
    stood.position.copy(onGround(area, obstacle.at));
    const boxes = pickBoxes(obstacle, gate);
    stood.add(...PARTS[obstacle.kind](obstacle, gate, frame, lit(obstacle.id === selectedId ? colours.selected : colours.obstacle)), ...boxes);
    group.add(stood);
    stands.set(obstacle.id, stood);
    return boxes;
  });
  if (line.outline) {
    group.add(...lineParts({ area, line, heights, colours, flying }), groundStripe(area, line.outline, 0, colours.start));
    line.timingPoints.forEach(({ along }) => group.add(groundStripe(area, line.outline, along, TIMING_POINT_COLOUR)));
  }
  return { group, picks, stands };
}

// Puts one opening of an obstacle in `colour`, `stood` being what stands there: all of it, for one with a single
// opening. Gives what puts it back.
export function markOpening(stood, level, colour) {
  const meshes = stood.children.filter(({ material, userData }) => material.visible && (userData.level ?? level) === level);
  const [{ material: before }] = meshes;
  const marked = lit(colour);
  meshes.forEach((mesh) => {
    mesh.material = marked;
  });
  return () => {
    meshes.forEach((mesh) => {
      mesh.material = before;
    });
    marked.dispose();
  };
}

// Round metres between the grid's lines, for about a dozen across the plan.
const gridStep = (width) => [1, 2, 5, 10, 20, 50, 100, 200, 500].find((step) => width / step <= 16) ?? 1000;

// The ground all round, and the plan on it: a grid in round metres, or the `layout` image (a texture) at `fade`.
export function buildGround({ area, layout, fade, colours }) {
  const group = new Group();
  const [width, depth] = [area.size.width, area.size.width / area.aspect];
  const flat = (w, d, material, y) => {
    const mesh = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), material);
    mesh.position.y = y;
    return mesh;
  };
  group.add(flat(width * 12, width * 12, new MeshBasicMaterial({ color: colours.ground }), -width * 0.002));
  if (layout) {
    group.add(flat(width, depth, new MeshBasicMaterial({ map: layout, transparent: true, opacity: fade }), 0));
    return group;
  }
  const step = gridStep(width);
  const lines = [];
  for (let x = 0; x <= width + 1e-6; x += step) lines.push(x - width / 2, 0, -depth / 2, x - width / 2, 0, depth / 2);
  for (let z = 0; z <= depth + 1e-6; z += step) lines.push(-width / 2, 0, z - depth / 2, width / 2, 0, z - depth / 2);
  group.add(new LineSegments(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(lines, 3)), new LineBasicMaterial({ color: colours.grid })));
  return group;
}

// Frees what a group drew with. The layout's texture is kept: the ground is built again around it.
export function discard(group) {
  group.traverse((part) => {
    part.geometry?.dispose();
    part.material?.dispose();
  });
}
