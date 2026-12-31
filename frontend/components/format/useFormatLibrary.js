import { useCallback, useEffect, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

const TEMPLATES = "/api/format-templates";

const saved = (template) => ({ ...template, kind: "template", key: `template:${template.id}` });
const builtIn = ({ key, ...preset }) => ({ ...preset, kind: "builtin", id: key, key: `builtin:${key}` });

// Hands the browser `data` as a file to save.
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// The format library: the user's own templates (`mine`) and the built-in formats (`builtIn`), null while they load, each
// with its `kind` and `id` (formatAddress.js), its name, description and sessions, and a `key` no other has. Each change
// is sent as it is made: `update` answers whether it went through, `copy` the new template's id or null, and `onRemoved` is
// told of one deleted. `file` is the file being looked at, or null: what the server found in it (POST
// /api/format-templates/file) with its `text`, or only its `name` and the `problem` with it.
export default function useFormatLibrary({ onRemoved = () => {} } = {}) {
  const toast = useToast();
  const [mine, setMine] = useState(null);
  const [presets, setPresets] = useState(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const setTemplates = useCallback((templates) => setMine(templates.map(saved)), []);
  useEffect(() => {
    let isGone = false;
    Promise.all([api.get("/api/format-presets"), api.get(TEMPLATES)])
      .then(([found, templates]) => {
        if (isGone) return;
        setPresets(found.map(builtIn));
        setTemplates(templates);
      })
      .catch((error) => !isGone && toast(error.message, "error"));
    return () => {
      isGone = true;
    };
  }, [toast, setTemplates]);

  // `message` is what to say once it is done, or makes that of the answer.
  const send = async (request, message) => {
    setBusy(true);
    try {
      const answer = await request();
      setTemplates(answer.templates);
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
      setFile({ ...(await api.post(`${TEMPLATES}/file`, { file: text })), text });
    } catch (error) {
      setFile({ name: chosen.name, problem: error.message });
    } finally {
      setBusy(false);
    }
  };

  const saveAsFile = async ({ id, name }) => {
    try {
      download(`${name}.json`, { madeWith: __APP_VERSION__, ...(await api.get(`${TEMPLATES}/${id}/file`)) });
    } catch (error) {
      toast(error.message, "error");
    }
  };

  // Saves what is in the file looked at and answers its id, or null. `how` is for a name that is taken: `{ keepBoth }` or
  // `{ replace }`.
  const addFile = async (how = {}) => {
    const answer = await send(() => api.post(TEMPLATES, { file: file.text, ...how }), ({ id, templates }) => `Added ${templates.find((t) => t.id === id).name}`);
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
    copy: async ({ id }) => (await send(() => api.post(TEMPLATES, { preset: id }), "Saved as a template of your own"))?.id ?? null,
    update: async ({ id }, { name, description }) => Boolean(await send(() => api.put(`${TEMPLATES}/${id}`, { name, description }), `Saved ${name.trim()}`)),
    remove: async (item) => {
      if (await send(() => api.del(`${TEMPLATES}/${item.id}`), `Deleted ${item.name}`)) onRemoved(item);
    },
  };
}
