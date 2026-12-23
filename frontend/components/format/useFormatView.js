import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// How often the page reloads the format, so a race finishing or a change made elsewhere
// shows without a refresh. The server works the view out in a few milliseconds.
const REFRESH_MS = 5000;

// The active event's format as the server evaluates it (GET /api/events/:id/format), reloaded
// while the page is visible, and the way to change it: every change is a request, and the view
// it answers with is shown. `event` is undefined while loading and null with no active event;
// `live` is null when the event has no format, and `presets` and `templates` then list the
// built-in formats and the saved templates it can start from, unless `starts` is false, for a
// page that doesn't build formats. `refresh` reloads it now, for a change made through another
// route, such as a race's results. `onRulesChanged(groups)` is told of a change that gives groups
// other rules than their flown races were scored by (raceControl/ScoreAgain.jsx).
export default function useFormatView({ starts: offerStarts = true, onRulesChanged = () => {} } = {}) {
  const toast = useToast();
  const [event, setEvent] = useState(undefined);
  const [live, setLive] = useState(undefined);
  const [pilots, setPilots] = useState([]);
  const [presets, setPresets] = useState(null);
  const [templates, setTemplates] = useState(null);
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
      const [active, pilotList] = await Promise.all([api.get("/api/events/active"), api.get("/api/pilots")]);
      let next = null;
      if (active) {
        try {
          next = await api.get(`/api/events/${active.id}/format`);
        } catch (error) {
          if (error.code !== "NO_FORMAT") throw error;
        }
      }
      const starts = offerStarts && active && !next ? await Promise.all([api.get("/api/format-presets"), api.get("/api/format-templates")]) : null;
      if (startedAt !== writes.current) return;
      if (starts) {
        setPresets(starts[0]);
        setTemplates(starts[1]);
      }
      setEvent(active || null);
      setPilots(pilotList || []);
      show(next);
      setLoadError(null);
    } catch (error) {
      setLoadError(error.message);
    }
  }, [show, offerStarts]);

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

  return { event, live, pilots, presets, templates, busy, loadError, act, actInTurn, refresh };
}
