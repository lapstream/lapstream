"use strict";

// Sets what every answer from `app`, the API's or the pages' server, tells a browser: to take a file as the
// type it is sent as, so an uploaded picture is never run as a page or a script, and nothing of what runs the server.
module.exports = function setBrowserHeaders(app) {
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
};
