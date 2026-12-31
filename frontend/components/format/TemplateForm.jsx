import { Eyebrow } from "../ui/eyebrow";
import FormatChooser from "./FormatChooser";

// Builds an event's first format from a built-in format or a saved template, for whoever is
// entered, which can be nobody yet. Heats, seats and finals are
// reshaped on the canvas afterwards, where a draw's heats and seats carry on into the group it
// fills, so a format sized for another field is a few edits from this one.
export default function TemplateForm({ event, onBuild, busy }) {
  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="max-w-4xl">
        <Eyebrow>Format · {event.name}</Eyebrow>
        <h1 className="mt-1 font-cond text-2xl font-semibold">Choose a format to start from</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The format says what is meant to run: the line-ups, the finals, and how each is scored. Until the event has one, its
          races count towards nothing. Start from one of these, then change line-ups, seats and finals on the canvas to fit the
          field.
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-lg bg-card p-4">
        <h2 className="font-cond text-lg font-semibold">Start from</h2>
        <FormatChooser eventId={event.id} onBuild={onBuild} busy={busy} />
      </section>
    </div>
  );
}
