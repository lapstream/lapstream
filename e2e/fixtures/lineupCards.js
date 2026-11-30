const { expect } = require("@playwright/test");

// A lineup board's cards sit in one row, inside the 1920 canvas. The cards divide the canvas
// exactly, so a rounding error puts the last one on a second line, which no assertion on the
// card count would catch. Both lineup boards reach this layout (lineupBoard.jsx).
async function expectCardsInOneRow(page) {
  const boxes = await page
    .locator(".lineup-card")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
  expect(Math.min(...boxes.map((b) => b.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(1920);
}

module.exports = { expectCardsInOneRow };
