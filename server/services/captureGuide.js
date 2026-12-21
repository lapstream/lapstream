"use strict";

// A capture tool's guided run (docs/timing-hardware-testing.md, "Before you start"): a timer's
// steps one at a time, each saying what it does, started with Enter. A step measures what it can
// itself and reports what it found, so the doc needn't be open beside it. The recording keeps
// where each step started and ended and what it found, so a recording reads by step afterwards.
//
// A step is `{ stage, step, title, before, run, changes, takesSeconds, startsItself }`: `before`
// the lines shown before it starts, `run(context)` the step, and `changes` true when it changes
// the timer's setup, so `putBack()` runs after it however it ended. `takesSeconds` is how long it
// runs when nothing waits on you, shown before it starts, and a run well past it is pointed out,
// so a step that has hung isn't mistaken for a slow one. `startsItself` is for a step that needs
// nothing from you and takes no time, run as soon as it is shown. The step numbers are the doc's,
// which keeps why each step matters and what other timers did; the tool keeps only what to do.

// "Stage 2, step 4", or "Stage 2, steps 2 and 3" for a step that is two of the doc's.
const label = ({ stage, step, title }) => `Stage ${stage}, ${typeof step === "number" ? "step" : "steps"} ${step}: ${title}`;

// "a few seconds", "about 30 seconds", "about a minute", "about 2 and a half minutes".
function howLong(seconds) {
  if (seconds <= 5) return "a few seconds";
  if (seconds < 50) return `about ${Math.round(seconds / 10) * 10} seconds`;
  if (seconds < 90) return "about a minute";
  const halves = Math.round(seconds / 30);
  return `about ${Math.floor(halves / 2)}${halves % 2 ? " and a half" : ""} minutes`;
}

// Runs `step` until it ends or `controller` aborts it, recording where it started and how it
// ended, and each finding as it comes; a step that `changes` the setup has it put back however it
// ended. Resolves with how it ended (`outcome`) and what it found (`findings`).
async function runStep(step, controller, { contextFor, putBack, write, print }) {
  const findings = [];
  const mark = (event, extra = {}) => write({ kind: "step", stage: step.stage, step: step.step, title: step.title, event, ...extra });
  const found = (text) => {
    findings.push(text);
    write({ kind: "finding", stage: step.stage, step: step.step, text });
    print(`   > ${text}`);
  };
  let outcome = "done";
  mark("started");
  const overdueSeconds = Math.max(2 * step.takesSeconds, step.takesSeconds + 20);
  const overdue = step.takesSeconds && setTimeout(() => print(`   Still going after ${howLong(overdueSeconds)}, much longer than it should take: s skips it.`), overdueSeconds * 1000);
  try {
    await step.run({ ...contextFor(controller.signal), found, say: (text) => print(`   ${text}`) });
    mark("done");
  } catch (error) {
    if (controller.signal.aborted) {
      mark("skipped", { partway: true });
      outcome = "skipped part-way";
    } else {
      mark("failed", { message: error.message });
      outcome = `failed: ${error.message}`;
      print(`   The step failed: ${error.message}`);
    }
  }
  clearTimeout(overdue);
  if (step.changes) {
    try {
      await putBack();
      print("   The timer's setup is put back as it was.");
    } catch (error) {
      print(`   The setup couldn't be put back: ${error.message}. Restarting the timer restores its saved setup.`);
    }
  }
  return { outcome, findings };
}

// Prints what each of `steps` found, from `results` (runStep's, by step), as the run ends.
function printSummary(steps, results, print) {
  print("");
  print("What the run found:");
  for (const step of steps) {
    const { outcome = "not run", findings = [] } = results.get(step) ?? {};
    print(`  ${label(step)}: ${outcome}`);
    for (const text of findings) print(`    ${text}`);
  }
}

// A guided run of `steps`. `contextFor(signal)` gives a step what it runs with, `signal` aborting
// when the step is skipped or the run stopped; the step also gets `found(text)` for a finding and
// `say(text)` for anything else to show. `write` records a line, `print` shows one, and
// `onEnd({ stopped })` runs once the run is over, after what it found is shown again, step by
// step: `stopped` when "q" or `stop()` ended it, rather than its last step.
//
// `answer(text)` takes a typed line, returning false for one that isn't the run's (a command or
// a note): Enter starts the step shown, "s" skips it, "r" goes back to the one before, "q" stops.
// While a step runs, "s" and "q" abort it. `stop()` stops the run, resolving once a running step
// has ended and the setup is put back. `isRunning()` says whether a step is running now.
function createGuide({ steps, contextFor, putBack, write, print, onEnd }) {
  let index = 0;
  let running = null;
  let ended = false;
  let whenEnded;
  const ending = new Promise((resolve) => {
    whenEnded = resolve;
  });
  const results = new Map();

  function show() {
    if (index >= steps.length) return end(false);
    const step = steps[index];
    print("");
    print(`${index + 1} of ${steps.length}. ${label(step)}`);
    for (const line of step.before) print(`   ${line}`);
    if (step.startsItself) return run(step);
    const takes = step.takesSeconds === undefined ? "" : `Takes ${howLong(step.takesSeconds)}. `;
    return print(`   ${takes}Enter starts it; s skips it${index ? ", r goes back one" : ""}, q stops.`);
  }

  function end(stopped = true) {
    if (ended) return;
    ended = true;
    printSummary(steps, results, print);
    write({ kind: "step", event: "ended", stopped });
    onEnd({ stopped });
    whenEnded();
  }

  async function run(step) {
    running = { controller: new AbortController(), quitting: false };
    running.done = runStep(step, running.controller, { contextFor, putBack, write, print });
    results.set(step, await running.done);
    const { quitting } = running;
    running = null;
    if (quitting) return end();
    index += 1;
    return show();
  }

  function skip() {
    const step = steps[index];
    write({ kind: "step", stage: step.stage, step: step.step, title: step.title, event: "skipped" });
    results.set(step, { outcome: "skipped", findings: [] });
    index += 1;
    show();
  }

  return {
    begin: show,
    isRunning: () => Boolean(running),
    answer(text) {
      if (ended) return false;
      const word = text.trim().toLowerCase();
      if (running) {
        if (word === "s" || word === "q") {
          running.quitting = word === "q";
          running.controller.abort();
          return true;
        }
        if (word === "") print("   Still running: s skips it, q stops.");
        return word === "";
      }
      if (word === "") run(steps[index]);
      else if (word === "s") skip();
      else if (word === "r" && index > 0) {
        index -= 1;
        show();
      } else if (word === "q") end();
      else return false;
      return true;
    },
    stop() {
      if (running) {
        running.quitting = true;
        running.controller.abort();
      } else end();
      return ending;
    },
  };
}

module.exports = { createGuide };
