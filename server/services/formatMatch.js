"use strict";

const { addDiscipline, entrantsWires, sameName } = require("./disciplines");

// Matches the disciplines and classes that a saved or built-in format names to those of the event it is used for
// (docs/ideas/entrants.md, "Starting from a saved format"). The same names pair up by themselves, and the user is asked
// about the rest. A format for one discipline names none, and one that doesn't separate classes has no `classes`.

// The answer that adds one of the format's disciplines to the event. No discipline's key, which are "out", "d2" and on.
const ADD = "add";
const NOTHING = { questions: [], notes: [] };

const inWords = new Intl.ListFormat("en-GB");
const listed = (names) => inWords.format(names);

function matchDisciplines({ disciplines: named = [] }, { disciplines: ours, pilotIds }) {
  const offered = (list) => list.map(({ key, name }) => ({ value: key, label: name }));
  if (!named.length) {
    if (ours.length === 1) return NOTHING;
    const text = "Which discipline is this format for?";
    return { questions: [{ id: "discipline", text, options: offered(ours) }], notes: ["Each of the event's other disciplines can start from a format of its own once this one is built."] };
  }
  const names = named.map((d) => d.name);
  if (ours.length === 1) {
    return { questions: [], notes: [`The event will have ${names.length} disciplines, ${listed(names)}.${pilotIds.length ? ` Everyone entered so far will be in ${names[0]}.` : ""}`] };
  }
  const missing = names.filter((name) => !ours.some((d) => sameName(d.name, name)));
  const spare = ours.filter((d) => !names.some((name) => sameName(name, d.name)));
  if (!missing.length) return NOTHING;
  if (!spare.length) return { questions: [], notes: [`${listed(missing)} will be added to the event's disciplines.`] };
  const questions = missing.map((name) => ({
    id: `discipline:${name}`,
    text: `This format has races for ${name}. Which of the event's disciplines are they for?`,
    options: [...offered(spare), { value: ADD, label: `Add ${name}` }],
  }));
  return { questions, notes: [] };
}

function matchClasses({ classes: known = [] }, { classes: ours }) {
  if (!ours.length) {
    // One class alone can't split an event. The format's checks say what its Class filter then needs.
    return known.length < 2 ? NOTHING : { questions: [], notes: [`The event will be split into ${listed(known)}. Pilots go in their usual class where it is one of them. Give the others one on the Events page.`] };
  }
  if (!known.length) return NOTHING;
  const options = known.map((name) => ({ value: name, label: name }));
  // A saved format from before its classes were saved with it names only those its Class filters tick.
  if (known.length === 1) options.push({ value: "", label: "Other classes" });
  const missing = ours.filter((name) => !known.some((other) => sameName(other, name)));
  if (!missing.length) return NOTHING;
  const questions = missing.map((name) => ({ id: `class:${name}`, text: `This format is for ${listed(options.map((o) => o.label))}. Who do ${name} pilots race with?`, options }));
  // Said and not offered as an answer, as a Class filter sends every pilot one way or the other until those races are there.
  return { questions, notes: [`Want separate races for ${listed(missing)}? Choose who they race with for now, then add their own races on the canvas once the format is built.`] };
}

// What starting from a format asks and does to the event: `questions`, each `{ id, text, options: [{ value, label }]
// }`, and `notes`, what it will change there. One for a discipline chosen already asks nothing about disciplines.
function matchFormat(format, entered, { isChosen = false } = {}) {
  const parts = [isChosen ? NOTHING : matchDisciplines(format, entered), matchClasses(format, entered)];
  return { questions: parts.flatMap((p) => p.questions), notes: parts.flatMap((p) => p.notes) };
}

// What is wrong with `answers`, an option's value by its question's id, or null.
function problemWith({ questions }, answers) {
  const open = questions.find(({ id, options }) => !options.some(({ value }) => value === answers[id]));
  if (open) return `This needs an answer first: ${open.text}`;
  const given = questions.filter(({ id }) => id.startsWith("discipline:") && answers[id] !== ADD).map(({ id }) => answers[id]);
  return new Set(given).size < given.length ? "Two of the format's disciplines can't be the same one of the event's." : null;
}

// The event's key for each of a format's disciplines, adding to `entered` those it doesn't have.
function takeDisciplines(named, entered, answers) {
  const keys = new Map();
  named.forEach(({ key, name }) => {
    const [first] = entered.disciplines;
    const ours =
      entered.disciplines.find((d) => sameName(d.name, name) || d.key === answers[`discipline:${name}`]) ??
      // An only discipline has no name until there is a second.
      (first.name === null ? first : addDiscipline(entered.disciplines, name));
    ours.name = ours.name ?? name;
    keys.set(key, ours.key);
  });
  return keys;
}

// Has each Class filter tick the event's classes in place of the format's own.
function takeClasses(graph, known, entered, answers) {
  if (!entered.classes.length) {
    if (known.length > 1) entered.classes = known;
    return;
  }
  const standsFor = (name) => known.find((other) => sameName(other, name)) ?? answers[`class:${name}`];
  Object.values(graph.nodes).forEach((n) => {
    if (n.type === "classFilter") n.classes = entered.classes.filter((name) => n.classes.includes(standsFor(name)));
  });
}

// Makes a saved or built-in format into the event's, with `answers` to every question matchFormat asks: `{ graph,
// entered }`, both to be saved, as the event takes on what the format has and it doesn't. Changes what it is given.
function fitFormat({ disciplines: named = [], classes: known = [], ...graph }, entered, answers) {
  const keys = takeDisciplines(named, entered, answers);
  entrantsWires(graph).forEach((ref) => {
    ref.out = keys.get(ref.out) ?? answers.discipline ?? entered.disciplines[0].key;
  });
  takeClasses(graph, known, entered, answers);
  return { graph, entered };
}

// The names a saved format keeps of the event it is saved from: its disciplines where it has races for more than one,
// and its classes where it separates them, with any that its Class filters tick and the event no longer has.
function namesFor(graph, entered) {
  const wired = new Set(entrantsWires(graph).map((ref) => ref.out));
  const disciplines = entered.disciplines.filter(({ key }) => wired.has(key)).map(({ key, name }) => ({ key, name }));
  const filters = Object.values(graph.nodes).filter((n) => n.type === "classFilter");
  const classes = filters.length ? [...new Set([...entered.classes, ...filters.flatMap((n) => n.classes)])] : [];
  return { ...(disciplines.length > 1 ? { disciplines } : {}), ...(classes.length ? { classes } : {}) };
}

module.exports = { fitFormat, matchFormat, namesFor, problemWith };
