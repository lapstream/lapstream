// The commentary ticker's pacing (docs/design/race-commentary-log.md, "The ticker overlay"):
// which lines are up, and when that next changes. The lines arrive written; this only decides
// when each is shown. Times are on the server's clock, as the lines' own `atMs` are.
//
// The state is `{ lastId, waiting, shown, shownAt }`: the newest line taken in, the lines
// waiting their turn (oldest first), the lines up (oldest first, the current one last) and
// when the current one went up.

// How long a line stays up before the next replaces it: long enough to read it, about 4 s for
// a race call and 14 s for a full qualifying result.
const HOLD_BASE_MS = 1500;
const HOLD_PER_CHAR_MS = 50;

export const holdMs = (line) => HOLD_BASE_MS + HOLD_PER_CHAR_MS * line.text.length;

const oldestFirst = (lines) => [...lines].sort((a, b) => a.id - b.id);

// The ticker with the feed's latest lines (newest first) taken in: each line it has not seen,
// written in the last `recentMs`, waits its turn. So opening the overlay mid-event, or
// reconnecting after a gap, doesn't replay the backlog. `state` itself when nothing is new.
export function receive(state, lines, now, recentMs) {
  const lastId = state?.lastId ?? 0;
  const unseen = lines.filter((line) => line.id > lastId);
  if (state && !unseen.length) return state;
  const fresh = unseen.filter((line) => line.atMs >= now - recentMs);
  return {
    lastId: Math.max(lastId, ...unseen.map((line) => line.id)),
    waiting: [...(state?.waiting || []), ...oldestFirst(fresh)],
    shown: state?.shown || [],
    shownAt: state?.shownAt ?? null,
  };
}

// The ticker at `now`: the next waiting line up once the current one has had its time, keeping
// the last `count` up; or, with nothing waiting, cleared `clearMs` after the current line went
// up, though never before it has had its time, and never for a `clearMs` of 0. `state` itself
// when nothing changes.
export function advance(state, now, { count, clearMs }) {
  if (!state) return state;
  const current = state.shown[state.shown.length - 1];
  const since = now - state.shownAt;
  if (state.waiting.length) {
    if (current && since < holdMs(current)) return state;
    const [next, ...rest] = state.waiting;
    return { ...state, waiting: rest, shown: [...state.shown, next].slice(-count), shownAt: now };
  }
  if (current && clearMs > 0 && since >= Math.max(holdMs(current), clearMs)) return { ...state, shown: [], shownAt: null };
  return state;
}

// When the ticker next changes, on the same clock, or null when only a new line can change it.
export function changesAt(state, { clearMs }) {
  if (!state) return null;
  const current = state.shown[state.shown.length - 1];
  if (state.waiting.length) return current ? state.shownAt + holdMs(current) : 0;
  if (current && clearMs > 0) return state.shownAt + Math.max(holdMs(current), clearMs);
  return null;
}
