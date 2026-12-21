import { useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// When a receiver's background was measured, in words: "3 minutes ago", or that the virtual
// LapRF knows its own, or that it hasn't been measured.
function measuredText({ background, measuredAtMs }, now) {
  if (measuredAtMs === null) return background === null ? "Not measured" : "Its own, known";
  const minutes = Math.floor((now - measuredAtMs) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  return new Date(measuredAtMs).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}

// Each receiver in use or not, and its value for each of `fields` as typed, blank for none, from
// the setup the server has.
const typedOf = (setup, fields) =>
  setup.timerSlots.map((timerSlot) => ({
    inUse: timerSlot.inUse,
    ...Object.fromEntries(fields.map(({ name }) => [name, timerSlot[name] === null ? "" : String(timerSlot[name])])),
  }));

// What `typed` saves as: a blank left blank where `fields` allow it, the rest as numbers, which the
// server checks against the same fields.
const savedOf = (typed, fields) =>
  typed.map((row) => ({
    inUse: row.inUse,
    ...Object.fromEntries(fields.map(({ name, blank }) => [name, blank !== null && row[name].trim() === "" ? null : Number(row[name])])),
  }));

// One number box in the table, for receiver `idx`'s `field` (one of the timer's receiverFields) of
// `typed`.
function NumberCell({ idx, field, typed, onType, disabled }) {
  return (
    <td className="py-1 pr-3">
      <input
        type="number"
        min={field.lowest}
        max={field.highest}
        aria-label={`Receiver ${idx + 1}'s ${field.label.toLowerCase()}`}
        placeholder={field.blank ?? undefined}
        value={typed[idx][field.name]}
        onChange={(e) => onType(idx, field.name, e.target.value)}
        disabled={disabled}
        className={cn(inputClass, "w-32")}
      />
    </td>
  );
}

// Every receiver of `setup`: in use or not, its value for each of `fields` as `typed` (changed
// through `onType(idx, field, value)`), and its background with when it was measured. One out of
// use is dimmed.
function TimerSlotTable({ setup, fields, typed, onType, disabled }) {
  const now = Date.now();
  const cell = { typed, onType, disabled };
  return (
    <div className="overflow-x-auto">
      <table className="text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-1 pr-3 font-normal">Receiver</th>
            <th className="py-1 pr-3 font-normal">In use</th>
            {fields.map((field) => (
              <th key={field.name} className="py-1 pr-3 font-normal">
                {field.label}
              </th>
            ))}
            <th className="py-1 pr-3 text-right font-normal">Background</th>
            <th className="py-1 font-normal">Measured</th>
          </tr>
        </thead>
        <tbody>
          {setup.timerSlots.map((timerSlot, idx) => (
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
              {fields.map((field) => (
                <NumberCell key={field.name} idx={idx} field={field} {...cell} />
              ))}
              <td className="py-1 pr-3 text-right font-mono">{timerSlot.background ?? "–"}</td>
              <td className="py-1 text-muted-foreground">{measuredText(timerSlot, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The notes beside the receiver table.
function SetupNotes() {
  return (
    <ul className="flex flex-[1_1_320px] list-disc flex-col gap-1.5 pl-5 text-[13px] leading-normal text-faint-foreground">
      <li>Every race starts each receiver at its default threshold; a change on the Race control page lasts that race only.</li>
      <li>
        A receiver giving trouble, for pilot after pilot: untick In use, and seats skip it (seat n takes the nth receiver in use). Mid-race, move the pilot onto a spare from their lane on the Race
        control page instead.
      </li>
      <li>Switch every video transmitter off before measuring: one left on reads as its receiver&apos;s background. One switched on or carried past while measuring is caught, and the measurement refused.</li>
      <li>A blank gain leaves the timer&apos;s own. A gain set and then cleared stays on the timer until it&apos;s switched off.</li>
      <li>Nothing here can change while a race is counting down or racing. A race staged is staged again, so it starts at what you save.</li>
    </ul>
  );
}

// Race control's timer setup (docs/design/race-control.md, "The timer's setup"), in the selected
// timer's settings on the Timing page: each receiver in use or not (one giving trouble set aside,
// and seats skip it), the fields its type sets it with (the timer's `receiverFields`, a LapRF's
// gain and default threshold), set and saved together, and its background, measured with every
// transmitter off. `timer` is the timer as the server lists it (useRaceControlTimers), its setup
// the saved one, shown read only until race control is `running`, as the receivers are set over
// the timer's connection. It saves through race control's own route, so race control keeps
// running and a staged race stays staged, and hands the setup answered to `onSetup(setup)`. A
// change is refused while a race is counting down or racing, and the server's reason shown. Give
// it a key that changes with `running`, so what was typed goes when race control stops.
export default function TimerSetupPanel({ timer, measureMs, running, onSetup }) {
  const toast = useToast();
  const fields = timer.timerSlotFields;
  const [typed, setTyped] = useState(() => typedOf(timer.setup, fields));
  const [busy, setBusy] = useState(null);

  const saved = typedOf(timer.setup, fields);
  const dirty = typed.some((row, idx) => Object.keys(row).some((field) => row[field] !== saved[idx][field]));
  const onType = (idx, field, value) => setTyped((rows) => rows.map((row, at) => (at === idx ? { ...row, [field]: value } : row)));

  // Runs one call to the timer's setup, `what` naming it while it runs, and takes the setup it
  // answers with; `retype` also takes what it has in use and its fields over what is set on the
  // page.
  const act = async (what, call, { done, retype }) => {
    setBusy(what);
    try {
      const next = { timerSlots: (await call()).timerSlots };
      onSetup(next);
      if (retype) setTyped(typedOf(next, fields));
      toast(done, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    act("saving", () => api.put("/api/race-control/timer", { timerSlots: savedOf(typed, fields) }), { done: "Timer setup saved", retype: true });
  // Anything set but not saved is kept.
  const measure = () => act("measuring", () => api.post("/api/race-control/timer/backgrounds"), { done: "Backgrounds measured", retype: false });

  return (
    <div className="flex flex-wrap gap-x-8 gap-y-5 text-sm">
      <div className="flex-[0_1_auto] space-y-3">
        {!running && <p className="text-muted-foreground">Start race control to set its timer up: the receivers are set while it&apos;s connected.</p>}
        <TimerSlotTable setup={timer.setup} fields={fields} typed={typed} onType={onType} disabled={!running || busy !== null} />
        {running && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button tone={dirty ? "primary" : "plain"} onClick={save} disabled={!dirty || busy !== null}>
              {busy === "saving" ? "Saving…" : "Save"}
            </Button>
            <Button onClick={measure} disabled={busy !== null}>
              {busy === "measuring" ? `Measuring for ${measureMs / 1000} s…` : "Measure backgrounds"}
            </Button>
          </div>
        )}
      </div>
      <SetupNotes />
    </div>
  );
}
