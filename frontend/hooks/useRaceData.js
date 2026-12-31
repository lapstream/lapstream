import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { createFeedLink } from "@/lib/feedLink";
import { nextClockOffset } from "@/lib/serverClock";

// The feed's address, on the port the server says it is on, asking for `category`'s leaderboards where there is one.
async function feedUrl(category) {
  const { connection } = await api.get("/api/status");
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${window.location.hostname}:${connection.wsPort}/${category ? `?category=${encodeURIComponent(category)}` : ""}`;
}

// The last message any connection on this page had, and its clock estimate. Each admin page
// opens its own connection, so a page opened from another starts with the feed as it was rather
// than blank until its first message: the race bar would drop out and back on every page change.
let last = { data: null, clock: null };

// The live feed, kept up by itself. `category` is the id of one whose pilots alone the leaderboards on it should rank
// (server/services/categoryBoards.js).
export default function useRaceData({ category = null } = {}) {
  const [data, setData] = useState(() => last.data);
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [wsAge, setWsAge] = useState(0);
  const [serverAge, setServerAge] = useState(0);

  // When the last message arrived, and how stale the SOURCE already was at that moment.
  // Age is derived from these rather than from the reported value changing -- see the
  // server-age timer below.
  const lastMessageRef = useRef({ at: Date.now(), baseAgeMs: 0 });
  // This PC's clock against the server's (lib/serverClock.js), kept as messages arrive.
  const clockRef = useRef(last.clock);
  // The server's clock now, for anything placed against the feed's timestamps: the track
  // markers. Stable, and read at call time, so a frame loop can hold it.
  const serverNow = useCallback(() => Date.now() + (clockRef.current?.offsetMs ?? 0), []);

  // The link reconnects by itself (lib/feedLink.js), and what the page last had stays up meanwhile.
  useEffect(() => {
    const onMessage = (incoming) => {
      setWsAge(0); // reset ws timer
      clockRef.current = nextClockOffset(clockRef.current, incoming.sentAtMs, Date.now());
      last = { ...last, clock: clockRef.current };
      // A heartbeat says the server is there, and nothing of how old the race data is.
      if (incoming.heartbeat) return;
      lastMessageRef.current = {
        at: Date.now(),
        baseAgeMs: Number.isFinite(incoming.status?.ageMs) ? incoming.status.ageMs : 0,
      };

      const next = { status: incoming.status, normalized: incoming.normalized || last.data?.normalized || null };
      last = { ...last, data: next };
      setData(next);
    };
    const link = createFeedLink({ urlOf: () => feedUrl(category), onMessage, onState: setConnectionStatus });
    return () => link.close();
  }, [category]);

  // WS AGE TIMER
  useEffect(() => {
    const t = setInterval(() => setWsAge((a) => a + 1000), 1000);
    return () => clearInterval(t);
  }, []);

  // SERVER AGE TIMER
  //
  // Age of the SOURCE data: how stale the server said it was when the last message
  // arrived, plus however long ago that was.
  //
  // It must not be driven by `data.status.ageMs` changing. Several producers broadcast a
  // constant `ageMs: 0` every tick (the mock and the NDJSON adapter both do), so a
  // dependency on that value never fires again after the first message while a blind
  // `+1000` interval keeps climbing -- the age ran away to "stale" on a feed that was
  // updating perfectly. Recomputing from a timestamp is correct in every case: messages
  // flowing with a fresh source hold near zero, a genuinely stale source is reported by
  // the server and keeps counting, and a dead socket keeps counting from the last
  // message rather than freezing.
  useEffect(() => {
    const recompute = () => {
      const { at, baseAgeMs } = lastMessageRef.current;
      setServerAge(baseAgeMs + (Date.now() - at));
    };
    recompute();
    const t = setInterval(recompute, 1000);
    return () => clearInterval(t);
  }, []);

  return { data, connectionStatus, wsAge, serverAge, serverNow };
}
