import { useState } from "react";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// "Try the demo", beside the next step while the active event has no format: one click makes an
// event of its own, with twelve made-up pilots qualifying into one final, and starts race control
// on the made-up LapRF (POST /api/demo). `onStarted` runs once it has, for the page to read again
// what the demo changed.
export default function DemoButton({ onStarted }) {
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

  return (
    <Button size="lg" onClick={start} disabled={busy} title="An event of its own: twelve made-up pilots qualifying into one final, on a made-up LapRF">
      Try the demo
    </Button>
  );
}
