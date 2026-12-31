"use strict";

const { boardAmong, placesAmong } = require("./boards");

// The live feed for an overlay showing one category's leaderboards: every board with only its pilots, ranked among
// themselves (boards.js, boardAmong). Worked out only for the overlays that ask, by `?category=` in their address, as every
// board for every category would make each message many times the size.
function createCategoryFeed({ raceStore }) {
  // The last message's, by category, as every connection is asked about the same one.
  let kept = { derived: null, byCategory: new Map() };

  function shaped(derived, categoryId) {
    const category = raceStore.getCategory(categoryId);
    // With the category gone there is nobody to show, and the overlay waits as it does for a board that has gone.
    if (!category) return { ...derived, category: null, liveBoard: null, boards: {} };
    const pilotIds = new Set(category.pilotIds.map(String));
    const own = (board) => board && boardAmong(board, (pilotId) => pilotIds.has(String(pilotId)));
    return {
      ...derived,
      category: { id: category.id, name: category.name },
      liveBoard: own(derived.liveBoard),
      boards: Object.fromEntries(Object.entries(derived.boards || {}).map(([name, board]) => [name, own(board)])),
    };
  }

  // `message` as an overlay asking for `categoryId` is sent it; as it is with none.
  return (message, categoryId) => {
    const derived = message.normalized?.derived;
    if (!categoryId || !derived) return message;
    if (kept.derived !== derived) kept = { derived, byCategory: new Map() };
    if (!kept.byCategory.has(categoryId)) kept.byCategory.set(categoryId, shaped(derived, categoryId));
    return { ...message, normalized: { ...message.normalized, derived: kept.byCategory.get(categoryId) } };
  };
}

// The category an overlay's connection asks for, as the id in `?category=`, or null.
function categoryAsked(url) {
  const id = Number(new URL(url, "http://feed").searchParams.get("category"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

// The rows of a node of the format that shows a ranking, best first, as `{ pilotId, place, tied }`; null for any other node.
function rankedRows({ type, board, tiers, ranking }) {
  if (type === "board" && board) return rowsOf(board.seats);
  if (type === "standings" && tiers) return rowsOf(tiers.flatMap(({ seats }) => seats));
  if (["rankingGroup", "pooled", "points"].includes(type) && ranking) return rowsOf(ranking);
  return null;
}
const rowsOf = (rows) => rows.map(({ pilotId, place, rank, tied = false }, i) => ({ pilotId, place: place ?? rank ?? i + 1, tied }));

// Each category's places in every ranking of an evaluated format, for the Format page: `{ id, name, places }`, `places` a list
// for each node of `nodes` (serializeEvaluation) that ranks, `{ pilotId, place, tied, overall }`, `overall` their place in it all.
function categoryPlaces(categories, nodes) {
  const ranked = Object.entries(nodes).flatMap(([id, node]) => {
    const rows = rankedRows(node);
    return rows ? [[id, rows]] : [];
  });
  return categories.map(({ id, name, pilotIds }) => {
    const isIn = new Set(pilotIds);
    const among = (rows) => {
      const own = rows.filter(({ pilotId }) => isIn.has(pilotId));
      const places = placesAmong(own);
      return own.map(({ pilotId, place }, i) => ({
        pilotId,
        place: places[i],
        tied: places.filter((other) => other === places[i]).length > 1,
        overall: place,
      }));
    };
    return { id, name, places: Object.fromEntries(ranked.map(([node, rows]) => [node, among(rows)])) };
  });
}

module.exports = { createCategoryFeed, categoryAsked, categoryPlaces };
