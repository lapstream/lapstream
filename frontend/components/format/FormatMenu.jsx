import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import usePopover from "../../hooks/usePopover";
import { api } from "@/lib/api";
import { dayOf } from "./words";

const noteOf = (event) => (event.hasFormat ? dayOf(event.createdAt) : "No format yet");

function Panel({ shownId, addressOf, buttons, onClose }) {
  const toast = useToast();
  const [events, setEvents] = useState(null);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    let isGone = false;
    api
      .get("/api/events")
      .then((all) => !isGone && setEvents(all))
      .catch((error) => !isGone && toast(error.message, "error"));
    return () => {
      isGone = true;
    };
  }, [toast]);
  const wanted = typed.trim().toLowerCase();
  const found = (events ?? []).filter((e) => e.name.toLowerCase().includes(wanted));

  return (
    <div role="dialog" aria-label="Open a format" className="absolute inset-x-0 top-9 z-40 rounded-lg bg-popover p-2 shadow-[0_18px_50px_rgba(0,0,0,0.7)] ring-1 ring-secondary">
      <input
        autoFocus
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="Find an event"
        aria-label="Find an event"
        className="h-8 w-full rounded-md bg-field px-2 text-sm text-foreground ring-1 ring-inset ring-secondary"
      />
      <h2 className="px-2 pb-1 pt-2.5 text-[13px] font-semibold text-muted-foreground">Events</h2>
      <ul className="max-h-[50vh] overflow-y-auto">
        {found.map((e) => (
          <li key={e.id}>
            <Link
              to={addressOf(e)}
              onClick={onClose}
              aria-current={e.id === shownId ? "page" : undefined}
              className={`flex items-baseline gap-2 rounded px-2 py-1 text-[15px] ${e.id === shownId ? "bg-secondary" : "hover:bg-muted"}`}
            >
              <span className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
              <span className={`shrink-0 text-[13px] ${e.isActive ? "text-ok" : "text-faint-foreground"}`}>{e.isActive ? "Active" : noteOf(e)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {events && !found.length && <p className="p-2 text-sm text-muted-foreground">No event has that name.</p>}
      <div className="flex flex-wrap gap-1.5 px-2 pb-0.5 pt-2.5 empty:hidden">
        {buttons.map(({ label, title, onClick }) => (
          <Button
            key={label}
            size="sm"
            title={title}
            onClick={() => {
              onClick();
              onClose();
            }}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

// The name of the event whose format is on screen, as a menu of the events, each of whose formats can be opened without
// making it active, at `addressOf(event)`. `buttons`, each `{ label, title, onClick }`, are at its foot. The panel hangs from
// the nearest positioned element, to be as wide as the side column.
export default function FormatMenu({ event, addressOf, buttons }) {
  const { open, toggle, close, box } = usePopover();
  return (
    <div ref={box} className="min-w-0">
      <h1>
        <Button
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={toggle}
          title="Open another event's format"
          className="max-w-full px-2 aria-expanded:bg-button-hover"
        >
          <span className="truncate font-cond text-xl font-semibold">{event.name}</span>
          <ChevronDown size={16} className="shrink-0" aria-hidden="true" />
        </Button>
      </h1>
      {open && <Panel shownId={event.id} addressOf={addressOf} buttons={buttons} onClose={close} />}
    </div>
  );
}
