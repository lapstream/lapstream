import { api } from "@/lib/api";

// The changes made to a slot's races and checks, the same from Format and from Race control: each
// sent through `act` (useFormatView), which shows the view it answers with. `base` is the event's
// format route.
export function slotActions(act, base) {
  return {
    // Count this: the race counts in the slot, picked by hand.
    count: (slotKey, heatId) => act(() => api.put(`${base}/slots/${slotKey}/counting`, { heatId }), "Counts now"),
    // Count it as: the race moves to the slot (Move…) and is picked there, so a newer race joining
    // it doesn't count in its place.
    countAs: (slotKey, heatId) =>
      act(async () => {
        await api.put(`/api/heats/${heatId}/slot`, { slotKey });
        return api.put(`${base}/slots/${slotKey}/counting`, { heatId });
      }, "Race counted"),
    // Dismiss: a check whose cause can rightly stand goes, in every browser.
    dismiss: (check) => act(() => api.post(`${base}/checks/dismiss`, { code: check.code, subject: check.subject }), "Dismissed"),
    // Enter results by hand: a typed-in race in the slot. Rejects when it wasn't saved, so the
    // sheet stays open with what was typed.
    enterResults: (slotKey, body) =>
      act(() => api.post(`${base}/slots/${slotKey}/races`, body), "Race typed in").then((data) => {
        if (!data) throw new Error("The race wasn't saved.");
      }),
    // Move…: the race into a slot, with the timed races after it when `bringAfter`. Answers the
    // view with `undo`, the placements before, or null when refused.
    move: (heatId, { slotKey, bringAfter }) => act(() => api.put(`/api/heats/${heatId}/slot`, { slotKey, bringAfter }), "Race moved"),
    // A move's Undo: each race back where `placements` say, with its pick and the marker.
    undoMove: (placements) => act(() => api.put(`${base}/placements`, { placements }), "Move undone"),
    // Take out: the race leaves its slot, a leftover with its corrections.
    takeOut: (heatId) => act(() => api.del(`/api/heats/${heatId}/slot`), "Race taken out"),
    // Not a race, and its Undo, which makes it a leftover again.
    notARace: (heatId) => act(() => api.post(`/api/heats/${heatId}/not-a-race`), "Marked not a race"),
    undoNotARace: (heatId) => act(() => api.del(`/api/heats/${heatId}/not-a-race`), "A race again, counting nowhere"),
  };
}

// Running the event, from Race control: a race moved up to run next and put back in order, a
// session made active, stopped or carried on, its results locked or unlocked, and, at a race (`slot`) still to run, its locked
// line-up's change taken or kept, or a pilot put on another channel. Each sent through `act`, as above.
export function runActions(act, base) {
  const lineupPath = (slot, what) => `${base}/nodes/${slot.group}/lineups/${slot.lineup}/${what}`;
  return {
    pin: (slotKey) => act(() => api.put(`${base}/next`, { slot: slotKey }), "Moved up to run next"),
    unpin: () => act(() => api.del(`${base}/next`), "Back in running order"),
    // The first of `sessions`, which takes turns with any others, so they all go active.
    activate: (sessions) => {
      const names = new Intl.ListFormat("en-GB").format(sessions.map((session) => session.name));
      return act(() => api.post(`/api/sessions/${sessions[0].sessionId}/activate`), `${names} ${sessions.length === 1 ? "is" : "are"} active`);
    },
    stop: (session, mode) => act(() => api.post(`${base}/frames/${session.frame}/stop`, { mode }), `${session.name} will stop`),
    resume: (session) => act(() => api.del(`${base}/frames/${session.frame}/stop`), `${session.name} carries on`),
    lockResults: (session) =>
      act(
        () => api.post(`${base}/frames/${session.frame}/lock`),
        ({ lockResult: { lineups } }) => `${session.name}'s results are locked${lineups ? `, and the ${lineups === 1 ? "line-up they fill" : `${lineups} line-ups they fill`}` : ""}`
      ),
    unlockResults: (session) => act(() => api.del(`${base}/frames/${session.frame}/lock`), `${session.name}'s results are unlocked`),
    useNewLineup: (slot) => act(() => api.post(lineupPath(slot, "use-new")), "Took the new line-up"),
    keepLineup: (slot) => act(() => api.post(lineupPath(slot, "keep")), "Kept as it was"),
    // For every race still to run of the line-up. Swaps with whoever has the channel.
    giveChannel: (slot, pilotId, frequencyMhz, pilotName) =>
      act(
        () => api.put(lineupPath(slot, "channels"), { pilotId, frequencyMhz }),
        ({ channelResult: { swappedWith } }) => (swappedWith ? `${pilotName(pilotId)} and ${pilotName(swappedWith)} swapped channels` : `${pilotName(pilotId)}'s channel changed`)
      ),
  };
}
