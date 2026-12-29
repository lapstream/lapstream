import { TURNS, turnsOf } from "@shared/trackLine.mjs";

// The turns before a gate and after it, in the words used on a track walk: how it is entered, and how it is exited.

const WORDS = {
  entered: {
    straight: "Straight",
    left: "Reverse, on the left",
    right: "Reverse, on the right",
    over: "Split-S, over the top",
    around: "Turn straight back",
  },
  exited: {
    straight: "Straight",
    left: "Reverse, on the left",
    right: "Reverse, on the right",
    over: "Reverse split-S, over the top",
  },
};
const ENTRIES = { left: "Reverse entry on the left", right: "Reverse entry on the right", over: "Split-S entry", around: "Turn straight back" };
const EXITS = { left: "a reverse exit on the left", right: "a reverse exit on the right", over: "a reverse split-S exit" };

const otherOf = { entered: "exited", exited: "entered" };
// What the `field`, "entered" or "exited", of the pass at `index` can be, as [value, words, off]: "" for what the lap needs, and
// `off` for one that can't be had with what is set for the other: each says which way the gate is flown.
export function turnOptions(plan, index, field, aspect) {
  const { kind } = plan.obstacles.find(({ id }) => id === plan.course[index].obstacle);
  const other = plan.course[index][otherOf[field]];
  const unset = { ...plan, course: plan.course.with(index, { ...plan.course[index], [field]: undefined }) };
  const needed = turnsOf(unset, aspect)[index][field];
  const usual = WORDS[field][needed];
  const choices = TURNS.filter((turned) => kind === "gate" || turned !== "over");
  return [["", `Automatic: ${usual[0].toLowerCase()}${usual.slice(1)}`, false], ...choices.map((turned) => [turned, WORDS[field][turned], Boolean(other) && (turned === "straight") !== ["straight", "around"].includes(needed)])];
}

// How the pass at `index` is flown, in a sentence, `it` being what is flown through.
export function howTurned(plan, index, aspect, it) {
  const { entered, exited } = turnsOf(plan, aspect)[index] ?? {};
  const [entry, exit] = [ENTRIES[entered], EXITS[exited]];
  if (!entry) return exit ? `Fly through ${it}, then ${exit}.` : `Fly straight through ${it}.`;
  return `${entry}${it === "it" ? "" : `, through ${it}`}${exit ? `, then ${exit}` : ""}.`;
}
