import { heatLabel, roundLabel } from "@/lib/overlayUtils";
import { titleLogoBox } from "@/lib/logos";
import { serverOrigin } from "@/lib/serverOrigin";
import { useRace } from "./RaceDataProvider";

// The title block: the event's logo, its branding, its name, and what this session is.
//
// Three lines, per the broadcast mockup:
//   green   [organiser] - [location]      event branding, from the database
//   large   [event name]                  the database's event, not the feed's Race.Name
//   grey    [SESSION] - ROUND n - [heat] - [n] LAPS
//
// Every line drops out cleanly when its data is missing: organiser/location are null until
// someone fills them in on the Events screen, the event name is null only with no active
// event (which means something has gone wrong), the heat is named as every other header
// names it (`heatLabel` in overlayUtils, e.g. "Bracket (Winners) 1-1"), and lap count is
// absent for a race that is not lap-limited. An empty line renders nothing rather than
// leaving a gap or a stray separator.
//
// The detail line opens with the PROGRAM's session name -- "Qualifying", "Finals" -- so it
// reads "Qualifying - Round 6 - Heat 6/6". That name is the operator's, typed on the
// Program screen, and arrives as `session.programName`; it is emphatically not
// `session.name`, which is the feed's `Race.Name` (the race/class, "Pro" or "FPV").
//
// Split out of the session ribbon, which used to carry this AND the flag state in one
// strip. They answer different questions and change on completely different timescales --
// the title is fixed for a whole heat, the state changes several times a minute -- and the
// pilot grid scene wants them at opposite ends of a top strip with the race progress bar
// between them. `RaceStatusWidget` is the other half.

function joinParts(parts, separator) {
  return parts.filter((part) => part !== null && part !== undefined && part !== "").join(separator);
}

// The third line: programme, round, heat and lap count, each dropped when unknown.
function sessionDetail(session) {
  return joinParts(
    [
      session?.programName || null,
      roundLabel(session?.round),
      heatLabel(session),
      Number.isFinite(session?.lapCount) ? `${session.lapCount} Laps` : null,
    ],
    " - "
  );
}

// The block itself, without a widget wrapper: the scene frame draws it bare, the widget on
// a panel (`className`).
export function SessionTitle({ session, event, className = "" }) {
  const branding = joinParts([event?.organiser, event?.location], " - ");
  const eventName = event?.name || null;
  const detail = sessionDetail(session);

  return (
    <div className={`${className} session-title`.trim()}>
      {/* The event's logo (`event.logo`, uploaded on the Overlays page), part of the title
          rather than a graphic pinned to a corner of its own: logo, organiser, event and
          session as one block. Drawn to the same height as the accent bar beside it so the two
          share a top and a bottom edge, which is what makes this read as one block rather than
          a logo parked next to some text; only a logo wider than 2:1 is drawn shorter
          (`titleLogoBox`). An event with no logo has the lines alone. */}
      {event?.logo && (
        <img
          className="session-title__mark"
          src={`${serverOrigin()}${event.logo.src}`}
          alt={event.logo.alt}
          {...titleLogoBox(event.logo)}
          // Hides its own slot rather than showing a broken-image glyph on air.
          onError={(error) => {
            error.target.style.display = "none";
          }}
        />
      )}
      {/* The lines are wrapped so the accent bar can be a border on THIS box and so take
          exactly the height of the text -- including when a line drops out, which any of
          the three do whenever the data behind them is missing. */}
      <div className="session-title__lines">
        {branding && <div className="session-title__branding">{branding}</div>}
        {eventName && <div className="overlay-display session-title__event">{eventName}</div>}
        {detail && <div className="overlay-eyebrow overlay-truncate session-title__detail">{detail}</div>}
      </div>
    </div>
  );
}

export default function SessionTitleWidget({ className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;

  return (
    <div className={`overlay-widget overlay-widget--session-title ${className}`.trim()}>
      <SessionTitle className="overlay-panel" session={normalized?.session} event={normalized?.event} />
    </div>
  );
}

// No options: every line already drops out on its own when the data behind it is missing,
// which is the behaviour a title block wants. The export is kept so the registry entry
// looks like every other one.
export function paramsToProps() {
  return {};
}
