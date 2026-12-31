const { createNamedTable, refusal } = require("./namedTable");

// Profiles (migration 98, docs/design/timing-page.md, "Profiles"): each a named set of levels for all the timers, whatever the
// event, by the key a timer's setup is kept under (settings.js, timerKey). An event names the one it uses
// (`raceControlProfile` in its timing), and there is always at least one.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "timer_profiles", "profile");

  const read = ({ id, name, levels }) => ({ id, name, levels: JSON.parse(levels) });
  // In the order they were made.
  const listProfiles = () => query("SELECT * FROM timer_profiles ORDER BY id").map(read);
  function getProfile(id) {
    const row = get("SELECT * FROM timer_profiles WHERE id = @id", { id });
    if (!row) throw refusal("That profile doesn't exist.", 404, "NOT_FOUND");
    return read(row);
  }

  // The profile an event is on: the one its timing names, or, for one that has named none yet, the first made, which is
  // Default until somebody renames or deletes it.
  const profileOr = (id) => read(get("SELECT * FROM timer_profiles ORDER BY id = @id DESC, id LIMIT 1", { id: id ?? null }));

  // Keeps a profile's `{ id, name, levels }`, one with no id being new, and returns its id. A name already taken is refused.
  function saveProfile({ id, name, levels }) {
    if (!id) return named.save(name, { levels: JSON.stringify(levels) });
    run("UPDATE timer_profiles SET levels = @levels WHERE id = @id", { id, levels: JSON.stringify(levels) });
    return id;
  }

  // The timers' levels in profile `id`, with those of the timer kept under `key` changed, or taken out when null.
  function saveLevels(id, key, levels) {
    const { [key]: _was, ...others } = getProfile(id).levels;
    saveProfile({ id, levels: levels ? { ...others, [key]: levels } : others });
  }

  // The names of the events on each profile, by its id, the newest first: those with race control's timers, as no other
  // uses its levels, though it may name one.
  const timings = () => query("SELECT id, name, timing FROM events WHERE timing IS NOT NULL ORDER BY id DESC").map((event) => ({ ...event, timing: JSON.parse(event.timing) }));
  function eventsOfProfiles() {
    const events = {};
    timings().forEach(({ id, name, timing }) => timing.raceControlTimers?.length && (events[profileOr(timing.raceControlProfile).id] ??= []).push({ id, name }));
    return events;
  }

  // Deletes profile `id`, the events on it moving to profile `instead`, which has to be given when there are any.
  const deleteProfile = transaction((id, instead) => {
    const { name } = getProfile(id);
    if (eventsOfProfiles()[id] && !instead) throw refusal(`Say which profile the events using ${name} should use instead.`, 409, "IN_USE");
    if (instead) getProfile(instead);
    if (instead === id) throw refusal("The events need a different profile to use instead.", 400, "BAD_VALUE");
    timings().forEach(({ id: eventId, timing }) => {
      if (instead && profileOr(timing.raceControlProfile).id === id) ctx.store.setEventTiming(eventId, { ...timing, raceControlProfile: instead });
    });
    named.remove(id);
  });

  return { listProfiles, getProfile, profileOr, saveProfile, saveLevels, renameProfile: named.rename, eventsOfProfiles, deleteProfile };
};
