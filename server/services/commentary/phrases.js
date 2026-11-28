"use strict";

const fs = require("fs");
const path = require("path");
const { KINDS } = require("./kinds");
const { mulberry32, hashString } = require("../formatEngine/deal");
const { ordinal } = require("../formatEngine/evaluate");

// The phrase library: the words for each kind of moment (docs/design/race-commentary-log.md,
// "The phrase library"). A text file with a section per kind and one template per line:
//
//   # Comments start with a hash.
//   [lead-change]
//   {pilot} takes the lead on lap {lap}
//
// A moment's values are raw (kinds.js); the language's formats below turn them into words, so
// the joining word in a list, an ordinal and a time are the library's business, not detection's.
// Each language has two sets: `written`, for the log and the overlays, and `spoken`, for the
// speech feed (docs/design/speech-feed.md, "Words for the ear").

// A time in ms rounded to `digits` decimal places, as whole minutes and the seconds left over.
function splitTime(ms, digits) {
  const step = 10 ** (3 - digits);
  const rounded = Math.round(ms / step) * step;
  const minutes = Math.floor(rounded / 60000);
  return { minutes, seconds: ((rounded - minutes * 60000) / 1000).toFixed(digits) };
}

// A time in ms to `digits` decimal places: seconds under a minute, else minutes and seconds.
function clockTime(ms, digits) {
  const { minutes, seconds } = splitTime(ms, digits);
  return minutes ? `${minutes}:${seconds.padStart(digits + 3, "0")}` : `${seconds} seconds`;
}

// The same, as it is said: "1 minute 30.4", "28 seconds". Trailing zeros go, as the ear can't hear
// them; `digits` still tells two times apart.
function spokenTime(ms, digits) {
  const { minutes, seconds } = splitTime(ms, digits);
  const s = Number(seconds);
  if (!minutes) return s === 1 ? "1 second" : `${s} seconds`;
  return [minutes === 1 ? "1 minute" : `${minutes} minutes`, s ? String(s) : ""].join(" ").trim();
}

const ORDINAL_WORDS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// A place as a word ("second", "twenty-first"), so a voice can't read "2nd" as "two N D"; past
// 99 as written.
function ordinalWord(n) {
  if (!Number.isInteger(n) || n < 1 || n > 99) return ordinal(n);
  if (n < 20) return ORDINAL_WORDS[n];
  const tens = TENS[Math.floor(n / 10)];
  return n % 10 ? `${tens}-${ORDINAL_WORDS[n % 10]}` : tens.replace(/y$/, "ieth");
}

// Brackets and underscores, which a voice reads out or stumbles on, as spaces.
const speakable = (v) => v.replace(/[_()[\]{}]/g, " ").replace(/\s+/g, " ").trim();

// English. `names` and `ordinals` join a list, `parts` a list of worded parts; `places` is a range
// of places in the event.
const joinEn = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const placesEn = (word) => (v) => (v.from === v.to ? word(v.from) : `${word(v.from)} to ${word(v.to)}`);
const WRITTEN_EN = {
  // A feed may name a qualifying heat "Heat 3/6", the third of six; it is said "Heat 3".
  race: (v) => v.replace(/^Heat (\d+)\/\d+/, "Heat $1"),
  name: (v) => v,
  names: joinEn,
  // A part can have commas of its own.
  parts: (v) => v.join("; "),
  number: (v) => String(v),
  laps: (v) => (v === 1 ? "1 lap" : `${v} laps`),
  ordinal: (v) => ordinal(v),
  ordinals: (v) => joinEn(v.map(ordinal)),
  places: placesEn(ordinal),
  time: clockTime,
  speed: (v) => `${v.toFixed(1)} kph`,
  text: (v) => v,
  sayable: (v) => v.written,
};
const FORMATS = {
  en: {
    written: WRITTEN_EN,
    // Tuned by listening: a feed's "Bracket (Winners) 1-3" is said "Bracket Winners 1-3", and
    // "1 minute 34.2", as they are. Names are said as `sayName` says them.
    spoken: (sayName) => ({
      ...WRITTEN_EN,
      race: (v) => speakable(WRITTEN_EN.race(v)),
      name: sayName,
      names: (v) => joinEn(v.map(sayName)),
      ordinal: ordinalWord,
      ordinals: (v) => joinEn(v.map(ordinalWord)),
      places: placesEn(ordinalWord),
      time: spokenTime,
      speed: (v) => `${Math.round(v)} kilometres an hour`,
      text: speakable,
      sayable: (v) => v.spoken ?? speakable(v.written),
    }),
  },
};

// Every time a moment says, its parts' included.
function timesIn(moment) {
  if (!moment) return [];
  const declared = KINDS[moment.kind] || {};
  const values = moment.values || {};
  return Object.entries(declared).flatMap(([p, type]) => {
    if (type === "time") return Number.isFinite(values[p]) ? [values[p]] : [];
    if (type === "part") return timesIn(values[p]);
    if (type === "parts") return (values[p] || []).flatMap(timesIn);
    return [];
  });
}

// How many decimal places a line's times are said to: tenths, which is quick to say, unless two
// different times would then sound the same, or a small gap would round to nothing,
// when as many as tell them apart.
function digitsFor(times) {
  const distinct = new Set(times).size;
  const tells = (d) => {
    const rounded = times.map((t) => Math.round(t / 10 ** (3 - d)));
    return new Set(rounded).size === distinct && rounded.every((r, i) => r !== 0 || times[i] === 0);
  };
  return [1, 2].find(tells) ?? 3;
}

const PLACEHOLDER = /\{(\w+)\}/g;
const placeholdersOf = (template) => [...template.matchAll(PLACEHOLDER)].map((m) => m[1]);

// The templates of a library file by kind, or an error listing every line that is wrong: a
// section that is no kind, a template before any section, a stray brace, or a placeholder its
// kind does not supply.
function parseLibrary(text) {
  const templates = {};
  const problems = [];
  let kind = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const at = `line ${i + 1}`;
    if (!line || line.startsWith("#")) return;
    const section = line.match(/^\[([a-z-]+)\]$/);
    if (section) {
      kind = section[1];
      if (!KINDS[kind]) problems.push(`${at}: [${kind}] is not a kind of moment`);
      templates[kind] = templates[kind] || [];
      return;
    }
    if (!kind) return problems.push(`${at}: a template before any [section]`);
    if (/[{}]/.test(line.replace(PLACEHOLDER, ""))) problems.push(`${at}: a brace that is not part of a {placeholder}`);
    placeholdersOf(line)
      .filter((p) => KINDS[kind] && !KINDS[kind][p])
      .forEach((p) => problems.push(`${at}: [${kind}] has no {${p}}`));
    templates[kind].push(line);
  });
  if (problems.length) throw new Error(`The phrase library has problems:\n${problems.join("\n")}`);
  return templates;
}

// How many of the templates last used for a kind a pick avoids.
const AVOID_RECENT = 2;

// Whether a moment has a value for a placeholder: an empty list is none.
const hasValue = (v) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0);

// A picked line in words, in one set of a language's formats, its times to `digits` places.
function say({ template, declared, value }, formats, digits) {
  return template.replace(PLACEHOLDER, (_, p) => {
    const type = declared[p];
    if (type === "part") return say(value(p), formats, digits);
    if (type === "parts") return formats.parts(value(p).map((part) => say(part, formats, digits)));
    if (type === "time") return formats.time(value(p), digits);
    return formats[type](value(p));
  });
}

// A phrasebook over a library's text: `render(moment, seed, sayAs)` gives the moment's line as
// `{ text, spoken }`, one template filled with the written formats and the spoken ones, or null
// when no template of its kind can be filled from its values. `sayAs` maps a pilot's name to how
// the voice says it (their "say it as"); a name it lacks is said without brackets or underscores. Of the templates the values can
// fill it takes those that say the most, so a value the moment has is never left out; among
// them it picks at random from `seed`, never one of the last two it used for that kind while
// that leaves a choice. The same seed and history pick the same line, so a replay
// writes the same log.
function createPhrasebook(text, { language = "en" } = {}) {
  const templates = parseLibrary(text);
  const formats = FORMATS[language];
  if (!formats) throw new Error(`No formats for language "${language}"`);
  // The templates last used for each kind, most recent first.
  const recent = {};

  // A moment, or a part of one, with the template picked for it and for each of its parts, or
  // null when none can be filled. Picked once for both wordings: a pick moves `recent` on.
  function pick(moment, seed) {
    const declared = KINDS[moment.kind] || {};
    const values = moment.values || {};
    // Parts are picked first, so one no template can word counts as no value.
    const parts = {};
    Object.entries(declared).forEach(([p, type]) => {
      if (type === "part") parts[p] = values[p] ? pick(values[p], `${seed}:${p}`) : null;
      if (type === "parts") parts[p] = (values[p] || []).map((v, i) => pick(v, `${seed}:${p}${i}`)).filter(Boolean);
    });
    const value = (p) => (p in parts ? parts[p] : values[p]);
    let usable = (templates[moment.kind] || []).filter((t) => placeholdersOf(t).every((p) => hasValue(value(p))));
    if (!usable.length) return null;
    const most = Math.max(...usable.map((t) => placeholdersOf(t).length));
    usable = usable.filter((t) => placeholdersOf(t).length === most);
    const avoid = (recent[moment.kind] || []).slice(0, Math.min(AVOID_RECENT, usable.length - 1));
    usable = usable.filter((t) => !avoid.includes(t));
    const template = usable[Math.floor(mulberry32(hashString(String(seed)))() * usable.length)];
    recent[moment.kind] = [template, ...(recent[moment.kind] || []).filter((t) => t !== template)].slice(0, AVOID_RECENT);
    return { template, declared, value };
  }

  function render(moment, seed, sayAs = new Map()) {
    const picked = pick(moment, seed);
    if (!picked) return null;
    const digits = digitsFor(timesIn(moment));
    const sayName = (name) => sayAs.get(name) ?? speakable(name);
    return { text: say(picked, formats.written, digits), spoken: say(picked, formats.spoken(sayName), digits) };
  }

  return { render };
}

// The library shipped with the app, for a language.
function shippedPhrasebook(language = "en") {
  return createPhrasebook(fs.readFileSync(path.join(__dirname, "phrases", `${language}.txt`), "utf8"), { language });
}

module.exports = { createPhrasebook, shippedPhrasebook, parseLibrary };
