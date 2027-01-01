import { useState } from "react";
import { inputClass } from "../ui/input";

// How many pilots the All formats page counts races for, and what it says of each format for that many. `count` is
// useRaceCounts' for one format, undefined until it is in.

// The most the server enters (formatViews.js, MAX_FIELD).
export const MAX_PILOTS = 256;

// The number of pilots that `text` gives, or null where it isn't one.
export function pilotsIn(text) {
  const number = /^\d+$/.test(text) ? Number(text) : 0;
  return number >= 1 && number <= MAX_PILOTS ? number : null;
}

const sessionNames = new Intl.ListFormat("en-GB");
const howMany = (number, what) => `${number} ${what}${number === 1 ? "" : "s"}`;
const racesIn = ({ races, done }) => `${howMany(races, "race")}${done ? "" : " and more"}`;

// The number of pilots, which counts as it is typed. Leaving the box with anything else in it puts the number back.
export function PilotsBox({ pilots, onChange }) {
  const [draft, setDraft] = useState(null);
  const type = (text) => {
    setDraft(text);
    const number = pilotsIn(text);
    if (number) onChange(number);
  };
  return (
    <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
      Pilots
      <input
        type="number"
        min={1}
        max={MAX_PILOTS}
        title="How many races each format has for this many pilots"
        value={draft ?? pilots}
        onChange={(e) => type(e.target.value)}
        onBlur={() => setDraft(null)}
        className={`${inputClass} w-16`}
      />
    </label>
  );
}

// In the list: the number of races, or why the format doesn't suit that many pilots.
export function RacesShort({ count }) {
  if (!count || count.problem) return null;
  if (count.needs) return <span className="text-warn">Needs {howMany(count.needs, "pilot")}</span>;
  if (count.room) return <span className="text-warn">Up to {howMany(count.room, "pilot")}</span>;
  return count.isOneRace ? "Any number" : racesIn(count);
}

// The same for the one chosen, as a sentence. Its line is kept while it is counted, so that what is under it stays
// where it is.
export function RacesInFull({ count }) {
  if (!count) return <p className="text-sm">&nbsp;</p>;
  const { problem, pilots, needs, room, isOneRace, openRounds, openSessions } = count;
  const warning = (words) => <p className="text-sm text-warn">{words}</p>;
  if (problem) return warning(`Its races couldn't be counted. ${problem}`);
  const withPilots = `With ${howMany(pilots, "pilot")}`;
  if (needs) return warning(`${withPilots}, some of its races would be empty. It needs at least ${needs}.`);
  if (room) return warning(`It has room for ${howMany(room, "pilot")}, so ${pilots - room} of your ${pilots} wouldn't fly.`);
  if (isOneRace) return <p className="text-sm text-muted-foreground">It is one race, which you can fly as many times as you like.</p>;
  return (
    <p className="text-sm text-muted-foreground">
      {withPilots}, it has <b className="font-semibold text-foreground">{racesIn(count)}</b>
      {openSessions.length > 0 && `, counting ${openRounds} rounds of ${sessionNames.format(openSessions)}`}.
    </p>
  );
}
