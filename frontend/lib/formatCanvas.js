// The node a frame member shows as where the canvas is looking: itself, or at the top level the
// node group it is inside. Null when it isn't on show.
function shownAs(graph, id, scope) {
  const n = graph.nodes[id];
  if (!n) return null;
  if ((n.parent || null) === scope) return id;
  return scope === null && n.parent ? n.parent : null;
}

// `ids` as the canvas shows them at `scope` (null for the top level), in order and each once: a
// bracket's stages show as the bracket.
export const shownIds = (graph, ids, scope = null) => [...new Set(ids.map((id) => shownAs(graph, id, scope)).filter(Boolean))];

// What a session frame holds as the canvas shows it. The session's side panel lists the same, so
// both views name the same things.
export const frameMembers = (graph, frame, scope = null) => shownIds(graph, frame.nodes || [], scope);

// Whether a point on the canvas is inside a session frame's box.
const holds = (frame, point) =>
  point.x >= frame.position.x &&
  point.x <= frame.position.x + frame.width &&
  point.y >= frame.position.y &&
  point.y <= frame.position.y + frame.height;

// The ids of the session frames at a point on the canvas.
export const framesAt = (frames, point) => frames.filter((f) => holds(f, point)).map((f) => f.id);

// The session frame that dropping `ids` at `point` would put them in, or null. `leftToClear` are
// frames the pointer started in and hasn't left: a box is drawn around its members, so a node can
// sit inside one it doesn't belong to, and a small nudge must not join it. The frames a drag's own
// nodes all belong to stretch to follow them, so they never count. Where boxes overlap, the
// smallest is the one the pointer is most plainly aimed at.
export function dropFrame(frames, point, ids, leftToClear = []) {
  const candidates = frames.filter(
    (f) => f.data.joinable && holds(f, point) && !leftToClear.includes(f.id) && !ids.every((id) => f.data.members.includes(id))
  );
  if (!candidates.length) return null;
  return candidates.reduce((best, f) => (f.width * f.height < best.width * best.height ? f : best));
}
