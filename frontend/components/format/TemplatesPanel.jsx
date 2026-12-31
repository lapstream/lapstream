import { Eyebrow } from "../ui/eyebrow";
import { SaveAs, SavedList } from "../SavedList";
import useSavedList from "@/hooks/useSavedList";

// Saves the format as a template any event can start from, and lists the templates saved so
// far. A template keeps the nodes, wires, rules and layout, and leaves out what belongs to
// this event: the entrants, hand draws and hand changes, and the sessions, disciplines and classes, keeping their names.
export default function TemplatesPanel({ eventId, eventName, toast }) {
  const list = useSavedList({ path: "/api/format-templates", key: "templates", what: "template", from: "format", keeps: "Formats built from it", toast });
  const makes = ({ groups, sessions }) => `${groups} group${groups === 1 ? "" : "s"}${sessions.length ? ` in ${sessions.join(", ")}` : ""}`;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>Templates</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">Save as a template</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Keeps the nodes, wires, rules and layout for any event to start from. The entrants, hand draws and hand changes stay
          here, and the sessions, disciplines and classes are kept by name. Saving under a template&apos;s name replaces it.
        </p>
      </div>
      <SaveAs label="Template name" suggested={eventName} disabled={list.saving} onSave={(name) => list.save(eventId, name)} />
      <SavedList heading="Saved templates" what="template" list={list} rowOf={(template) => ({ detail: makes(template) })} />
    </div>
  );
}
