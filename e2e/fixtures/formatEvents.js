const { signInAsAdmin } = require("./signInAsAdmin");

// The events of the specs about finding and opening a format. The first is the active one.
const EVENTS = [
  { id: 1, name: "Winter Open", location: "Indoor arena", isActive: 1 },
  { id: 2, name: "Spring Series", location: "Showground", isActive: 0 },
  { id: 3, name: "Whoop night", location: "Sports hall", isActive: 0 },
  { id: 4, name: "Autumn Cup", location: "Village green", isActive: 0 },
];

const reply = (route, data) => route.fulfill({ json: { data, error: null } });

// Signs in and answers what every admin page reads about the events, with nobody in the roster.
async function signInWithEvents(page) {
  await signInAsAdmin(page);
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events", (route) => reply(route, EVENTS));
  await page.route("**/api/events/active", (route) => reply(route, EVENTS[0]));
  for (const event of EVENTS) await page.route(`**/api/events/${event.id}`, (route) => reply(route, event));
}

module.exports = { EVENTS, signInWithEvents, reply };
