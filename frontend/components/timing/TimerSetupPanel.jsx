import { useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// When a timer slot's background was measured, in words: "3 minutes ago", or that the virtual
// LapRF knows its own, or that it hasn't been measured.
function measuredText({ background, measuredAtMs }, now) {
  if (measuredAtMs === null) return background === null ? "Not measured" : "Its own, known";
  const minutes = Math.floor((now - measuredAtMs) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  return new Date(measuredAtMs).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}

// An entry's value for each of `fields` as typed, blank for none.
const typedValues = (entry, fields) => Object.fromEntries(fields.map(({ name }) => [name, entry[name] === null ? "" : String(entry[name])]));

// Each timer slot in use or not and its value for each of the timer's timer-slot fields, each
// receiver's for its receiver fields, and the whole timer's for its own, as typed, from the setup
// the server has. The whole timer's are a list of one, so every field is found by its list and
// index.
const typedOf = (setup, fields) => ({
  timerSlots: setup.timerSlots.map((timerSlot) => ({ inUse: timerSlot.inUse, ...typedValues(timerSlot, fields.timerSlot) })),
  receivers: setup.receivers.map((receiver) => typedValues(receiver, fields.receiver)),
  timer: [typedValues(setup, fields.timer)],
});

// What a typed entry saves as: a blank left blank where `fields` allow it, a choice as it is, and the
// rest as numbers, which the server checks against the same fields.
const savedValue = (typed, { blank, options }) => (blank !== null && typed.trim() === "" ? null : options ? typed : Number(typed));
const savedValues = (row, fields) => Object.fromEntries(fields.map((field) => [field.name, savedValue(row[field.name], field)]));

const savedOf = (typed, fields) => ({
  timerSlots: typed.timerSlots.map((row) => ({ inUse: row.inUse, ...savedValues(row, fields.timerSlot) })),
  receivers: typed.receivers.map((row) => savedValues(row, fields.receiver)),
  ...savedValues(typed.timer[0], fields.timer),
});

// One choice, for a `field` with options, as NumberInput is for a number.
function ChoiceInput({ list, idx, named, field, typed, onType, disabled }) {
  return (
    <select aria-label={named} value={typed[list][idx][field.name]} onChange={(e) => onType(list, idx, field.name, e.target.value)} disabled={disabled} className={cn(inputClass, "w-auto")}>
      {field.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

// Whether `field` is one the timer sets itself, as `typed` has it: a level, on a timer left to set its own.
const isTimers = (field, typed) => field.forManualLevels === true && typed.timer[0].levelsSetBy === "timer";

// One number box, for `field` of the entry `idx` of `typed[list]`: a timer slot, a receiver or
// the whole timer. `named` is what a screen reader calls it.
function NumberInput({ list, idx, named, field, typed, onType, disabled }) {
  return (
    <input
      type="number"
      min={field.lowest}
      max={field.highest}
      aria-label={named}
      placeholder={field.blank ?? undefined}
      value={typed[list][idx][field.name]}
      onChange={(e) => onType(list, idx, field.name, e.target.value)}
      disabled={disabled || isTimers(field, typed)}
      className={cn(inputClass, "w-32")}
    />
  );
}

// One number box in the table, for an entry `named` "Timer slot 3" or "Receiver 3".
function NumberCell({ named, field, ...input }) {
  return (
    <td className="py-1 pr-3">
      <NumberInput named={`${named}'s ${field.label.toLowerCase()}`} field={field} {...input} />
    </td>
  );
}

// The fields set for the whole timer, above the timer slot table (docs/design/timing-page.md, 18):
// `entries`, each a field and its list, its one receiver's on a timer with one receiver for every
// timer slot, as FPVGate has, and the timer's own.
function WholeTimer({ entries, typed, onType, disabled }) {
  const input = { idx: 0, typed, onType, disabled };
  return (
    <fieldset className="flex flex-wrap items-end gap-x-5 gap-y-2">
      <legend className="mb-1.5 text-[13px] text-faint-foreground">For the whole timer</legend>
      {entries.map(({ list, field }) => (
        <label key={field.name} className="space-y-1 text-[13px]">
          <span className="block">{field.label}</span>
          {field.options ? (
            <ChoiceInput list={list} named={`The timer's ${field.label.toLowerCase()}`} field={field} {...input} />
          ) : (
            <NumberInput list={list} named={`The timer's ${field.label.toLowerCase()}`} field={field} {...input} />
          )}
        </label>
      ))}
    </fieldset>
  );
}

// Every timer slot of `setup`, a row each: in use or not, its receiver's value for each of
// `fields.receiver` and its own for each of the timer-slot fields, as `typed` (changed through
// `onType(list, idx, field, value)`), and its background with when it was measured. One out of
// use is dimmed. Each row's receiver is its own, as a LapRF's timer slots have; a timer with one
// receiver for them all sets it above, so gives no receiver fields here.
function TimerSlotTable({ setup, fields, typed, onType, disabled }) {
  const now = Date.now();
  const cell = { typed, onType, disabled };
  const columns = [...fields.receiver, ...fields.timerSlot];
  return (
    <div className="overflow-x-auto">
      <table className="text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-1 pr-3 font-normal">Timer slot</th>
            <th className="py-1 pr-3 font-normal">In use</th>
            {columns.map((field) => (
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
            <tr key={idx} className={cn(!typed.timerSlots[idx].inUse && "opacity-50")}>
              <td className="py-1 pr-3 font-mono">{idx + 1}</td>
              <td className="py-1 pr-3">
                <input
                  type="checkbox"
                  aria-label={`Timer slot ${idx + 1} in use`}
                  checked={typed.timerSlots[idx].inUse}
                  onChange={(e) => onType("timerSlots", idx, "inUse", e.target.checked)}
                  disabled={disabled}
                  className="h-4 w-4 accent-primary"
                />
              </td>
              {fields.receiver.map((field) => (
                <NumberCell key={field.name} list="receivers" idx={idx} named={`Receiver ${idx + 1}`} field={field} {...cell} />
              ))}
              {fields.timerSlot.map((field) => (
                <NumberCell key={field.name} list="timerSlots" idx={idx} named={`Timer slot ${idx + 1}`} field={field} {...cell} />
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

// The notes beside the timer slot table; `threshold` is the timer's threshold field, by its own
// label ("Default threshold", "Default enter"), `automatic` whether the timer is left to set its own,
// null when it can't, `hasGain` whether its receivers have one to set, and `isSplit` whether it is a split
// timer, on which a pilot can't be moved for one race.
function SetupNotes({ threshold, automatic, hasGain, isSplit }) {
  return (
    <ul className="flex flex-[1_1_320px] list-disc flex-col gap-1.5 pl-5 text-[13px] leading-normal text-faint-foreground">
      {automatic === null || (
        <li>
          On automatic, the timer sets the levels a pass starts and ends at. It learns them afresh for each race, from each pilot&apos;s signal. If it misses passes, or counts too many, try manual and set
          them here.
        </li>
      )}
      {automatic || <li>Every race starts each timer slot at its {threshold.label.toLowerCase()}; a change on the Race control page lasts that race only.</li>}
      <li>
        A timer slot giving trouble, for pilot after pilot: untick In use, and seats skip it (seat n takes the nth timer slot in use).
        {!isSplit && " For one race, move the pilot to a spare from their lane on the Race control page instead, before the start."}
      </li>
      <li>Switch every video transmitter off before measuring: one left on reads as its timer slot&apos;s background. One switched on or carried past while measuring is caught, and the measurement refused.</li>
      {hasGain && <li>A blank gain leaves the timer&apos;s own. A gain set and then cleared stays on the timer until it&apos;s switched off.</li>}
      <li>Nothing here can change while a race is counting down or racing. A race staged is staged again, so it starts at what you save.</li>
    </ul>
  );
}

// Race control's timer setup (docs/design/race-control.md, "The timer's setup"), in the selected
// timer's settings on the Timing page: each timer slot in use or not (one giving trouble set aside,
// and seats skip it), the fields its type sets it, its receivers and the whole timer with (the
// timer's `timerSlotFields`, `receiverFields` and `timerFields`: a LapRF's default threshold and
// each receiver's gain; FPVGate's default `enter`, and its one receiver's gain and its `exit`
// percentage, both for the whole timer; NaeTime's levels, or the choice to leave them to the timer), set and saved together, and its background, measured
// with every transmitter off. `timer` is the timer as the
// server lists it (useRaceControlTimers), its setup the saved one, shown read only unless it is
// `running`, as the timer slots are set over the timer's connection; `toStart` is what starts it, and `isSplit` whether it is a split timer. It saves through
// race control's own route, so race control keeps running and a staged race stays staged, and
// hands the setup answered to `onSetup(setup)`. A change is refused while a race is counting down
// or racing, and the server's reason shown. Give it a key that changes with `running`, so what was
// typed goes when the timer stops.
export default function TimerSetupPanel({ timer, measureMs, running, toStart, isSplit, onSetup }) {
  const toast = useToast();
  const fields = { timerSlot: timer.timerSlotFields, receiver: timer.receiverFields, timer: timer.timerFields };
  // A receiver for each timer slot is set in its row; one for them all with the whole timer.
  const receiverInRows = timer.setup.receivers.length === timer.setup.timerSlots.length;
  const wholeTimer = [...(receiverInRows ? [] : fields.receiver.map((field) => ({ list: "receivers", field }))), ...fields.timer.map((field) => ({ list: "timer", field }))];
  const [typed, setTyped] = useState(() => typedOf(timer.setup, fields));
  const [busy, setBusy] = useState(null);
  const canSetOwn = fields.timer.some(({ name }) => name === "levelsSetBy");

  const dirty = JSON.stringify(typed) !== JSON.stringify(typedOf(timer.setup, fields));
  const onType = (list, idx, field, value) => setTyped((now) => ({ ...now, [list]: now[list].map((row, at) => (at === idx ? { ...row, [field]: value } : row)) }));

  // Runs one call to the timer's setup, `what` naming it while it runs, and takes the setup it
  // answers with; `retype` also takes what it has in use and its fields over what is set on the
  // page.
  const act = async (what, call, { done, retype }) => {
    setBusy(what);
    try {
      const answered = await call();
      const next = { timerSlots: answered.timerSlots, receivers: answered.receivers, ...Object.fromEntries(fields.timer.map(({ name }) => [name, answered[name]])) };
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
    act("saving", () => api.put("/api/race-control/timer", { key: timer.key, ...savedOf(typed, fields) }), { done: "Timer setup saved", retype: true });
  // Anything set but not saved is kept.
  const measure = () => act("measuring", () => api.post("/api/race-control/timer/backgrounds", { key: timer.key }), { done: "Backgrounds measured", retype: false });

  return (
    <div className="flex flex-wrap gap-x-8 gap-y-5 text-sm">
      <div className="flex-[0_1_auto] space-y-3">
        {!running && <p className="text-muted-foreground">{toStart} to set it up. The timer slots are set while it&apos;s connected.</p>}
        {wholeTimer.length > 0 && <WholeTimer entries={wholeTimer} typed={typed} onType={onType} disabled={!running || busy !== null} />}
        <TimerSlotTable setup={timer.setup} fields={{ ...fields, receiver: receiverInRows ? fields.receiver : [] }} typed={typed} onType={onType} disabled={!running || busy !== null} />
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
      <SetupNotes threshold={fields.timerSlot.find(({ name }) => name === "threshold")} automatic={canSetOwn ? typed.timer[0].levelsSetBy === "timer" : null} hasGain={fields.receiver.length > 0} isSplit={isSplit} />
    </div>
  );
}
