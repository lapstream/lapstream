// ProgramPage renders the Program tree and edit panel using live data; selection is via explicit Edit buttons.
// The tree is two tiers -- sessions, then the heats that belong to them. Rounds were
// flattened into a label on the heat; races attach to whichever session is active.
//
// A heat's identity is its session + round number + heat number (+ run, for a heat run
// twice) -- migration 31. The live feed and this page both find a heat by that key, so a heat
// created here for Round 3 Heat 2 is the one the feed's race lands on, and no live race can
// move it. Results are entered in the heat's accordion
// (HeatResultsPanel) as a typed-in result of the race of the format it fills, alongside the
// live capture rather than over it.
//
// Each part owns its own state (components/program/): a session block its round filter and
// open results, each editor its form. The page holds the tree and what is selected.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { Button } from "../../components/ui/button";
import { Eyebrow } from "../../components/ui/eyebrow";
import SessionBlock from "../../components/program/SessionBlock";
import SessionForm from "../../components/program/SessionForm";
import HeatForm from "../../components/program/HeatForm";
import { api } from "@/lib/api";

const NOTHING = { type: "", sessionId: "", heatId: "", isNew: false };

// ProgramPageContent renders the Program tree and the editor for what is selected in it.
function ProgramPageContent() {
  const [sessions, setSessions] = useState([]);
  const [activeEvent, setActiveEvent] = useState(null);
  const [selection, setSelection] = useState(NOTHING);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [activating, setActivating] = useState(false);
  const toast = useToast();

  // loadData fetches the active event and its sessions/heats; it resets selection on completion.
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const active = await api.get("/api/events/active");
      setActiveEvent(active);
      const eventId = active?.id;
      if (!eventId) {
        setSessions([]);
        setSelection(NOTHING);
        return;
      }

      const sessionList = (await api.get(`/api/sessions?eventId=${eventId}`)) || [];

      const sessionsWithHeats = await Promise.all(
        sessionList.map(async (session) => {
          const qs = new URLSearchParams();
          qs.set("sessionId", session.id);
          // A session whose heats fail to load shows none rather than blanking the tree.
          const heats = (await api.get(`/api/heats?${qs.toString()}`).catch(() => null)) || [];
          return { ...session, heats };
        })
      );

      setSessions(sessionsWithHeats);
      setSelection(NOTHING);
    } catch (err) {
      console.error(err);
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const clearSelection = () => setSelection(NOTHING);

  // Selecting what is already selected closes the editor.
  const toggleSelection = (next) =>
    setSelection((cur) =>
      cur.type === next.type && String(cur.sessionId) === String(next.sessionId) && String(cur.heatId) === String(next.heatId) && !cur.isNew
        ? NOTHING
        : next
    );

  const selectedSession = sessions.find((s) => String(s.id) === String(selection.sessionId)) || null;
  const selectedHeat = selection.heatId ? selectedSession?.heats.find((h) => String(h.id) === String(selection.heatId)) || null : null;

  // activateSession makes a session the one races attach to; only one is active per event.
  const activateSession = async (sessionId) => {
    if (!sessionId) return;
    setActivating(true);
    try {
      await api.post(`/api/sessions/${sessionId}/activate`);
      await loadData();
      toast("Session activated", "success");
    } catch (error) {
      console.error(error);
      toast(error.message, "error");
    } finally {
      setActivating(false);
    }
  };

  // After an editor saves: the tree again, and nothing selected.
  const afterSave = async () => {
    await loadData();
    clearSelection();
  };

  // deleteSelection removes a provided entity (or the current selection) after confirmation.
  //
  // The heat confirm names the heat and states what it holds, rather than a generic "Delete
  // this heat?" -- Edit and Delete sit right next to each other in the row, and a generic
  // confirm does nothing to catch a misclick on the wrong row before it is unrecoverable.
  const deleteSelection = async (target) => {
    const source = target && ["session", "heat"].includes(target.type) ? target : selection;
    if (!source.type || source.isNew) return;
    const sessionForDelete = sessions.find((s) => String(s.id) === String(source.sessionId)) || null;
    const heatForDelete =
      source.type === "heat"
        ? sessionForDelete?.heats?.find((h) => String(h.id) === String(source.heatId))
        : null;
    const sessionHeatCount = sessionForDelete?.heats?.length ?? sessionForDelete?.heatCount ?? 0;
    const heatDescriptor = heatForDelete
      ? `"${heatForDelete.label || heatForDelete.raceName || "Race"}"` +
        (heatForDelete.roundName ? ` (${heatForDelete.roundName})` : "") +
        ` in ${sessionForDelete?.name || "this session"} — ` +
        `${heatForDelete.pilots ?? heatForDelete.pilotCount ?? 0} pilot(s), ` +
        `${heatForDelete.laps ?? heatForDelete.lapCount ?? 0} lap(s)`
      : "this race";
    const confirmMessage =
      source.type === "heat"
        ? `Delete ${heatDescriptor}?\n\nThis deletes its lap and result data and cannot be undone.`
        : sessionHeatCount > 0
          ? `Delete this session and its ${sessionHeatCount} race${sessionHeatCount === 1 ? "" : "s"}? ` +
            "All lap and result data for those races will be lost. The active session cannot be deleted."
          : "Delete this session? The active session cannot be deleted.";
    if (!window.confirm(confirmMessage)) return;

    setDeleting(true);
    try {
      let endpoint = "";
      if (source.type === "session") {
        if (!source.sessionId) throw new Error("No session selected");
        endpoint = `/api/sessions/${source.sessionId}`;
      } else if (source.type === "heat") {
        if (!source.heatId) throw new Error("No race selected");
        endpoint = `/api/heats/${source.heatId}`;
      } else {
        throw new Error("Unsupported selection type");
      }

      await api.del(endpoint);

      await loadData();
      clearSelection();
      toast("Deleted", "success");
    } catch (error) {
      console.error(error);
      toast(error.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  const editorKey = `${selection.type}:${selection.sessionId}:${selection.heatId}:${selection.isNew}`;

  return (
    <AdminLayout active="format">
      <section className="grid grid-cols-[minmax(0,65fr)_minmax(0,35fr)] items-start gap-2">
        <aside className="max-h-[calc(100vh-76px)] min-w-[360px] overflow-y-auto rounded-lg bg-card">
          <div className="px-4 py-3">
            {/* Reached from the format's side column until it folds into Format
                (docs/ideas/program-into-format.md). */}
            <Link to="/format" className="mb-2 inline-block text-sm text-link hover:underline">
              ‹ Back to the format
            </Link>
            <Eyebrow>Program tree</Eyebrow>
            <p className="text-sm text-muted-foreground">
              Navigate sessions and races. New races attach to the active session. Open a race to
              see its results, where they came from and how old they are, or to enter them by
              hand.
            </p>
          </div>
          <div className="space-y-3 p-3">
            {sessions.map((session) => (
              <SessionBlock
                key={session.id}
                session={session}
                selection={selection}
                activating={activating}
                deleting={deleting}
                onActivate={() => activateSession(session.id)}
                onEdit={() => toggleSelection({ type: "session", sessionId: String(session.id), heatId: "", isNew: false })}
                onDelete={() => deleteSelection({ type: "session", sessionId: session.id })}
                onEditHeat={(heatId) => toggleSelection({ type: "heat", sessionId: String(session.id), heatId: String(heatId), isNew: false })}
                onDeleteHeat={(heatId) => deleteSelection({ type: "heat", sessionId: session.id, heatId })}
                onAddHeat={() => setSelection({ type: "heat", sessionId: String(session.id), heatId: "", isNew: true })}
                onReload={loadData}
              />
            ))}
            <Button size="sm" className="mx-auto flex" onClick={() => setSelection({ type: "session", sessionId: "", heatId: "", isNew: true })}>
              + Add session
            </Button>
            {!loading && !sessions.length && (
              <p className="text-sm text-faint-foreground">{activeEvent ? "No sessions yet." : "No active event."}</p>
            )}
          </div>
        </aside>

        <main className="sticky top-2.5 max-h-[calc(100vh-76px)] min-h-[320px] space-y-4 self-start overflow-y-auto rounded-lg bg-card p-4">
          {selection.type === "session" && (selection.isNew || selectedSession) ? (
            <SessionForm
              key={editorKey}
              session={selection.isNew ? null : selectedSession}
              eventId={activeEvent?.id}
              deleting={deleting}
              onSaved={afterSave}
              onCancel={clearSelection}
              onDelete={() => deleteSelection()}
              toast={toast}
            />
          ) : selection.type === "heat" && selectedSession ? (
            <HeatForm
              key={editorKey}
              heat={selection.isNew ? null : selectedHeat}
              session={selectedSession}
              sessions={sessions}
              eventId={activeEvent?.id}
              deleting={deleting}
              onSaved={afterSave}
              onCancel={clearSelection}
              onDelete={() => deleteSelection()}
              toast={toast}
            />
          ) : (
            <div className="min-h-[200px] space-y-4">
              <p className="text-sm text-faint-foreground">Select a session or race to edit details.</p>
            </div>
          )}
        </main>
      </section>
    </AdminLayout>
  );
}

// ProgramPage wraps the Program editor with ToastProvider so notifications render correctly.
export default function ProgramPage() {
  return (
    <ToastProvider>
      <ProgramPageContent />
    </ToastProvider>
  );
}
