import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, Points, PointsMaterial, SRGBColorSpace, Vector3 } from "three";
import { colourAt } from "@shared/looks.mjs";
import { FRAME, openingHeight, topHeight } from "../track/courseHeights";
import { TUNNEL_LENGTH, onGround } from "../track/sceneShapes";

// The LEDs on a course in the Lights tab's 3D view, each a round point with a soft glow about it.

const PER_RING = 48;
const PER_FLAG = 24;

// Places round a gate's opening at height `y`, `ahead` of its middle, from the bottom left: each `{ at, along }`, in
// the obstacle's own directions (x the way it is flown), `along` being how far along its strip.
function ring(gate, y, ahead = 0) {
  const half = (gate * (1 + FRAME)) / 2;
  return Array.from({ length: PER_RING }, (_, idx) => {
    const along = idx / PER_RING;
    const side = Math.floor(along * 4);
    const way = (along * 4 - side) * 2 - 1;
    const [across, up] = [[-1, way], [way, 1], [1, -way], [-way, -1]][side];
    return { at: [ahead, y + up * half, across * half], along };
  });
}

// The strips on each kind of obstacle, down the middle of its frame or pole.
const STRIPS = {
  gate: (obstacle, gate) => Array.from({ length: obstacle.high }, (_, idx) => ring(gate, openingHeight(obstacle, idx + 1, gate))).flat(),
  tunnel: (obstacle, gate) => [-0.5, -1 / 6, 1 / 6, 0.5].flatMap((share) => ring(gate, openingHeight(obstacle, 1, gate), share * TUNNEL_LENGTH * gate)),
  flag: (obstacle, gate) => Array.from({ length: PER_FLAG }, (_, idx) => ({ at: [0, (topHeight(obstacle, gate) * (idx + 0.5)) / PER_FLAG, 0], along: idx / PER_FLAG })),
};

// A white disc whose edge fades out from `core` of its radius on, for a point to be coloured by.
function disc(core) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
  const pen = canvas.getContext("2d");
  const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(core, "rgba(255,255,255,1)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

// The LEDs of `obstacles` as a group for the scene, and `paint(rule, ms)`, which colours them as they are `ms` into
// playing `rule`.
export function buildLeds({ area, obstacles }) {
  const { gate } = area.size;
  const places = obstacles.flatMap((obstacle) => {
    const foot = onGround(area, obstacle.at);
    const turn = (-obstacle.orientation * Math.PI) / 180;
    // One on its front and one on its back, clear of the frame, which would hide them.
    return STRIPS[obstacle.kind](obstacle, gate).flatMap(({ at: [x, y, z], along }) =>
      [-1, 1].map((face) => ({ along, place: new Vector3(x + face * gate * FRAME * 0.8, y, z).applyAxisAngle(new Vector3(0, 1, 0), turn).add(foot) }))
    );
  });
  const colours = new BufferAttribute(new Float32Array(places.length * 3), 3);
  const points = (size, core, opacity, depthTest) => {
    const shape = new BufferGeometry().setFromPoints(places.map(({ place }) => place)).setAttribute("color", colours);
    return new Points(shape, new PointsMaterial({ size: gate * size, map: disc(core), opacity, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest }));
  };
  const group = new Group();
  // The glow is let through what is in front of it, as a frame would cut each flat disc off along a straight edge.
  group.add(points(0.15, 0.5, 1, true), points(0.7, 0, 0.12, false));

  const colour = new Color();
  function paint(rule, ms) {
    places.forEach(({ along }, idx) => {
      colour.setRGB(...colourAt(rule, along, ms).map((v) => v / 255), SRGBColorSpace);
      colours.setXYZ(idx, colour.r, colour.g, colour.b);
    });
    colours.needsUpdate = true;
  }
  return { group, paint };
}
