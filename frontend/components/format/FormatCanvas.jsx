import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow, useStore } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { dropFrame, frameMembers, framesAt } from "@/lib/formatCanvas";
import { COMBINES, IN_SESSION, SEEDINGS, nodeBadge, racedText, rulesText, teamRuleText } from "./words";
import { Button } from "../ui/button";
import AddMenu from "./AddMenu";

// Whether wires can be drawn (editing, at the top level), for the sockets deep inside each node.
const Editing = createContext(false);

// Width of each kind of node. The built-in formats space their nodes for these.
const WIDTH = { entrants: 180, draw: 200, rankingGroup: 240, standings: 220, points: 220, pooled: 220, teamStandings: 210, classFilter: 190, board: 210, reroute: 14, switch: 190, nodeGroup: 230, groupInput: 160, groupOutput: 190 };
const HEADER = {
  entrants: "bg-node-input",
  draw: "bg-node-seed",
  rankingGroup: "bg-node-race",
  standings: "bg-node-results",
  points: "bg-node-results",
  pooled: "bg-node-results",
  teamStandings: "bg-node-output",
  classFilter: "bg-node-logic",
  board: "bg-node-output",
  switch: "bg-node-logic",
  nodeGroup: "bg-node-group",
  groupInput: "bg-node-input",
  groupOutput: "bg-node-output",
};
const WIRE = { flow: "var(--wire-flow)", through: "var(--wire-through)", drop: "var(--wire-drop)", out: "var(--wire-out)", board: "var(--wire-board)" };
// Line style by what the server knows of the pilots on a wire: final, provisional, not yet.
const WIRE_STATE = {
  final: {},
  prov: { strokeDasharray: "7 5" },
  none: { strokeDasharray: "1.5 5", strokeOpacity: 0.55 },
  empty: { strokeOpacity: 0.3 },
};

// A socket on a row: the row's inputs on the left, its outputs on the right. Wires are drawn
// from an output to an input while editing.
function Socket({ type, id, role = "flow" }) {
  const editing = useContext(Editing);
  return (
    <Handle
      type={type}
      id={id}
      position={type === "target" ? Position.Left : Position.Right}
      isConnectable={editing}
      // The admin's one border: it replaces React Flow's own white one on the dot, and needs
      // `!` to beat that library's unlayered stylesheet.
      className={`!h-2.5 !w-2.5 !border-[1.5px] !border-[#0c0d0e] ${editing ? "!cursor-crosshair" : ""}`}
      style={{ background: WIRE[role] || WIRE.flow }}
    />
  );
}

// One line of a node's body, with an optional socket at either end.
function Row({ children, input, output, role, className = "" }) {
  return (
    <div className={`relative flex min-h-6 items-center gap-2 px-2.5 text-[13px] ${className}`}>
      {input && <Socket type="target" id={input} />}
      {children}
      {output && <Socket type="source" id={output} role={role} />}
    </div>
  );
}

// A pilot's name as a small chip; provisional names are in italics.
function Name({ seat, pilotName }) {
  if (!seat.pilotId) return <span className="truncate font-mono text-[13px] text-faint-foreground">{seat.label || "-"}</span>;
  const prov = seat.state === "prov";
  return (
    <span
      className={`truncate rounded px-1 text-[13px] ${prov ? "italic text-[#cdd2da]" : "bg-secondary"}`}
    >
      {pilotName(seat.pilotId)}
    </span>
  );
}

// How many of the checks point at a node, in the colour of the worst; the texts are its
// tooltip, and the checks panel has them in full.
function ProblemMark({ problems }) {
  return (
    <span
      title={problems.texts.join("\n")}
      className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 font-sans text-[13px] font-semibold ${
        problems.level === "bad" ? "bg-destructive text-white" : "bg-warn text-warn-foreground"
      }`}
    >
      {problems.texts.length}
    </span>
  );
}

// A reroute: a dot that tidies a long wire.
function RerouteNode({ selected, problems }) {
  return (
    <div
      className={`relative h-3.5 w-3.5 rounded-full bg-[var(--wire-flow)] ${selected ? "shadow-[0_0_0_2px_var(--selected)]" : ""}`}
      title={problems ? problems.texts.join("\n") : undefined}
    >
      <Socket type="target" id="in" />
      <Socket type="source" id="out" />
    </div>
  );
}

// Every other kind of node shares this frame: a coloured header with a state badge, then its
// rows. `selected` is the canvas's selection, which can be several nodes.
function FormatNode({ data, selected }) {
  const { node: n, view: v, entered, pilotName, problems, bracketName } = data;
  const several = n.type === "entrants" && entered.disciplines.length > 1;
  if (n.type === "reroute") return <RerouteNode selected={selected} problems={problems} />;
  const state = n.type === "rankingGroup" ? v.state : null;
  const badge = nodeBadge(n, v);
  const ring = selected
    ? "shadow-[0_0_0_2px_var(--selected),0_4px_14px_rgba(0,0,0,0.45)]"
    : state === "next"
      ? "shadow-[0_0_0_2px_var(--primary),0_0_20px_rgba(75,121,189,0.55)]"
      : "shadow-[0_4px_14px_rgba(0,0,0,0.45)]";
  return (
    <div className={`rounded-md bg-node text-foreground ${ring}`} style={{ width: WIDTH[n.type] }}>
      <div
        className={`relative flex min-h-7 items-center gap-1.5 rounded-t-[5px] px-2.5 py-1 font-cond text-[14px] font-semibold text-white ${
          HEADER[n.type] || "bg-secondary"
        } ${state === "done" ? "saturate-50" : ""}`}
      >
        {["draw", "board", "teamStandings", "classFilter", "nodeGroup"].includes(n.type) && <Socket type="target" id="in" />}
        <span className="min-w-0 truncate">{n.title}</span>
        {problems && <ProblemMark problems={problems} />}
        {badge && (
          <span className="ml-auto shrink-0 rounded bg-black/30 px-1.5 py-0.5 font-sans text-[13px] font-semibold uppercase tracking-[0.04em]">
            {badge}
          </span>
        )}
        {["standings", "points", "pooled", "switch"].includes(n.type) && <Socket type="source" id="out" />}
        {n.type === "entrants" && !several && <Socket type="source" id={entered.disciplines[0].key} />}
      </div>
      <div className="flex flex-col gap-0.5 py-1.5">
        {n.type === "entrants" && <Row>{entered.pilotIds.length} {entered.pilotIds[0] < 0 ? "made-up pilots" : "pilots"}</Row>}
        {several &&
          entered.disciplines.map(({ key, name, pilotIds }) => (
            <Row key={key} output={key} className="justify-between">
              <span className="truncate">{name}</span>
              <span className="font-mono text-muted-foreground">{pilotIds.length}</span>
            </Row>
          ))}
        {n.type === "entrants" &&
          Object.entries(v.classCounts || {}).map(([name, count]) => (
            <Row key={name} className="justify-between text-muted-foreground">
              <span className="truncate">{name}</span>
              <span className="font-mono">{count}</span>
            </Row>
          ))}
        {n.type === "classFilter" && <NodeRowsClassFilter n={n} v={v} />}
        {n.type === "draw" && <NodeRowsGenerator n={n} v={v} />}
        {n.type === "rankingGroup" && <NodeRowsGroup n={n} v={v} pilotName={pilotName} />}
        {n.type === "standings" &&
          (n.tiers || []).map((tier, i) => (
            <Row key={tier.label} input={`t${i}`}>
              <span className="truncate">{tier.label}</span>
            </Row>
          ))}
        {/* Shown only where a rule reads it, but a wire already there still needs its socket. */}
        {n.type === "standings" && ((n.rule !== "tie" && (n.tiers || []).some((tier) => tier.elim)) || n.ins?.qualifying) && (
          <Row input="qualifying" className="text-muted-foreground">
            Qualifying ranking
          </Row>
        )}
        {n.type === "points" &&
          (n.rankings || []).map((ranking, i) => (
            <Row key={`${ranking.label}-${i}`} input={`r${i}`} className="justify-between">
              <span className="truncate">{ranking.label}</span>
              <span className="shrink-0 font-mono text-muted-foreground">{ranking.points?.length ? `${ranking.points.slice(0, 3).join("-")}${ranking.points.length > 3 ? "…" : ""}` : "No points"}</span>
            </Row>
          ))}
        {n.type === "pooled" && (
          <>
            <Row className="text-muted-foreground">
              {COMBINES[n.combine]}
              {n.combine === "points" && n.points?.length ? ` ${n.points.slice(0, 3).join("-")}${n.points.length > 3 ? "…" : ""}` : ""}
            </Row>
            {(n.rankings || []).map((ranking, i) => (
              <Row key={`${ranking.label}-${i}`} input={`r${i}`}>
                <span className="truncate">{ranking.label}</span>
              </Row>
            ))}
          </>
        )}
        {n.type === "switch" && (
          <>
            <Row input="a">If its race runs</Row>
            <Row input="b">Otherwise</Row>
          </>
        )}
        {n.type === "nodeGroup" && (
          <>
            <Row className="text-muted-foreground">{bracketName}</Row>
            <Row className="text-muted-foreground">{racedText(n, v)}</Row>
            <Row output="places" className="justify-end">
              Places
            </Row>
            <Row output="rest" role="out" className="justify-end text-muted-foreground">
              Not in the bracket
            </Row>
            <Row className="text-[13px] text-faint-foreground">Double-click to open</Row>
          </>
        )}
        {n.type === "groupInput" && (
          <Row output="seeds" className="justify-end">
            Seeds, in order
          </Row>
        )}
        {n.type === "groupOutput" && (
          <>
            <Row input="places">Places</Row>
            <Row input="rest">Not in the bracket</Row>
          </>
        )}
        {n.type === "teamStandings" && (
          <>
            <Row className="text-muted-foreground">{teamRuleText(n)}</Row>
            <Row>
              <span className="font-mono text-link">{n.name}</span>
              <span className="ml-auto text-muted-foreground">{v.teams ? `${v.teams.rows.length} teams` : ""}</span>
            </Row>
          </>
        )}
        {n.type === "board" && (
          <Row>
            <span className="font-mono text-link">{n.name}</span>
            <span className="ml-auto text-muted-foreground">{v.board ? `${v.board.seats.filter((s) => s.pilotId).length} pilots` : ""}</span>
          </Row>
        )}
      </div>
    </div>
  );
}

// A class filter's rows: its classes and everyone else, each with how many pilots it has now,
// and the seats waiting to be split once their pilots are known.
function NodeRowsClassFilter({ n, v }) {
  const count = (key) => (v.outputs?.[key]?.seats || []).length;
  return (
    <>
      <Row output="match" className="justify-between">
        <span className="truncate">{(n.classes || []).join(", ") || "No class picked"}</span>
        <span className="font-mono text-muted-foreground">{count("match")}</span>
      </Row>
      <Row output="rest" className="justify-between text-muted-foreground">
        <span>Other classes</span>
        <span className="font-mono">{count("rest")}</span>
      </Row>
      {v.held > 0 && <Row className="text-[13px] text-faint-foreground">{v.held} waiting for pilots</Row>}
    </>
  );
}

// A draw's rows: its seeding, then one output per line-up and "Not in a line-up", each with how many
// pilots it has or will have, or a dash while the server can't say.
function NodeRowsGenerator({ n, v }) {
  const count = (key) => v.pilotCounts?.[key] ?? "–";
  return (
    <>
      <Row className="text-muted-foreground">{SEEDINGS[n.seeding] || n.seeding}</Row>
      {n.lineups.map((lu) => (
        <Row key={lu.key} output={lu.key} className="justify-between">
          <span className="truncate">{lu.label}</span>
          <span className="font-mono text-muted-foreground">{count(lu.key)}</span>
        </Row>
      ))}
      <Row output="rest" role="out" className="justify-between text-muted-foreground">
        <span>Not in a line-up</span>
        <span className="font-mono">{count("rest")}</span>
      </Row>
    </>
  );
}

// A ranking group's rows: its rules, how many races are done, each line-up with its pilots
// (an input each), then its outputs.
function NodeRowsGroup({ n, v, pilotName }) {
  return (
    <>
      <Row className="text-muted-foreground">
        <span className="truncate" title={rulesText(n)}>
          {rulesText(n)}
        </span>
      </Row>
      <Row className="text-muted-foreground">{racedText(n, v)}</Row>
      {n.lineups.map((lu, i) => {
        const lineup = v.lineups?.[i];
        return (
          <div key={lu.code || i} className="relative px-2.5 py-0.5">
            <Socket type="target" id={`lu${i}`} />
            <div className="rounded bg-black/20 px-1.5 py-1">
              <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
                <span className="truncate">{lu.label}</span>
                {lineup?.locked && <span className="ml-auto">Locked</span>}
                {lineup?.conflict && <span className="ml-auto text-warn">Changed</span>}
              </div>
              <div className="mt-0.5 grid grid-cols-2 gap-0.5">
                {(lineup?.seats || []).map((seat, j) => (
                  <Name key={seat.pilotId ?? `s${j}`} seat={seat} pilotName={pilotName} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {(n.outs || []).map((out) => (
        <Row key={out.key} output={out.key} role={out.role} className="justify-end">
          {out.label}
        </Row>
      ))}
    </>
  );
}

// A session frame: a labelled box behind its nodes, drawn once they have been measured.
// Clicking its label opens the session's panel. While editing, dragging the label moves
// everything in it, and the box lights up when a node dragged over it would join it on being
// dropped.
function FrameNode({ data }) {
  return (
    <div
      className={`h-full w-full rounded-[10px] ${
        data.dropTarget
          ? "bg-[rgba(150,168,195,0.12)] shadow-[inset_0_0_0_2px_var(--selected)]"
          : data.selected
            ? "bg-[rgba(150,168,195,0.05)]"
            : data.active
              ? "bg-live/[0.045]"
              : "bg-[rgba(150,168,195,0.05)]"
      }`}
    >
      <div
        onClick={data.onSelect}
        className={`frame-handle inline-flex items-center gap-2 rounded px-3 pt-2 font-cond text-[14px] font-semibold uppercase tracking-[0.08em] text-[#c9ccd3] hover:text-white ${
          data.editing ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
        }`}
      >
        {data.label}
        {data.active && <span className="rounded bg-live px-1.5 font-sans text-[13px] text-white">Active</span>}
      </div>
      {data.empty && <p className="px-3 pt-1 text-[13px] text-faint-foreground">{data.editing ? "Drag a group or bracket here" : "Nothing in it yet"}</p>}
    </div>
  );
}

// The canvas's dot grid. React Flow scales the dots with the zoom, so fitting a whole format
// (about 0.6) all but hid them; dividing by the zoom keeps them one size on screen, as the
// mock-up draws them. The spacing still follows the zoom, so the dots stay on the canvas.
function DotGrid() {
  const zoom = useStore((state) => state.transform[2]);
  return <Background bgColor="var(--canvas)" color="var(--canvas-dot)" gap={22} size={1.6 / zoom} />;
}

const NODE_TYPES = { format: FormatNode, frame: FrameNode };
const FRAME_PREFIX = "frame:";

// The size of a session frame with nothing in it, which has no nodes to be drawn around.
const EMPTY_FRAME = { width: 240, height: 96 };

// The session frames, as boxes behind the nodes they hold. Sized from the nodes' measured
// sizes, so there are none until React Flow has measured them. A session with nothing in it
// gets a box of its own in a row below everything else, at the top level only, so it can
// still be clicked to open its settings and have nodes dragged onto it. That row goes by the
// nodes' saved places, since a box measured from a dragged node would back away from it.
function framesOf(graph, sessions, nodes, editing, selectedSession, onSelectSession, scope, dropTarget) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const measured = nodes.filter((n) => n.measured?.width);
  if (!measured.length) return [];
  const left = Math.min(...measured.map((m) => graph.nodes[m.id]?.x || 0)) - 24;
  const below = Math.max(...measured.map((m) => (graph.nodes[m.id]?.y || 0) + m.measured.height)) + 72;
  let emptyCount = 0;
  const frameNode = (f, position, size, shown) => {
    const session = sessions.find((s) => s.frame === f.id);
    // Sized up front: React Flow shows a node only once it knows its size, and frames sit
    // outside its node state so their own measurements are never recorded.
    return {
      id: `${FRAME_PREFIX}${f.id}`,
      type: "frame",
      position,
      ...size,
      measured: size,
      data: {
        label: session?.name || f.label || f.id,
        active: Boolean(session?.active),
        editing,
        empty: shown.length === 0,
        members: shown,
        selected: selectedSession === f.id,
        onSelect: () => onSelectSession(f.id),
        joinable: f.sessionId != null,
        dropTarget: dropTarget === `${FRAME_PREFIX}${f.id}`,
      },
      selectable: false,
      // An empty frame has no nodes to carry, and its place is worked out, not kept.
      draggable: editing && shown.length > 0,
      dragHandle: ".frame-handle",
      zIndex: -1,
    };
  };
  return (graph.frames || [])
    .map((f) => {
      const shown = frameMembers(graph, f, scope);
      if (!shown.length) {
        if (scope !== null || (f.nodes || []).length) return null;
        const x = left + emptyCount++ * (EMPTY_FRAME.width + 24);
        return frameNode(f, { x, y: below }, EMPTY_FRAME, shown);
      }
      const members = shown.map((id) => byId.get(id)).filter((n) => n && n.measured?.width);
      if (!members.length) return null;
      const x0 = Math.min(...members.map((m) => m.position.x));
      const y0 = Math.min(...members.map((m) => m.position.y));
      const x1 = Math.max(...members.map((m) => m.position.x + m.measured.width));
      const y1 = Math.max(...members.map((m) => m.position.y + m.measured.height));
      return frameNode(f, { x: x0 - 24, y: y0 - 48 }, { width: x1 - x0 + 48, height: y1 - y0 + 72 }, shown);
    })
    .filter(Boolean);
}

// The wires: one per reference in a node's inputs, coloured by the route and dashed by how
// sure the server is of the pilots on it. Each carries its two ends, for cutting it. Only the
// wires between nodes on show where the canvas is looking.
function edgesOf(graph, evaluation, editing, selectedEdge, scope) {
  const edges = [];
  Object.values(graph.nodes).forEach((n) => {
    if ((n.parent || null) !== scope) return;
    Object.entries(n.ins || {}).forEach(([input, refs]) =>
      (refs || []).forEach((ref) => {
        const source = graph.nodes[ref.node];
        if (!source) return;
        const out = (source.outs || []).find((o) => o.key === ref.out);
        const role = n.type === "board" || input === "qualifying" ? "board" : out?.role || (ref.out === "rest" ? "out" : "flow");
        const status = evaluation.nodes[ref.node]?.outputs?.[ref.out]?.status || "final";
        const id = `${ref.node}:${ref.out}->${n.id}:${input}`;
        const selected = id === selectedEdge;
        edges.push({
          id,
          source: ref.node,
          sourceHandle: ref.out,
          target: n.id,
          targetHandle: input,
          selectable: editing,
          selected,
          data: { from: { node: ref.node, out: ref.out }, to: { node: n.id, in: input } },
          style: {
            stroke: selected ? "var(--selected)" : WIRE[role],
            strokeWidth: selected ? 3.4 : role === "board" ? 1.6 : 2.2,
            ...WIRE_STATE[status],
          },
        });
      })
    );
  });
  return edges;
}

// Each node's problems from the checks: how many, the worst level, and their texts.
function problemsByNode(checks) {
  const found = {};
  checks
    .filter((c) => c.node && (c.level === "bad" || c.level === "warn"))
    .forEach((c) => {
      const p = (found[c.node] = found[c.node] || { level: "warn", texts: [] });
      if (c.level === "bad") p.level = "bad";
      p.texts.push(c.text);
    });
  return found;
}

// How far down to drop copies of the `ids` nodes so they overlap no node drawn, in steps of 40
// below the originals. Frames are behind everything, so they don't count.
function clearDrop(drawnNodes, ids) {
  const box = (n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? 0, h: n.measured?.height ?? 0 });
  const picked = drawnNodes.filter((n) => ids.includes(n.id)).map(box);
  if (!picked.length) return 40;
  const others = drawnNodes.filter((n) => n.type !== "frame").map(box);
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const top = Math.min(...picked.map((b) => b.y));
  const bottom = Math.max(...picked.map((b) => b.y + b.h));
  let dy = bottom - top + 40;
  while (picked.some((b) => others.some((o) => overlaps({ ...b, y: b.y + dy }, o))) && dy < 40000) dy += 40;
  return dy;
}

// Where a keypress came from a field, so Shift+A types an "A" there instead.
const typing = (target) => Boolean(target && target.closest && target.closest("input, textarea, select, [contenteditable='true']"));

function Canvas({ view, pilotName, selectedNode, onSelectNode, selectedSession, onSelectSession, editing, onEdit, onMove, onAddSession, focus = null, duplicateAsk = null, scope, onScope, isPicture = false }) {
  const flow = useReactFlow();
  const box = useRef(null);
  // React Flow's own node state, so it can record each node's measured size; the frames are
  // worked out from those.
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [selectedEdge, setSelectedEdge] = useState(null);
  // The Add menu: where it opens in the canvas box, and where on the canvas the node goes.
  const [menu, setMenu] = useState(null);
  const frameDrag = useRef(null);
  // The session a dragged node would join if dropped now, and the frames its drag has yet to leave.
  const [dropTarget, setDropTarget] = useState(null);
  const leftToClear = useRef([]);
  const problems = useMemo(() => problemsByNode(view.evaluation.checks), [view]);
  const bracketNames = useMemo(() => Object.fromEntries(view.brackets || []), [view]);
  // Inside a node group its nodes can move, but they change only through the group.
  const shaping = editing && scope === null;

  // The canvas's selection survives a reload, which comes after every edit and every few
  // seconds; it gives way only to a node picked elsewhere (the side panel, a new copy).
  const shownSelection = useRef(null);
  useEffect(() => {
    const picked = selectedNode;
    const unchanged = shownSelection.current === picked;
    shownSelection.current = picked;
    setNodes((current) => {
      const was = new Map(current.map((n) => [n.id, n]));
      const keep = unchanged || Boolean(picked && was.get(picked)?.selected);
      return Object.values(view.graph.nodes)
        .filter((n) => (n.parent || null) === scope)
        .map((n) => {
          const before = was.get(n.id);
          // A node being dragged stays under the pointer, whatever a reload says.
          const held = before && (before.dragging || frameDrag.current?.start[n.id]);
          return {
            id: n.id,
            type: "format",
            position: held ? before.position : { x: n.x || 0, y: n.y || 0 },
            data: {
              node: n,
              view: view.evaluation.nodes[n.id] || {},
              pilotName,
              problems: problems[n.id] || null,
              entered: view.entered,
              bracketName: bracketNames[n.bracket] || null,
            },
            draggable: editing,
            selected: keep && before ? Boolean(before.selected) : selectedNode === n.id,
            dragging: before?.dragging,
            measured: before?.measured,
          };
        });
    });
  }, [view, pilotName, selectedNode, editing, problems, bracketNames, scope, setNodes]);

  // A group that has gone (removed, or ungrouped) closes; opening or closing one shows all of it.
  useEffect(() => {
    if (scope !== null && !view.graph.nodes[scope]) onScope(null);
  }, [scope, view, onScope]);
  useEffect(() => {
    // Inside a bracket, the top leaves room for the title bar over the canvas.
    const padding = scope === null ? 0.08 : { top: "64px", right: 0.04, bottom: 0.04, left: 0.04 };
    const timer = setTimeout(() => flow.fitView({ padding }), 60);
    return () => clearTimeout(timer);
  }, [scope, flow]);

  useEffect(() => {
    if (!editing) {
      setSelectedEdge(null);
      setMenu(null);
    }
  }, [editing]);

  // Brings a node into view, opening the group it is in first. Only a new focus or the group it
  // asked for re-runs this: a reload every few seconds must not pull the view back to it, and
  // once shown it is done with, or closing the group would only open it again.
  const shownFocus = useRef(null);
  useEffect(() => {
    if (!focus || shownFocus.current === focus) return undefined;
    const target = view.graph.nodes[focus.id];
    const home = target ? target.parent || null : null;
    if (home !== scope) {
      onScope(home);
      return undefined;
    }
    shownFocus.current = focus;
    const timer = setTimeout(() => flow.fitView({ nodes: [{ id: focus.id }], maxZoom: 1.1, padding: 0.6, duration: 300 }), 80);
    return () => clearTimeout(timer);
  }, [focus, scope]);

  // Opens the Add menu at a point on screen; a new node lands there on the canvas.
  const openMenu = useCallback(
    (clientX, clientY) => {
      const rect = box.current.getBoundingClientRect();
      setMenu({ left: clientX - rect.left, top: clientY - rect.top, at: flow.screenToFlowPosition({ x: clientX, y: clientY }) });
    },
    [flow]
  );

  // Copies nodes and selects the first copy. The copies go below the originals, as far down as
  // it takes to clear every node drawn there; only the canvas knows how big a node is drawn.
  const duplicate = useCallback(
    async (ids) => {
      const data = await onEdit({ op: "duplicate", nodes: ids, dx: 0, dy: clearDrop(flow.getNodes(), ids) });
      if (data?.edit?.nodeIds?.length) onSelectNode(data.edit.nodeIds[0]);
    },
    [flow, onEdit, onSelectNode]
  );
  // The side panel's Duplicate, asked for by the page as `focus` is.
  const answered = useRef(null);
  useEffect(() => {
    if (!duplicateAsk || answered.current === duplicateAsk.at) return;
    answered.current = duplicateAsk.at;
    duplicate(duplicateAsk.ids);
  }, [duplicateAsk, duplicate]);

  // Shift+A opens the Add menu and Shift+D duplicates while editing; Tab opens the selected node
  // group, and Tab or Escape closes the one that is open, as in Blender.
  useEffect(() => {
    const onKey = (e) => {
      // Under a window, such as the one that saves the format by name, the keys are the window's.
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('[aria-modal="true"]')) return;
      if (shaping && e.key === "A" && e.shiftKey) {
        e.preventDefault();
        const rect = box.current.getBoundingClientRect();
        openMenu(rect.left + rect.width / 2, rect.top + rect.height / 3);
      } else if (shaping && e.key === "D" && e.shiftKey) {
        e.preventDefault();
        const picked = flow.getNodes().filter((n) => n.selected && n.type !== "frame").map((n) => n.id);
        const ids = picked.length ? picked : [selectedNode].filter(Boolean);
        if (ids.length) duplicate(ids);
      } else if (e.key === "Tab" && scope === null && view.graph.nodes[selectedNode]?.type === "nodeGroup") {
        e.preventDefault();
        onScope(selectedNode);
      } else if ((e.key === "Tab" || e.key === "Escape") && scope !== null) {
        e.preventDefault();
        onScope(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shaping, openMenu, duplicate, flow, scope, selectedNode, view, onScope]);

  const frames = useMemo(
    () => framesOf(view.graph, view.sessions, nodes, editing, selectedSession, onSelectSession, scope, dropTarget),
    [view, nodes, editing, selectedSession, onSelectSession, scope, dropTarget]
  );
  const edges = useMemo(() => edgesOf(view.graph, view.evaluation, shaping, selectedEdge, scope), [view, shaping, selectedEdge, scope]);

  const add = async (type) => {
    const at = menu.at;
    setMenu(null);
    if (type === "session") {
      onAddSession();
      return;
    }
    const data = await onEdit({ op: "addNode", type, x: at.x - (WIDTH[type] || 0) / 2, y: at.y - 14 });
    if (data?.edit?.nodeId) onSelectNode(data.edit.nodeId);
  };

  // The nodes of a drag that a session can hold.
  const joiners = (dragged) => dragged.filter((n) => n.type === "format" && IN_SESSION.has(view.graph.nodes[n.id]?.type)).map((n) => n.id);
  const pointerAt = (event) => flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });

  // A frame moves by its label, taking its nodes with it; the frame is redrawn around them.
  // Dragging a node selects it, as clicking it does.
  const onNodeDragStart = (event, node) => {
    if (node.type !== "frame") {
      onSelectNode(node.id);
      leftToClear.current = framesAt(frames, pointerAt(event));
      return;
    }
    const start = {};
    nodes.filter((n) => node.data.members.includes(n.id)).forEach((n) => {
      start[n.id] = n.position;
    });
    frameDrag.current = { origin: node.position, start };
  };
  const onNodeDrag = (event, node, dragged) => {
    if (node.type !== "frame") {
      if (!shaping) return;
      const point = pointerAt(event);
      const under = framesAt(frames, point);
      leftToClear.current = leftToClear.current.filter((id) => under.includes(id));
      setDropTarget(dropFrame(frames, point, joiners(dragged), leftToClear.current)?.id ?? null);
      return;
    }
    const drag = frameDrag.current;
    if (!drag) return;
    const dx = node.position.x - drag.origin.x;
    const dy = node.position.y - drag.origin.y;
    setNodes((current) => current.map((n) => (drag.start[n.id] ? { ...n, position: { x: drag.start[n.id].x + dx, y: drag.start[n.id].y + dy } } : n)));
  };
  const onNodeDragStop = (event, node, dragged) => {
    const positions = {};
    if (node.type === "frame") {
      const drag = frameDrag.current;
      frameDrag.current = null;
      if (!drag) return;
      const dx = node.position.x - drag.origin.x;
      const dy = node.position.y - drag.origin.y;
      if (!dx && !dy) return;
      Object.entries(drag.start).forEach(([id, p]) => {
        positions[id] = { x: p.x + dx, y: p.y + dy };
      });
    } else {
      dragged
        .filter((n) => n.type === "format")
        .forEach((n) => {
          const saved = view.graph.nodes[n.id];
          if (saved && (saved.x !== Math.round(n.position.x) || saved.y !== Math.round(n.position.y))) positions[n.id] = n.position;
        });
    }
    if (Object.keys(positions).length) onMove(positions);
    if (node.type === "frame") return;
    setDropTarget(null);
    const target = shaping ? dropFrame(frames, pointerAt(event), joiners(dragged), leftToClear.current) : null;
    if (!target) return;
    joiners(dragged)
      .filter((id) => !target.data.members.includes(id))
      .forEach((id) => onEdit({ op: "setSession", node: id, session: target.id.slice(FRAME_PREFIX.length) }));
  };

  // Delete (or Backspace) removes the selected nodes, or cuts the selected wire. The server
  // decides: nothing goes from the canvas until its answer redraws it.
  const onBeforeDelete = async ({ nodes: picked, edges: wires }) => {
    const gone = picked.filter((n) => n.type === "format");
    if (gone.length) {
      for (const n of gone) await onEdit({ op: "removeNode", node: n.id });
      onSelectNode(null);
    } else {
      for (const w of wires) if (w.data) await onEdit({ op: "disconnect", ...w.data });
      setSelectedEdge(null);
    }
    return false;
  };

  return (
    <div ref={box} className="relative h-full w-full">
      <Editing.Provider value={shaping}>
        <ReactFlow
          nodes={[...frames, ...nodes]}
          edges={edges}
          // Frames are drawn from their nodes, so their own moves and sizes are never kept;
          // removals wait for the server (onBeforeDelete).
          onNodesChange={(changes) => onNodesChange(changes.filter((c) => !String(c.id).startsWith(FRAME_PREFIX) && c.type !== "remove"))}
          nodeTypes={NODE_TYPES}
          colorMode="dark"
          nodesConnectable={shaping}
          nodesDraggable={editing}
          elementsSelectable
          // Shift+click adds to the selection, as in Blender; Shift+drag still draws a box.
          multiSelectionKeyCode={["Shift", "Control", "Meta"]}
          deleteKeyCode={shaping ? ["Delete", "Backspace"] : null}
          onBeforeDelete={onBeforeDelete}
          onConnect={(c) => onEdit({ op: "connect", from: { node: c.source, out: c.sourceHandle }, to: { node: c.target, in: c.targetHandle } })}
          isValidConnection={(c) => c.source !== c.target}
          connectionLineStyle={{ stroke: "#fff", strokeWidth: 2, strokeDasharray: "5 4" }}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={(e, node) => {
            setSelectedEdge(null);
            if (node.type === "format") onSelectNode(node.id);
          }}
          onNodeDoubleClick={(e, node) => node.type === "format" && view.graph.nodes[node.id]?.type === "nodeGroup" && onScope(node.id)}
          onEdgeClick={(e, edge) => shaping && setSelectedEdge(edge.id)}
          onEdgeContextMenu={(e, edge) => {
            if (!shaping) return;
            e.preventDefault();
            onEdit({ op: "disconnect", ...edge.data });
          }}
          onPaneClick={() => {
            setSelectedEdge(null);
            onSelectNode(null);
          }}
          onPaneContextMenu={(e) => {
            if (!shaping) return;
            e.preventDefault();
            openMenu(e.clientX, e.clientY);
          }}
          // A double-click opens a node group; zooming on it would swallow the event first.
          zoomOnDoubleClick={false}
          fitView
          fitViewOptions={{ padding: 0.08 }}
          minZoom={0.2}
        >
          {!isPicture && <DotGrid />}
          {!isPicture && <Controls showInteractive={false} />}
        </ReactFlow>
      </Editing.Provider>
      {shaping && (
        <div className="pointer-events-none absolute right-2.5 top-2.5 rounded bg-[rgba(32,33,37,0.85)] px-2 py-1 text-[13px] text-faint-foreground">
          Drag from a socket to wire · right-click a wire to cut it · right-click the canvas or Shift+A to add · drop a group, bracket or draw on a session to put it there · Shift+D duplicates · Delete removes
        </div>
      )}
      {scope !== null && view.graph.nodes[scope] && (
        <div className="absolute left-2.5 top-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-[rgba(32,33,37,0.92)] py-1 pl-2.5 pr-1 text-sm">
          <button type="button" className="text-link hover:underline" onClick={() => onScope(null)}>
            Format
          </button>
          <span className="text-faint-foreground" aria-hidden="true">
            ›
          </span>
          <span>{view.graph.nodes[scope].title}</span>
          <Button
            size="sm"
            onClick={() => {
              onScope(null);
              onSelectNode(scope);
            }}
          >
            Bracket settings
          </Button>
          <Button size="sm" onClick={() => onScope(null)}>
            Close <kbd className="font-mono text-muted-foreground">Tab</kbd>
          </Button>
        </div>
      )}
      {menu && <AddMenu at={menu} hasEntrants={Object.values(view.graph.nodes).some((n) => n.type === "entrants")} onPick={add} onClose={() => setMenu(null)} />}
    </div>
  );
}

// The format as a node graph: who flows where, and each node's state. Clicking a node opens it
// in the side panel. With `editing` on, nodes move and wire up, and are added and removed;
// every change goes to the server (`onEdit`, `onMove`) and the canvas redraws from its answer.
// `scope` is the node group open on the canvas, or null for the top level.
export default function FormatCanvas(props) {
  return (
    <div className="h-[calc(100vh-176px)] min-h-[520px] overflow-hidden rounded-b-lg bg-canvas">
      <ReactFlowProvider>
        <Canvas {...props} />
      </ReactFlowProvider>
    </div>
  );
}

const nothing = () => {};

// The format as the canvas draws it, to look at only: nothing in it can be clicked, moved or reached by the keyboard. It
// fills the box it is in, and its pilots are made up.
export function FormatPicture({ view }) {
  const names = useMemo(() => new Map(view.madeUpPilots.map((p) => [p.pilotId, p.name])), [view]);
  const pilotName = useCallback((id) => names.get(id), [names]);
  return (
    // React 18 passes `inert` on only as a string.
    <div className="h-full" inert="" aria-hidden="true">
      <ReactFlowProvider>
        <Canvas isPicture view={view} pilotName={pilotName} selectedNode={null} selectedSession={null} scope={null} editing={false} onScope={nothing} onSelectNode={nothing} onSelectSession={nothing} />
      </ReactFlowProvider>
    </div>
  );
}
