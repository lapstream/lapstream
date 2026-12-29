import { BufferAttribute, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { gateKey } from "@shared/leaderTrail.mjs";
import { colourAt, rgbOf } from "@shared/looks.mjs";
import { standAt, stripShapes, stripsOf } from "../track/sceneShapes";

// The obstacles' strips in the Lights tab's 3D view, each one unbroken light, and what the ground shows of them.

// How much further on an effect is at each hoop of a tunnel, so that it is seen to run through.
const HOOP_AHEAD = 0.12;

// The strips of `obstacles` as a group for the scene, and `paint({ rule, held, lit }, ms)`, which colours them as they
// are `ms` into playing `rule`: those of a gate in `held`, by gateKey, are its colour there instead, and those of one
// not in `lit` are the colour `unlit`, unless `lit` is null. The side of a dive gate with no light of its own is as its top is, as
// one light can have both strips on it.
export function buildLeds({ area, obstacles, unlit }) {
  const shapeOf = stripShapes(area, false);
  const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
  const group = new Group();
  const reflection = new Group();
  reflection.scale.y = -1;
  const strips = obstacles.flatMap((obstacle) => {
    const stood = standAt(area, obstacle);
    const those = stripsOf(obstacle, area.size.gate).map((strip, idx) => {
      const geometry = shapeOf(strip).clone();
      const colours = new BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
      const mesh = new Mesh(geometry.setAttribute("color", colours), material);
      mesh.position.set(...strip.at);
      stood.add(mesh);
      const keyOf = (level) => gateKey({ obstacle: obstacle.id, level });
      return { key: keyOf(strip.level), instead: obstacle.kind === "dive" ? keyOf(1) : null, colours, ahead: obstacle.kind === "tunnel" ? idx * HOOP_AHEAD : 0, parameters: geometry.parameters };
    });
    group.add(stood);
    reflection.add(stood.clone());
    return those;
  });
  group.add(reflection);

  const dark = new Color(unlit);
  const colour = new Color();
  function paint({ rule, held, lit }, ms) {
    strips.forEach(({ key: own, instead, colours, ahead, parameters: { tubularSegments, radialSegments } }) => {
      const key = instead && lit && !lit.has(own) ? instead : own;
      const off = lit && !lit.has(key);
      const one = held[key] && rgbOf(held[key]);
      // A tube is rings of points, the last of each ring being its first again.
      const round = radialSegments + 1;
      for (let ring = 0; ring <= tubularSegments; ring++) {
        if (off) colour.copy(dark);
        else colour.setRGB(...(one || colourAt(rule, (ring / tubularSegments + ahead) % 1, ms)).map((v) => v / 255), SRGBColorSpace);
        for (let point = 0; point < round; point++) colour.toArray(colours.array, (ring * round + point) * 3);
      }
      colours.needsUpdate = true;
    });
  }
  return { group, paint };
}
