import { ToastProvider } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import { Card, CardContent } from "../../components/ui/card";
import SourcePanel from "../../components/timing/SourcePanel";
import TimerSetupPanel from "../../components/timing/TimerSetupPanel";
import useServerStatus from "../../hooks/useServerStatus";
import useSettings from "../../hooks/useSettings";
import useRaceControlTimers from "../../hooks/useRaceControlTimers";

// The settings this page edits: the source, each source's own, and race control's timers.
const SOURCE_FIELDS = [
  "sourceEnabled",
  "sourcePaused",
  "source",
  "raceFramePath",
  "raceFramePollMs",
  "raceFrameUrl",
  "raceFrameUrlPollMs",
  "replayPath",
  "replayPollMs",
  "mockUpdateMs",
  "mockSplitCount",
  "mockRaceLaps",
  "mockSeed",
  "raceControlTimers",
];

// Race control's first timer's setup, as the server lists it, once listed.
function FirstTimerSetup({ settings }) {
  const { list, error, setSetup } = useRaceControlTimers(settings.raceControlTimers);
  const running = settings.sourceEnabled && !settings.sourcePaused;
  const timer = list?.timers[0];
  if (error) return <p className="mb-2 text-sm text-destructive">Could not read race control's timers: {error}. Reload the page to try again.</p>;
  if (!timer) return null;
  return <TimerSetupPanel key={`${timer.key} ${running}`} timer={timer} measureMs={list.measureMs} running={running} onSetup={(setup) => setSetup(timer.key, setup)} />;
}

// The Timing page: the timing source (which, its settings, Start, Pause and Stop) and, while race
// control is the source, its timer's setup. Visited at the start of a race day and when a receiver
// gives trouble; the timer pill links here.
function TimingPage() {
  const { settings, error, edit, save } = useSettings(SOURCE_FIELDS);
  const status = useServerStatus();

  return (
    <AdminLayout active="timing">
      {settings ? (
        <>
          <SourcePanel settings={settings} edit={edit} save={save} status={status} />
          {settings.source === "race-control" && <FirstTimerSetup settings={settings} />}
        </>
      ) : (
        <Card className="mb-2">
          <CardContent className="text-sm">
            {error ? (
              <div className="text-destructive">Could not load the settings: {error}. Reload the page to try again.</div>
            ) : (
              <div className="text-muted-foreground">Loading settings…</div>
            )}
          </CardContent>
        </Card>
      )}
    </AdminLayout>
  );
}

// Wrap the page in the toast provider to enable notifications.
export default function TimingPageWithToast() {
  return (
    <ToastProvider>
      <TimingPage />
    </ToastProvider>
  );
}
