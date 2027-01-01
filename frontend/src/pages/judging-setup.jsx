import { useEffect, useState } from "react";
import { ToastProvider, useToast } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import NoActiveEvent from "../../components/events/NoActiveEvent";
import { Card, CardHeader, CardTitle, CardContent } from "../../components/ui/card";
import { ExperimentalTag } from "../../components/ui/experimental-tag";
import JudgingViews from "../../components/judging/JudgingViews";
import PenaltyList from "../../components/judging/PenaltyList";
import RecordingPanel from "../../components/judging/RecordingPanel";
import useServerStatus from "../../hooks/useServerStatus";
import useSettings from "../../hooks/useSettings";
import { api } from "@/lib/api";

// The settings the recording card shows. It edits all but the ffmpeg path, which the server takes only as it
// already is.
const RECORDING_FIELDS = ["recordingEnabled", "recordingFfmpegPath", "recordingInputArgs", "recordingEncoder", "recordingPostRollSeconds"];

// Judging's setup, for the admin: the active event's penalty list, which the head judge gives
// from, and race recording, which only runs at a judged event. Whether a race is judged is set on
// its group, on the Format page.
function JudgingSetupPage() {
  const toast = useToast();
  const { settings, edit, save } = useSettings(RECORDING_FIELDS);
  // undefined until it loads; null when no event is active, as on a fresh install.
  const [event, setEvent] = useState(undefined);
  const status = useServerStatus();

  useEffect(() => {
    api
      .get("/api/events/active")
      .then(setEvent)
      .catch((err) => toast(err.message, "error"));
  }, [toast]);

  return (
    <AdminLayout active="judging">
      <JudgingViews />
      <Card className="mb-2">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Penalties</CardTitle>
            <ExperimentalTag />
          </div>
        </CardHeader>
        <CardContent className="max-w-3xl text-sm">
          {event ? (
            <>
              <p className="mb-3 text-muted-foreground">For this event, {event.name}.</p>
              <PenaltyList eventId={event.id} toast={toast} />
            </>
          ) : (
            <p className="text-muted-foreground">{event === null ? <NoActiveEvent /> : "Loading…"}</p>
          )}
        </CardContent>
      </Card>
      {settings && <RecordingPanel settings={settings} edit={edit} save={save} status={status} />}
    </AdminLayout>
  );
}

// Wrap the page in the toast provider to enable notifications.
export default function JudgingSetupPageWithToast() {
  return (
    <ToastProvider>
      <JudgingSetupPage />
    </ToastProvider>
  );
}
