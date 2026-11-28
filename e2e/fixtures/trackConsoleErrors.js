// Collects every error the page throws or logs, for a test to assert is empty. A React error
// renders blank, and a blank page reads as a layout bug rather than as a crash.
function trackConsoleErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

module.exports = { trackConsoleErrors };
