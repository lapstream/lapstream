import EventLogosPanel from "./EventLogosPanel";
import OverlayCssOverride from "./OverlayCssOverride";
import ThemeValuesPanel from "./ThemeValuesPanel";

// The Events page's Branding view: what the overlays draw for this event, from the most used to
// the least: its logo and sponsors, its theme and colours, and its overlay CSS. All of it belongs
// to the event, so Duplicate carries it to the next one. Each change saves straight away.
export default function EventBranding({ event, onChanged, toast }) {
  return (
    <>
      <p className="mb-2 rounded-lg bg-card px-4 py-3 text-sm text-muted-foreground">
        {event.isActive
          ? "Each change saves straight away, and every open overlay follows, so set these before the event goes out."
          : "Each change saves straight away. The overlays show this event's branding once it is the active event."}
      </p>
      <EventLogosPanel event={event} toast={toast} />
      <div className="grid grid-cols-1 items-start gap-x-2 xl:grid-cols-2">
        <ThemeValuesPanel event={event} onChanged={onChanged} toast={toast} />
        <OverlayCssOverride event={event} toast={toast} />
      </div>
    </>
  );
}
