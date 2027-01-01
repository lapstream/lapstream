import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const PATH = "/api/saved-looks";

// The looks saved by name for any event to use, and what is done to them, each change taking the list the server
// answers with. `items` is null while they load. `save`, `rename` and `remove` resolve to whether it went through.
export default function useSavedLooks(toast) {
  const [items, setItems] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .get(PATH)
      .then((rows) => live && setItems(rows || []))
      .catch((error) => {
        if (!live) return;
        setItems([]);
        toast(error.message, "error");
      });
    return () => {
      live = false;
    };
  }, [toast]);

  const send = async (request, message) => {
    setSaving(true);
    try {
      setItems((await request()).looks);
      toast(message, "success");
      return true;
    } catch (error) {
      toast(error.message, "error");
      return false;
    } finally {
      setSaving(false);
    }
  };
  // A name already taken offers to replace that one rather than refusing.
  const save = async (eventId, name) => {
    const trimmed = name.trim();
    const taken = (items || []).find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
    if (taken && !window.confirm(`There's already a saved look called ${taken.name}. Replace it with this look?`)) return false;
    return send(() => api.post(PATH, { eventId, name, replace: Boolean(taken) }), taken ? `Replaced the saved look ${trimmed}` : `Saved as ${trimmed}`);
  };
  const rename = (item, name) => send(() => api.put(`${PATH}/${item.id}`, { name }), `Renamed the saved look to ${name.trim()}`);
  const remove = async (item) => {
    if (!window.confirm(`Delete the saved look ${item.name}? Events using it keep their own copy.`)) return false;
    return send(() => api.del(`${PATH}/${item.id}`), `Deleted the saved look ${item.name}`);
  };

  return { items, saving, save, rename, remove };
}
