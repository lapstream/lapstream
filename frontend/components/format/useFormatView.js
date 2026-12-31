import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../Toast";
import { ACTIVE_EVENT, apiOf } from "./formatAddress";
import { api } from "@/lib/api";

// How often the page reloads the format, so a race finishing or a change made elsewhere
// shows without a refresh. The server works the view out in a few milliseconds.
const REFRESH_MS = 5000;

// What an event's format is called and where it is, or null for no event.
const eventOpen = (event, active) => event && { kind: event.id === active?.id ? "active" : "event", id: event.id, name: event.name, base: apiOf({ kind: "event", id: event.id }) };

// An event's format, or null where it has none yet.
async function eventView(base) {
  try {
    return await api.get(base);
  } catch (error) {
    if (error.code === "NO_FORMAT") return null;
    throw error;
  }
}

// Reads what the page shows: `{ active, open, view }`, as useFormatView gives them.
async function load(kind, id) {
  const active = await api.get("/api/events/active");
  if (kind !== "event") {
    const base = apiOf({ kind, id });
    const view = await api.get(base);
    return { active, view, open: { kind, id, name: view.template.name, base } };
  }
  const open = eventOpen(id === null || id === active?.id ? active : await api.get(`/api/events/${id}`), active);
  return { active, open, view: open && (await eventView(open.base)) };
}

// A format as the server evaluates it, the active event's unless `asked` says another (formatAddress.js), reloaded
// while the page is visible, and the way to change it: every change is a request, and the view
// it answers with is shown. `open` is whose it is, `{ kind, id, name, base }`, `kind` being active, event, template or
// builtin and `base` where the API answers for it: undefined while loading and null with no active event. `active` is the
// active event, or null, and
// `live` is null when the event has no format. `refresh` reloads it now, for a change made through another
// route, such as a race's results. `onRulesChanged(groups)` is told of a change that gives groups
// other rules than their flown races were scored by (raceControl/ScoreAgain.jsx).
export default function useFormatView({ asked = ACTIVE_EVENT, onRulesChanged = () => {} } = {}) {
  const { kind, id } = asked;
  const toast = useToast();
  const [open, setOpen] = useState(undefined);
  const [active, setActive] = useState(null);
  const [live, setLive] = useState(undefined);
  const [pilots, setPilots] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);
  // A reload that started before a change must not overwrite the view the change returned.
  const writes = useRef(0);
  // The version on screen, kept outside state so a queued edit reads the newest one.
  const version = useRef(null);
  const queue = useRef(Promise.resolve());

  const show = useCallback((next) => {
    version.current = next ? next.version : null;
    setLive(next);
  }, []);

  const refresh = useCallback(async () => {
    const startedAt = writes.current;
    try {
      const [found, pilotList] = await Promise.all([load(kind, id), api.get("/api/pilots")]);
      if (startedAt !== writes.current) return;
      setOpen(found.open);
      setActive(found.active || null);
      setPilots(pilotList || []);
      show(found.view);
      setLoadError(null);
    } catch (error) {
      setLoadError(error.message);
    }
  }, [show, kind, id]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Sends one change and shows the view it answers with, which it also returns (null when the
  // server refused it). `success` is the toast, or a function of the answer that returns one.
  const act = async (request, success) => {
    writes.current += 1;
    setBusy(true);
    try {
      const data = await request();
      if (data && data.graph) show(data);
      else await refresh();
      const message = typeof success === "function" ? success(data) : success;
      if (message) toast(message, "success");
      if (data?.rulesChanged?.length) onRulesChanged(data.rulesChanged);
      return data;
    } catch (error) {
      toast(error.message, "error");
      return null;
    } finally {
      setBusy(false);
    }
  };

  // `act` for canvas changes, which run one after another: `request` gets the version the one
  // before answered with, so a quick second edit isn't refused as stale.
  const actInTurn = (request, success) => {
    const next = queue.current.then(() => act(() => request(version.current), success));
    queue.current = next.catch(() => null);
    return next;
  };

  return { open, active, live, pilots, busy, loadError, act, actInTurn, refresh };
}
