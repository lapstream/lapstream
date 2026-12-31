import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider } from "../../components/Toast";
import { Button } from "../../components/ui/button";
import { api } from "@/lib/api";
import SessionPanel from "../../components/format/SessionPanel";
import { checkTextsBySlot } from "../../components/format/SlotChip";
import { sessionBlocks } from "@/lib/raceRows";
import { setSectionOpen } from "../../components/format/openSections";
import { slotActions } from "../../components/format/slotActions";
import RacePanel from "../../components/format/RacePanel";
import ChecksPanel from "../../components/format/ChecksPanel";
import { LiveScoringProvider, useLiveScoringProblems } from "../../components/format/liveScoring";
import StartDiscipline from "../../components/format/StartDiscipline";
import StartFormat from "../../components/format/StartFormat";
import LibraryWindow from "../../components/format/LibraryWindow";
import useTemplateActions from "../../components/format/useTemplateActions";
import { ACTIVE_EVENT, addressOf, isEvent, openedBy } from "../../components/format/formatAddress";
import LastHandChange from "../../components/format/LastHandChange";
import LineupsBlock, { lineupsId, unfoldLineups } from "../../components/format/LineupsBlock";
import SeatPanel from "../../components/format/SeatPanel";
import HistoryPanel from "../../components/format/HistoryPanel";
import TurnoutsPanel from "../../components/format/TurnoutsPanel";
import NodePanel from "../../components/format/NodePanel";
import SessionOverview from "../../components/format/SessionOverview";
import DryRunBar from "../../components/format/DryRunBar";
import FormatHeader, { KIND_LOOK } from "../../components/format/FormatHeader";
import { ViewSwitch } from "../../components/ui/view-switch";
import FeedGap from "../../components/format/FeedGap";
import useFormatView from "../../components/format/useFormatView";
import useScoreAgain from "../../components/raceControl/ScoreAgain";
import useDryRun from "../../components/format/useDryRun";
import useFollowNext from "../../components/format/useFollowNext";

// Loaded on first use: every page shares one bundle, overlays included, and only this one
// needs React Flow.
const FormatCanvas = lazy(() => import("../../components/format/FormatCanvas"));

// The views of the format in the main area, each its own address (/format/canvas,
// /format/preview) on one page, so switching keeps the selection, a dry run and editing. The
// canvas, where the format is designed, comes first, and /format opens on it as every page opens
// on its first tab; Preview shows what it will run, and is where pilots are moved.
const LAYOUTS = new Set(["canvas", "preview"]);
// Their tabs, heading the main column they switch; the side column is the same under both. `search` is the address's
// query, which says which format is open.
const viewsOf = (search) => [
  [`/format/canvas${search}`, "Canvas"],
  [`/format/preview${search}`, "Preview"],
];

// The Format page: what an event is meant to run, designed on the canvas and shown on
// Preview; the active event's is run from Race control. A template or a built-in format opens here too, with made-up pilots
// in it. Everything shown is the server's evaluation
// (useFormatView); every change is a request, and the page redraws from the view that comes back.
// `layout` is the view in the address, and `asked` what it says is open (formatAddress.js). See docs/design/format-graph.md.
function FormatEditor({ layout, asked }) {
  // How the race on the feed is scored, listed first among the checks (session.scoringProblems).
  const liveProblems = useLiveScoringProblems();
  const { open, active, live, pilots, busy, loadError, act, actInTurn, refresh } = useFormatView({ asked, onRulesChanged: (groups) => scoreAgain.ask(groups) });
  const scoreAgain = useScoreAgain(open?.id, { onScored: refresh });
  const { dry, playDry, leaveDry } = useDryRun(open?.base, live);
  // What the side panel shows: { kind: "race", id }, { kind: "seat", draw, pilotId },
  // { kind: "node", id }, { kind: "session", id } (a frame), { kind: "history" } or { kind: "turnouts" }. Nothing selected shows the checks.
  const [selected, setSelected] = useState(null);
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const setLayout = (next) => {
    if (next !== layout) navigate(`/format/${next}${search}`);
  };
  // Off whenever the page opens, so a stray drag on race day can't rewire anything, but for a copy just made to be edited.
  const [editing, setEditing] = useState(Boolean(state?.isNewCopy));
  // The two turnouts asked for, kept while a node one of them names is looked at.
  const [turnouts, setTurnouts] = useState({});
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const { copyBuiltIn, openCopy, saveToLibrary } = useTemplateActions(layout);
  // A node the canvas should bring into view, e.g. from a check: { id, at }.
  const [focus, setFocus] = useState(null);
  const [duplicateAsk, setDuplicateAsk] = useState(null);
  // The draw whose line-ups Preview should scroll to, once it is showing them.
  const [lineupsAsked, setLineupsAsked] = useState(null);
  useEffect(() => {
    if (!lineupsAsked || layout !== "preview") return;
    document.getElementById(lineupsId(lineupsAsked))?.scrollIntoView({ block: "start" });
    setLineupsAsked(null);
  }, [lineupsAsked, layout]);
  // The key of the discipline being started from a format of its own.
  const [starting, setStarting] = useState(null);
  // The node group open on the canvas, or null for the top level.
  const [scope, setScope] = useState(null);
  // A node opened from a link elsewhere, `/format?node=<id>`, such as the race bar's to where a
  // race's countdown is set: selected once the format has loaded, then dropped from the address.
  // `&section=` unfolds that section of its settings, ready for Edit.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedNode = searchParams.get("node");
  const linkedSection = searchParams.get("section");
  useEffect(() => {
    if (!linkedNode || !live) return;
    if (live.graph.nodes[linkedNode]) {
      setSelected({ kind: "node", id: linkedNode });
      setFocus({ id: linkedNode, at: Date.now() });
      if (linkedSection) setSectionOpen(live.graph.nodes[linkedNode].type, linkedSection, true);
    }
    setSearchParams(
      (params) => {
        params.delete("node");
        params.delete("section");
        return params;
      },
      { replace: true }
    );
  }, [linkedNode, linkedSection, live, setSearchParams]);
  const mainRef = useRef(null);
  const dryBarRef = useRef(null);
  const followNext = useFollowNext(mainRef, dryBarRef, layout === "preview");

  const madeUpPilots = (dry?.view ?? live)?.madeUpPilots;
  const names = useMemo(
    () => new Map([...pilots.map((p) => [p.id, p.nickname || p.name]), ...(madeUpPilots ?? []).map((p) => [p.pilotId, p.name])]),
    [pilots, madeUpPilots]
  );
  const pilotName = useCallback((id) => names.get(id) || `Pilot ${id}`, [names]);

  if (loadError && live === undefined) return <p className="p-4 text-sm text-destructive">Couldn't load the format: {loadError}</p>;
  if (open === undefined) return <p className="p-4 text-sm text-muted-foreground">Loading...</p>;
  if (!open) return <p className="p-4 text-sm text-muted-foreground">There's no active event. Choose one on the Events page.</p>;

  const { base } = open;
  const isActive = open.kind === "active";
  // Pilots are moved, checks dismissed and disciplines started only in an event.
  const inEvent = isEvent(open);
  const { frame } = KIND_LOOK[open.kind];
  const library = isLibraryOpen && (
    <LibraryWindow
      first={inEvent ? null : `${open.kind}:${open.id}`}
      use={{
        label: "Open",
        run: (item) => {
          setIsLibraryOpen(false);
          navigate(addressOf(layout, item));
        },
      }}
      onCopied={openCopy}
      onRemoved={(item) => item.kind === open.kind && item.id === open.id && navigate(addressOf(layout, ACTIVE_EVENT))}
      onClose={() => {
        setIsLibraryOpen(false);
        // The one on screen may have been renamed.
        refresh();
      }}
    />
  );
  if (!live) {
    return (
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_340px]">
        {library}
        <main className={`min-w-0 self-start rounded-lg bg-card ${frame}`}>
          <StartFormat eventId={open.id} onBuild={(source) => act(() => api.post(`${base}/template`, source), "Format built")} />
        </main>
        <aside className="self-start rounded-lg bg-card p-3">
          <FormatHeader open={open} active={active} view={null} layout={layout} onLibrary={() => setIsLibraryOpen(true)} />
        </aside>
      </div>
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
  const editLineups = (draw, edit, message) =>
    act(() => api.post(`${base}/nodes/${draw.id}/lineups`, edit), message);
  const sessionFor = (frameId) => view.sessions.find((s) => s.frame === frameId);
  const checks = [...(isActive ? liveProblems : []), ...view.evaluation.checks];
  const marks = checkTextsBySlot(view.evaluation.checks);
  const slotChanges = slotActions(act, base);
  const lineupsFor = (draw) => (
    <LineupsBlock
      key={draw.id}
      draw={draw}
      view={view}
      pilotName={pilotName}
      selectedPilot={selectedPilot?.draw === draw.id ? selectedPilot.pilotId : null}
      onSelectPilot={(pilotId) => toggle({ kind: "seat", draw: draw.id, pilotId })}
      onPick={(edit) => actInTurn(() => api.post(`${base}/nodes/${draw.id}/lineups`, edit))}
      onClear={() => editLineups(draw, { action: "clear" }, "Hand changes cleared")}
      busy={locked}
      readOnly={Boolean(dry) || !inEvent}
      isActive={isActive}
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
  const showLineups = (id) => {
    setLayout("preview");
    unfoldLineups(id);
    setLineupsAsked(id);
  };
  const startDiscipline = async (source) => {
    const data = await actInTurn((baseVersion) => api.post(`${base}/template`, { ...source, baseVersion }), (answer) => answer?.note);
    if (!data) return null;
    setStarting(null);
    showNode(data.edit.nodeIds[0]);
    return data;
  };
  const startDry = (field = null) => {
    setEditing(false);
    playDry({ races: 0, rounds: 3, field });
  };
  // Real entrants are what a format is checked with once there are any.
  const isNobodyEntered = !live.entered.pilotIds.some((id) => id > 0);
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
      {scoreAgain.dialog}
      {library}
      {starting && <StartDiscipline discipline={view.entered.disciplines.find(({ key }) => key === starting)} eventId={open.id} onBuild={startDiscipline} onClose={() => setStarting(null)} />}
      {!dry && isActive && view.feedGap && <FeedGap gap={view.feedGap} busy={locked} onDismiss={() => act(() => api.del(`${base}/feed-gap`))} />}

      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main ref={mainRef} className={`min-w-0 self-start rounded-lg bg-card ${frame}`}>
          <ViewSwitch look="attached" label="Format" views={viewsOf(search)} />
          {dry && (
            // Stuck to the top on a wide screen, so the buttons stay in reach of a race far down
            // the page; the side panel sticks in its own column. Too tall to stick on a phone.
            <div ref={dryBarRef} className="z-20 bg-card px-3 pb-2 pt-3 lg:sticky lg:top-0">
              <DryRunBar
                inEvent={inEvent}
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
          ) : sessionBlocks(view.sessions).map((sessions) => {
              const isIn = (frameId) => sessions.some((session) => session.frame === frameId);
              return (
                <SessionPanel
                  key={sessions[0].frame}
                  sessions={sessions}
                  slots={slots.filter((s) => isIn(s.frame))}
                  repeats={view.evaluation.runningOrder.repeats}
                  marks={marks}
                  selected={selected?.kind === "session" ? selected.id : null}
                  onSelectSession={(id) => toggle({ kind: "session", id })}
                  selectedSlot={selectedSlot}
                  onSelect={(id) => toggle({ kind: "race", id })}
                >
                  {sessions.flatMap((session) => draws.filter((draw) => frameOfDraw(draw) === session.frame).map(lineupsFor))}
                </SessionPanel>
              );
            })}
        </main>
        <aside className="flex flex-col self-start rounded-lg bg-card lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)]">
          <div className="px-3 pt-3">
            <FormatHeader
              open={open}
              active={active}
              view={view}
              layout={layout}
              checks={checks}
              onHistory={() => toggle({ kind: "history" })}
              onLibrary={() => setIsLibraryOpen(true)}
              onSave={inEvent ? (name, replace) => saveToLibrary(open.id, name, replace) : null}
              onCopy={open.kind === "builtin" ? () => copyBuiltIn(open.id) : null}
              dry={Boolean(dry)}
              onDry={dry ? leaveDry : () => startDry()}
              editing={editing}
              onEditing={toggleEditing}
              onChecks={() => setSelected(null)}
            />
          </div>
          {/* Scrolls on its own when taller than the screen, as it stays in view down a long page. The header doesn't, or it
              would cut its menu off. */}
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3">
            {layout === "preview" && !dry && view.undo && (
              <LastHandChange change={view.undo} busy={locked} onUndo={() => act(() => api.post(`${base}/lineups/undo`, { step: view.undo.id }), "Undone")} />
            )}
            {selected?.kind === "history" ? (
              <HistoryPanel
                base={base}
                version={view.version}
                busy={locked}
                onRestore={(version) =>
                  act(() => api.post(`${base}/versions/${version}/restore`, { baseVersion: view.version }), `Went back to version ${version}`)
                }
              />
            ) : selected?.kind === "turnouts" && isNobodyEntered ? (
              <TurnoutsPanel base={base} version={live.version} sizes={turnouts} onSizes={setTurnouts} onDry={startDry} onShowNode={showNode} />
            ) : selected?.kind === "session" ? (
              <SessionOverview
                frameId={selected.id}
                view={view}
                editing={editing}
                onSelectNode={(id) => setSelected({ kind: "node", id })}
                onEdit={editSetting}
                onRemoved={() => setSelected(null)}
              />
            ) : selectedNode ? (
              <NodePanel
                nodeId={selectedNode.id}
                view={view}
                pilotName={pilotName}
                onShowLineups={showLineups}
                onSelectRace={(id) => setSelected({ kind: "race", id })}
                editing={editing}
                onEdit={editSetting}
                onRemove={() => editStructure({ op: "removeNode", node: selectedNode.id }).then((data) => data && setSelected(null))}
                onDuplicate={() => {
                  setLayout("canvas");
                  setDuplicateAsk({ ids: [selectedNode.id], at: Date.now() });
                }}
                onStart={setStarting}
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
                madeUp={dry ? dry.view.dryRun.results[slot.id] || null : undefined}
                isActive={isActive}
              />
            ) : (
              <>
                <ChecksPanel
                  checks={checks}
                  nodes={view.graph.nodes}
                  onShowNode={showNode}
                  onShowLineups={showLineups}
                  onDismiss={dry || !inEvent ? null : slotChanges.dismiss}
                  onCountAs={dry || !inEvent ? null : (check) => slotChanges.countAs(check.countAs.slot, check.countAs.heatId)}
                  isActive={isActive}
                  busy={locked}
                />
                {isNobodyEntered && (
                  <Button size="sm" className="self-start" onClick={() => setSelected({ kind: "turnouts" })} title="See how many races a small and a large turnout take, and what goes wrong at only one of them">
                    Try two turnouts
                  </Button>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// The Format page at /format/canvas or /format/preview; /format (or a view it doesn't know)
// opens the canvas, keeping the address's query: `?node=`, and what is open (formatAddress.js).
export default function FormatPage() {
  const { layout } = useParams();
  const { search } = useLocation();
  const asked = openedBy(search);
  if (!LAYOUTS.has(layout)) return <Navigate to={`/format/canvas${search}`} replace />;
  return (
    <ToastProvider>
      <AdminLayout active="format">
        <LiveScoringProvider>
          <FormatEditor key={`${asked.kind}:${asked.id}`} layout={layout} asked={asked} />
        </LiveScoringProvider>
      </AdminLayout>
    </ToastProvider>
  );
}
