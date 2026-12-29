// A track inside a link, for the page that shows pilots the course (docs/design/track-page.md, 16). A link is kept,
// printed and scanned long after it was made: a change to what is packed gives it a new one of VERSIONS, and the page
// goes on reading the old ones.
import { SIDES } from "@shared/openings.mjs";
import { FLOWN, TURNS } from "@shared/trackLine.mjs";

// The version of a link, by whether there is a dive gate or a turn at a gate in it: the pages before those can't draw them, and
// say so when they are given a newer version than theirs.
const VERSIONS = { plain: "1", turning: "2" };
const isTurning = ({ course, obstacles }) => obstacles.some(({ kind }) => kind === "dive") || course.some(({ entered, exited }) => entered || exited);
const KINDS = Object.keys(FLOWN);
const WAYS = [...new Set(Object.values(FLOWN).flat())];
// Places are kept to a thousandth of the map, 10 cm on one 100 m wide, as every digit makes the code finer.
const STEPS = 1000;
// Far past any real track, for a link someone has made by hand.
const MOST = { entries: 500, name: 60, bytes: 200_000 };

const spot = ([x, y]) => [Math.round(x * STEPS), Math.round(y * STEPS)];

// What holds up a raised obstacle, other than legs.
const STANDS = ["block", "hung"];
// What the last things said of an obstacle are where nobody has set them, from its height on, and how many come before those.
const DEFAULTS = [0, 0, -1, -1];
const BEFORE = 7;

// An obstacle's `list`, less those of DEFAULTS at the end that are as they are there.
function trimmed(list) {
  const last = DEFAULTS.findLastIndex((usual, idx) => list[BEFORE + idx] !== usual);
  return list.slice(0, BEFORE + last + 1);
}

// The track as lists, its obstacles named by their place in theirs: a pass straight through the lowest opening is that
// number alone, any other `[obstacle, level, way, looped round, how far from it, entry, exit]`, less what is left out at the end; and
// a control point `[-1, x, y, height]`, the height only if it has one.
function packed({ name, plan, aspect, size }) {
  const { course, obstacles } = plan;
  const order = new Map(obstacles.map(({ id }, idx) => [id, idx]));
  return [
    name,
    Number(aspect.toFixed(3)),
    size.width,
    size.gate,
    obstacles.map(({ kind, at, orientation, high, raised, name: called, tall, rise, side, stand }) =>
      trimmed([KINDS.indexOf(kind), ...spot(at), orientation, high, raised, called, tall ?? 0, rise ?? 0, side ?? -1, STANDS.indexOf(stand)])
    ),
    course.map(({ controlPoint, height, obstacle, level, flown, round, reach, entered, exited }) => {
      if (controlPoint) return [-1, ...spot(controlPoint), ...(height === undefined ? [] : [height])];
      const idx = order.get(obstacle);
      const more = [round ? 1 : 0, reach ?? 0, TURNS.indexOf(entered) + 1, TURNS.indexOf(exited) + 1];
      const said = more.slice(0, more.findLastIndex(Boolean) + 1);
      return level === 1 && flown === "through" && !said.length ? idx : [idx, level, WAYS.indexOf(flown), ...said];
    }),
  ];
}

const between = (value, low, high) => {
  if (!Number.isFinite(value) || value < low || value > high) throw new Error("Out of range");
  return value;
};
const whole = (value, low, high) => (Number.isInteger(value) ? between(value, low, high) : between(NaN));
const oneOf = (list, idx) => list[between(idx, 0, list.length - 1)] ?? between(NaN);
const placeOf = (x, y) => [between(x, 0, STEPS) / STEPS, between(y, 0, STEPS) / STEPS];
const nameOf = (text) => String(text).slice(0, MOST.name);
const listOf = (list) => (Array.isArray(list) && list.length <= MOST.entries ? list : between(NaN));

const unpackedPoint = ([, x, y, height]) => ({ controlPoint: placeOf(x, y), ...(height === undefined ? {} : { height: between(height, 0, 50) }) });

function unpackedEntry(entry, obstacles) {
  if (Array.isArray(entry) && entry[0] === -1) return unpackedPoint(entry);
  const [idx, level, way, round, reach, entered, exited] = Array.isArray(entry) ? entry : [entry, 1, 0];
  const turned = (field, at) => (at ? { [field]: oneOf(TURNS, at - 1) } : {});
  const { id, kind, high } = oneOf(obstacles, idx);
  const flown = oneOf(WAYS, way);
  if (!FLOWN[kind].includes(flown)) throw new Error("Not flown that way");
  return { obstacle: id, level: whole(level, 1, high), flown, ...(round ? { round: true } : {}), ...(reach ? { reach: between(reach, 0.005, 0.2) } : {}), ...turned("entered", entered), ...turned("exited", exited) };
}

// What `packed` was given, checked, as anyone can write a link.
function unpacked([name, aspect, width, gate, obstacles, course]) {
  const standing = listOf(obstacles).map(([kind, x, y, orientation, high, raised, called, tall = 0, rise = 0, side = -1, stand = -1], idx) => ({
    id: `o${idx}`,
    kind: oneOf(KINDS, kind),
    name: nameOf(called),
    at: placeOf(x, y),
    orientation: between(orientation, 0, 359),
    high: whole(high, 1, 3),
    raised: between(raised, 0, 50),
    ...(tall ? { tall: between(tall, 0.1, 20) } : {}),
    ...(rise ? { rise: between(rise, 0.1, 20) } : {}),
    ...(side === -1 ? {} : { side: oneOf(SIDES, side) }),
    ...(stand === -1 ? {} : { stand: oneOf(STANDS, stand) }),
  }));
  return {
    name: nameOf(name),
    aspect: between(aspect, 0.1, 10),
    size: { width: between(width, 1, 5000), gate: between(gate, 0.1, 20) },
    plan: { obstacles: standing, course: listOf(course).map((entry) => unpackedEntry(entry, standing)), loneTimingPoints: [] },
  };
}

// `bytes` through a (de)compression stream, stopping at `most` of them: a few bytes can unpack to gigabytes.
async function through(bytes, stream, most = Infinity) {
  const chunks = [];
  let length = 0;
  for (const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > most) {
      await reader.cancel();
      throw new Error("Too long");
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

// Base64 in the letters an address can hold as they are.
const toText = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));

// The longest text that goes after the "?": GitHub Pages, which has the page, refuses an address much over 8,000 long.
const LONGEST = 6000;

// The address of `page` with a track's `text` in it. Discord drops what is after a "#" from the link in its preview, so
// only a text too long for anywhere else goes there.
export const addressWith = (page, text) => `${page}${text.length > LONGEST ? "#" : "?t="}${text}`;

// The track's text in `location`, "" for none. It was always after the "#" in links from 0.5.0.
export const textIn = ({ search, hash }) => new URLSearchParams(search).get("t") ?? hash.slice(1);

// `track` as text for a link: `{ name, plan, aspect, size }`, `plan` the course (server/shared/trackLine.mjs)
// and `size` its real one. The timing points and the layout image stay behind: a pilot needs neither, and an image
// wouldn't fit.
export async function packTrack(track) {
  const bytes = new TextEncoder().encode(JSON.stringify(packed(track)));
  const version = isTurning(track.plan) ? VERSIONS.turning : VERSIONS.plain;
  return version + toText(await through(bytes, new CompressionStream("deflate-raw")));
}

// The track in a link's text, as packTrack was given it, or why there is none: `{ track }` or `{ problem }`, "none" for no
// text, "newer" for one a later version of this packed, "old browser" and "broken".
export async function readTrack(text) {
  if (!text) return { problem: "none" };
  if (/^[3-9]/.test(text)) return { problem: "newer" };
  if (typeof DecompressionStream === "undefined") return { problem: "old browser" };
  try {
    if (!Object.values(VERSIONS).includes(text[0])) throw new Error("Not a track");
    const bytes = await through(toBytes(text.slice(1)), new DecompressionStream("deflate-raw"), MOST.bytes);
    return { track: unpacked(JSON.parse(new TextDecoder().decode(bytes))) };
  } catch {
    return { problem: "broken" };
  }
}
