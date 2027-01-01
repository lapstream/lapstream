import { useCallback, useEffect, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

const SAVED_FORMATS = "/api/saved-formats";

const saved = (format) => ({ ...format, kind: "saved", key: `saved:${format.id}` });
const builtIn = ({ key, ...preset }) => ({ ...preset, kind: "builtin", id: key, key: `builtin:${key}` });

// Hands the browser `data` as a file to save.
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// The format library: the user's own saved formats (`mine`) and the built-in formats (`builtIn`), null while they load,
// each with its `kind` and `id` (formatAddress.js), its name, description and sessions, and a `key` no other has. Each
// change is sent as it is made: `update` answers whether it went through, `copy` the new saved format's id or null, and
// `onRemoved` is told of one deleted. `file` is the file being looked at, or null: what the server found in it (POST
// /api/saved-formats/file) with its `text`, or only its `name` and the `problem` with it.
export default function useFormatLibrary({ onRemoved = () => {} } = {}) {
  const toast = useToast();
  const [mine, setMine] = useState(null);
  const [presets, setPresets] = useState(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const setSavedFormats = useCallback((savedFormats) => setMine(savedFormats.map(saved)), []);
  useEffect(() => {
    let isGone = false;
    Promise.all([api.get("/api/format-presets"), api.get(SAVED_FORMATS)])
      .then(([found, savedFormats]) => {
        if (isGone) return;
        setPresets(found.map(builtIn));
        setSavedFormats(savedFormats);
      })
      .catch((error) => !isGone && toast(error.message, "error"));
    return () => {
      isGone = true;
    };
  }, [toast, setSavedFormats]);

  // `message` is what to say once it is done, or makes that of the answer.
  const send = async (request, message) => {
    setBusy(true);
    try {
      const answer = await request();
      setSavedFormats(answer.savedFormats);
      toast(typeof message === "function" ? message(answer) : message, "success");
      return answer;
    } catch (error) {
      toast(error.message, "error");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const lookAt = async (chosen) => {
    setBusy(true);
    try {
      const text = await chosen.text();
      setFile({ ...(await api.post(`${SAVED_FORMATS}/file`, { file: text })), text });
    } catch (error) {
      setFile({ name: chosen.name, problem: error.message });
    } finally {
      setBusy(false);
    }
  };

  const saveAsFile = async ({ id, name }) => {
    try {
      download(`${name}.json`, { madeWith: __APP_VERSION__, ...(await api.get(`${SAVED_FORMATS}/${id}/file`)) });
    } catch (error) {
      toast(error.message, "error");
    }
  };

  // Saves what is in the file looked at and answers its id, or null. `how` is for a name that is taken: `{ keepBoth }` or
  // `{ replace }`.
  const addFile = async (how = {}) => {
    const answer = await send(() => api.post(SAVED_FORMATS, { file: file.text, ...how }), ({ id, savedFormats }) => `Added ${savedFormats.find((t) => t.id === id).name}`);
    if (answer) setFile(null);
    return answer?.id ?? null;
  };

  return {
    file,
    lookAt,
    addFile,
    closeFile: () => setFile(null),
    saveAsFile,
    mine,
    builtIn: presets,
    busy,
    copy: async ({ id }) => (await send(() => api.post(SAVED_FORMATS, { preset: id }), "Saved a copy of your own"))?.id ?? null,
    update: async ({ id }, { name, description }) => Boolean(await send(() => api.put(`${SAVED_FORMATS}/${id}`, { name, description }), `Saved ${name.trim()}`)),
    remove: async (item) => {
      if (await send(() => api.del(`${SAVED_FORMATS}/${item.id}`), `Deleted ${item.name}`)) onRemoved(item);
    },
  };
}
