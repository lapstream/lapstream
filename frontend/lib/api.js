// The event fired when a call finds nobody signed in.
export const SESSION_ENDED = "session-ended";
const SIGNED_OUT_CODES = new Set(["SIGN_IN_REQUIRED", "SETUP_REQUIRED"]);

// Tells the page when a refusal means the sign-in has ended (idle, signed out elsewhere, or
// its password changed), so its SessionGate shows the sign-in screen.
function noticeSignedOut(status, refusal) {
  if (status === 401 && SIGNED_OUT_CODES.has(refusal?.code)) window.dispatchEvent(new Event(SESSION_ENDED));
}

// One call to the server's API, on the page's own origin: whatever served the page passes
// /api through to the API server (vite.config.js, server/staticServer.js), so the browser
// treats every call as same-origin. Answers with the response's `data`, or throws an Error
// carrying the server's own message, its `code` (null when it sent none) and the HTTP
// `status`, so a page can show the server's reason for a refusal. The server words an error
// either as a string or as `{ message, code }`; both read the same here. A body goes as JSON.
// `options` are passed to fetch (`{ cache: "no-store" }`).
async function call(method, path, body, options = {}) {
  const res = await fetch(path, {
    ...options,
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  const refusal = json?.error;
  noticeSignedOut(res.status, refusal);
  if (!res.ok || refusal) {
    const message = typeof refusal === "string" ? refusal : refusal?.message;
    const error = new Error(message || `${method} ${path} failed (${res.status})`);
    error.code = refusal?.code || null;
    error.status = res.status;
    throw error;
  }
  return json?.data ?? null;
}

// The server's API, for every page.
export const api = {
  get: (path, options) => call("GET", path, undefined, options),
  post: (path, body = {}) => call("POST", path, body),
  put: (path, body = {}) => call("PUT", path, body),
  patch: (path, body = {}) => call("PATCH", path, body),
  del: (path) => call("DELETE", path),
};
