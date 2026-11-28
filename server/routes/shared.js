"use strict";

// What the resource routers share: the id pattern, the response envelope and the read-one
// route.

const NUMERIC_ID = /^\d+$/;

// A success in the { data, error } envelope.
function ok(res, data) {
  res.status(200).json({ data, error: null });
}

// A refusal in the { data, error } envelope; `error` may be an Error or a plain string. The
// status and code default to the error's own (a FormatError carries them), else 400.
function fail(res, error, status = error?.status || 400, code = error?.code || "BAD_REQUEST") {
  res.status(status).json({ data: null, error: { message: error.message || String(error), code } });
}

// GET /api/<things>/:id. An id that isn't a number is answered by `list`, the list route; a
// record `get` cannot find is a 404 saying `notFound`.
function getById({ get, list, notFound }) {
  return (req, res) => {
    if (!NUMERIC_ID.test(req.params.id)) return list(req, res);
    try {
      const data = get(Number(req.params.id));
      if (!data) {
        fail(res, notFound, 404, "NOT_FOUND");
        return;
      }
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  };
}

// A route on one record, /api/<things>/:id. An id that isn't a number is refused ("Missing
// <what> id"); otherwise `act(id, body, req)` runs and what it returns is sent, or what it
// throws is refused.
function byId(what, act) {
  return (req, res) => {
    try {
      if (!NUMERIC_ID.test(req.params.id)) throw new Error(`Missing ${what} id`);
      ok(res, act(Number(req.params.id), req.body || {}, req));
    } catch (error) {
      fail(res, error);
    }
  };
}

module.exports = { NUMERIC_ID, ok, fail, getById, byId };
