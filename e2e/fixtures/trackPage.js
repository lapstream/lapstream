// A track as the server answers it, for the tests of the Track page: none of its routes reach the dev server, so nothing is
// written to the database it runs on, and every save the page makes is caught to be checked.
const { expect } = require("@playwright/test");

const CLUB_FIELD = { id: 3, name: "Club field", nextName: "Club field (2)" };
const BLANK = { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: 16 / 9, size: null, layout: false, timedPoints: [] };

// An event as a track lists those that have it.
const withTrack = (event, over = {}) => ({ location: null, usesIt: true, lastRaceAt: null, ...event, ...over });

// Answers the page's event list with `events`, the first using a track called Club field, which is `track` over an empty
// one; the others have none. Returns what the server has of it as `track`, which each save changes, and the saves: `saves`
// those over the track and `made` those as another. One saved as another is then the track, with the next id.
async function serveTrack(page, track, events) {
  const [event] = events;
  const state = { track: { ...BLANK, ...CLUB_FIELD, events: [withTrack(event)], ...track }, saves: [], made: [] };
  let usedByEvent = state.track.id;
  const answer = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events", (route) => answer(route, events));
  await page.route("**/api/events/*/track", (route) => answer(route, route.request().url().endsWith(`/${event.id}/track`) && usedByEvent === state.track.id ? state.track : null));
  await page.route("**/api/tracks/*", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      state.saves.push(body);
      Object.assign(state.track, body);
    }
    return answer(route, state.track);
  });
  await page.route("**/api/tracks", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const { name, useAt = [], from: _, ...drawn } = route.request().postDataJSON();
    state.made.push(route.request().postDataJSON());
    const id = state.track.id + 1;
    if (useAt.includes(event.id)) usedByEvent = id;
    state.track = { ...state.track, ...drawn, id, name, nextName: `${name} (2)`, events: events.filter((each) => useAt.includes(each.id)).map((each) => withTrack(each)) };
    return answer(route, state.track);
  });
  return state;
}

// What is pressed to ask how to save, enabled while there is anything to.
const saveButton = (page) => page.getByRole("button", { name: "Save", exact: true });

// Saves what is on the map over the track.
async function saveOver(page) {
  await saveButton(page).click();
  const question = page.getByRole("dialog");
  await question.getByRole("button", { name: "Save", exact: true }).click();
  await expect(question).toHaveCount(0);
}

module.exports = { saveButton, saveOver, serveTrack, withTrack };
