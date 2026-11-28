import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// The panel's id, which the timer pill's details link to.
export const TIMER_SETUP_ID = "timer-setup";

// When a receiver's background was measured, in words: "3 minutes ago", or that the made-up
// timer knows its own, or that it hasn't been measured.
function measuredText({ background, measuredAtMs }, now) {
  if (measuredAtMs === null) return background === null ? "Not measured" : "Its own, known";
  const minutes = Math.floor((now - measuredAtMs) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  return new Date(measuredAtMs).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}

// Each receiver in use or not, and its gain and default threshold as typed, from the setup the
// server has.
const typedOf = (setup) => setup.receivers.map(({ inUse, gain, threshold }) => ({ inUse, gain: gain === null ? "" : String(gain), threshold: String(threshold) }));

// One number box in the table, for receiver `idx`'s `field` of `typed`.
function NumberCell({ idx, field, label, min, max, placeholder, typed, onType, disabled }) {
  return (
    <td className="py-1 pr-3">
      <input
        type="number"
        min={min}
        max={max}
        aria-label={`Receiver ${idx + 1}'s ${label}`}
        placeholder={placeholder}
        value={typed[idx][field]}
        onChange={(e) => onType(idx, field, e.target.value)}
        disabled={disabled}
        className={cn(inputClass, "w-32")}
      />
    </td>
  );
}

// Every receiver of `setup`: in use or not, its gain and default threshold as `typed` (changed
// through `onType(idx, field, value)`), and its background with when it was measured. One out of
// use is dimmed.
function ReceiverTable({ setup, typed, onType, disabled }) {
  const now = Date.now();
  const cell = { typed, onType, disabled };
  return (
    <div className="overflow-x-auto">
      <table className="text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-1 pr-3 font-normal">Receiver</th>
            <th className="py-1 pr-3 font-normal">In use</th>
            <th className="py-1 pr-3 font-normal">Gain</th>
            <th className="py-1 pr-3 font-normal">Default threshold</th>
            <th className="py-1 pr-3 text-right font-normal">Background</th>
            <th className="py-1 font-normal">Measured</th>
          </tr>
        </thead>
        <tbody>
          {setup.receivers.map((receiver, idx) => (
            <tr key={idx} className={cn(!typed[idx].inUse && "opacity-50")}>
              <td className="py-1 pr-3 font-mono">{idx + 1}</td>
              <td className="py-1 pr-3">
                <input
                  type="checkbox"
                  aria-label={`Receiver ${idx + 1} in use`}
                  checked={typed[idx].inUse}
                  onChange={(e) => onType(idx, "inUse", e.target.checked)}
                  disabled={disabled}
                  className="h-4 w-4 accent-primary"
                />
              </td>
              <NumberCell idx={idx} field="gain" label="gain" min="0" max="63" placeholder="Timer's own" {...cell} />
              <NumberCell idx={idx} field="threshold" label="default threshold" min="100" max="3000" {...cell} />
              <td className="py-1 pr-3 text-right font-mono">{receiver.background ?? "–"}</td>
              <td className="py-1 text-muted-foreground">{measuredText(receiver, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Race control's timer setup (docs/design/race-control.md, "The timer's setup"), below the source
// panel while race control is the source: each receiver in use or not (one giving trouble set
// aside, and seats skip it), its gain and default threshold, set and saved together, and its
// background, measured with every transmitter off. It saves through race control's own route, so
// race control keeps running and a staged race stays staged. The setup is read from the timer's
// connection, so it needs race control `running`. A change is refused while a race is counting down
// or racing, and the server's reason shown.
export default function TimerSetupPanel({ running }) {
  const toast = useToast();
  const location = useLocation();
  const [setup, setSetup] = useState(null);
  const [typed, setTyped] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    setSetup(null);
    setProblem(null);
    if (!running) return undefined;
    let live = true;
    api
      .get("/api/race-control/timer")
      .then((next) => {
        if (!live) return;
        setSetup(next);
        setTyped(typedOf(next));
      })
      .catch((err) => live && setProblem(err.message));
    return () => {
      live = false;
    };
  }, [running]);

  // Opened from the timer pill's link: brought into view once there is something to show.
  useEffect(() => {
    if (location.hash === `#${TIMER_SETUP_ID}` && setup) document.getElementById(TIMER_SETUP_ID)?.scrollIntoView({ block: "start" });
  }, [location.hash, setup]);

  const saved = setup && typedOf(setup);
  const dirty = setup && typed.some((row, idx) => row.inUse !== saved[idx].inUse || row.gain !== saved[idx].gain || row.threshold !== saved[idx].threshold);
  const onType = (idx, field, value) => setTyped((rows) => rows.map((row, at) => (at === idx ? { ...row, [field]: value } : row)));

  // Runs one call to the timer's setup, `what` naming it while it runs, and takes the setup it
  // answers with; `retype` also takes what it has in use, its gains and thresholds over what is
  // set on the page.
  const act = async (what, call, { done, retype }) => {
    setBusy(what);
    try {
      const next = await call();
      setSetup(next);
      if (retype) setTyped(typedOf(next));
      toast(done, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    act(
      "saving",
      () => api.put("/api/race-control/timer", { receivers: typed.map(({ inUse, gain, threshold }) => ({ inUse, gain: gain.trim() === "" ? null : Number(gain), threshold: Number(threshold) })) }),
      { done: "Timer setup saved", retype: true }
    );
  // Anything set but not saved is kept.
  const measure = () => act("measuring", () => api.post("/api/race-control/timer/backgrounds"), { done: "Backgrounds measured", retype: false });

  return (
    <Card id={TIMER_SETUP_ID} className="mb-2 scroll-mt-4">
      <CardHeader>
        <CardTitle>Timer setup</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!running && <p className="text-muted-foreground">Start race control to set its timer up: the receivers are read and set while it's connected.</p>}
        {running && !setup && <p className={problem ? "text-destructive" : "text-muted-foreground"}>{problem ?? "Reading the timer's setup…"}</p>}
        {running && setup && (
          <>
            <p className="text-[13px] text-faint-foreground">
              {setup.name}. Every race starts each receiver at its default threshold; a change on the Race control page lasts that race only.
            </p>
            <ReceiverTable setup={setup} typed={typed} onType={onType} disabled={busy !== null} />
            <div className="flex flex-wrap items-center gap-3">
              <Button tone={dirty ? "primary" : "plain"} onClick={save} disabled={!dirty || busy !== null}>
                {busy === "saving" ? "Saving…" : "Save"}
              </Button>
              <Button onClick={measure} disabled={busy !== null}>
                {busy === "measuring" ? `Measuring for ${setup.measureMs / 1000} s…` : "Measure backgrounds"}
              </Button>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-faint-foreground">
              <li>
                A receiver giving trouble, for pilot after pilot: untick In use, and seats skip it (seat n takes the nth receiver in use). Mid-race, move the pilot onto a spare from their lane on the
                Race control page instead.
              </li>
              <li>Switch every video transmitter off before measuring: one left on reads as its receiver's background. One switched on or carried past while measuring is caught, and the measurement refused.</li>
              <li>A blank gain leaves the timer's own. A gain set and then cleared stays on the timer until it's switched off.</li>
              <li>Nothing here can change while a race is counting down or racing. A race staged is staged again, so it starts at what you save.</li>
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
