import { Link } from "react-router-dom";
import { Route, Workflow } from "lucide-react";
import { PAGE_TITLE } from "../FindPage";
import { addressOf } from "../format/formatAddress";
import { eventTrackAt } from "../track/trackAddress";
import { buttonClass } from "../ui/button";
import ActiveBadge from "./ActiveBadge";
import MakeActive from "./MakeActive";

// Which event it is and whether it is the active one, over the panel that sets it up, with what else is set up for it on
// pages of their own. `list` is useEvents'.
export default function EventHeading({ event, list }) {
  const isActive = Boolean(event.isActive);
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pb-2">
      <h1 className={PAGE_TITLE}>{event.name}</h1>
      {isActive ? <ActiveBadge /> : <p className="text-sm text-muted-foreground">This isn&apos;t the active event, so races are recorded at another one, and the overlays show that.</p>}
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        {!isActive && <MakeActive event={event} list={list} tone="primary" />}
        <Link to={isActive ? "/format" : addressOf("canvas", { kind: "event", id: event.id })} title="Set out what this event is meant to run" className={buttonClass()}>
          <Workflow size={14} aria-hidden="true" />
          Format
        </Link>
        <Link to={eventTrackAt(event)} title="Choose or draw the track this event flies" className={buttonClass()}>
          <Route size={14} aria-hidden="true" />
          Track
        </Link>
      </div>
    </header>
  );
}
