// The frames the overlays' pictures are drawn from (renderOverlayPreviews.js, renderGuideImages.js)
// where the usual one has nothing for a graphic to show.
const { buildFeedFrame } = require("./buildFeedFrame");

const TEAMS = {
  members: [
    [2, 5, 16, 24],
    [1, 12, 18, 25],
    [3, 9, 22],
    [4, 11, 20, 27],
  ],
};
const BRACKET = { settings: { bracket: "multigp16" }, size: 16, races: 9 };
// Far enough into a long race that the pilots are spread along the rails.
const MID_RACE = { raceLaps: 6, lapsFlown: 2 };

const feed = (options) => () => buildFeedFrame(options);

module.exports = { feed, withTeams: feed({ teams: TEAMS }), withBracket: feed({ bracket: BRACKET }), midRace: feed(MID_RACE) };
