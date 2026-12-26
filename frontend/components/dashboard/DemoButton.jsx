import { useState } from "react";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// Starts the demo (POST /api/demo): an event of its own, with twelve made-up pilots qualifying
// into one final, and race control on the virtual LapRF. `onStarted` runs once it has, for the
// page to read again what the demo changed. Shared by the Dashboard's big bar and the small button.
// The demo's timer is its own event's, so it changes no other event's timing.
export function useStartDemo(onStarted) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      await api.post("/api/demo");
      toast("The demo is ready: start the race from the bar above", "success");
      await onStarted();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return { start, busy };
}

// "Try the demo", beside the next step while the active event has no format.
export default function DemoButton({ onStarted }) {
  const { start, busy } = useStartDemo(onStarted);
  return (
    <Button size="lg" onClick={start} disabled={busy} title="An event of its own: twelve made-up pilots qualifying into one final, on a virtual LapRF">
      Try the demo
    </Button>
  );
}
