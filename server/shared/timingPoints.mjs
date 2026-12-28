// How a timing point's id says which place on the course it is, for the server and the Track page. Its first
// part is the timing point, however the map numbers it; one whose timer has moved is a new place, with a new last
// part after a dash, so that sector times aren't compared with those from the old one, while the timer there goes
// with it (docs/design/split-timing.md, 11).

// An id nothing has had: obstacles, and the timers and races at a timing point, are known by theirs.
export const newId = () => Math.random().toString(36).slice(2, 10);

export const pointOf = (id) => id?.split("-")[0];

// `plan` (trackLine.mjs's course) with each of the timing points `ids` a new place, for a timer that has moved,
// and what each is now.
export function withTimersMoved(plan, ids) {
  const now = new Map(ids.map((id) => [id, `${pointOf(id)}-${newId()}`]));
  const loneTimingPoints = plan.loneTimingPoints.map((point) => ({ ...point, id: now.get(point.id) ?? point.id }));
  const course = plan.course.map((entry) => (now.has(entry.timingPoint) ? { ...entry, timingPoint: now.get(entry.timingPoint) } : entry));
  return { plan: { ...plan, course, loneTimingPoints }, now };
}
