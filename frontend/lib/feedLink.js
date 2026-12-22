// A page's link to the live feed's WebSocket, kept up by itself: when the connection goes it opens
// another, until the page closes the link, as nobody is at an OBS source or a wall screen to
// reload it.

// The wait before trying again.
export const RETRY_MS = 2000;
// How long an attempt may take to connect. On a dead network it neither opens nor fails.
export const CONNECT_MS = 10_000;
// An open connection silent for this long is given up. With a cable pulled a socket never closes,
// so silence is the only sign; the server sends a heartbeat every 5 seconds to break it
// (server/websocketServer.js), and this allows for two going missing.
export const SILENT_MS = 15_000;
const CHECK_MS = 1000;

// Opens the link. `urlOf()` answers with the feed's address, asked afresh for each attempt;
// `onMessage(message)` gets every message, heartbeats too; `onState(state)` hears each change
// between "connected" and "disconnected". Answers with `{ close }`.
export function createFeedLink({ urlOf, onMessage, onState, Socket = WebSocket }) {
  // The one attempt or connection in use. A callback from any other is ignored, as a socket given
  // up can still speak.
  let current = null;
  let retry = null;
  let state = "connecting";

  const change = (next) => {
    if (next === state) return;
    state = next;
    onState(next);
  };

  function giveUp(attempt) {
    if (attempt !== current) return;
    current = null;
    attempt.socket?.close();
    change("disconnected");
    retry = setTimeout(connect, RETRY_MS);
  }

  function listen(attempt, socket) {
    const whileCurrent = (act) => (event) => {
      if (attempt === current) act(event);
    };
    attempt.socket = socket;
    socket.onopen = whileCurrent(() => {
      Object.assign(attempt, { heardAt: Date.now(), limitMs: SILENT_MS });
      change("connected");
    });
    socket.onmessage = whileCurrent(({ data }) => {
      attempt.heardAt = Date.now();
      onMessage(JSON.parse(data));
    });
    socket.onclose = () => giveUp(attempt);
  }

  async function connect() {
    const attempt = { socket: null, heardAt: Date.now(), limitMs: CONNECT_MS };
    current = attempt;
    try {
      const url = await urlOf();
      if (attempt === current) listen(attempt, new Socket(url));
    } catch {
      giveUp(attempt);
    }
  }

  const watch = setInterval(() => {
    if (current && Date.now() - current.heardAt >= current.limitMs) giveUp(current);
  }, CHECK_MS);
  connect();

  return {
    close() {
      clearInterval(watch);
      clearTimeout(retry);
      const socket = current?.socket;
      current = null;
      socket?.close();
    },
  };
}
