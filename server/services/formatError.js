"use strict";

// An error a route can answer with directly.
class FormatError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

module.exports = { FormatError };
