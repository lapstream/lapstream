import { NavLink } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import CreateEventPanel from "./CreateEventPanel";

// The Events page's list of events, down its right side, with a new event's form at its head.
// Choosing an event keeps the view open on the left (`view`), so one event's branding can be
// compared with another's.
export default function EventList({ events, selectedId, view, onCreated, toast }) {
  return (
    <aside className="rounded-lg bg-card p-3">
      <CreateEventPanel onCreated={onCreated} toast={toast} />
      <nav aria-label="Events" className="mt-3">
        <ul className="space-y-1">
          {events.map((event) => (
            <li key={event.id}>
              <NavLink
                to={`/events/${event.id}${view ? `/${view}` : ""}`}
                aria-current={event.id === selectedId ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-3 py-2 ${event.id === selectedId ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{event.name}</span>
                  <span className="block text-xs text-faint-foreground">
                    Created {event.createdAt ? new Date(event.createdAt).toLocaleDateString() : "—"}
                  </span>
                </span>
                {Boolean(event.isActive) && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-ok/10 px-2 py-0.5 text-xs text-ok">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Active
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
