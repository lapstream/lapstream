// What the Race control page shows (docs/design/race-control.md, "The strip of races"): the race
// it opens on, which race an address picks, and the strip's groups and steps. Each answer is
// `{ slotKey, heatId, live }`: the slot lit in the strip (null for a race in no slot), the race
// shown (null for a slot still to run) and whether it is the race on the timing, shown live.

// A feed's race states with a race on it: it shows live from staging until it finishes.
const FEED_LIVE = new Set(["staging", "arming", "racing"]);

// The race on a feed from another timing system (`session.slotKey`, `session.heatDbId`), live
// until it finishes and then as recorded; null with none on it.
function feedRace({ session, raceFlags }) {
  if (!session?.slotKey && !session?.heatDbId) return null;
  return { slotKey: session.slotKey ?? null, heatId: session.heatDbId ?? null, live: FEED_LIVE.has(raceFlags?.state) };
}

// "Now", the race the race bar names: race control's race while one is staged, live; else the
// race on a feed; else the race the running order says is next (`next`), still to run.
export function nowOf(normalized, next) {
  const status = normalized?.raceControl;
  if (status?.race) return { slotKey: status.race.slotKey, heatId: status.heatId ?? null, live: true };
  const feed = normalized && !status ? feedRace(normalized) : null;
  return feed || { slotKey: next ?? null, heatId: null, live: false };
}

// The race counting in slot `slotKey` (the format view's `slotRaces`), or null for none.
function countingIn(slotRaces, slotKey) {
  return (slotRaces[slotKey] || []).find((race) => race.counts)?.heatId ?? null;
}

// The slot holding race `heatId`, or null for a race in no slot.
const slotHolding = (slotRaces, heatId) => Object.keys(slotRaces).find((key) => slotRaces[key].some((race) => race.heatId === heatId)) ?? null;

// What the address picks: race `heat` (`?heat=`), in whichever slot holds it; slot `slot`
// (`?slot=`) and the race counting in it; else `now`. Now's own race or slot shows as now, so
// its strip item opens the live race.
export function selectionOf({ heat = null, slot = null }, now, slotRaces) {
  if (heat != null) {
    if (heat === now.heatId) return now;
    return { slotKey: slotHolding(slotRaces, heat), heatId: heat, live: false };
  }
  if (slot != null && slot !== now.slotKey) return { slotKey: slot, heatId: countingIn(slotRaces, slot), live: false };
  return now.heatId != null || now.live ? now : { ...now, heatId: countingIn(slotRaces, now.slotKey) };
}

// Race `heatId` when it is in no slot, from the format view (`view`): `{ race, notRace }`, one of
// its leftovers, or of its Not races with `notRace`; null for a race in a slot, or not listed.
export function raceInNoSlot(view, heatId) {
  const leftover = view.leftovers.find((race) => race.heatId === heatId);
  if (leftover) return { race: leftover, notRace: false };
  const marked = view.notRaces.find((race) => race.heatId === heatId);
  return marked ? { race: marked, notRace: true } : null;
}

// Whether the channels of the pilots in `slot`'s race can be changed (`changeable`): when our own
// timing runs it and it is still to run. Not while race control (its `status` on the feed) has a race of
// the same line-up under way, from its countdown until it is finalised, which is `flying`.
export function channelsChangeable(slot, view, status) {
  if (!slot || !view?.ownTiming || ["done", "unused", "not-needed"].includes(slot.state)) return { changeable: false, flying: false };
  const [group, , lineup] = (status?.race?.slotKey ?? "").split(":");
  const flying = ["armed", "racing", "ended"].includes(status?.state) && group === slot.group && Number(lineup) === slot.lineup;
  return { changeable: !flying, flying };
}

// The slot `by` places from `slotKey` in the running order's `slots`, or null past either end or
// from a race in no slot.
export function stepSlot(slots, slotKey, by) {
  const at = slots.findIndex((slot) => slot.id === slotKey);
  return at < 0 ? null : (slots[at + by]?.id ?? null);
}

// The running order (`order`, with its `repeats`) as the strip lays it out: by session, each
// named from `sessions`, with its results' lock, then by round, a new round where the server's label changes, each
// item a slot or a repeat item after the slot it follows.
export function stripSessions(order, sessions) {
  const byFrame = new Map(sessions.map((session) => [session.frame, session]));
  const groups = [];
  order.slots.forEach((slot) => {
    let session = groups.at(-1);
    if (!session || session.frame !== slot.frame) {
      const { name = "", resultsLocked = null } = byFrame.get(slot.frame) ?? {};
      session = { frame: slot.frame, name, resultsLocked, rounds: [] };
      groups.push(session);
    }
    let round = session.rounds.at(-1);
    if (!round || round.label !== slot.label) {
      round = { label: slot.label, items: [] };
      session.rounds.push(round);
    }
    round.items.push({ slot });
    (order.repeats || []).filter((item) => item.after === slot.id).forEach((item) => round.items.push({ repeat: item }));
  });
  return groups;
}
