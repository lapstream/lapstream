// Saving a screenshot for a person to look at: a geometry check can pass on a graphic that is
// plainly wrong.
const fs = require("node:fs");
const path = require("node:path");

const SHOT_DIR = path.resolve(__dirname, "../../.screenshots");

// Saves the page to .screenshots/<name>.png. `name` may start with a folder ("judging/recap");
// `options` go to Playwright's screenshot, e.g. a `clip`.
async function shoot(page, name, options = {}) {
  const file = path.join(SHOT_DIR, `${name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, ...options });
}

module.exports = { shoot };
