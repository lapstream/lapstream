import { useEffect, useState } from "react";
import { useToast } from "../components/Toast";
import { api } from "@/lib/api";

// Loads the settings a page edits (`fields`, out of the server's whole set) and saves them. The
// rest are never sent from that page, so a save there cannot revert an edit made on another: the
// Timing page sends the source's, Judging's setup the recording's, and the video slot map has a
// route of its own. A save of fields a running source doesn't use leaves it running.
//
// Every save sends all of the page's fields, not only the one that changed: a value typed but not
// yet saved -- a race frame URL before its Save button -- goes with the next save, so Start
// starts what the page shows.
//
// `settings` is null until the saved settings arrive, and stays null with `error` set if they
// cannot be loaded. Nothing is shown in their place: any save sends every field, so one click on
// stand-in values would write them over the real settings. `fields` must not change while mounted.
export default function useSettings(fields) {
  const toast = useToast();
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState(null);
  const pick = (all) => Object.fromEntries(fields.map((key) => [key, all[key]]));

  useEffect(() => {
    api
      .get("/api/settings")
      .then((all) => setSettings(pick(all)))
      .catch((err) => setError(err.message));
  }, []);

  // Change one setting on the page without saving it, for fields saved when they lose focus.
  const edit = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));

  // Save the page's settings with `changes` applied, then show what the server kept. Resolves
  // true once saved, and false when the server refused, its reason shown.
  const save = async (changes) => {
    try {
      setSettings(pick(await api.post("/api/settings", { ...settings, ...changes })));
      toast("Settings saved", "success");
      return true;
    } catch (err) {
      toast(err.message, "error");
      return false;
    }
  };

  return { settings, error, edit, save };
}
