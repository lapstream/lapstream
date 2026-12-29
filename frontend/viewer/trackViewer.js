import { courseLine } from "@shared/trackLine.mjs";
import { readTrack, textIn } from "@/lib/trackLink";
import { asTheyStand, howFlown, obstacleCount, obstacleOf, passName, withoutGrid } from "../components/track/coursePlan";
import { lineHeights } from "../components/track/courseHeights";
import { createCourseScene } from "../components/track/courseScene";
import { labelTransform, labelsOf } from "../components/track/labelPlaces";
import { wholeCourse } from "../components/track/sceneShapes";
import { flightOf, turnedTo } from "./flight";
import "./trackViewer.css";

// The page pilots see a course on (docs/design/track-page.md, 16 and 17), drawn from the link alone. It is plain
// JavaScript with a stylesheet of its own, as the website shows it too, which has none of the app's.

// The most pixels drawn for each of the page's: a phone's are too small for the usual to look sharp.
const SHARPNESS = 2;
// How long it takes to go on to the next obstacle, at most.
const GLIDE_MS = 900;
// How long it takes to look back along the line when setting off from a stop.
const TURN_MS = 700;

const PROBLEMS = {
  none: ["No track here", "This page shows a track when you open a link to one. If you clicked a preview of the link, click the link itself instead. If you don't have one, ask whoever is running your event."],
  newer: ["This page is out of date", "The link was made by a newer version of Lapstream. Reload the page, and if that doesn't help, try again later."],
  "old browser": ["This browser is too old", "Update it, or open the link in another one."],
  broken: ["This link is broken", "Part of it may be missing. Scan the code again, or ask for the link again."],
  "no 3D": ["This browser can't show 3D", "Try opening the link in another one."],
};

const PAGE = `
  <div class="track-viewer-stage" role="img" aria-label="The course in 3D"></div>
  <header>
    <h1></h1>
    <div class="track-viewer-light" role="group" aria-label="Colours">
      <button type="button" data-day="yes">Day</button>
      <button type="button" data-day="">Night</button>
    </div>
  </header>
  <section aria-label="Flying the course">
    <div class="track-viewer-words" aria-live="polite"><h2></h2><p></p></div>
    <div class="track-viewer-buttons">
      <button type="button" data-do="back">Back</button>
      <button type="button" data-do="fly" class="track-viewer-main"></button>
      <button type="button" data-do="next">Next</button>
    </div>
    <div class="track-viewer-speed" role="group" aria-label="Speed">
      <button type="button" data-speed="slow">Slow</button>
      <button type="button" data-speed="normal">Normal</button>
      <button type="button" data-speed="fast">Fast</button>
    </div>
    <button type="button" data-do="whole" class="track-viewer-quiet">See the whole course</button>
    <a class="track-viewer-quiet">Made with Lapstream</a>
  </section>`;

const eased = (t) => t * t * (3 - 2 * t);

// The numbers over the course, on `stage`: `place` puts them where they go on the screen, for the scene to call each
// time it draws, or hides them.
function numbersOver(stage, labels) {
  const marks = labels.map((label) => {
    const node = document.createElement("span");
    node.className = "track-viewer-number";
    node.textContent = label.start ? `S/F · ${label.text}` : label.text;
    return { label, node };
  });
  stage.append(...marks.map(({ node }) => node));
  return {
    place(scene, wanted) {
      marks.forEach(({ label, node }) => {
        const transform = wanted && labelTransform(label, scene.toScreen);
        node.style.visibility = transform ? "visible" : "hidden";
        node.style.transform = transform || "";
      });
    },
  };
}

// What a track is drawn from: its line, the heights along it, and the flight round it.
function drawn({ plan: packed, aspect, size }) {
  const area = { aspect, size };
  const line = courseLine(packed, aspect);
  if (!line.outline) return null;
  const plan = { ...packed, obstacles: asTheyStand(packed, line, aspect) };
  const heights = lineHeights(plan, line, size);
  return { area, plan, line, heights, flight: flightOf({ plan, line, area, heights }) };
}

// The scene of a `course` (drawn's) on `stage`, and where it is looked at from. `state` says what is wanted: `whole`,
// the whole course, or the place `along` the lap and the way to `gaze` from it (null for on along the line), and `day`.
function sceneOf(stage, course, state) {
  const { area, plan, line, flight } = course;
  const numbers = numbersOver(stage, labelsOf(course).filter(({ kind }) => kind === "number"));
  const scene = createCourseScene({ surface: stage, sharpness: SHARPNESS, onDraw: () => numbers.place(scene, state.whole) });
  const places = wholeCourse(area, line, plan.obstacles);
  const farApart = (axis) => Math.max(...places.map((place) => place[axis])) - Math.min(...places.map((place) => place[axis]));
  const tallView = farApart("x") > farApart("z") ? "end" : "front";
  let marked = null;

  // The next obstacle in its own colour, and none in the whole course.
  function mark() {
    const pass = state.whole ? null : plan.course[flight.stops[flight.ahead(state.along)]?.index];
    const key = pass && `${pass.obstacle} ${pass.level}`;
    if (key === marked) return;
    marked = key;
    scene.mark(pass ? { obstacle: obstacleOf(plan, pass), level: pass.level } : null, state.day);
  }
  // A turned phone keeps the whole course in sight.
  const box = new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    scene.resize(width, height);
    look();
  });
  function look() {
    scene.controls.enabled = state.whole;
    if (state.whole) scene.look(stage.clientHeight > stage.clientWidth ? tallView : "corner", places);
    else fly();
    mark();
  }
  function fly() {
    const { eye, gaze } = flight.eyes(state.along);
    scene.fly(eye, eye.clone().add(state.gaze ?? gaze));
    mark();
  }
  function paint() {
    marked = null;
    scene.showGround({ area, layout: null, fade: 1, day: state.day });
    scene.showCourse({ ...course, selectedId: null, day: state.day, flying: !state.whole });
    mark();
  }
  paint();
  box.observe(stage);
  return {
    look,
    fly,
    paint,
    dispose() {
      box.disconnect();
      scene.dispose();
    },
  };
}

// Moves the camera round the lap: `glideTo(stop)` there by the shorter way, turning to its obstacle at the end, and `start` on and on at the `speed` in `state`.
// `onMove(along)` is each step of it.
function pilot(flight, state, onMove) {
  let frame = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = null;
  };
  const lookingNow = () => state.gaze ?? flight.eyes(state.along).gaze;
  const step = (move) => {
    stop();
    let before = null;
    const run = (now) => {
      const more = move(before === null ? 0 : now - before);
      before = now;
      onMove();
      if (more) frame = requestAnimationFrame(run);
      else frame = null;
    };
    frame = requestAnimationFrame(run);
  };
  return {
    stop,
    start() {
      const from = lookingNow();
      let gone = 0;
      step((ms) => {
        // A page that was out of sight doesn't leap on when it comes back.
        state.along = (state.along + Math.min(ms, 100) / 1000 / flight.secondsAt(state.speed)) % 1;
        gone = Math.min(TURN_MS, gone + ms);
        state.gaze = turnedTo(from, flight.eyes(state.along).gaze, eased(gone / TURN_MS));
        return true;
      });
    },
    glideTo({ along, gaze }) {
      const from = state.along;
      const looking = lookingNow();
      const way = ((along - from + 1.5) % 1) - 0.5;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let gone = still ? GLIDE_MS : 0;
      step((ms) => {
        gone = Math.min(GLIDE_MS, gone + ms);
        const share = gone / GLIDE_MS;
        state.along = (from + way * eased(share) + 1) % 1;
        // On along the line in between, or it would turn right round to an obstacle it has just gone through.
        const onTheWay = turnedTo(looking, flight.eyes(state.along).gaze, eased(Math.min(1, share * 3)));
        state.gaze = turnedTo(onTheWay, gaze, eased(Math.max(0, share * 2 - 1)));
        return gone < GLIDE_MS;
      });
    },
  };
}

// What the page says and which of its buttons there are, for what is on the screen.
function sayOn(root, course, state) {
  const { plan, flight } = course;
  const find = (selector) => root.querySelector(selector);
  return () => {
    const at = flight.ahead(state.along);
    const about = `${obstacleCount(withoutGrid(plan).length)}, about ${Math.round(flight.metres)} m a lap`;
    const flown = at === -1 ? ["Flying the lap", about] : [`${at + 1} of ${flight.stops.length}: ${passName(plan, plan.course[flight.stops[at].index])}`, howFlown(plan, flight.stops[at].index, course.area.aspect)];
    const [heading, words] = state.whole ? [about, "Drag to look round it, or fly the lap."] : flown;
    // Read out as someone steps through it, but not all the way round.
    find(".track-viewer-words").setAttribute("aria-live", state.flying ? "off" : "polite");
    if (find("h2").textContent !== heading) find("h2").textContent = heading;
    if (find("p").textContent !== words) find("p").textContent = words;
    find("[data-do=fly]").textContent = state.flying ? "Pause" : "Fly the lap";
    find("[data-do=whole]").hidden = state.whole;
    find("a").hidden = !state.whole || !find("a").href;
    find("[data-do=back]").hidden = find("[data-do=next]").hidden = !flight.stops.length;
    root.classList.toggle("track-viewer-day", state.day);
    root.querySelectorAll("[data-day]").forEach((button) => button.setAttribute("aria-pressed", String(Boolean(button.dataset.day) === state.day)));
    root.querySelectorAll("[data-speed]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.speed === state.speed)));
  };
}

function showProblem(root, problem) {
  const [heading, words] = PROBLEMS[problem];
  const [h1, p] = ["h1", "p"].map((tag) => document.createElement(tag));
  h1.textContent = heading;
  p.textContent = words;
  const box = document.createElement("div");
  box.className = "track-viewer-problem";
  box.append(h1, p);
  root.replaceChildren(box);
  return () => {};
}

// Shows `track` (readTrack's) in `root`, with a link to `home` if there is one. Gives what takes it away again.
function showTrack(root, track, home) {
  const course = drawn(track);
  if (!course) return showProblem(root, "broken");
  root.innerHTML = PAGE;
  root.querySelector("h1").textContent = track.name;
  if (home) root.querySelector("a").href = home;
  const { flight } = course;
  const state = { whole: true, flying: false, speed: "normal", along: flight.stops[0]?.along ?? 0, gaze: null, day: !window.matchMedia("(prefers-color-scheme: dark)").matches };
  let view;
  try {
    view = sceneOf(root.querySelector(".track-viewer-stage"), course, state);
  } catch {
    return showProblem(root, "no 3D");
  }
  const say = sayOn(root, course, state);
  const flying = pilot(flight, state, () => {
    view.fly();
    say();
  });
  // The stop someone last stepped to, so that a quick second step goes on from there.
  let goingTo = null;
  const stopAt = (step) => {
    // From the whole course, on to the first obstacle; from a flight, to the one after or before the next.
    const { length } = flight.stops;
    const at = state.whole ? 0 : ((goingTo ?? flight.ahead(state.along)) + step + length) % length;
    const { along, gaze } = flight.stops[at];
    if (state.whole) Object.assign(state, { along, gaze });
    else flying.glideTo(flight.stops[at]);
    goingTo = at;
  };
  const DOES = {
    back: () => stopAt(-1),
    next: () => stopAt(1),
    fly: () => (state.flying ? flying.stop() : flying.start()),
    whole() {
      flying.stop();
      state.gaze = null;
    },
  };
  const onClick = ({ target }) => {
    const button = target.closest("button");
    if (!button) return;
    const { do: what, day, speed } = button.dataset;
    if (what) {
      const was = state.whole;
      DOES[what]();
      if (!["back", "next"].includes(what)) goingTo = null;
      Object.assign(state, { whole: what === "whole", flying: what === "fly" && !state.flying });
      if (was !== state.whole) view.paint();
      view.look();
    } else if (speed) {
      state.speed = speed;
    } else {
      state.day = Boolean(day);
      view.paint();
    }
    say();
  };
  root.addEventListener("click", onClick);
  say();
  return () => {
    flying.stop();
    root.removeEventListener("click", onClick);
    view.dispose();
  };
}

// Fills `root` with the track in the page's address, and again when that changes. `home` is where "Made with Lapstream"
// goes, left out for no such link. Gives what empties it.
export function openTrackViewer(root, { home } = {}) {
  let close = () => {};
  let latest = 0;
  root.classList.add("track-viewer");
  const open = async () => {
    latest += 1;
    const mine = latest;
    const { track, problem } = await readTrack(textIn(window.location));
    if (mine !== latest) return;
    close();
    close = track ? showTrack(root, track, home) : showProblem(root, problem);
  };
  window.addEventListener("hashchange", open);
  open();
  return () => {
    latest += 1;
    window.removeEventListener("hashchange", open);
    close();
    root.replaceChildren();
  };
}
