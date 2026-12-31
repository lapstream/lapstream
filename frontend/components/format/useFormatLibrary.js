import { useCallback, useEffect, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

const TEMPLATES = "/api/format-templates";

const saved = (template) => ({ ...template, kind: "template", key: `template:${template.id}` });
const builtIn = ({ key, ...preset }) => ({ ...preset, kind: "builtin", id: key, key: `builtin:${key}` });

// The format library: the user's own templates (`mine`) and the built-in formats (`builtIn`), null while they load, each
// with its `kind` and `id` (formatAddress.js), its name, description and sessions, and a `key` no other has. Each change
// is sent as it is made: `update` answers whether it went through, `copy` the new template's id or null, and `onRemoved` is
// told of one deleted.
export default function useFormatLibrary({ onRemoved = () => {} } = {}) {
  const toast = useToast();
  const [mine, setMine] = useState(null);
  const [presets, setPresets] = useState(null);
  const [busy, setBusy] = useState(false);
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

  const send = async (request, message) => {
    setBusy(true);
    try {
      const answer = await request();
      setTemplates(answer.templates);
      toast(message, "success");
      return answer;
    } catch (error) {
      toast(error.message, "error");
      return null;
    } finally {
      setBusy(false);
    }
  };

  return {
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
