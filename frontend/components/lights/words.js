// The lights in words (docs/design/track-page.md, "Lights"), for what server/shared/looks.mjs names by key.

// Each moment of a race: its name, and when it is.
export const MOMENT_WORDS = {
  idle: ["Between races", "While no race is staged."],
  ready: ["Getting ready", "From when a race is staged."],
  countdown: ["Countdown", "From when the start is armed, until the tone."],
  start: ["Start", "For 2 seconds after the tone."],
  racing: ["Racing", "Until the race ends."],
  finish: ["Finish", "For 15 seconds after the race ends."],
};

// Each effect: its name, what its colours are called, and what it does.
export const EFFECT_WORDS = {
  steady: { name: "Steady", colours: ["Colour"], does: "One colour that stays on." },
  fade: { name: "Fade", colours: ["From", "To"], does: "Goes gently from one colour to the other and back. Choose black to fade almost to nothing." },
  blink: { name: "Blink", colours: ["First", "Second"], does: "Switches between the two colours. Choose black to go off in between." },
  chase: { name: "Chase", colours: ["Colour", "Behind it"], does: "Blocks of the first colour run round, with the second behind them." },
  sweep: { name: "Sweep", colours: ["Colour", "Behind it"], does: "One bright band with a fading tail runs round, over the second colour." },
  rainbow: { name: "Rainbow", colours: [], does: "Every colour at once, moving round." },
};

export const PLACE_WORDS = { course: "On the course", stands: "At the launch stands", floor: "Along the floor" };
export const UNUSED = "Not in use";

// What to call a light: the name it was given in WLED, or the end of its hardware address while it still has the
// one they all start with.
export const lightName = ({ id, name }) => (name && name !== "WLED" ? name : `Light ${id.slice(-4).toUpperCase()}`);
export const ledCount = ({ leds }) => `${leds} ${leds === 1 ? "LED" : "LEDs"}`;
