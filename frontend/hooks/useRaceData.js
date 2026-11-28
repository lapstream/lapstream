import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { nextClockOffset } from "@/lib/serverClock";

function getDefaultWsPort() {
  if (import.meta.env.VITE_WS_PORT) return import.meta.env.VITE_WS_PORT;
  if (typeof window !== "undefined") {
    if (window.location.port && window.location.port !== "3000") return window.location.port;
    return "3001";
  }
  return "3001";
}

// The last message any connection on this page had, and its clock estimate. Each admin page
// opens its own connection, so a page opened from another starts with the feed as it was rather
// than blank until its first message: the race bar would drop out and back on every page change.
let last = { data: null, clock: null };

export default function useRaceData() {
  const [data, setData] = useState(() => last.data);
  const [connectionStatus, setConnectionStatus] = useState("connecting");
  const [wsAge, setWsAge] = useState(0);
  const [serverAge, setServerAge] = useState(0);
  const [wsPort, setWsPort] = useState(null);
  const [wsReady, setWsReady] = useState(false);

  const wsRef = useRef(null);
  // When the last message arrived, and how stale the SOURCE already was at that moment.
  // Age is derived from these rather than from the reported value changing -- see the
  // server-age timer below.
  const lastMessageRef = useRef({ at: Date.now(), baseAgeMs: 0 });
  // This PC's clock against the server's (lib/serverClock.js), kept as messages arrive.
  const clockRef = useRef(last.clock);
  // The server's clock now, for anything placed against the feed's timestamps: the track
  // markers. Stable, and read at call time, so a frame loop can hold it.
  const serverNow = useCallback(() => Date.now() + (clockRef.current?.offsetMs ?? 0), []);

  // WebSocket connect logic (wait until wsReady)
  useEffect(() => {
    if (!wsReady) return;
    const port = wsPort || getDefaultWsPort();
    const protocol = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss" : "ws";
    const wsUrl = `${protocol}://${window.location.hostname}:${port}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => setConnectionStatus("connected");
    ws.onerror = () => setConnectionStatus("error");
    ws.onclose = () => setConnectionStatus("disconnected");

    ws.onmessage = (msg) => {
      setWsAge(0); // reset ws timer
      const incoming = JSON.parse(msg.data);
      clockRef.current = nextClockOffset(clockRef.current, incoming.sentAtMs, Date.now());
      lastMessageRef.current = {
        at: Date.now(),
        baseAgeMs: Number.isFinite(incoming?.status?.ageMs) ? incoming.status.ageMs : 0,
      };

      const next = { status: incoming.status, normalized: incoming.normalized || last.data?.normalized || null };
      last = { data: next, clock: clockRef.current };
      setData(next);
    };

    return () => ws.close();
  }, [wsPort, wsReady]);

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

  useEffect(() => {
    // Fetch wsPort from status endpoint before connecting
    const fetchPort = async () => {
      try {
        const wsPort = (await api.get("/api/status"))?.connection?.wsPort;
        setWsPort(wsPort ? String(wsPort) : getDefaultWsPort());
      } catch (_) {
        setWsPort(getDefaultWsPort());
      } finally {
        setWsReady(true);
      }
    };
    fetchPort();
  }, []);

  return { data, connectionStatus, wsAge, serverAge, serverNow };
}
