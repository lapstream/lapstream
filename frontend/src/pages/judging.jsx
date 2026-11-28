import { useEffect, useMemo, useRef, useState } from "react";
import useRaceData from "../../hooks/useRaceData";
import AdminLayout from "../../components/AdminLayout";
import { Card, CardHeader, CardTitle, CardContent } from "../../components/ui/card";
import { ExperimentalTag } from "../../components/ui/experimental-tag";
import RecordingMarkerStrip from "../../components/RecordingMarkerStrip";
import DecisionPanel from "../../components/judging/DecisionPanel";
import FlagCard from "../../components/judging/FlagCard";
import JudgingViews from "../../components/judging/JudgingViews";
import { api } from "@/lib/api";
import { serverOrigin } from "@/lib/serverOrigin";
import { formatClock } from "@/lib/timeUtils";

// Translate recording status values into human-readable labels.
const recordingStatusLabel = (status) => {
  if (!status) return "No recording";
  const value = String(status).toLowerCase();
  if (value === "recording") return "Recording in progress";
  if (value === "complete") return "Ready";
  if (value === "failed") return "Failed";
  return value;
};

// URL for a race recording's video file, served range-aware for <video> seeking (see
// /media/race-recordings/:eventId/:fileName in server/routes/media.js).
const buildRecordingHref = (recording) => {
  if (!recording?.eventId || !recording?.fileName) return null;
  return `${serverOrigin()}/media/race-recordings/${recording.eventId}/${recording.fileName}`;
};

// A flag in the head judge's queue; selecting it opens its details and its recording.
const QueueItemCard = ({ item, pilotName, onSelect, isSelected }) => {
  const lapValue = Number(item?.lapIdx);
  const lapLabel = Number.isFinite(lapValue) ? `Lap ${lapValue}` : "Lap N/A";
  const reasonLabel = item?.reason ? String(item.reason) : "No reason";
  const timeLabel = item?.timestamp ? formatClock(item.timestamp) : "";
  return (
    <FlagCard
      item={item}
      title={`${pilotName} - ${lapLabel}`}
      subtitle={timeLabel ? `${reasonLabel} - ${timeLabel}` : reasonLabel}
      rows={[
        { key: "pilot", label: "Pilot/Lap", value: `${pilotName || "Unknown pilot"} - ${lapLabel}` },
        item?.reason ? { key: "reason", label: "Reason", value: String(item.reason) } : null,
        timeLabel ? { key: "time", label: "Flag time", value: timeLabel } : null,
        { key: "judge", label: "Judge", value: item?.createdBy || "Unknown" },
      ]}
      open={isSelected}
      onActivate={() => onSelect(item)}
      className={isSelected ? "shadow-[0_0_0_1px_var(--selected)]" : ""}
    />
  );
};
// Render the head judge queue view using the normalized feed snapshot.
function JudgingQueuePage() {
  const { data } = useRaceData();
  const normalized = data?.normalized || null;
  const judgingEnabled = !!normalized?.event?.judgingEnabled;
  // The feed publishes this oldest-first (raceStore/judging.js orders by createdAt ASC), so
  // newest-first for display is reversed here rather than upstream.
  // Newest first, not FIFO: once a flag is accepted/rejected it stays in this list, and a
  // busy heat means resolved flags would otherwise bury genuinely new ones at the bottom.
  const queueAllOldestFirst = Array.isArray(normalized?.derived?.judgingQueueAll)
    ? normalized.derived.judgingQueueAll
    : [];
  const queueAll = queueAllOldestFirst.slice().reverse();
  const [selectedId, setSelectedId] = useState(null);

  const pilotMap = useMemo(() => {
    const pilots = normalized?.pilots || [];
    return new Map(pilots.map((pilot) => [String(pilot.id), pilot]));
  }, [normalized?.pilots]);

  const selectedItem = useMemo(() => {
    if (selectedId === null || selectedId === undefined) return null;
    return queueAll.find((item) => Number(item?.id) === Number(selectedId)) || null;
  }, [queueAll, selectedId]);

  // The race recording the selected incident happened during, if any -- fetched on
  // selection since the queue payload only carries the id/offset (see buildJudgingQueueAll
  // in server/index.js), not the recording's file/duration.
  const [selectedRecording, setSelectedRecording] = useState(null);
  const [selectedRecordingState, setSelectedRecordingState] = useState("idle"); // idle|loading|ready|error
  const videoRef = useRef(null);

  useEffect(() => {
    const recordingId = selectedItem?.recordingId;
    setSelectedRecording(null);
    if (!recordingId) {
      setSelectedRecordingState("idle");
      return;
    }
    let aborted = false;
    setSelectedRecordingState("loading");
    (async () => {
      try {
        const recording = await api.get(`/api/recordings/${recordingId}`);
        if (aborted) return;
        setSelectedRecording(recording);
        setSelectedRecordingState("ready");
      } catch (_) {
        if (!aborted) setSelectedRecordingState("error");
      }
    })();
    return () => {
      aborted = true;
    };
  }, [selectedItem?.recordingId]);

  const selectedRecordingHref = buildRecordingHref(selectedRecording);
  const selectedRecordingDurationMs =
    Number.isFinite(selectedRecording?.startedAtMs) && Number.isFinite(selectedRecording?.endedAtMs)
      ? selectedRecording.endedAtMs - selectedRecording.startedAtMs
      : null;

  // Every marker logged during the same recording, not just the one selected in the queue
  // -- the strip is a timeline of the whole race, not a single-incident view.
  const markersForSelectedRecording = useMemo(() => {
    if (!selectedRecording?.id) return [];
    return queueAll
      .filter((item) => Number(item?.recordingId) === Number(selectedRecording.id))
      .map((item) => {
        const pilotName = pilotMap.get(String(item?.pilotId || ""))?.name || `Pilot ${item?.pilotId ?? "N/A"}`;
        return {
          id: item.id,
          offsetMs: item.markerOffsetMs,
          label: `${pilotName} - ${item.reason || "Flag"} @ ${formatClock(item.timestamp)}`,
          isSelected: Number(item.id) === Number(selectedItem?.id),
        };
      });
  }, [queueAll, selectedRecording?.id, selectedItem?.id, pilotMap]);

  const seekToOffsetMs = (offsetMs) => {
    if (videoRef.current && Number.isFinite(offsetMs)) {
      videoRef.current.currentTime = Math.max(0, offsetMs / 1000);
    }
  };

  // Jump to the selected incident's own moment whenever the selection changes, including
  // switching between two markers on the same already-loaded recording (a src change alone
  // wouldn't re-fire onLoadedMetadata for that case).
  useEffect(() => {
    if (Number.isFinite(selectedItem?.markerOffsetMs)) {
      seekToOffsetMs(selectedItem.markerOffsetMs);
    }
  }, [selectedItem?.id, selectedRecordingHref]);
  return (
    <AdminLayout active="judging">
      <JudgingViews />
      <div className="grid gap-2 lg:grid-cols-[minmax(0,0.5fr)_minmax(0,1.5fr)]">
        <Card className="flex max-h-[70vh] flex-col overflow-hidden">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Incident Queue (Newest First)</CardTitle>
              <ExperimentalTag />
            </div>
          </CardHeader>
          <CardContent className="flex-1 space-y-2 overflow-y-auto text-sm">
            {!judgingEnabled && (
              <div className="rounded-lg bg-warn/[0.08] px-4 py-3 text-xs">
                No race of the active event&apos;s format is judged. The admin sets judging on a race group on the Format page.
              </div>
            )}
            {!normalized && (
              <div className="rounded-lg bg-muted px-4 py-3 text-xs text-faint-foreground">
                Waiting for feed data...
              </div>
            )}
            {queueAll.length === 0 ? (
              <div className="rounded-lg bg-muted px-4 py-3 text-xs text-faint-foreground">
                No flags in the queue yet.
              </div>
            ) : (
              queueAll.map((item) => {
                const pilotName =
                  pilotMap.get(String(item?.pilotId || ""))?.name || `Pilot ${item?.pilotId ?? "N/A"}`;
                return (
                  <QueueItemCard
                    key={item.id || `${item.pilotId}-${item.lapIdx}-${item.timestamp}`}
                    item={item}
                    pilotName={pilotName}
                    isSelected={Number(selectedId) === Number(item?.id)}
                    onSelect={(selected) => {
                      const nextId = selected?.id ?? null;
                      setSelectedId((current) =>
                        Number(current) === Number(nextId) ? null : nextId
                      );
                    }}
                  />
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Incident Review</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {!selectedItem ? (
              <div className="rounded-lg bg-muted px-4 py-6 text-xs text-faint-foreground">
                Select a flag to load the race recording and decide it.
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,0.65fr)_minmax(0,0.35fr)]">
                <div className="space-y-3">
                  <div className="relative w-full overflow-hidden rounded-lg bg-black pt-[56.25%]">
                    {selectedRecordingHref && selectedRecordingState === "ready" ? (
                      <video
                        ref={videoRef}
                        src={selectedRecordingHref}
                        controls
                        preload="metadata"
                        playsInline
                        onLoadedMetadata={() => seekToOffsetMs(selectedItem?.markerOffsetMs)}
                        className="absolute inset-0 h-full w-full object-contain"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-faint-foreground">
                        {!selectedItem?.recordingId
                          ? "No recording was in progress when this flag was raised."
                          : selectedRecordingState === "error"
                          ? "Failed to load the recording."
                          : "Loading recording..."}
                      </div>
                    )}
                  </div>
                  <RecordingMarkerStrip
                    markers={markersForSelectedRecording}
                    durationMs={selectedRecordingDurationMs}
                    onSeek={seekToOffsetMs}
                  />
                  {selectedRecording?.status && (
                    <div className="text-[13px] text-faint-foreground">
                      Recording status: {recordingStatusLabel(selectedRecording.status)}
                      {selectedRecording.hadAbort ? " (had an aborted start)" : ""}
                    </div>
                  )}
                  {selectedRecording?.errorMessage && (
                    <div className="text-xs text-destructive">Recording error: {String(selectedRecording.errorMessage)}</div>
                  )}
                </div>
                <DecisionPanel
                  key={selectedItem.id}
                  flag={selectedItem}
                  pilotName={pilotMap.get(String(selectedItem.pilotId || ""))?.name || `Pilot ${selectedItem.pilotId ?? "N/A"}`}
                  flaggedAt={formatClock(selectedItem.timestamp)}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
}

export default JudgingQueuePage;

