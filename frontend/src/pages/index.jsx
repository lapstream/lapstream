import { useCallback, useEffect, useState } from "react";
import { ToastProvider } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import NoActiveEvent from "../../components/events/NoActiveEvent";
import { Card, CardContent } from "../../components/ui/card";
import RaceDayView from "../../components/dashboard/RaceDayView";
import NewerRelease from "../../components/dashboard/NewerRelease";
import NoEventsView from "../../components/dashboard/NoEventsView";
import SetupView from "../../components/dashboard/SetupView";
import useRaceData from "../../hooks/useRaceData";
import { api } from "@/lib/api";
import { isFeedSource } from "@/lib/raceBar";

// How often the summaries are read again: often enough that the page follows a change made on
// another page, or a race run, without a reload.
const EVERY_MS = 5000;

// The server's two summaries for the Dashboard, read now and every few seconds: whether the event
// is ready (`/api/readiness`) and how far it has got (`/api/event-progress`). `reload` reads both at
// once. A failed read keeps what was last read, and says so.
function useDashboard() {
  const [summary, setSummary] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(async () => {
    try {
      const [ready, made] = await Promise.all([api.get("/api/readiness"), api.get("/api/event-progress")]);
      setSummary(ready);
      setProgress(made);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, EVERY_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { summary, progress, error, reload };
}

// The Dashboard (docs/design/dashboard-and-navigation.md, "The Dashboard"): the
// steps to set the event up until its first race has run, then the day at a glance. The race
// itself is in the race bar, on every page.
function DashboardPage() {
  const { summary, progress, error, reload } = useDashboard();
  const normalized = useRaceData().data?.normalized;
  let body;
  if (!summary || !progress) {
    body = (
      <Card className="mb-2">
        <CardContent className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {error ? `Could not read the event: ${error}` : "Reading the event…"}
        </CardContent>
      </Card>
    );
  } else if (!summary.event && !summary.hasEvents) {
    body = <NoEventsView onDemo={reload} />;
  } else if (!summary.event) {
    body = (
      <Card className="mb-2">
        <CardContent className="text-sm text-muted-foreground">
          <NoActiveEvent />
        </CardContent>
      </Card>
    );
  } else if (progress.phase === "racing") {
    body = <RaceDayView summary={summary} progress={progress} normalized={normalized} ownTiming={!isFeedSource(normalized?.source?.type)} />;
  } else {
    body = <SetupView summary={summary} progress={progress} normalized={normalized} onDemo={reload} />;
  }
  return (
    <AdminLayout active="dashboard">
      <NewerRelease />
      {body}
    </AdminLayout>
  );
}

// Wrap the dashboard in the toast provider to enable notifications.
function DashboardPageWithToast() {
  return (
    <ToastProvider>
      <DashboardPage />
    </ToastProvider>
  );
}

export default DashboardPageWithToast;
