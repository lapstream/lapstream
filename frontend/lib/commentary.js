// The Dashboard's commentary panel: how a line is marked, and the lines it lists. The lines
// arrive written; nothing here words or works out anything.

// The mark a line gets by its kind, as `{ label, tone }`: a result that can still change, or a
// correction to one already said. Null for every other line.
const MARKS = {
  "result-provisional": { label: "Provisional", tone: "provisional" },
  "result-under-review": { label: "Under review", tone: "provisional" },
  "result-changed": { label: "Correction", tone: "warn" },
  "result-stands": { label: "Correction", tone: "warn" },
};

export function lineMark(kind) {
  return MARKS[kind] || null;
}

// What the voice did with a line, in words, from the speech feed's decision for it
// (`derived.speech.lines`). Null for a line the feed has no word on: older than it keeps.
const NOT_SAID = {
  stale: "not said: too old by its turn",
  superseded: "not said: a newer call replaced it",
  cleared: "not said: a new event",
};

export function speechNote(decision) {
  if (!decision) return null;
  if (decision.decision === "said") return `said ${(decision.afterMs / 1000).toFixed(1)}s after`;
  if (decision.decision === "waiting") return "waiting to be said";
  return NOT_SAID[decision.decision] || null;
}

// Whether a voice is listening to the speech feed, in words; null before the server has said.
export function voiceStatus(speech) {
  if (!speech) return null;
  if (!speech.listening) return "No voice listening: lines are paced as if spoken, and written to the speech file";
  return `Voice: ${speech.listening} listening`;
}

// The lines of several lists as one, each once, newest first. The feed's latest lines and the
// whole log overlap, and a line keeps its id in both.
export function mergeLines(...lists) {
  const byId = new Map();
  lists.forEach((list) => (list || []).forEach((line) => byId.set(line.id, line)));
  return [...byId.values()].sort((a, b) => b.id - a.id);
}
