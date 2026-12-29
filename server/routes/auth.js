"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { SESSION_COOKIE, tokenFrom } = require("./access");
const { createSignInLimit } = require("../services/signInLimit");
const { isServerComputer } = require("../services/serverComputer");

// The cookie outlives any session (they end after 6 hours idle, services/auth.js), so it is
// the server, not the browser, that decides when a sign-in ends.
const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 24 * 60 * 60 * 1000 };

// /api/auth/*: who is signed in, signing in and out, the first admin password, and the
// admin's Passwords dialog. Which of these need a sign-in is in access.js.
module.exports = function createAuthRouter({ auth }) {
  const router = express.Router();
  const signInLimit = createSignInLimit();
  router.use("/api/auth", express.json());

  // Hands a new session to the caller: a cookie for a browser, or, for a device that asked
  // (`device: true`), the token itself to send as a bearer header.
  function begin(req, res, { token, session }) {
    const device = req.body?.device === true;
    if (!device) res.cookie(SESSION_COOKIE, token, COOKIE_OPTIONS);
    ok(res, { name: session.name, level: session.level, ...(device ? { token } : {}) });
  }

  router.get("/api/auth/session", (req, res) => {
    const { signedIn } = req;
    ok(res, {
      signedIn: signedIn ? { name: signedIn.name, level: signedIn.level } : null,
      setupRequired: auth.needsSetup(),
    });
  });

  router.post("/api/auth/sign-in", async (req, res) => {
    try {
      begin(req, res, await signInLimit.trying(req.ip, () => auth.signIn(req.body || {}, req.ip)));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post("/api/auth/setup", async (req, res) => {
    try {
      begin(req, res, await auth.completeSetup(req.body || {}, req.ip));
      // The Electron launcher reads this line to stop showing the set-up code (electron/main.js).
      console.log("Admin password set");
    } catch (error) {
      fail(res, error);
    }
  });

  router.post("/api/auth/sign-out", (req, res) => {
    auth.signOut(tokenFrom(req));
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    ok(res, null);
  });

  router.get("/api/auth/passwords", (req, res) => ok(res, auth.passwordsSet()));

  // Whether an admin may sign in from other devices (`allowed`), and whether the one asking is the server's
  // computer, the only one that may change it (`changeable`).
  const adminFromOtherDevices = (req) => ({ allowed: auth.adminFromOtherDevices(), changeable: isServerComputer(req.ip) });
  router.get("/api/auth/admin-from-other-devices", (req, res) => ok(res, adminFromOtherDevices(req)));
  router.put("/api/auth/admin-from-other-devices", (req, res) => {
    try {
      auth.setAdminFromOtherDevices(req.body?.allowed, req.ip);
      ok(res, adminFromOtherDevices(req));
    } catch (error) {
      fail(res, error);
    }
  });

  router.put("/api/auth/passwords/:level", async (req, res) => {
    try {
      await auth.setPassword(req.params.level, req.body?.password, { keepSessionId: req.signedIn?.id });
      ok(res, auth.passwordsSet());
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
};
