import { formatMs } from "./timeUtils";

// The kinds of penalty on an event's list (docs/design/judging-penalties.md), as the admin
// names them. A `counted` kind carries an amount: laps off, or seconds added at the finish.
export const PENALTY_KINDS = {
  laps: { label: "Laps off", counted: true },
  seconds: { label: "Seconds added", counted: true },
  lap: { label: "Lap doesn't count" },
  dq: { label: "Disqualified" },
};

// What a penalty does, in a few characters: "−1 lap", "+5 s", "lap 4 (25.276)", "DQ". An
// entry on the list has no lap yet, so its `lap` kind reads "lap void".
export function penaltyEffect({ kind, amount, lapNumber = null, lapTimeMs = null }) {
  if (kind === "laps") return `−${amount} lap${amount === 1 ? "" : "s"}`;
  if (kind === "seconds") return `+${amount} s`;
  if (kind === "dq") return "DQ";
  if (lapNumber == null) return "lap void";
  const time = formatMs(lapTimeMs);
  return time ? `lap ${lapNumber} (${time})` : `lap ${lapNumber}`;
}

// A penalty's effect as the overlays word it, from an entry of a judged race's published
// adjustments: "−1 LAP", "−2 LAPS", "+5s", "DQ". A struck lap is one off the count.
export function adjustmentEffect({ kind, amount }) {
  if (kind === "dq") return "DQ";
  if (kind === "seconds") return `+${amount}s`;
  const laps = kind === "lap" ? 1 : amount;
  return `−${laps} LAP${laps === 1 ? "" : "S"}`;
}

// The penalties an overlay shows for one pilot, from their published adjustments (null for
// none): each that applies or waits for the finish, worded. A lap penalty whose lap the feed
// has since changed applies nothing, so it is left out.
export function shownPenalties(adjustments) {
  return (adjustments?.list || [])
    .filter((penalty) => penalty.status !== "lap-not-found")
    .map((penalty) => ({
      key: penalty.penaltyId,
      name: penalty.name,
      effect: adjustmentEffect(penalty),
      pending: penalty.status === "pending",
    }));
}
