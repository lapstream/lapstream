import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { api } from "@/lib/api";
import SessionPanel from "../../components/format/SessionPanel";
import { checkTextsBySlot } from "../../components/format/SlotChip";
import RacePanel from "../../components/format/RacePanel";
import ChecksPanel from "../../components/format/ChecksPanel";
import { LiveScoringProvider, useLiveScoringProblems } from "../../components/format/liveScoring";
import TemplateForm from "../../components/format/TemplateForm";
import LineupsBlock from "../../components/format/LineupsBlock";
import SeatPanel from "../../components/format/SeatPanel";
import HistoryPanel from "../../components/format/HistoryPanel";
import NodePanel from "../../components/format/NodePanel";
import SessionOverview from "../../components/format/SessionOverview";
import DryRunBar from "../../components/format/DryRunBar";
import TemplatesPanel from "../../components/format/TemplatesPanel";
import FormatHeader from "../../components/format/FormatHeader";
import { ViewSwitch } from "../../components/ui/view-switch";
import FeedGap from "../../components/format/FeedGap";
import useFormatView from "../../components/format/useFormatView";
import useDryRun from "../../components/format/useDryRun";
import useFollowNext from "../../components/format/useFollowNext";

// Loaded on first use: every page shares one bundle, overlays included, and only this one
// needs React Flow.
const FormatCanvas = lazy(() => import("../../components/format/FormatCanvas"));

// The views of the format in the main area, each its own address (/format/sessions,
// /format/canvas) on one page, so switching keeps the selection, a dry run and editing. The one
// last opened is remembered per browser for /format, the top bar's link; storage can be missing
// or refuse, and the page then just opens on the session list.
const LAYOUTS = new Set(["sessions", "canvas"]);
// Their tabs, heading the main column they switch; the side column is the same under both.
const VIEWS = [
  ["/format/sessions", "Sessions"],
  ["/format/canvas", "Canvas"],
];
const LAYOUT_KEY = "format.layout";
const readLayout = () => {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === "canvas" ? "canvas" : "sessions";
  } catch (error) {
    return "sessions";
  }
};
const rememberLayout = (layout) => {
  try {
    window.localStorage.setItem(LAYOUT_KEY, layout);
  } catch (error) {
    // Not remembered; /format opens on the session list.
  }
};

// The Format page: what the active event is meant to run, and the controls for running it.
// Everything shown is the server's evaluation (useFormatView); every change is a request, and
// the page redraws from the view that comes back. `layout` is the view in the address. See
// docs/design/format-graph.md.
function FormatEditor({ layout }) {
  const toast = useToast();
  // How the race on the feed is scored, listed first among the checks (session.scoringProblems).
  const liveProblems = useLiveScoringProblems();
  const { event, live, pilots, presets, templates, busy, loadError, act, actInTurn } = useFormatView();
  const { dry, playDry, leaveDry } = useDryRun(event, live);
  // What the side panel shows: { kind: "race", id }, { kind: "seat", draw, pilotId },
  // { kind: "node", id }, { kind: "session", id } (a frame), { kind: "history" } or
  // { kind: "templates" }. Nothing selected shows the checks.
  const [selected, setSelected] = useState(null);
  const navigate = useNavigate();
  const setLayout = (next) => {
    if (next !== layout) navigate(`/format/${next}`);
  };
  useEffect(() => rememberLayout(layout), [layout]);
  // Off whenever the page opens, so a stray drag on race day can't rewire anything.
  const [editing, setEditing] = useState(false);
  // A node the canvas should bring into view, e.g. from a check: { id, at }.
  const [focus, setFocus] = useState(null);
  const [duplicateAsk, setDuplicateAsk] = useState(null);
  // The node group open on the canvas, or null for the top level.
  const [scope, setScope] = useState(null);
  // A node opened from a link elsewhere, `/format?node=<id>`, such as the race bar's to where a
  // race's countdown is set: selected once the format has loaded, then dropped from the address.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedNode = searchParams.get("node");
  useEffect(() => {
    if (!linkedNode || !live) return;
    if (live.graph.nodes[linkedNode]) {
      setSelected({ kind: "node", id: linkedNode });
      setFocus({ id: linkedNode, at: Date.now() });
    }
    setSearchParams({}, { replace: true });
  }, [linkedNode, live, setSearchParams]);
  const mainRef = useRef(null);
  const dryBarRef = useRef(null);
  const followNext = useFollowNext(mainRef, dryBarRef, layout === "sessions");

  const standIns = dry?.view.dryRun.standIns;
  const names = useMemo(
    () => new Map([...pilots.map((p) => [p.id, p.nickname || p.name]), ...(standIns || []).map((s) => [s.pilotId, s.name])]),
    [pilots, standIns]
  );
  const pilotName = useCallback((id) => names.get(id) || `Pilot ${id}`, [names]);

  if (loadError && live === undefined) return <p className="p-4 text-sm text-destructive">Couldn't load the format: {loadError}</p>;
  if (event === undefined) return <p className="p-4 text-sm text-muted-foreground">Loading...</p>;
  if (!event) return <p className="p-4 text-sm text-muted-foreground">There's no active event. Choose one on the Events page.</p>;

  const base = `/api/events/${event.id}/format`;
  if (!live) {
    return (
      <TemplateForm
        event={event}
        pilots={pilots}
        presets={presets}
        templates={templates}
        busy={busy}
        onBuild={(source, entrants) => act(() => api.post(`${base}/template`, { ...source, params: { entrants } }), "Format built")}
      />
    );
  }

  const view = dry ? dry.view : live;
  // Nothing real changes during a dry run, so every live control is off.
  const locked = busy || Boolean(dry);
  const { slots } = view.evaluation.runningOrder;
  const selectedSlot = selected?.kind === "race" ? selected.id : null;
  const slot = selectedSlot && slots.find((s) => s.id === selectedSlot);
  const selectedPilot = selected?.kind === "seat" ? selected : null;
  const toggle = (next) => setSelected((cur) => (cur && JSON.stringify(cur) === JSON.stringify(next) ? null : next));
  // Each draw's line-ups show in the session of the groups they feed.
  const draws = Object.values(view.graph.nodes).filter((n) => n.type === "draw");
  const frameOfDraw = (draw) => {
    const feed = view.evaluation.nodes[draw.id].feeds[0];
    return feed ? (view.graph.frames || []).find((f) => (f.nodes || []).includes(feed.group))?.id : null;
  };
  const lineupPath = (feed, what) => `${base}/nodes/${feed.group}/lineups/${feed.lineup}/${what}`;
  const editLineups = (draw, edit, message) =>
    act(() => api.post(`${base}/nodes/${draw.id}/lineups`, { ...edit, baseVersion: view.version }), message);
  const lockedMessage = ({ lockResult: r }) =>
    r.locked ? `Locked ${r.locked} line-up${r.locked === 1 ? "" : "s"}` : "Nothing to lock: no line-up has all its pilots yet";
  const sessionFor = (frameId) => view.sessions.find((s) => s.frame === frameId);
  // A session's running controls, the same from its box on the Sessions view and its side panel.
  const sessionActions = (frameId) => {
    const session = sessionFor(frameId);
    return {
      onActivate: () => act(() => api.post(`/api/sessions/${session.sessionId}/activate`), `${session.name} is active`),
      onStop: (mode) => act(() => api.post(`${base}/frames/${frameId}/stop`, { mode }), `${session.name} will stop`),
      onResume: () => act(() => api.del(`${base}/frames/${frameId}/stop`), `${session.name} carries on`),
    };
  };
  const checks = [...liveProblems, ...view.evaluation.checks];
  const marks = checkTextsBySlot(view.evaluation.checks);
  const unpin = () => act(() => api.del(`${base}/next`), "Back in running order");
  // Count it as, from the race panel or a check: the race moves to the slot (Move…) and is picked
  // there, so a newer race joining it doesn't count in its place.
  const countAs = (key, heatId) =>
    act(async () => {
      await api.put(`/api/heats/${heatId}/slot`, { slotKey: key });
      return api.put(`${base}/slots/${key}/counting`, { heatId });
    }, "Race counted");
  const lineupsFor = (draw) => (
    <LineupsBlock
      key={draw.id}
      draw={draw}
      view={view}
      pilotName={pilotName}
      selectedPilot={selectedPilot?.draw === draw.id ? selectedPilot.pilotId : null}
      onSelectPilot={(pilotId) => toggle({ kind: "seat", draw: draw.id, pilotId })}
      onPick={(edit) => actInTurn((baseVersion) => api.post(`${base}/nodes/${draw.id}/lineups`, { ...edit, baseVersion }))}
      canPick={!dry}
      onLock={() => act(() => api.post(`${base}/nodes/${draw.id}/lock`), lockedMessage)}
      onClear={() => editLineups(draw, { action: "clear" }, "Hand changes undone")}
      onKeep={(feed) => act(() => api.post(lineupPath(feed, "keep")), "Kept as it was")}
      onUseNew={(feed) => act(() => api.post(lineupPath(feed, "use-new")), "Took the new line-up")}
      busy={locked}
    />
  );
  const selectedNode = selected?.kind === "node" ? view.graph.nodes[selected.id] : null;
  // A structural edit; the toast is the note the server wrote for the history. A settings field
  // shows its own change, so `quiet` leaves the toast for a refusal.
  const editStructure = (edit, { quiet = false } = {}) =>
    actInTurn((baseVersion) => api.post(`${base}/edits`, { ...edit, baseVersion }), (data) => (quiet ? null : data?.note));
  const editSetting = (edit) => editStructure(edit, { quiet: true });
  const moveNodes = (positions) => actInTurn(() => api.put(`${base}/layout`, { positions }));
  const showNode = (id) => {
    setLayout("canvas");
    setSelected({ kind: "node", id });
    setFocus({ id, at: Date.now() });
  };
  const startDry = () => {
    setEditing(false);
    playDry({ races: 0, rounds: 3 });
  };
  // A dry-run button: plays on, then keeps the race that runs next in view.
  const playOn = (params, then) => playDry(params, then).then((data) => data && followNext(data.evaluation.runningOrder.next));
  const toggleEditing = () => {
    if (!editing) setLayout("canvas");
    setEditing(!editing);
  };
  // A new session gets a name no other has, to be renamed in its settings, which open on it.
  const addSession = async () => {
    const taken = new Set(view.sessions.map((s) => s.name.toLowerCase()));
    let name = "New session";
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `New session ${i}`;
    const data = await editStructure({ op: "addSession", name });
    if (data?.edit?.frameId) setSelected({ kind: "session", id: data.edit.frameId });
  };

  // Split as the Events page is: the views under their tabs, and down the side the format itself
  // over the side panel.
  return (
    <div className="flex flex-col gap-2">
      {!dry && view.feedGap && <FeedGap gap={view.feedGap} busy={locked} onDismiss={() => act(() => api.del(`${base}/feed-gap`))} />}

      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main ref={mainRef} className="min-w-0 self-start rounded-lg bg-card">
          <ViewSwitch look="attached" label="Format" views={VIEWS} />
          {dry && (
            // Stuck to the top on a wide screen, so the buttons stay in reach of a race far down
            // the page; the side panel sticks in its own column. Too tall to stick on a phone.
            <div ref={dryBarRef} className="z-20 bg-card px-3 pb-2 pt-3 lg:sticky lg:top-0">
              <DryRunBar
                dryRun={dry.view.dryRun}
                slots={slots}
                next={view.evaluation.runningOrder.next}
                sessionName={(frameId) => sessionFor(frameId)?.name}
                onShowRace={(id) => setSelected({ kind: "race", id })}
                onNext={() => playOn({ ...dry, races: dry.races + 1 })}
                onRound={() => playOn(dry, "round")}
                onEnd={() => playOn(dry, "end")}
                onRestart={() => playOn({ ...dry, races: 0 })}
                onRounds={(rounds) => playDry({ ...dry, rounds })}
                // Another field is another event, so it plays from the start.
                onField={(field) => playDry({ ...dry, field, races: 0 })}
                onLeave={leaveDry}
              />
            </div>
          )}
          {layout === "canvas" ? (
            <div className={dry ? "pt-3" : ""}>
              <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading the canvas...</p>}>
                <FormatCanvas
                  view={view}
                  pilotName={pilotName}
                  selectedNode={selectedNode ? selectedNode.id : null}
                  onSelectNode={(id) => setSelected(id ? { kind: "node", id } : null)}
                  editing={editing && !dry}
                  onEdit={editStructure}
                  onMove={moveNodes}
                  onAddSession={addSession}
                  onSelectSession={(id) => toggle({ kind: "session", id })}
                  selectedSession={selected?.kind === "session" ? selected.id : null}
                  focus={focus}
                  duplicateAsk={duplicateAsk}
                  scope={scope}
                  onScope={setScope}
                />
              </Suspense>
            </div>
          ) : (view.graph.frames || [])
            .filter((f) => sessionFor(f.id))
            .map((frame) => (
                <SessionPanel
                  key={frame.id}
                  session={sessionFor(frame.id)}
                  slots={slots.filter((s) => s.frame === frame.id)}
                  repeats={view.evaluation.runningOrder.repeats}
                  marks={marks}
                  selected={selected?.kind === "session" && selected.id === frame.id}
                  onSelectSession={() => toggle({ kind: "session", id: frame.id })}
                  selectedSlot={selectedSlot}
                  onSelect={(id) => toggle({ kind: "race", id })}
                  {...sessionActions(frame.id)}
                  onUnpin={unpin}
                  busy={locked}
                >
                  {draws.filter((draw) => frameOfDraw(draw) === frame.id).map(lineupsFor)}
                </SessionPanel>
              ))}
        </main>
        {/* Scrolls on its own when taller than the screen, as it stays in view down a long page. */}
        <aside className="flex flex-col gap-4 self-start rounded-lg bg-card p-3 lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto">
          <FormatHeader
            event={event}
            view={view}
            checks={checks}
            selected={selected}
            onToggle={toggle}
            dry={Boolean(dry)}
            onDry={dry ? leaveDry : startDry}
            editing={editing}
            onEditing={toggleEditing}
            onChecks={() => setSelected(null)}
          />
          {selected?.kind === "history" ? (
            <HistoryPanel
              base={base}
              version={view.version}
              busy={locked}
              onRestore={(version) =>
                act(() => api.post(`${base}/versions/${version}/restore`, { baseVersion: view.version }), `Went back to version ${version}`)
              }
            />
          ) : selected?.kind === "templates" ? (
            <TemplatesPanel eventId={event.id} eventName={event.name} toast={toast} />
          ) : selected?.kind === "session" ? (
            <SessionOverview
              frameId={selected.id}
              view={view}
              editing={editing}
              onSelectNode={(id) => setSelected({ kind: "node", id })}
              {...sessionActions(selected.id)}
              onEdit={editSetting}
              onRemoved={() => setSelected(null)}
              busy={locked}
            />
          ) : selectedNode ? (
            <NodePanel
              nodeId={selectedNode.id}
              view={view}
              pilotName={pilotName}
              pilots={pilots}
              lineups={selectedNode.type === "draw" ? lineupsFor(selectedNode) : null}
              onSelectRace={(id) => setSelected({ kind: "race", id })}
              editing={editing}
              onEdit={editSetting}
              onRemove={() => editStructure({ op: "removeNode", node: selectedNode.id }).then((data) => data && setSelected(null))}
              onDuplicate={() => {
                setLayout("canvas");
                setDuplicateAsk({ ids: [selectedNode.id], at: Date.now() });
              }}
              onOpenGroup={(id) => {
                setLayout("canvas");
                setScope(id);
              }}
              onBracketSettings={(id) => {
                setScope(null);
                setSelected({ kind: "node", id });
              }}
              onUngroup={() => editStructure({ op: "ungroup", node: selectedNode.parent || selectedNode.id }).then((data) => data && setSelected(null))}
              busy={locked}
            />
          ) : selectedPilot && view.graph.nodes[selectedPilot.draw] ? (
            <SeatPanel
              draw={view.graph.nodes[selectedPilot.draw]}
              view={view}
              pilotId={selectedPilot.pilotId}
              pilotName={pilotName}
              onEdit={(edit, message) => editLineups(view.graph.nodes[selectedPilot.draw], edit, message)}
              busy={locked}
            />
          ) : slot ? (
            <RacePanel
              slot={slot}
              view={view}
              session={sessionFor(slot.frame)}
              pilotName={pilotName}
              onPin={(id) => act(() => api.put(`${base}/next`, { slot: id }), "Moved up to run next")}
              onUnpin={unpin}
              onAssign={countAs}
              onUnassign={(heatId) => act(() => api.del(`/api/heats/${heatId}/slot`), "Race taken out")}
              onCount={(key, heatId) => act(() => api.put(`${base}/slots/${key}/counting`, { heatId }), "Counts now")}
              onEnterResults={(key, body) =>
                act(() => api.post(`${base}/slots/${key}/races`, body), "Race typed in").then((data) => {
                  if (!data) throw new Error("The race wasn't saved.");
                })
              }
              madeUp={dry ? dry.view.dryRun.results[slot.id] || null : undefined}
              busy={locked}
            />
          ) : (
            <ChecksPanel
              checks={checks}
              nodes={view.graph.nodes}
              onShowNode={showNode}
              onDismiss={dry ? null : (check) => act(() => api.post(`${base}/checks/dismiss`, { code: check.code, subject: check.subject }), "Dismissed")}
              onCountAs={dry ? null : (check) => countAs(check.countAs.slot, check.countAs.heatId)}
              busy={locked}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

// The Format page at /format/sessions or /format/canvas; /format (or a view it doesn't know)
// opens the view last used, keeping the address's query (`?node=`).
export default function FormatPage() {
  const { layout } = useParams();
  const { search } = useLocation();
  if (!LAYOUTS.has(layout)) return <Navigate to={`/format/${readLayout()}${search}`} replace />;
  return (
    <ToastProvider>
      <AdminLayout active="format">
        <LiveScoringProvider>
          <FormatEditor layout={layout} />
        </LiveScoringProvider>
      </AdminLayout>
    </ToastProvider>
  );
}
