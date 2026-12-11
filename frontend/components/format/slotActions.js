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
  };
}
