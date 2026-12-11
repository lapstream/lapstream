import { useMemo } from "react";
import { roundLabel } from "@/lib/overlayUtils";
import { ordinalSuffix } from "@/lib/raceUtils";
import { LineupBoard, buildLineupDrivers } from "./lineupBoard";
import { useRace } from "./RaceDataProvider";
import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";

const NUMBER_WORDS = { 2: "two", 3: "three", 4: "four", 5: "five" };

// "1st", "1st & 2nd", "1st, 2nd & 3rd".
function placesText(places) {
  const each = places.map((place) => `${place}${ordinalSuffix(place)}`);
  return each.length > 1 ? `${each.slice(0, -1).join(", ")} & ${each[each.length - 1]}` : each[0];
}

// Where a group of places goes: a race by its code, the losers' side by name, a final or the
// small final by its title, or out.
function destinationText({ outcome, to }) {
  if (outcome === "out" || !to) return "Out";
  if (to.side === "final" || to.side === "small-final") return to.title;
  return outcome === "drop" ? `Losers ${to.code}` : to.code;
}

// How a final is won, in words.
function finalText({ kind, winsNeeded, resetIfWonBy }) {
  if (kind === "wins") return `First to ${NUMBER_WORDS[winsNeeded] || winsNeeded} wins takes the title`;
  if (kind === "reset") return `Winner takes the title. If ${resetIfWonBy}'s pilot wins, a second final decides it`;
  return "Winner takes the title";
}

// The places a small final decides, in words: "For 5th to 8th place", "For 3rd & 4th place".
function smallFinalText({ from, to }) {
  return to - from > 1 ? `For ${placesText([from])} to ${placesText([to])} place` : `For ${placesText([from, to])} place`;
}

// What the bracket race up next decides, as published on `derived.nextHeat.stakes`: where each
// place goes, for a final how it is won, or for a small final the places it decides. Nothing
// for a race outside a bracket.
function StakesBand({ stakes }) {
  if (!stakes) return null;
  return (
    <div className="lineup-stakes">
      {stakes.final || stakes.smallFinal ? (
        <span className="lineup-stakes__final">{stakes.final ? finalText(stakes.final) : smallFinalText(stakes.smallFinal)}</span>
      ) : (
        stakes.places.map((group) => (
          <span className="lineup-stakes__way" key={group.places[0]}>
            <span className="lineup-stakes__places">{placesText(group.places)}</span>
            <span className="lineup-stakes__to" data-outcome={group.outcome}>
              {destinationText(group)}
            </span>
          </span>
        ))
      )}
    </div>
  );
}

// Who is up NEXT -- the heat after the one the timing feed has loaded.
//
// This is the graphic for the gap the heat-lineup board cannot fill. The feed carries one
// race and no schedule, so while the race director is still on the last heat's results
// there is nothing in it that says what runs next. That answer only exists in the running
// order of the event's format, which the server resolves into `derived.nextHeat` -- see
// docs/design/format-graph.md.
//
// Nothing is worked out here. Which heat is next, which round it belongs to and who is in
// it are all decided server-side; this selects and lays them out. Same cards and layout as
// the heat-lineup board -- see lineupBoard.jsx.
export default function NextHeatLineupWidget({
  pilotName = DEFAULT_PILOT_NAME_MODE,
  team = true,
  form = true,
  ordering = "roster",
  className = "",
}) {
  const { data, frequencyOrder } = useRace();
  const normalized = data?.normalized || null;
  const nextHeat = normalized?.derived?.nextHeat || null;
  const session = normalized?.session || null;

  const drivers = useMemo(
    // The roster arrives as pilot OBJECTS, not ids, and that is the point: the draw knows
    // who is racing before they race, so in round 1 none of these pilots is in any
    // feed-derived list yet and there would be nothing to resolve an id against.
    () => buildLineupDrivers(normalized, nextHeat?.pilots || [], { ordering, frequencyOrder }),
    [normalized, nextHeat, ordering, frequencyOrder]
  );

  // Connected, and the server says it cannot name the next heat: render NOTHING.
  //
  // `derived.nextHeat` is null when the event's format doesn't run the active session, or its
  // next race can't be named yet. Deliberately not the placeholder cards the heat-lineup
  // board falls back to -- the operator's own call, and the right one: this graphic covers a
  // staging gap, so six anonymous cards on air are worse than no graphic at all. The problem
  // is surfaced with the event's format instead, where somebody can fix it.
  //
  // Before the first feed message `normalized` is null, which is a different state and still
  // draws placeholders -- that is when an OBS transform is being lined up against the
  // widget, and an empty box cannot be positioned.
  if (normalized && !nextHeat) return null;

  const detail = [
    session?.programName || null,
    roundLabel(nextHeat?.roundNumber),
  ]
    .filter(Boolean)
    .join(" - ");

  return (
    <LineupBoard
      className={`overlay-widget--next-heat-lineup ${className}`.trim()}
      eyebrow="Up next"
      heading={nextHeat?.nameInRound || null}
      detail={detail}
      band={<StakesBand stakes={nextHeat?.stakes} />}
      drivers={drivers}
      pilotName={pilotName}
      team={team}
      form={form}
    />
  );
}

export { lineupParamsToProps as paramsToProps } from "./lineupBoard";
