// Migration 100's reading of who was entered out of a format's Entrants nodes, kept apart from the engine, which goes on
// changing.

const entrantsNodes = (graph) => Object.values(graph.nodes || {}).filter((n) => n.type === "entrants");
const once = (list) => [...new Set(list)];

// A discipline's name for each of several Entrants nodes: its title, numbered where two share one.
function namesOf(nodes) {
  const taken = new Set();
  return nodes.map((n) => {
    const title = String(n.title || "").trim() || "Discipline";
    let name = title;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${title} ${i}`;
    taken.add(name.toLowerCase());
    return name;
  });
}

// Who a format enters: each Entrants node as a discipline with its pilots, everyone's class, and the classes there are.
// One node is an event's only discipline, which has no name. Where a pilot has a class on two nodes it is the later
// one's, as the engine had it. The classes a Class filter names are among them once anybody has one, so that one
// nobody was in yet isn't lost.
function enteredIn(graph) {
  const nodes = entrantsNodes(graph);
  const names = nodes.length > 1 ? namesOf(nodes) : [null];
  const classOf = Object.assign({}, ...nodes.map((n) => n.classes || {}));
  const given = Object.values(classOf);
  const filtered = Object.values(graph.nodes || {}).flatMap((n) => (n.type === "classFilter" ? n.classes || [] : []));
  return {
    disciplines: names.map((name, i) => ({ node: nodes[i]?.id ?? null, key: i ? `d${i + 1}` : "out", name, pilotIds: once(nodes[i]?.pilots || []) })),
    classOf,
    classes: given.length ? once([...given, ...filtered]) : [],
  };
}

// Leaves a format's graph naming nobody, on one Entrants node with an output for each of `disciplines` (enteredIn). A
// node that is none of them, in an old version of the format, is the first where it is all that version has, and else
// loses its wires, as nothing says who would go down them.
function withoutEntrants(graph, disciplines) {
  const nodes = entrantsNodes(graph);
  if (!nodes.length) return;
  const keyOf = new Map(disciplines.map(({ node, key }) => [node, key]));
  if (!nodes.some((n) => keyOf.has(n.id))) keyOf.set(nodes[0].id, disciplines[0].key);
  const [kept, ...merged] = nodes;
  const ids = new Set(nodes.map((n) => n.id));
  delete kept.pilots;
  delete kept.classes;
  if (merged.length) kept.title = "Entrants";
  merged.forEach((n) => delete graph.nodes[n.id]);
  Object.values(graph.nodes).forEach((n) => {
    Object.entries(n.ins || {}).forEach(([input, refs]) => {
      const wires = refs.flatMap((ref) => {
        if (!ids.has(ref.node)) return [ref];
        return keyOf.has(ref.node) ? [{ node: kept.id, out: keyOf.get(ref.node) }] : [];
      });
      if (wires.length) n.ins[input] = wires;
      else delete n.ins[input];
    });
  });
}

module.exports = { enteredIn, withoutEntrants };
