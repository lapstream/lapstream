const { TIMERS_AT_AN_ADDRESS } = require("../settings");
const { createNamedTable, refusal } = require("./namedTable");

// Your timers (migration 97, docs/design/timing-page.md, "Your timers"): one list, whatever the event, of the timers found by
// an address. Each event names those on its course by id, and keeps its own setup of each (settings.js). The
// virtual LapRF isn't one.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "timers", "timer");

  // As `{ id, name, type, address, reportedId, nameTyped }`: the ID the timer gives itself, null until it has said
  // or for a type that doesn't, and whether somebody typed its name.
  const read = (row) => row && { ...row, nameTyped: Boolean(row.nameTyped) };
  const getTimer = (id) => read(get("SELECT * FROM timers WHERE id = @id", { id })) ?? null;
  const listTimers = () => query("SELECT * FROM timers ORDER BY name COLLATE NOCASE").map(read);
  const isTaken = (name) => Boolean(get("SELECT id FROM timers WHERE name = @name", { name }));

  // What a new timer of `type` is called until it says its ID or somebody names it: "FPVGate 1".
  function nextTimerName(type) {
    let number = 1;
    while (isTaken(`${TIMERS_AT_AN_ADDRESS[type]} ${number}`)) number += 1;
    return `${TIMERS_AT_AN_ADDRESS[type]} ${number}`;
  }

  // Adds a timer and returns its id. With no `name` it has the next number, to be replaced by its own ID.
  const addTimer = ({ type, address, name = null }) => named.save(name ?? nextTimerName(type), { type, address, nameTyped: name === null ? 0 : 1 });

  // The timer of a type at an address, added if there is none, for a timing kept from before there was a list.
  const idOfTimerAt = ({ type, address }) => get("SELECT id FROM timers WHERE type = @type AND address = @address", { type, address })?.id ?? addTimer({ type, address });

  // An event's timers as it keeps them, those with no id, which are new, added to the list.
  const withNewTimersAdded = transaction((timers) =>
    timers.map((timer) => {
      if (timer.id || timer.type === "virtual") return timer;
      const { timingPoint, ...added } = timer;
      return { id: addTimer(added), ...(timingPoint ? { timingPoint } : {}) };
    })
  );

  function nameTimer(id, name) {
    named.rename(id, name);
    run("UPDATE timers SET nameTyped = 1 WHERE id = @id", { id });
  }

  const moveTimer = (id, address) => run("UPDATE timers SET address = @address WHERE id = @id", { id, address });

  const timerReporting = (type, reportedId) => read(get("SELECT * FROM timers WHERE type = @type AND reportedId = @reportedId", { type, reportedId })) ?? null;

  // The timer chosen as `id` says it is `reportedId`: kept the first time, and its name until somebody types one.
  // Not when it is the ID of another of your timers, as then it is that one that answered; and one already known by
  // another ID stays as it is, for the page to say so (timing/timerIdentity.js).
  function timerReported(id, reportedId) {
    const timer = getTimer(id);
    if (!timer || timer.reportedId !== null || timerReporting(timer.type, reportedId)) return;
    const name = timer.nameTyped || isTaken(reportedId) ? timer.name : reportedId;
    run("UPDATE timers SET reportedId = @reportedId, name = @name WHERE id = @id", { id, reportedId, name });
  }

  const timings = () => query("SELECT id, name, timing FROM events WHERE timing IS NOT NULL ORDER BY id DESC").map((event) => ({ ...event, timing: JSON.parse(event.timing) }));

  // The names of the events each timer is on the course of, by the timer's id, the newest first.
  function eventsOfTimers() {
    const events = {};
    timings().forEach(({ name, timing }) => (timing.raceControlTimers ?? []).forEach(({ id }) => id && (events[id] ??= []).push(name)));
    return events;
  }

  // Takes a timer out of the list, with the setups events kept of it and its levels in every profile. Refused while one has it on its course.
  const deleteTimer = transaction((id) => {
    const at = eventsOfTimers()[id];
    if (at) throw refusal(`${getTimer(id).name} is used at ${new Intl.ListFormat("en-GB").format(at)}. Remove it there before deleting it.`, 409, "IN_USE");
    named.remove(id);
    ctx.store.listProfiles().forEach((profile) => ctx.store.saveLevels(profile.id, `timer ${id}`, null));
    timings().forEach(({ id: eventId, timing }) => {
      const { [`timer ${id}`]: gone, ...raceControlTimerSetups } = timing.raceControlTimerSetups ?? {};
      if (gone) ctx.store.setEventTiming(eventId, { ...timing, raceControlTimerSetups });
    });
  });

  return { getTimer, listTimers, nextTimerName, addTimer, idOfTimerAt, withNewTimersAdded, nameTimer, moveTimer, timerReporting, timerReported, eventsOfTimers, deleteTimer };
};
