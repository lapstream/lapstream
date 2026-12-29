"use strict";

const { fail } = require("./shared");

// The cookie a browser keeps its session in. A device sends the same token as a bearer header.
const SESSION_COOKIE = "rd_session";

// Who may call what (docs/design/logins.md, "What each level can call"). Anything not listed
// needs an admin, so a new route stays closed until someone opens it on purpose.
//
// Open: the overlays and what they read, so OBS and spectators need nothing; the speech feed, for
// a voice that signs in no more than OBS does; signing in.
// Judge: raising and withdrawing a flag, and a flag button's press (buttons sign in as judges).
// Head judge: the Judging page -- the queue's decisions and what its decision panel reads.
const RULES = [
  ["GET", "/healthz", "open"],
  ["GET", "/api/status", "open"],
  ["GET", "/api/events/active", "open"],
  ["GET", "/api/teams", "open"],
  ["GET", "/api/overlay-order", "open"],
  ["GET", "/api/speech/stream", "open"],
  ["POST", "/api/speech/:id/done", "open"],
  ["GET", "/media/headshot", "open"],
  ["GET", "/media/teamLogo", "open"],
  ["GET", "/media/eventLogo", "open"],
  ["GET", "/media/sponsorLogo", "open"],
  ["GET", "/media/eventScene", "open"],
  ["GET", "/media/overlayCss", "open"],
  ["GET", "/api/auth/session", "open"],
  ["POST", "/api/auth/sign-in", "open"],
  ["POST", "/api/auth/sign-out", "open"],
  ["POST", "/api/auth/setup", "open"],

  ["POST", "/api/judging/flags", "judge"],
  ["POST", "/api/judging/flags/:id/withdraw", "judge"],
  ["POST", "/api/judging/button-press", "judge"],

  ["PATCH", "/api/judging/flags/:id", "headJudge"],
  ["POST", "/api/judging/flags/:id/penalty", "headJudge"],
  ["GET", "/api/penalties", "headJudge"],
  ["POST", "/api/penalties/:id/withdraw", "headJudge"],
  ["GET", "/api/heats/:id/results", "headJudge"],
  ["GET", "/api/events/:id/penalty-types", "headJudge"],
  ["GET", "/api/recordings", "headJudge"],
  ["GET", "/api/recordings/:id", "headJudge"],
  ["GET", "/media/race-recordings/*", "headJudge"],
  ["GET", "/api/judging/relay", "headJudge"],
  ["POST", "/api/judging/relay", "headJudge"],
].map(([method, pattern, level]) => ({ method, pattern, level, regex: patternRegex(pattern) }));

// An Express-style path as a RegExp: `:name` is one segment, `*` the rest. Like Express's own
// matching, it ignores case and a trailing slash, so no spelling of a path reaches a route
// under a level other than the one listed.
function patternRegex(pattern) {
  const body = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/:\w+/g, "[^/]+")
    .replace(/\*/g, ".+");
  return new RegExp(`^${body}/?$`, "i");
}

// The level a request needs: "open", a level from services/auth.js, or "admin" when no rule
// lists it. HEAD is answered as GET, so it needs what GET does.
function requiredLevel(method, path) {
  const asked = method === "HEAD" ? "GET" : method;
  return RULES.find((rule) => rule.method === asked && rule.regex.test(path))?.level || "admin";
}

// The session token a request carries: a bearer header, else the session cookie.
function tokenFrom(req) {
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "");
  if (bearer) return bearer[1];
  const cookie = (req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  // As it came: a token has nothing to decode, and decoding a malformed one throws.
  return cookie ? cookie.slice(SESSION_COOKIE.length + 1) : null;
}

// Puts the caller's session on `req.signedIn` (null when nobody is signed in), and refuses a
// request it doesn't reach: 401 with SETUP_REQUIRED or SIGN_IN_REQUIRED, which the pages
// answer with the set-up or sign-in screen, or 403 for a sign-in at too low a level.
function createAccessGate({ auth }) {
  return (req, res, next) => {
    req.signedIn = auth.sessionFor(tokenFrom(req), req.ip);
    const needed = requiredLevel(req.method, req.path);
    if (needed === "open") return next();
    if (!req.signedIn) {
      if (auth.needsSetup()) return fail(res, "Set the admin password first", 401, "SETUP_REQUIRED");
      return fail(res, "Sign in first", 401, "SIGN_IN_REQUIRED");
    }
    if (!auth.atLeast(req.signedIn.level, needed)) {
      const who = needed === "admin" ? "an admin" : "the head judge or an admin";
      return fail(res, `Only ${who} can do this`, 403, "FORBIDDEN");
    }
    next();
  };
}

module.exports = { SESSION_COOKIE, RULES, requiredLevel, tokenFrom, createAccessGate };
