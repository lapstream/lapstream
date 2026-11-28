// Measuring what an overlay drew, for the geometry checks.

// An element's box in page coordinates, as edges.
async function box(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return { left: x, right: x + width, top: y, bottom: y + height };
}

// Whether two boxes overlap. Touching edges do not.
const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

module.exports = { box, hits };
