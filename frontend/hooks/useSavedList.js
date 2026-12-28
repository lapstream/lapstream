import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// The list at `path` of what is saved by name for any event to use, and what is done to it, each change taking
// the list the server answers with under `key`. The words: `what` one of them is ("template"), what it is
// saved `from` ("format"), and who `keeps` a copy when it is deleted. `items` is null while they load. `save`,
// `rename` and `remove` resolve to whether it went through, after `onChanged`, if there is one. `save` asks before it
// replaces one, unless the person has already said to (`sure`).
export default function useSavedList({ path, key, what, from, keeps, onChanged, toast }) {
  const [items, setItems] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .get(path)
      .then((rows) => live && setItems(rows || []))
      .catch((error) => {
        if (!live) return;
        setItems([]);
        toast(error.message, "error");
      });
    return () => {
      live = false;
    };
  }, [path, toast]);

  const send = async (request, message) => {
    setSaving(true);
    try {
      setItems((await request())[key]);
      await onChanged?.();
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
  const save = async (eventId, name, { sure = false } = {}) => {
    const trimmed = name.trim();
    const taken = (items || []).find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
    if (taken && !sure && !window.confirm(`There's already a ${what} called ${taken.name}. Replace it with this ${from}?`)) return false;
    return send(() => api.post(path, { eventId, name, replace: Boolean(taken) }), taken ? `Replaced the ${what} ${trimmed}` : `Saved as ${trimmed}`);
  };
  const rename = (item, name) => send(() => api.put(`${path}/${item.id}`, { name }), `Renamed the ${what} to ${name.trim()}`);
  const remove = async (item) => {
    if (!window.confirm(`Delete the ${what} ${item.name}? ${keeps} keep their own copy.`)) return false;
    return send(() => api.del(`${path}/${item.id}`), `Deleted the ${what} ${item.name}`);
  };

  return { items, saving, save, rename, remove };
}
