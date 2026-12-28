import { AmbientLight, Color, DirectionalLight, PerspectiveCamera, Plane, Raycaster, Scene, SRGBColorSpace, TextureLoader, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildCourse, buildGround, discard } from "./sceneShapes";

const FIELD_OF_VIEW = 45;
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// The scene's colours from the page's tokens: its own by night, and ones that show in sunlight by day.
function coloursOf(day) {
  const names = day
    ? { sky: "--day-sky", ground: "--day-ground", grid: "--day-grid", obstacle: "--day-obstacle", line: "--day-line", arrow: "--day-line", shadow: "--day-obstacle", selected: "--day-selected", start: "--foreground" }
    : { sky: "--background", ground: "--field", grid: "--secondary", obstacle: "--foreground", line: "--primary", arrow: "--ring", shadow: "--faint-foreground", selected: "--selected", start: "--foreground" };
  return Object.fromEntries(Object.entries(names).map(([part, name]) => [part, token(name)]));
}

// Where each view looks from, as angles round from the front and up from the ground.
const VIEWS = { corner: [0.9, 0.55], side: [0, 0.3], above: [0, Math.PI / 2] };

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
  // Far enough that the ball round them all fits the narrower way.
  const half = Math.atan(Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * Math.min(1, camera.aspect));
  const distance = (Math.max(low.distanceTo(high) / 2, controls.minDistance) * 0.8) / Math.sin(half);
  controls.target.copy(middle);
  camera.position.copy(middle).addScaledVector(away, distance);
  controls.update();
}

// The ray from the camera through where a pointer event is on `surface`, as a Raycaster.
function pointerRay(surface, camera) {
  const ray = new Raycaster();
  return ({ clientX, clientY }) => {
    const r = surface.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera);
    return ray;
  };
}

// A 3D view's scene, on a canvas of its own under what is in `surface`, over which the pointer moves the camera. It
// draws only when something changes, and calls `onDraw` each time, for what the page puts over it. Throws where the
// browser can't do 3D.
//   - `showGround` and `showCourse` replace what is there, with buildGround's and buildCourse's parts, `unlit` for
//     obstacles that are only what lights are on; and `showLeds` those, a group made elsewhere;
//   - `look(view, places)` puts the camera where it sees all of `places` (Vector3s) from one of VIEWS;
//   - `toScreen(place)` is where a place is on the surface, in px, or null behind the camera;
//   - `groundAt(event, height)` is the place under the pointer on the level `height` metres up, or null in the sky;
//   - `obstacleAt(event)` is the obstacle under it, `{ id, level, height }`, or null.
export function createCourseScene({ surface, onDraw }) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.domElement.className = "absolute inset-0 h-full w-full";
  surface.prepend(renderer.domElement);
  // More than this costs a laptop a good deal and can hardly be seen.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new Scene();
  addLights(scene);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1);
  const controls = new OrbitControls(camera, surface);
  // Never under the ground.
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.zoomToCursor = true;
  const rayThrough = pointerRay(surface, camera);
  const parts = { ground: null, course: null, leds: null, picks: [] };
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
      const colours = coloursOf(day);
      scene.background = new Color(colours.sky);
      setReach({ camera, controls }, ground.area.size);
      replace("ground", buildGround({ ...ground, colours }));
    },
    showCourse({ day, unlit = false, ...course }) {
      const colours = coloursOf(day);
      const { group, picks } = buildCourse({ ...course, colours: unlit ? { ...colours, obstacle: token("--secondary") } : colours });
      parts.picks = picks;
      replace("course", group);
    },
    showLeds: (group) => replace("leds", group),
    look(view, places) {
      lookAt({ camera, controls }, view, places);
      drawSoon();
    },
    toScreen(place) {
      const at = place.clone().project(camera);
      return at.z > 1 ? null : [((at.x + 1) / 2) * box.w, ((1 - at.y) / 2) * box.h];
    },
    groundAt: (event, height = 0) => rayThrough(event).ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3()),
    obstacleAt(event) {
      const [hit] = rayThrough(event).intersectObjects(parts.picks, false);
      return hit ? { ...hit.object.userData, height: hit.point.y } : null;
    },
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
