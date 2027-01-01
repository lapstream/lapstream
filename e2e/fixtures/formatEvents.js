const { signInAsAdmin } = require("./signInAsAdmin");

// The events of the specs about finding and opening a format. The first is the active one.
const EVENTS = [
  { id: 1, name: "Winter Open", location: "Indoor arena", isActive: 1 },
  { id: 2, name: "Spring Series", location: "Showground", isActive: 0 },
  { id: 3, name: "Whoop night", location: "Sports hall", isActive: 0 },
  { id: 4, name: "Autumn Cup", location: "Village green", isActive: 0 },
];

const reply = (route, data) => route.fulfill({ json: { data, error: null } });

// Those entered in an event with one discipline, as the server lists them: `pilots` of them.
const enteredBy = (pilots) => ({
  disciplines: [{ key: "out", name: null }],
  classes: [],
  entrants: Array.from({ length: pilots }, (_, i) => ({ pilotId: i + 1, disciplines: ["out"], class: null, raced: false, toPlace: false })),
});

// Answers how many races a format makes (GET /api/formats/races): 12, or what `of(source, pilots)` adds for the one the
// page asks about.
const answerRaces = (page, of = () => ({})) =>
  page.route(/\/api\/(formats|saved-formats\/file)\/races/, (route) => {
    const { pilots, ...source } = route.request().postDataJSON() ?? Object.fromEntries(new URL(route.request().url()).searchParams);
    const count = { races: 12, done: true, openRounds: null, openSessions: [], isOneRace: false, needs: null, room: null };
    return reply(route, { ...count, pilots: Number(pilots), ...of(source, Number(pilots)) });
  });

// Signs in and answers what every admin page reads about the events, with nobody in the roster or entered.
async function signInWithEvents(page) {
  await signInAsAdmin(page);
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events", (route) => reply(route, EVENTS));
  await page.route("**/api/events/active", (route) => reply(route, EVENTS[0]));
  for (const event of EVENTS) await page.route(`**/api/events/${event.id}`, (route) => reply(route, event));
  await page.route("**/api/events/*/entrants", (route) => reply(route, enteredBy(0)));
  await answerRaces(page);
}

module.exports = { EVENTS, answerRaces, enteredBy, signInWithEvents, reply };
