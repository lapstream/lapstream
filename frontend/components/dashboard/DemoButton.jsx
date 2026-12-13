import { useState } from "react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// Starts the demo (POST /api/demo): an event of its own, with twelve made-up pilots qualifying
// into one final, and race control on the virtual LapRF. `onStarted` runs once it has, for the
// page to read again what the demo changed. Shared by the Dashboard's big bar and the small button.
// The demo never replaces a timing choice unasked: GET /api/demo says first what it would switch,
// held in `asking` until the admin agrees (`agree`) or not (`cancel`), or why it can't now.
export function useStartDemo(onStarted) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(null);

  // Runs `act` with the buttons busy, and shows what refuses it.
  const guarded = (act) => async () => {
    setBusy(true);
    try {
      await act();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const run = async (body) => {
    await api.post("/api/demo", body);
    setAsking(null);
    toast("The demo is ready: start the race from the bar above", "success");
    await onStarted();
  };

  const start = guarded(async () => {
    const { refused, switches } = await api.get("/api/demo");
    if (refused) throw new Error(refused);
    if (switches) setAsking(switches);
    else await run({});
  });

  return { start, busy, asking, agree: guarded(() => run({ switchTiming: true })), cancel: () => setAsking(null) };
}

// Asks before the demo replaces the timing chosen, in the server's words for what it switches.
export function DemoSwitchDialog({ asking, agree, cancel, busy }) {
  if (!asking) return null;
  return (
    <Dialog
      title="Switch the timing for the demo?"
      onClose={cancel}
      footer={
        <>
          <Button onClick={cancel}>Cancel</Button>
          <Button tone="primary" onClick={agree} disabled={busy}>
            Switch and try the demo
          </Button>
        </>
      }
    >
      <p>{asking}.</p>
      <p className="mt-2 text-sm text-muted-foreground">You can switch back on the Timing page afterwards.</p>
    </Dialog>
  );
}

// "Try the demo", beside the next step while the active event has no format.
export default function DemoButton({ onStarted }) {
  const demo = useStartDemo(onStarted);
  return (
    <>
      <Button size="lg" onClick={demo.start} disabled={demo.busy} title="An event of its own: twelve made-up pilots qualifying into one final, on a virtual LapRF">
        Try the demo
      </Button>
      <DemoSwitchDialog {...demo} />
    </>
  );
}
