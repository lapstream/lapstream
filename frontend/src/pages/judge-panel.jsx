import { useEffect, useMemo, useRef, useState } from "react";
import AdminLayout from "../../components/AdminLayout";
import useRaceData from "../../hooks/useRaceData";
import { ToastProvider, useToast } from "../../components/Toast";
import { Card, CardHeader, CardTitle, CardContent } from "../../components/ui/card";
import { ExperimentalTag } from "../../components/ui/experimental-tag";
import { FREQUENCY_PLACEHOLDER, formatFrequencyLabel } from "../../lib/frequencyCatalog";
import FlagCard from "../../components/judging/FlagCard";
import JudgingViews from "../../components/judging/JudgingViews";
import { Button } from "../../components/ui/button";
import { api } from "@/lib/api";
import { formatClock } from "@/lib/timeUtils";

// A single generic incident type while the reason picker is out of this UI. The
// judging_events.reason column and the head judge's decisions are untouched -- this
// is a UI simplification, not a data-model one, so per-reason flags can come back later
// without a migration.
const GENERIC_INCIDENT_REASON = "Incident";

// One of this judge's recent flags; a waiting one can be withdrawn.
const RecentFlagItem = ({ item, pilotName, isExpanded, onToggle, canWithdraw, onWithdraw, isWithdrawing }) => {
  const logged = item?.timestamp ? formatClock(item.timestamp) : "";
  return (
    <FlagCard
      item={item}
      title={pilotName}
      subtitle={logged}
      rows={[
        { key: "pilot", label: "Pilot", value: pilotName || "Unknown pilot" },
        logged ? { key: "flagged", label: "Logged", value: logged } : null,
      ]}
      open={isExpanded}
      onActivate={onToggle}
    >
      {canWithdraw && (
        <Button
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            onWithdraw();
          }}
          disabled={isWithdrawing}
        >
          {isWithdrawing ? "Withdrawing..." : "Withdraw"}
        </Button>
      )}
    </FlagCard>
  );
};

function JudgePanelContent() {
  const { data } = useRaceData();
  const toast = useToast();
  const normalized = data?.normalized || null;
  const judgingEnabled = !!normalized?.event?.judgingEnabled;
  const rawPilots = Array.isArray(normalized?.pilots) ? normalized.pilots : [];
  // `derived.displayOrder` is the same channel-position ordering (by video frequency,
  // ascending) the pilot-grid overlay uses -- reusing it here rather than re-deriving it
  // keeps the button layout consistent with the video wall instead of whatever order the
  // feed happens to list pilots in.
  const displayOrder = Array.isArray(normalized?.derived?.displayOrder) ? normalized.derived.displayOrder : null;
  const pilots = useMemo(() => {
    if (!displayOrder?.length) return rawPilots;
    const byId = new Map(rawPilots.map((pilot) => [String(pilot.id), pilot]));
    const ordered = displayOrder.map((id) => byId.get(String(id))).filter(Boolean);
    // Anything not in displayOrder (shouldn't normally happen) still gets a button rather
    // than silently disappearing.
    rawPilots.forEach((pilot) => {
      if (!displayOrder.includes(String(pilot.id))) ordered.push(pilot);
    });
    return ordered;
  }, [rawPilots, displayOrder]);
  // The flags this sign-in raised. A judge's feed holds only those; a head judge's holds
  // everyone's, each marked `mine` or not (server/services/feedView.js).
  const queueAll = Array.isArray(normalized?.derived?.judgingQueueAll)
    ? normalized.derived.judgingQueueAll.filter((flag) => flag.mine)
    : [];

  const [submittingPilotId, setSubmittingPilotId] = useState(null);
  const [withdrawingId, setWithdrawingId] = useState(null);
  const [expandedRecentFlagKey, setExpandedRecentFlagKey] = useState(null);
  const [showAllRecentFlags, setShowAllRecentFlags] = useState(false);


  const pilotMap = useMemo(() => new Map(pilots.map((pilot) => [String(pilot.id), pilot])), [pilots]);

  const feedReady = !!normalized;
  const nowTimestamp = Number(normalized?.clock?.now ?? Date.now());
  const canFlag = judgingEnabled && feedReady && pilots.length > 0;

  const recentFlags = queueAll.slice(-8).reverse();
  const displayedRecentFlags = showAllRecentFlags ? recentFlags : recentFlags.slice(0, 4);

  const submitIncident = async (pilot) => {
    const pilotId = Number(pilot?.id);
    if (!Number.isFinite(pilotId)) {
      toast("Pilot id is unavailable", "error");
      return;
    }
    // The click path also gets this for free from the button's `disabled` attribute, but
    // the keyboard shortcut below calls this directly, bypassing that -- guard here too so
    // a second keypress can't fire a second incident before the first request lands.
    if (submittingPilotId === pilotId) return;
    setSubmittingPilotId(pilotId);
    try {
      await api.post("/api/judging/flags", {
        pilotId,
        reason: GENERIC_INCIDENT_REASON,
        timestamp: Number.isFinite(nowTimestamp) ? nowTimestamp : Date.now(),
      });
      toast(`Incident logged: ${pilot?.name || `Pilot ${pilotId}`}`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSubmittingPilotId(null);
    }
  };

  // Numpad 1-6 as a hotkey per channel button, matching their on-screen order/badge.
  //
  // Deliberately keyed on `event.code`, not `event.key`: a numpad digit's `key` value
  // depends on NumLock (off, the same physical key reports "End"/"ArrowDown"/etc instead of
  // a digit), but `code` identifies the physical key ("Numpad1".."Numpad6") either way.
  // preventDefault on a match, since with NumLock off the browser's own default action for
  // that key (page scroll, etc.) would otherwise still fire alongside this. A held key's
  // auto-repeat is ignored: on a local network each request lands before the next repeat
  // (~30/s), so the in-flight guard alone let one held key raise dozens of flags.
  //
  // Refs rather than effect dependencies: this only needs to attach once, and reading the
  // latest pilots/canFlag/submitIncident through a ref avoids tearing the listener down and
  // rebuilding it on every feed tick (which is often, on a live race).
  const pilotsRef = useRef(pilots);
  useEffect(() => {
    pilotsRef.current = pilots;
  }, [pilots]);
  const canFlagRef = useRef(canFlag);
  useEffect(() => {
    canFlagRef.current = canFlag;
  }, [canFlag]);
  const submitIncidentRef = useRef(submitIncident);
  useEffect(() => {
    submitIncidentRef.current = submitIncident;
  });

  useEffect(() => {
    const NUMPAD_CODES = ["Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6"];
    function handleKeyDown(event) {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const index = NUMPAD_CODES.indexOf(event.code);
      if (index === -1) return;
      event.preventDefault();
      if (event.repeat || !canFlagRef.current) return;
      const pilot = pilotsRef.current[index];
      if (!pilot) return;
      submitIncidentRef.current(pilot);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const withdrawFlag = async (item) => {
    const id = Number(item?.id);
    if (!Number.isFinite(id)) return;
    setWithdrawingId(id);
    try {
      await api.post(`/api/judging/flags/${id}/withdraw`);
      toast("Incident withdrawn", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setWithdrawingId(null);
    }
  };

  return (
    <AdminLayout active="judging">
      <JudgingViews />
      <div className="space-y-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-xl">Judge Panel</CardTitle>
              <ExperimentalTag />
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {!normalized && (
              <div className="rounded-lg bg-muted px-4 py-3 text-xs text-faint-foreground">
                Waiting for feed data...
              </div>
            )}
            {normalized && !judgingEnabled && (
              <div className="rounded-lg bg-warn/[0.08] px-4 py-3 text-xs">
                No race of the active event&apos;s format is judged. The admin sets judging on a race group on the
                Format page.
              </div>
            )}
            {normalized && judgingEnabled && pilots.length === 0 && (
              <div className="rounded-lg bg-muted px-4 py-3 text-xs text-faint-foreground">
                No pilots in the current race yet.
              </div>
            )}
            {normalized && judgingEnabled && pilots.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {pilots.map((pilot, index) => {
                  const isSubmitting = submittingPilotId === Number(pilot.id);
                  // Channel is the primary, large label -- these buttons are meant to be
                  // matched against the video wall at a glance, and the channel is what's
                  // fixed/visible there, not whichever pilot currently holds it. Named band
                  // (e.g. "R1") when the frequency resolves to one, else the frequency
                  // itself in MHz -- the feed sends a number, never a band name.
                  const namedChannel = Number.isFinite(pilot.videoFrequency)
                    ? formatFrequencyLabel(pilot.videoFrequency)
                    : null;
                  const channelLabel =
                    namedChannel && namedChannel !== FREQUENCY_PLACEHOLDER
                      ? namedChannel
                      : Number.isFinite(pilot.videoFrequency)
                        ? `${pilot.videoFrequency} MHz`
                        : FREQUENCY_PLACEHOLDER;
                  // `nickname` is the canonical DB value; `name` already falls back through
                  // the timing system's callsign to its real name, so it earns a
                  // second line only when it actually differs from the nickname.
                  const nicknameLabel = pilot.nickname || pilot.name || `Pilot ${pilot.id}`;
                  const nameLabel = pilot.name && pilot.name !== nicknameLabel ? pilot.name : null;
                  // `pilot.color` is already resolved server-side (team colour if they have
                  // one, otherwise their channel colour -- see channelColor.js /
                  // enrichPilotsFromMap) so it's reused as-is rather than re-deriving channel
                  // colour here; a translucent tint over the existing dark card keeps text
                  // readable regardless of how light the channel hue is (e.g. YELLOW/WHITE).
                  const accent = pilot.color || null;
                  const hotkey = index < 6 ? index + 1 : null;
                  return (
                    <button
                      key={pilot.id}
                      type="button"
                      onClick={() => submitIncident(pilot)}
                      disabled={!canFlag || isSubmitting}
                      style={
                        accent
                          ? { borderColor: accent, backgroundColor: `${accent}2e` }
                          : undefined
                      }
                      className="relative flex flex-col items-center justify-center gap-1.5 rounded-lg bg-secondary px-4 py-10 text-center transition hover:brightness-125 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {hotkey && (
                        <span className="absolute left-2 top-2 font-mono text-[13px] text-faint-foreground">
                          {hotkey}
                        </span>
                      )}
                      <span className="font-cond text-4xl font-bold tracking-tight">{channelLabel}</span>
                      <span className="text-sm font-semibold">
                        {isSubmitting ? "Logging..." : nicknameLabel}
                      </span>
                      {!isSubmitting && nameLabel && (
                        <span className="text-xs text-muted-foreground">{nameLabel}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Incidents</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {displayedRecentFlags.length === 0 ? (
              <div className="rounded-lg bg-muted px-4 py-3 text-xs text-faint-foreground">
                No incidents logged yet.
              </div>
            ) : (
              displayedRecentFlags.map((item) => {
                const pilotName =
                  pilotMap.get(String(item?.pilotId || ""))?.name || `Pilot ${item?.pilotId ?? "N/A"}`;
                const statusValue = String(item?.status || "flagged").toLowerCase();
                // Only while it waits on the head judge: a decided flag is theirs.
                const canWithdraw = statusValue === "flagged";
                const isWithdrawing = Number(item?.id) === Number(withdrawingId);
                const itemKey = item?.id
                  ? String(item.id)
                  : `${item?.pilotId ?? "pilot"}-${item?.timestamp ?? "time"}`;
                const isExpanded = expandedRecentFlagKey === itemKey;
                return (
                  <RecentFlagItem
                    key={itemKey}
                    item={item}
                    pilotName={pilotName}
                    isExpanded={isExpanded}
                    onToggle={() =>
                      setExpandedRecentFlagKey((current) => (current === itemKey ? null : itemKey))
                    }
                    canWithdraw={canWithdraw}
                    onWithdraw={() => withdrawFlag(item)}
                    isWithdrawing={isWithdrawing}
                  />
                );
              })
            )}
            {recentFlags.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllRecentFlags((value) => !value)}
                className="text-xs text-link hover:underline"
              >
                {showAllRecentFlags ? "Show less" : "View all"}
              </button>
            )}
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}

function JudgePanelPage() {
  return (
    <ToastProvider>
      <JudgePanelContent />
    </ToastProvider>
  );
}

export default JudgePanelPage;
