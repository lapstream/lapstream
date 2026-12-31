import { useState } from "react";
import { inputClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { TIMER_TYPES } from "./timerTypes";

// A field holding what is `saved` until something else is typed, saved (`onSave(text)`) as it loses focus or on
// Enter. Left empty, or refused, it goes back to what is saved.
function SavedField({ id, label, saved, disabled = false, onSave, children }) {
  const [typed, setTyped] = useState(null);
  const commit = async () => {
    const text = typed?.trim();
    if (text && text !== saved) await onSave(text);
    setTyped(null);
  };
  return (
    <div className="max-w-[340px] flex-[1_1_260px] space-y-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={typed ?? saved}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        disabled={disabled}
        className={inputClass}
      />
      <p className="text-xs text-faint-foreground">{children}</p>
    </div>
  );
}

function nameHint({ type, reportedId, willTakeId }) {
  if (reportedId) return `This ${TIMER_TYPES[type].name}'s own ID is ${reportedId}. Lapstream recognises it by that, whatever you call it.`;
  if (willTakeId) return "Its own ID will be used as its name when it first connects, unless you type one.";
  return "Use a name you'll recognise, such as whose timer it is. It's kept for all your events.";
}

// The name and address of one of your timers, `timer`, each saved by itself for every event, then `onChange()`. The
// name can change at any time, and the address waits until the timers are stopped (`locked`).
export default function NameAndAddress({ timer, locked, onChange }) {
  const toast = useToast();
  const save = async (fields, said) => {
    try {
      const { name } = await api.patch(`/api/timers/${timer.id}`, fields);
      toast(said ?? `This timer is now called ${name}.`, "success");
      await onChange();
    } catch (err) {
      toast(err.message, "error");
    }
  };
  return (
    <div className="mb-4 flex flex-wrap gap-x-5 gap-y-3">
      <SavedField id="timer-name" label="The timer's name" saved={timer.name} onSave={(name) => save({ name })}>
        {nameHint(timer)}
      </SavedField>
      <SavedField id="timer-address" label="The timer's address" saved={timer.address} disabled={locked} onSave={(address) => save({ address }, "Address saved")}>
        If the timer&apos;s address changes, enter the new one here. Its settings stay with it.
      </SavedField>
    </div>
  );
}
