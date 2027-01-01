// For migration 108: what each version of an event's format was built from, as far as the versions' notes say.

// The built-in formats by the names they had when this migration was written, as one renamed since has the old name in
// the notes.
const BUILT_IN = new Map([
  ["Qualifying into tiered finals", "tiered-finals"],
  ["Qualifying into one final", "one-final"],
  ["MultiGP: qualifying into double elimination", "multigp"],
  ["FAI: qualifying into double elimination", "fai"],
  ["Heads-up knockout", "heads-up-knockout"],
  ["Tiered finals with team standings", "tiered-finals-teams"],
  ["Qualifying split by class", "class-split"],
  ["Separate qualifying for each class", "class-qualifying"],
  ["Practice", "practice"],
]);

// Whether a version's note says `words`, alone or with more after them.
const says = (note, words) => note === words || note.startsWith(`${words}. `);

// The origin of each of `versions`, `{ id, eventId, version, note }` in the order they were saved, as `{ id,
// savedFormatId, preset, changedIn }` (raceStore/formats.js, saveFormatVersion). `savedFormats` and `events` are each
// `{ id, name }`. One whose note names something since renamed, or of an event copied from one of several with the same
// name and different formats, counts as the event's own.
function originsOf({ versions, savedFormats, events }) {
  const byVersion = new Map();
  const latest = new Map();
  const ownAt = ({ id }, { savedFormatId = null, preset = null } = {}) => ({ savedFormatId, preset, changedIn: id });

  function copiedFrom({ eventId, note }) {
    const named = events.filter((event) => event.id !== eventId && latest.has(event.id) && says(note, `Copied from ${event.name}`)).map((event) => latest.get(event.id));
    return new Set(named.map((origin) => JSON.stringify(origin))).size === 1 ? named[0] : null;
  }

  function originOf(row) {
    const note = row.note ?? "";
    const savedFormat = savedFormats.find(({ name }) => says(note, `Built from the saved format ${name}`));
    if (savedFormat) return { savedFormatId: savedFormat.id, preset: null, changedIn: null };
    const builtIn = [...BUILT_IN.keys()].find((name) => says(note, `Built from ${name}`));
    if (builtIn) return { savedFormatId: null, preset: BUILT_IN.get(builtIn), changedIn: null };
    const [, back] = /^Went back to version (\d+)/.exec(note) ?? [];
    if (back) return byVersion.get(`${row.eventId}:${back}`) ?? ownAt(row);
    if (note.startsWith("Copied from ")) return copiedFrom(row) ?? ownAt(row);
    // A second discipline's races came from somewhere else than the first's.
    const isMixed = /^Built from|: built from/.test(note);
    return ownAt(row, isMixed ? {} : latest.get(row.eventId));
  }

  return versions.map((row) => {
    const origin = originOf(row);
    byVersion.set(`${row.eventId}:${row.version}`, origin);
    latest.set(row.eventId, origin);
    return { id: row.id, ...origin };
  });
}

module.exports = { originsOf };
