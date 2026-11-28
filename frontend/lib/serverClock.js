// The server's clock as seen from the PC drawing the overlays. OBS always runs on its own PC,
// often offline at an event with nothing keeping its clock in step with the server's, and the
// track markers place pilots by comparing the feed's crossing times with "now": a clock a second
// out would put every marker a second out (docs/track-map-calculations.md, "Server time").
// Every feed message carries `sentAtMs`, the server's clock as it went.

// How many recent messages the estimate is taken over: enough that one of them crossed the
// network quickly, few enough to follow a clock that drifts.
const WINDOW = 20;

// The estimate after a message the server sent at `sentAtMs` arrived here at `receivedAtMs`:
// `{ samples, offsetMs }`, where `offsetMs` added to this PC's clock gives the server's. Each
// message gives the offset less its time in transit, so the largest recent one is the closest.
// A message without `sentAtMs` leaves the estimate as it was; with none yet, the offset is 0.
export function nextClockOffset(state, sentAtMs, receivedAtMs) {
  const samples = state?.samples || [];
  if (!Number.isFinite(sentAtMs) || !Number.isFinite(receivedAtMs)) return state || { samples, offsetMs: 0 };
  const next = [...samples, sentAtMs - receivedAtMs].slice(-WINDOW);
  return { samples: next, offsetMs: Math.max(...next) };
}
