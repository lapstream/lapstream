import { AmbientLight, Color, DirectionalLight, PerspectiveCamera, Plane, Raycaster, Scene, SRGBColorSpace, TextureLoader, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildCourse, buildGround, discard, markOpening } from "./sceneShapes";

const FIELD_OF_VIEW = 45;
// Wider when flying it, as a drone's camera is.
const FLYING_FIELD_OF_VIEW = 82;

// The scene's colours from the page's tokens, by the name of each: its own by night, and ones that show in sunlight by day.
function coloursOf(token, day) {
  const names = day
    ? { sky: "--day-sky", ground: "--day-ground", grid: "--day-grid", obstacle: "--day-obstacle", line: "--day-line", arrow: "--day-line", shadow: "--day-obstacle", selected: "--day-selected", start: "--foreground" }
    : { sky: "--background", ground: "--field", grid: "--secondary", obstacle: "--foreground", line: "--primary", arrow: "--ring", shadow: "--faint-foreground", selected: "--selected", start: "--foreground" };
  return Object.fromEntries(Object.entries(names).map(([part, name]) => [part, token(name)]));
}

// Where each view looks from, as angles round from the front and up from the ground.
// `end` and `front` are for a tall screen, with the plan's width or its depth running away up it.
const VIEWS = { corner: [0.9, 0.55], side: [0, 0.3], above: [0, Math.PI / 2], end: [1.3, 0.75], front: [0.3, 0.75] };
// Room round the outside for the numbers over it.
const MARGIN = 1.12;

// Enough all round to see every side by, with some from above so that a frame has shape.
function addLights(scene) {
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 5, 3);
  scene.add(new AmbientLight(0xffffff, 1.7), sun);
}

// The image at `url` for showGround, given to `onLoad` once it is here.
export function loadLayout(url, onLoad) {
  const texture = new TextureLoader().load(url, () => onLoad(texture));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// How near and far the camera goes and sees, on a track of this size.
function setReach({ camera, controls }, { width, gate }) {
  Object.assign(camera, { near: gate / 10, far: width * 12 });
  camera.updateProjectionMatrix();
  Object.assign(controls, { minDistance: gate, maxDistance: width * 3 });
}

// Puts the camera where it sees all of `places` from `view`.
function lookAt({ camera, controls }, view, places) {
  const [round, up] = VIEWS[view];
  const [low, high] = ["min", "max"].map((end) => new Vector3(...["x", "y", "z"].map((axis) => Math[end](...places.map((place) => place[axis])))));
  const middle = low.clone().add(high).divideScalar(2);
  const away = new Vector3(Math.sin(round) * Math.cos(up), Math.sin(up), Math.cos(round) * Math.cos(up));
  // Far enough that each of them is within the edges of the screen.
  const across = new Vector3(Math.cos(round), 0, -Math.sin(round));
  const upwards = away.clone().cross(across);
  const tall = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
  const distances = places.map((place) => {
    const from = place.clone().sub(middle);
    return from.dot(away) + Math.max(Math.abs(from.dot(across)) / camera.aspect, Math.abs(from.dot(upwards))) / tall;
  });
  controls.target.copy(middle);
  camera.position.copy(middle).addScaledVector(away, Math.max(...distances, controls.minDistance) * MARGIN);
  controls.update();
}

function setFieldOfView(camera, fov) {
  if (camera.fov === fov) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

// A scene's `mark` and `fly`.
function flying({ camera, parts, token, drawSoon }) {
  return {
    mark(opening, day) {
      parts.unmark?.();
      parts.unmark = opening && markOpening(parts.stands.get(opening.id), opening.level, coloursOf(token, day).selected);
      drawSoon();
    },
    fly(eye, target) {
      setFieldOfView(camera, FLYING_FIELD_OF_VIEW);
      camera.position.copy(eye);
      camera.lookAt(target);
      drawSoon();
    },
  };
}

// A scene's `groundAt` and `obstacleAt`: what is on the ray from the camera through a pointer event on `surface`.
function underPointer(surface, camera, parts) {
  const ray = new Raycaster();
  const rayThrough = ({ clientX, clientY }) => {
    const r = surface.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera);
    return ray;
  };
  return {
    groundAt: (event, height = 0) => rayThrough(event).ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3()),
    obstacleAt(event) {
      const [hit] = rayThrough(event).intersectObjects(parts.picks, false);
      return hit ? { ...hit.object.userData, height: hit.point.y } : null;
    },
  };
}

// What draws, on a canvas of its own under everything else in `surface`.
function rendererOn(surface, sharpness) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.domElement.className = "absolute inset-0 h-full w-full";
  surface.prepend(renderer.domElement);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, sharpness));
  return renderer;
}

// A 3D view's scene, on a canvas of its own under what is in `surface`, over which the pointer moves the camera. It
// draws only when something changes, and calls `onDraw` each time, for what the page puts over it. Throws where the
// browser can't do 3D.
//   - `showGround` and `showCourse` replace what is there, with buildGround's and buildCourse's parts, `unlit` for
//     obstacles that are only what lights are on, and `flying` for a line to fly along; and `showLeds` the lights, a
//     group made elsewhere;
//   - `look(view, places)` puts the camera where it sees all of `places` (Vector3s) from one of VIEWS;
//   - `fly(eye, target)` puts it at one place looking at another, as a drone flies, until the next `look`;
//   - `mark({ id, level }, day)` puts that opening in the selected colour until the next `mark` or `showCourse`, and
//     null puts none;
//   - `toScreen(place)` is where a place is on the surface, in px, or null behind the camera;
//   - `groundAt(event, height)` is the place under the pointer on the level `height` metres up, or null in the sky;
//   - `obstacleAt(event)` is the obstacle under it, `{ id, level, height }`, or null.
// `sharpness` is the most pixels drawn for each of the page's: more than the usual costs a laptop a good deal, and can
// hardly be seen on one.
export function createCourseScene({ surface, onDraw, sharpness = 1.5 }) {
  const token = (name) => getComputedStyle(surface).getPropertyValue(name).trim();
  const renderer = rendererOn(surface, sharpness);
  const scene = new Scene();
  addLights(scene);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1);
  const controls = new OrbitControls(camera, surface);
  // Never under the ground.
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.zoomToCursor = true;
  const parts = { ground: null, course: null, leds: null, picks: [], stands: new Map(), unmark: null };
  const box = { w: 0, h: 0 };
  let frame = null;

  function draw() {
    frame = null;
    if (!box.w || !box.h) return;
    renderer.render(scene, camera);
    onDraw();
  }
  const drawSoon = () => {
    frame ??= requestAnimationFrame(draw);
  };
  controls.addEventListener("change", drawSoon);

  function replace(part, group) {
    if (parts[part]) {
      scene.remove(parts[part]);
      discard(parts[part]);
    }
    parts[part] = group;
    scene.add(group);
    drawSoon();
  }

  const { mark, fly } = flying({ camera, parts, token, drawSoon });
  return {
    controls,
    drawSoon,
    resize(w, h) {
      Object.assign(box, { w, h });
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      drawSoon();
    },
    showGround({ day, ...ground }) {
      const colours = coloursOf(token, day);
      scene.background = new Color(colours.sky);
      setReach({ camera, controls }, ground.area.size);
      replace("ground", buildGround({ ...ground, colours }));
    },
    showCourse({ day, unlit = false, ...course }) {
      const colours = coloursOf(token, day);
      const { group, ...rest } = buildCourse({ ...course, colours: unlit ? { ...colours, obstacle: token("--secondary") } : colours });
      mark(null);
      Object.assign(parts, rest);
      replace("course", group);
    },
    showLeds: (group) => replace("leds", group),
    mark,
    fly,
    look(view, places) {
      setFieldOfView(camera, FIELD_OF_VIEW);
      lookAt({ camera, controls }, view, places);
      drawSoon();
    },
    toScreen(place) {
      const at = place.clone().project(camera);
      return at.z > 1 ? null : [((at.x + 1) / 2) * box.w, ((1 - at.y) / 2) * box.h];
    },
    ...underPointer(surface, camera, parts),
    dispose() {
      cancelAnimationFrame(frame);
      controls.dispose();
      [parts.ground, parts.course, parts.leds].filter(Boolean).forEach(discard);
      renderer.dispose();
      // The browser keeps only a few 3D canvases, and lets go of one late by itself.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
