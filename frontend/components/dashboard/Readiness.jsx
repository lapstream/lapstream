import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, CircleAlert, CircleCheck, CircleX, Minus } from "lucide-react";
import DashCard from "./DashCard";
import { cn } from "@/lib/utils";

// How each level the server gives a line is drawn: its symbol, colour and chip, and its words for a
// screen reader.
const LEVELS = {
  ok: { Icon: CircleCheck, tone: "text-ok", chip: "bg-ok/10 text-ok", word: "Ready" },
  warn: { Icon: CircleAlert, tone: "text-warn", chip: "bg-warn/15 text-warn", word: "Needs a look" },
  bad: { Icon: CircleX, tone: "text-destructive", chip: "bg-destructive/15 text-destructive", word: "Problem" },
  off: { Icon: Minus, tone: "text-faint-foreground", chip: "bg-muted text-muted-foreground", word: "Not used" },
};

// The admin page each `page` key names, and its name for the link. The entrants, the track and its lights are the
// active event's.
const PAGES = {
  format: { href: () => "/format", name: "Format" },
  aliases: { href: () => "/roster/aliases", name: "Aliases" },
  track: { href: (eventId) => `/track/${eventId}`, name: "Track map" },
  lights: { href: (eventId) => `/track/${eventId}/lights`, name: "Lights" },
  timing: { href: () => "/timing", name: "Timing" },
  judging: { href: () => "/judging", name: "Judging" },
  "judging-setup": { href: () => "/judging/setup", name: "Judging setup" },
  commentary: { href: () => "/broadcast/commentary", name: "Commentary" },
  entrants: { href: (eventId) => `/events/${eventId}/entrants`, name: "Entrants" },
  events: { href: () => "/events", name: "Events" },
  "race-control": { href: () => "/race-control", name: "Race control" },
};

// The link to the page a `page` key names, as "Format ›"; nothing for a key with no page.
export function PageLink({ page, eventId, className = "" }) {
  const target = PAGES[page];
  if (!target) return null;
  return (
    <Link to={target.href(eventId)} className={cn("inline-flex shrink-0 items-center text-sm text-link hover:underline", className)}>
      {target.name}
      <ChevronRight size={15} aria-hidden="true" />
    </Link>
  );
}

// The href of the page a `page` key names, or null.
export const pageHref = (page, eventId) => PAGES[page]?.href(eventId) ?? null;

// One line: its level's symbol, its area (ready lines only), the server's words, and the way to the
// page that deals with it.
function Line({ line, eventId }) {
  const { Icon, tone, word } = LEVELS[line.level] || LEVELS.off;
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-0.5 py-1.5">
      <Icon size={19} className={cn("mt-0.5 shrink-0", tone)} aria-label={word} />
      {line.label && <span className="w-32 shrink-0 font-medium">{line.label}</span>}
      <span className={cn("min-w-0 flex-1", line.level === "off" ? "text-muted-foreground" : "text-foreground")}>{line.text}</span>
      <PageLink page={line.page} eventId={eventId} className="pt-0.5" />
    </li>
  );
}

// Lines from the server's readiness summary, as a list named `label`.
export function ReadyList({ lines, eventId, label }) {
  return (
    <ul aria-label={label} className="max-w-4xl">
      {lines.map((line) => (
        <Line key={line.key} line={line} eventId={eventId} />
      ))}
    </ul>
  );
}

// What needs someone (`summary.attention`), on an amber card; nothing while nothing does.
export function NeedsAttention({ summary }) {
  if (!summary.attention.length) return null;
  return (
    <DashCard title={<span className="text-warn">Needs attention</span>} className="bg-warn/10">
      <ReadyList lines={summary.attention} eventId={summary.event?.id} label="Needs attention" />
    </DashCard>
  );
}

// Every area's state as one line of chips, for once racing has started, opening to the full list.
// A chip's words are the line's, for pointing at.
export function ReadyStrip({ summary }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Ready to race" className="mb-2 rounded-lg bg-card px-4 py-3 text-base">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-cond text-xl font-semibold">{summary.event.name}</span>
        <ul className="flex flex-wrap gap-1.5" aria-label="Areas">
          {summary.ready.map((line) => {
            const { Icon, chip, word } = LEVELS[line.level] || LEVELS.off;
            return (
              <li key={line.key} title={line.text} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm", chip)}>
                <Icon size={15} aria-label={word} />
                {line.label}
              </li>
            );
          })}
        </ul>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto text-sm text-link hover:underline">
          {open ? "Hide details" : "Details"}
        </button>
      </div>
      {open && (
        <div className="mt-2">
          <ReadyList lines={summary.ready} eventId={summary.event.id} label="Ready to race" />
        </div>
      )}
    </section>
  );
}
