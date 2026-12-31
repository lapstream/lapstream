import { IterationCw, Pin, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

// How each running-order state looks on a race chip, and what it means in words.
const SLOT_STATES = {
  done: { chip: "bg-done text-done-foreground", text: "Raced." },
  next: { chip: "bg-primary text-primary-foreground", text: "Runs next." },
  ready: { chip: "bg-secondary text-foreground", text: "Ready: its pilots are known." },
  wait: {
    chip: "text-faint-foreground bg-[repeating-linear-gradient(135deg,#2c2e32_0_5px,#26282c_5px_10px)]",
    text: "Waiting: its pilots aren't known yet.",
  },
  skipped: {
    chip: "text-faint-foreground line-through",
    text: "Skipped: a later race in the running order has already run.",
  },
  unused: {
    chip: "text-faint-foreground line-through",
    text: "Won't run: the session was stopped before it.",
  },
  "if-needed": {
    chip: "text-muted-foreground",
    text: "Runs only if needed: the race before it decides.",
  },
  "not-needed": {
    chip: "text-faint-foreground line-through",
    text: "Not needed: nobody is in it, or the race before it settled it.",
  },
};

// The look of a slot's state, a ready race's for one this page doesn't know.
export const slotLook = (state) => SLOT_STATES[state] || SLOT_STATES.ready;

// The states of a race still to run that can be moved up to run next (Run this next).
export const MOVABLE = new Set(["ready", "skipped"]);

// The texts of the format's checks (`evaluation.checks`) by the slot each is about, for the
// marks' tooltips.
export function checkTextsBySlot(checks) {
  const bySlot = new Map();
  checks.filter((check) => check.slot).forEach((check) => bySlot.set(check.slot, [...(bySlot.get(check.slot) || []), check.text]));
  return bySlot;
}

// One slot of the running order as a chip: its code, with whose race it is where sessions swap race by race (or
// `label`), in the look of its state, a mark
// when the server has checks about it (`slot.checks`, their texts in `marks`), and a pin when it
// was moved up to run next. The same on Format and in Race control's strip.
export function SlotChip({ slot, label = slot.inTurns?.label ?? slot.code, marks = [], pinned = false, selected = false, onClick, className }) {
  const look = slotLook(slot.state);
  const marked = slot.checks?.length > 0;
  return (
    <button
      type="button"
      data-slot={slot.id}
      onClick={onClick}
      title={[`${slot.name}: ${look.text}`, ...(marked ? marks : [])].join("\n")}
      aria-pressed={selected}
      className={cn(
        "relative h-8 min-w-11 shrink-0 rounded px-2 font-mono text-[13px] font-semibold",
        look.chip,
        selected && "outline-2 outline-offset-1 outline-selected",
        className
      )}
    >
      {label}
      {marked && <TriangleAlert size={11} className="absolute -left-1 -top-1 rounded-full bg-card text-warn" aria-label="needs a look" />}
      {pinned && <Pin size={11} className="absolute -right-1 -top-1 rounded-full bg-card text-link" aria-label="moved up" />}
    </button>
  );
}

// Where a group goes on past its last slot (`runningOrder.repeats`): a final run until someone
// has won, or an open session's rounds. A chip's size with a dotted edge, as races still to come
// but not yet planned; not a slot, so it opens nothing, and its text is the hover.
export function RepeatItem({ item }) {
  return (
    <span
      role="img"
      aria-label={item.text}
      title={item.text}
      data-repeat={item.after}
      className="inline-flex h-8 min-w-11 shrink-0 items-center justify-center rounded border border-dotted border-faint-foreground/60 text-faint-foreground"
    >
      <IterationCw size={14} aria-hidden="true" />
    </span>
  );
}
