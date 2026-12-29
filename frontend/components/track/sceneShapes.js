import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, CircleGeometry, ConeGeometry, Curve, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, PlaneGeometry, TubeGeometry, Vector3,
} from "three";
import { TIMING_POINT_COLOUR, pointAlong } from "@/lib/trackPath";
import { levelsFlown } from "@shared/openings.mjs";
import { FRAME, flagHeight, openingHeight, topHeight } from "./courseHeights";
import { STANDS, STAND_COLOURS } from "./coursePlan";

// What the 3D view's scene is made of. The ground is y = 0, with the plan's middle at the origin, its right
// along x and its foot towards z, all in metres.

// How long a tunnel is, in gate openings.
const TUNNEL_LENGTH = 3;
// How far apart launch stands are, in gate openings.
export const STAND_APART = 0.6;
const ARROWS = 14;
const DEGREES = Math.PI / 180;

// Where [x, y] fractions of a drawing area are on the ground, and the outline's units (x 0..aspect) likewise, at
// `height`. `size` is the track's.
export const onGround = ({ size, aspect }, [x, y], height = 0) => new Vector3((x - 0.5) * size.width, height, ((y - 0.5) * size.width) / aspect);
const fromOutline = (area, [x, y], height) => onGround(area, [x / area.aspect, y], height);

// The places to have in sight to see the whole course: its line and all that stands there, as the starting grid can be well
// away from the line, or the whole plan while there is little on it.
export function wholeCourse(area, { outline }, obstacles) {
  if (!outline) return [[0, 0], [1, 1]].map((corner) => onGround(area, corner));
  return [...outline.samples.map((sample) => fromOutline(area, sample)), ...obstacles.map(({ at }) => onGround(area, at))];
}

// Where the line is at `along` round the lap, `heights` being lineHeights'.
export function placeOnLine({ line: { outline }, area, heights }, along) {
  const { x, y, from, share } = pointAlong(outline, along);
  return fromOutline(area, [x, y], heights[from] + (heights[from + 1] - heights[from]) * share);
}

const plain = (color) => new MeshBasicMaterial({ color, side: DoubleSide });

// A path in the plane an obstacle faces out of, `placeAt(t)` being [ahead, up, across] at `t` (0..1) along it.
class StripPath extends Curve {
  constructor(placeAt) {
    super();
    this.placeAt = placeAt;
  }

  getPoint(t, target = new Vector3()) {
    return target.set(...this.placeAt(t));
  }
}

// Where a hoop's strip runs, as a share of an opening from its middle: just inside the frame, so that a stack's stay apart.
const HOOP = 0.535;
const CORNER = 0.155;
// How much of each side of a hoop its corner takes.
const ARC = 0.2;

// `t` of the way round an opening `gate` across, from a bottom corner.
function hoopAt(t, gate) {
  const straight = HOOP - CORNER;
  const sides = Math.floor(t * 4);
  const along = t * 4 - sides;
  const turn = ((along - 1 + ARC) / ARC) * (Math.PI / 2);
  let place = turn < 0 ? [straight * ((2 * along) / (1 - ARC) - 1), -HOOP] : [straight + Math.sin(turn) * CORNER, -straight - Math.cos(turn) * CORNER];
  // Each side is the one before it, a quarter of a turn on.
  for (let side = 0; side < sides % 4; side++) place = [-place[1], place[0]];
  return [0, place[1] * gate, place[0] * gate];
}

// `t` of the way up a feather flag `tall` metres high, whose top curves over towards the line.
function featherAt(t, tall) {
  const pole = 0.74;
  if (t < pole) return [0, tall * (0.05 + (0.75 * t) / pole), 0];
  const turn = ((t - pole) / (1 - pole)) * (Math.PI / 2);
  return [(1 - Math.cos(turn)) * tall * 0.275, tall * (0.8 + 0.2 * Math.sin(turn)), 0];
}

const QUARTER = Math.PI / 2;
// How far under a dive gate's top the opening in its side ends, and how far over the ground it starts, in gate openings.
const SIDE_GAP = { top: 0.11, foot: 0.1 };

// `t` of the way round a dive gate's top, about its middle, its high side ahead and `rise` metres above the other.
function topAt(t, gate, rise) {
  const [, ahead, across] = hoopAt(t, gate);
  return [ahead, (rise * ahead) / gate, across];
}

// `t` of the way round the opening in the `side` of a dive gate, from the ground to its top, `height` at the middle.
function sideAt(t, gate, { side, height, rise }) {
  const [, up, along] = hoopAt(t, gate);
  const [cos, sin] = [Math.cos(side * QUARTER), Math.sin(side * QUARTER)];
  const ahead = cos * HOOP * gate - sin * along;
  const [foot, top] = [SIDE_GAP.foot * gate, height + (rise * ahead) / gate - SIDE_GAP.top * gate];
  return [ahead, foot + (top - foot) * (up / (2 * HOOP * gate) + 0.5), sin * HOOP * gate + cos * along];
}

const STRIPS = {
  hoop: (gate) => (t) => hoopAt(t, gate),
  feather: (_, { tall }) => (t) => featherAt(t, tall),
  top: (gate, { rise }) => (t) => topAt(t, gate, rise),
  side: (gate, shape) => (t) => sideAt(t, gate, shape),
};

// The strips every obstacle is made of, as tubes: what this gives is the shape of one of stripsOf, the same one for each
// that is alike. They are thicker `day`, as they have only their shape to be seen by, and never too thin to see on a wide
// field.
export function stripShapes({ size: { gate, width } }, day) {
  const thick = Math.min(gate * 0.1, Math.max(gate * (day ? 0.06 : 0.035), width * 0.0012));
  const tube = (placeAt, pieces, closed) => new TubeGeometry(new StripPath(placeAt), pieces, thick, 6, closed);
  const made = new Map();
  return ({ shape }) => {
    const key = JSON.stringify(shape);
    const isOpen = shape.is === "feather";
    if (!made.has(key)) made.set(key, tube(STRIPS[shape.is](gate, shape), isOpen ? 44 : 72, !isOpen));
    return made.get(key);
  };
}

const TUNNEL_HOOPS = [-0.5, -0.25, 0, 0.25, 0.5];

const HOOP_SHAPE = { is: "hoop" };

// A dive gate's: its top, and the side it has to be flown through where there is one.
function diveStrips(obstacle, gate) {
  const { side, rise = 0 } = obstacle;
  const height = openingHeight(obstacle, 1, gate);
  const top = { shape: { is: "top", rise }, level: 1, at: [0, height, 0] };
  return side === undefined ? [top] : [top, { shape: { is: "side", side, height, rise }, level: 2, at: [0, 0, 0] }];
}

// Each strip of an obstacle: its `shape`, one of STRIPS and what that needs, the `level` of its opening, and where it is
// put.
export function stripsOf(obstacle, gate) {
  const { kind, high, raised } = obstacle;
  if (kind === "grid") return [];
  if (kind === "dive") return diveStrips(obstacle, gate);
  if (kind === "flag") return [{ shape: { is: "feather", tall: flagHeight(obstacle, gate) }, level: 1, at: [0, raised, 0] }];
  if (kind === "tunnel") return TUNNEL_HOOPS.map((share) => ({ shape: HOOP_SHAPE, level: 1, at: [share * gate * TUNNEL_LENGTH, openingHeight(obstacle, 1, gate), 0] }));
  return Array.from({ length: high }, (_, idx) => ({ shape: HOOP_SHAPE, level: idx + 1, at: [0, openingHeight(obstacle, idx + 1, gate), 0] }));
}

// A box `w`, `h` and `d` metres along x, y and z, its middle at [x, y, z].
function box(material, [w, h, d], [x, y, z]) {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

// How deep what a raised obstacle stands on is, and how wide, in gate openings.
const BLOCK = { gate: [0.7, 1.4], tunnel: [TUNNEL_LENGTH + 0.3, 1.4], flag: [0.6, 0.6] };
// How far up what hangs from above is drawn, in gate openings, as nothing says how high that is.
const HUNG = 2;

// What an obstacle that is off the ground is on: legs, a block, or cables from above.
function standOf(obstacle, gate, material) {
  const { kind, raised, stand } = obstacle;
  if (!raised) return [];
  if (stand === "block" || kind === "flag") {
    const [deep, wide] = BLOCK[kind].map((share) => share * gate);
    const block = box(material, [deep, raised, wide], [0, raised / 2, 0]);
    block.material.transparent = true;
    block.material.opacity = 0.35;
    const edges = new LineSegments(new EdgesGeometry(block.geometry), new LineBasicMaterial({ color: material.color }));
    edges.position.copy(block.position);
    return [block, edges];
  }
  const thick = gate * (stand ? 0.03 : 0.05);
  const across = (HOOP - CORNER) * gate;
  const ends = kind === "tunnel" ? [-0.5, 0.5].map((share) => share * gate * TUNNEL_LENGTH) : [0];
  const foot = openingHeight(obstacle, 1, gate) - HOOP * gate;
  const [from, to] = stand ? [openingHeight(obstacle, obstacle.high, gate) + HOOP * gate, topHeight(obstacle, gate) + HUNG * gate] : [0, foot];
  return ends.flatMap((ahead) => [-1, 1].map((side) => box(material, [thick, to - from, thick], [ahead, (from + to) / 2, side * across])));
}

// A dive gate's legs, one at each corner up to its top.
function diveLegs(obstacle, gate, material) {
  const thick = gate * 0.05;
  const reach = (HOOP - CORNER * 0.3) * gate;
  return [-1, 1].flatMap((ahead) => {
    const tall = openingHeight(obstacle, 1, gate) + ((obstacle.rise ?? 0) * ahead * reach) / gate;
    return [-1, 1].map((side) => box(material, [thick, tall, thick], [ahead * reach, tall / 2, side * reach]));
  });
}

// What holds the strips up: what a raised obstacle is on, a dive gate's legs, the rails along a tunnel's top corners, and the
// launch stands of the starting grid.
function supportsOf(obstacle, gate, material) {
  const { kind } = obstacle;
  const thick = gate * 0.05;
  const reach = HOOP * gate;
  if (kind === "grid") return STANDS.map((place, idx) => box(material ?? plain(STAND_COLOURS[idx]), [gate * 0.35, gate * 0.1, gate * 0.35], [0, gate * 0.05, place * gate * STAND_APART]));
  if (kind === "dive") return diveLegs(obstacle, gate, material);
  const rails = kind === "tunnel" ? [-1, 1].map((side) => box(material, [gate * TUNNEL_LENGTH, thick, thick], [0, openingHeight(obstacle, 1, gate) + reach, side * (reach - CORNER * gate)])) : [];
  return [...rails, ...standOf(obstacle, gate, material)];
}

// An arrow on the ground in front of the launch stands, the way the drones take off.
function launchArrow(gate, color) {
  // A circle of three sides, its first corner ahead.
  const mesh = new Mesh(new CircleGeometry(gate * 0.5, 3).rotateX(-Math.PI / 2), plain(color));
  mesh.position.set(gate * 0.85, 0.03, 0);
  return mesh;
}

// A group where an obstacle stands, turned as it is.
export function standAt(area, { at, orientation }) {
  const stood = new Group();
  stood.position.copy(onGround(area, at));
  // Turns what is flown along x to the orientation, clockwise from above.
  stood.rotation.y = -orientation * DEGREES;
  return stood;
}

// The boxes a press on a dive gate lands on: all of it, and just outside that the side it has to be flown through.
function divePicks(obstacle, gate, material) {
  const { id, side } = obstacle;
  const tall = topHeight(obstacle, gate);
  const whole = box(material, [gate * 1.2, tall, gate * 1.2], [0, tall / 2, 0]);
  whole.userData = { id, level: 1 };
  if (side === undefined) return [whole];
  const out = box(material, [gate * 0.2, tall * 0.85, gate], [0, 0, 0]);
  out.rotation.y = -side * QUARTER;
  out.position.set(Math.cos(side * QUARTER) * gate * 0.6, tall * 0.425, Math.sin(side * QUARTER) * gate * 0.6);
  out.userData = { id, level: 2 };
  return [whole, out];
}

// What a press on an obstacle lands on, wider than what is drawn: a box round each opening, so that a press on a
// stack says which of its gates.
function pickBoxes(obstacle, gate) {
  const { id, kind, high } = obstacle;
  const material = new MeshBasicMaterial({ visible: false });
  if (kind === "dive") return divePicks(obstacle, gate, material);
  if (kind === "grid") return [Object.assign(box(material, [gate, gate * 0.6, gate * STANDS.length * STAND_APART], [0, gate * 0.3, 0]), { userData: { id, level: 1 } })];
  if (kind === "flag") {
    const tall = topHeight(obstacle, gate);
    return [Object.assign(box(material, [gate, tall, gate], [0, tall / 2, 0]), { userData: { id, level: 1 } })];
  }
  return Array.from({ length: high }, (_, idx) => {
    const pick = box(material, [kind === "tunnel" ? gate * TUNNEL_LENGTH : gate * 0.5, gate * (1 + FRAME), gate * (1 + 2 * FRAME)], [0, openingHeight(obstacle, idx + 1, gate), 0]);
    pick.userData = { id, level: idx + 1 };
    return pick;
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
  // Half of the samples draw the same curve; the last is the first again.
  const curve = new CatmullRomCurve3(places.filter((_, idx) => idx % 2 === 0 && idx < places.length - 1), true);
  curve.arcLengthDivisions = 2000;
  const thick = flying ? area.size.gate * 0.02 : Math.max(area.size.gate * 0.03, area.size.width * 0.0016);
  const colour = new MeshBasicMaterial({ color: colours.line });
  const tube = new Mesh(new TubeGeometry(curve, 1800, thick, 6, true), colour);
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
// `bare` leaves the strips out, for the Lights tab to draw them as lights (ledStrips.js).
// Gives the group, the boxes a press is looked for in, and what stands there by obstacle (`stands`, a Map by id).
export function buildCourse({ area, plan, line, heights, selectedId, colours, day, flying = false, bare = false }) {
  const group = new Group();
  const { gate } = area.size;
  const shapeOf = stripShapes(area, day);
  const stands = new Map();
  // The launch stands have their pilots' colours, until the grid is selected.
  const supportColour = ({ id, kind }) => (kind !== "grid" ? plain(colours.support) : id === selectedId ? plain(colours.selected) : null);
  const picks = plan.obstacles.flatMap((obstacle) => {
    const stood = standAt(area, obstacle);
    const material = plain(obstacle.id === selectedId ? colours.selected : colours.obstacle);
    const strips = (bare ? [] : stripsOf(obstacle, gate)).map((strip) => {
      const mesh = new Mesh(shapeOf(strip), material);
      mesh.position.set(...strip.at);
      mesh.userData.level = strip.level;
      return mesh;
    });
    const boxes = pickBoxes(obstacle, gate);
    stood.add(...strips, ...supportsOf(obstacle, gate, supportColour(obstacle)), ...boxes);
    if (obstacle.kind === "grid") stood.add(launchArrow(gate, obstacle.id === selectedId ? colours.selected : colours.arrow));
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

// Puts the strips of an `obstacle` flown in one pass at `level` in `colour`, `stood` being what stands there. Gives what puts
// them back.
export function markOpening(stood, obstacle, level, colour) {
  const levels = levelsFlown(obstacle, level);
  const meshes = stood.children.filter(({ material, userData }) => material.visible && levels.includes(userData.level));
  const [{ material: before }] = meshes;
  const marked = plain(colour);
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

// The ground all round, and the plan on it: a grid in round metres, or the `layout` image (a texture) at `fade`. It is
// `polished` for lights to be seen in: they are drawn again under it, and it lets a little of that through.
export function buildGround({ area, layout, fade, colours, polished = false }) {
  const group = new Group();
  const [width, depth] = [area.size.width, area.size.width / area.aspect];
  const flat = (w, d, material, y) => {
    const mesh = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), material);
    mesh.position.y = y;
    return mesh;
  };
  group.add(flat(width * 12, width * 12, new MeshBasicMaterial({ color: colours.ground, transparent: polished, opacity: polished ? 0.84 : 1 }), -width * 0.002));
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
