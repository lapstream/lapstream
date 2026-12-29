"use strict";

const LATEST = "https://api.github.com/repos/lapstream/lapstream/releases/latest";
const RELEASE_PAGE = "https://github.com/lapstream/lapstream/releases/tag/";
const ANSWER_WITHIN_MS = 5000;
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

// The version GitHub gives as the latest release, or a throw. Its tag is checked, as it goes into a link.
async function askGitHub() {
  const answer = await fetch(LATEST, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Lapstream" },
    signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
  });
  const version = /^v(\d+\.\d+\.\d+)$/.exec((await answer.json()).tag_name)?.[1];
  if (!version) throw new Error("GitHub named no release");
  return { version, url: `${RELEASE_PAGE}v${version}` };
}

// Lapstream's latest release. `read()` resolves to `{ version, url }`, or null when it isn't known. GitHub is
// only asked when something reads it, and then at most once a day, so a server nobody has signed in to (or one
// under test) contacts nothing. A venue with no internet is ordinary: it is no error, and is tried again an hour later.
function createLatestRelease({ clock }) {
  let known = null;
  let askAgainAtMs = -Infinity;
  let asking = null;

  async function ask() {
    try {
      known = await askGitHub();
      askAgainAtMs = clock.now() + DAY_MS;
    } catch {
      askAgainAtMs = clock.now() + HOUR_MS;
    } finally {
      asking = null;
    }
  }

  return {
    async read() {
      if (clock.now() >= askAgainAtMs) await (asking ??= ask());
      return known;
    },
  };
}

module.exports = { createLatestRelease };
