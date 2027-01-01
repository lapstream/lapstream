// Who is entered in each event (docs/ideas/entrants.md): its disciplines, its classes, and its entrants with theirs. A
// discipline's `key` is its output on the Entrants node of the event's format. What may change is services/entrants.js's
// to say.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  // Who is entered in an event, as the format engine reads it: `pilotIds`, everyone in the order they were entered;
  // `disciplines`, each `{ key, name, pilotIds }` with its own in the order they entered it, an only one's name null;
  // `classes`, their names, none while the event is Open to everyone; and `classOf`, pilot id to class.
  function getEntered(eventId) {
    const entrants = query(
      `SELECT e.pilotId, c.name AS class FROM event_entrants e LEFT JOIN event_classes c ON c.id = e.classId
        WHERE e.eventId = @eventId ORDER BY e.position`,
      { eventId }
    );
    const flying = query("SELECT disciplineId, pilotId FROM entrant_disciplines WHERE eventId = @eventId ORDER BY position", { eventId });
    return {
      pilotIds: entrants.map((row) => row.pilotId),
      disciplines: query("SELECT id, key, name FROM event_disciplines WHERE eventId = @eventId ORDER BY position", { eventId }).map(({ id, key, name }) => ({
        key,
        name,
        pilotIds: flying.filter((row) => row.disciplineId === id).map((row) => row.pilotId),
      })),
      classes: query("SELECT name FROM event_classes WHERE eventId = @eventId ORDER BY position", { eventId }).map((row) => row.name),
      classOf: Object.fromEntries(entrants.filter((row) => row.class).map((row) => [row.pilotId, row.class])),
    };
  }

  // Everyone who has flown in one of the event's races.
  function listRacedPilotIds(eventId) {
    return query("SELECT DISTINCT r.pilotId FROM v_results r JOIN heats h ON h.id = r.heatId WHERE h.eventId = @eventId AND r.pilotId IS NOT NULL AND NOT IFNULL(r.didNotStart, 0)", { eventId }).map(
      (row) => row.pilotId
    );
  }

  // Whether a race has been run at the event: started, finished or typed in, those marked Not a race left out.
  const hasRaced = (eventId) => Boolean(get("SELECT 1 AS found FROM heats WHERE eventId = @eventId AND notARace = 0 LIMIT 1", { eventId }));

  // The class names in use, in any event or as a pilot's usual class, one for each however it is capitalised.
  const listClassNames = () =>
    query("SELECT MIN(name) AS name FROM (SELECT name FROM event_classes UNION SELECT usualClass FROM pilots WHERE usualClass IS NOT NULL) GROUP BY LOWER(name) ORDER BY LOWER(name)").map((row) => row.name);

  // Makes who is entered in an event what `entered` says, in getEntered's shape.
  const saveEntered = transaction((eventId, { pilotIds, disciplines, classes, classOf }) => {
    ["event_entrants", "event_classes", "event_disciplines"].forEach((table) => run(`DELETE FROM ${table} WHERE eventId = @eventId`, { eventId }));
    const classIds = new Map(
      classes.map((name, i) => [name, run("INSERT INTO event_classes (eventId, name, position) VALUES (@eventId, @name, @position)", { eventId, name, position: i + 1 }).lastInsertRowid])
    );
    pilotIds.forEach((pilotId, i) =>
      run("INSERT INTO event_entrants (eventId, pilotId, position, classId) VALUES (@eventId, @pilotId, @position, @classId)", {
        eventId,
        pilotId,
        position: i + 1,
        classId: classIds.get(classOf[pilotId]) ?? null,
      })
    );
    disciplines.forEach(({ key, name, pilotIds: flying }, i) => {
      const disciplineId = run("INSERT INTO event_disciplines (eventId, key, name, position) VALUES (@eventId, @key, @name, @position)", { eventId, key, name, position: i + 1 }).lastInsertRowid;
      flying.forEach((pilotId, at) =>
        run("INSERT INTO entrant_disciplines (eventId, pilotId, disciplineId, position) VALUES (@eventId, @pilotId, @disciplineId, @position)", { eventId, pilotId, disciplineId, position: at + 1 })
      );
    });
  });

  return { getEntered, hasRaced, listClassNames, listRacedPilotIds, saveEntered };
};
