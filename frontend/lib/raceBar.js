// What the race bar (components/RaceBar.jsx) shows: race control's status, or the timing feed's
// race at an event another race system runs. See docs/design/race-control.md, "The race bar".

// Race control's states as the bar names them, and the look of each one's pill.
export const CONTROL_STATES = {
  idle: { word: "No race", look: "idle" },
  staged: { word: "Staged", look: "staged" },
  armed: { word: "Armed", look: "armed" },
  racing: { word: "Racing", look: "racing" },
  ended: { word: "Ended", look: "ended" },
};

// A timing feed's race states (`raceFlags.state`), the same way.
export const FEED_STATES = {
  idle: { word: "Idle", look: "idle" },
  staging: { word: "Staging", look: "staged" },
  arming: { word: "Armed", look: "armed" },
  racing: { word: "Racing", look: "racing" },
  finished: { word: "Finished", look: "ended" },
};

// The race systems whose race the bar shows at an event they run, by the source's type.
const FEED_SOURCES = {
  "race-frame-file": "The timing system",
  "race-frame-url": "The timing system",
  "race-frame-replay": "The replay",
  rotorhazard: "RotorHazard",
  mock: "The mock",
};

// What runs the feed's race, as the bar names it.
export const feedSourceName = (type) => FEED_SOURCES[type] || "The timing source";

// How long a button that loses part of a race waits for its second click.
export const SECOND_CLICK_MS = 3000;

// Race control's clock at `nowMs`, on the server's clock: from the tone, stopped where the race
// ended, and 0 before the tone.
export function controlClockMs({ toneAtMs, ended }, nowMs) {
  if (toneAtMs === null || toneAtMs === undefined) return 0;
  return Math.max(0, (ended ? ended.atMs : nowMs) - toneAtMs);
}

// A race clock as "1:05.3". Tenths are cut, not rounded, so the clock is never ahead of the race.
export function formatRaceClock(ms) {
  const tenths = Math.floor(Math.max(0, ms) / 100);
  const seconds = ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
  return `${Math.floor(tenths / 600)}:${seconds}`;
}

// The buttons race control's status calls for, in the bar's order: only those that apply now. A
// race ended before its tone has nothing to finalise, only a re-run. With the next race in another
// session (`nextSession`), staging would only be refused.
export function controlButtons({ state, toneAtMs, nextSession }) {
  if (state === "idle") return nextSession ? [] : ["stage"];
  if (state === "staged") return ["start"];
  if (state === "armed" || state === "racing") return ["end"];
  if (state === "ended") return toneAtMs === null ? ["re-run"] : ["re-run", "finalise"];
  return [];
}

// Inputs that take no typing, where Space starts the race as anywhere else.
const UNTYPED_INPUTS = new Set(["button", "checkbox", "radio", "range", "submit", "reset"]);

// Whether a key pressed in `target` is typing: in a text field, a box of text, a drop-down or
// anything editable. Keys that act on the page leave these alone.
function typesText(target) {
  if (!target?.tagName) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  return target.tagName === "INPUT" && !UNTYPED_INPUTS.has(target.type);
}

// Whether a key press is for the race on the Race control page: not typed into a field, and not
// made with a dialog open over the page, where Ctrl+Z would undo a change nobody can see.
export function isRaceKey(event) {
  return !event.altKey && !event.metaKey && !typesText(event.target) && !document.querySelector('[aria-modal="true"]');
}

// Whether Space should start the race for a key press: a plain Space, not held down, and not
// typed into a field, so a callsign being typed can't start a race. On a focused
// button it starts the race too, rather than pressing the button.
export function startsRace(event) {
  if (event.key !== " " || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  return !typesText(event.target);
}

// The source types that are a timing feed from another race system, whose race the bar shows
// without buttons. The Race control page isn't in the nav while one runs.
export const isFeedSource = (type) => Object.hasOwn(FEED_SOURCES, type);
