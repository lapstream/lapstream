// Which admin pages each sign-in can open (docs/design/logins.md). The server decides what each
// level may call (server/routes/access.js); this only keeps a page off the menu, and out of
// reach, when every call it makes would be refused.

export const LEVEL_LABELS = { judge: "Judge", headJudge: "Head judge", admin: "Admin" };

const LEVELS = ["judge", "headJudge", "admin"];
// The pages below the admin's level; any other page needs an admin.
const PAGE_LEVELS = { "/judge-panel": "judge", "/judging": "headJudge" };

// Whether a sign-in at `level` can open the page at `path`.
export function canOpen(level, path) {
  const needed = PAGE_LEVELS[path] || "admin";
  return LEVELS.indexOf(level) >= LEVELS.indexOf(needed);
}

// Whether the live feed sends a sign-in at `level` every judge's flags, not only its own
// (server/services/feedView.js).
export function seesEveryFlag(level) {
  return LEVELS.indexOf(level) >= LEVELS.indexOf("headJudge");
}

// Where a sign-in at `level` lands when it opens a page it can't: its own main page.
export function homeFor(level) {
  if (level === "judge") return "/judge-panel";
  if (level === "headJudge") return "/judging";
  return "/";
}
