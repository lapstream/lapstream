import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import usePopover from "../../hooks/usePopover";
import { api } from "@/lib/api";
import { isEvent } from "./formatAddress";
import { dayOf } from "./words";

const noteOf = (event) => (event.hasFormat ? dayOf(event.createdAt) : "No format yet");

// The name to save the format under, starting as `suggested`. A name another template has is asked about first, as this
// becomes that one's next version.
function SaveForm({ suggested, onSave }) {
  const [name, setName] = useState(suggested);
  const [taken, setTaken] = useState(null);
  const save = async (replace) => setTaken((await onSave(name, replace)) === "taken" ? name.trim() : null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
      className="flex flex-col gap-1.5 px-2 pb-0.5 pt-2.5"
    >
      <div className="flex gap-1.5">
        <input
          autoFocus
          onFocus={(e) => e.target.select()}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setTaken(null);
          }}
          aria-label="Name in the library"
          className="h-7 min-w-0 flex-1 rounded-md bg-field px-2 text-sm text-foreground ring-1 ring-inset ring-secondary"
        />
        <Button size="sm" tone="primary" type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </div>
      {taken && (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-warn">You already have a format called {taken}.</span>
          <Button size="sm" tone="danger" onClick={() => save(true)} title="Makes this its newest version. The older ones stay, to go back to">
            Replace it
          </Button>
        </div>
      )}
    </form>
  );
}

function Panel({ open, addressOf, onLibrary, onSave, onClose }) {
  const toast = useToast();
  const [events, setEvents] = useState(null);
  const [typed, setTyped] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const shownId = isEvent(open) ? open.id : null;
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
      {isSaving ? (
        <SaveForm suggested={open.name} onSave={onSave} />
      ) : (
        <div className="flex flex-wrap gap-1.5 px-2 pb-0.5 pt-2.5">
          <Button
            size="sm"
            title="Your own templates, and the formats that come with Lapstream"
            onClick={() => {
              onLibrary();
              onClose();
            }}
          >
            Format library
          </Button>
          {onSave && (
            <Button size="sm" title="Save this format as a template, for any event to start from. It names no pilots" onClick={() => setIsSaving(true)}>
              Save this to the library
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// The name of what is on screen (`open`, useFormatView.js), as a menu of the events, each of whose formats can be opened
// without making it active, at `addressOf(event)`, and of what `onLibrary` opens. `onSave(name, replace)`, which only an event
// with a format has, saves it as a template, and answers "saved", "taken" where another has the name and `replace` is
// false, or null. The panel hangs from the nearest positioned element, to be as wide as the side column.
export default function FormatMenu({ open, addressOf, onLibrary, onSave = null }) {
  const { open: isOpen, toggle, close, box } = usePopover();
  const save = async (...asked) => {
    const answer = await onSave(...asked);
    if (answer === "saved") close();
    return answer;
  };
  return (
    <div ref={box} className="min-w-0">
      <h1>
        <Button
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          onClick={toggle}
          title="Open another event's format, or the format library"
          className="max-w-full px-2 aria-expanded:bg-button-hover"
        >
          <span className="truncate font-cond text-xl font-semibold">{open.name}</span>
          <ChevronDown size={16} className="shrink-0" aria-hidden="true" />
        </Button>
      </h1>
      {isOpen && <Panel open={open} addressOf={addressOf} onLibrary={onLibrary} onSave={onSave && save} onClose={close} />}
    </div>
  );
}
