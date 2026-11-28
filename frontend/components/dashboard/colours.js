// Each setup step's colour, from the format canvas's node colours, so the five steps read apart at a
// glance. The canvas has them for the same job: telling kinds of thing apart on a dark ground.
export const STEP_COLOURS = {
  event: "var(--node-input)",
  pilots: "var(--node-seed)",
  format: "var(--node-race)",
  timing: "var(--node-results)",
  race: "var(--node-output)",
};

// A colour per session of the running order, in turn, from the same set.
export const SESSION_COLOURS = ["var(--node-race)", "var(--node-results)", "var(--node-output)", "var(--node-seed)", "var(--node-group)", "var(--node-input)"];
