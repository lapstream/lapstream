import { useState } from "react";
import { api } from "@/lib/api";
import useEditedList from "../../hooks/useEditedList";
import saveFormatAs from "./saveFormatAs";

const SAVED_FORMATS = "/api/saved-formats";

// Hands the browser `data` as a file to save.
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

// Every format there is, as GET /api/formats lists them, and what is done to them: `formats`, null until they load, and
// `busy` while a change is on its way. `save(eventId, name)` keeps an event's own by name and resolves to its id, or
// null. `update(format, { name, description })` and `remove(format)` resolve to null where they were refused. `file` is
// the file being looked at, or null: what the server found in it (POST /api/saved-formats/file) with its `text`, or
// only its `name` and the `problem` with it.
export default function useFormats(toast) {
  const { list, busy, during, send } = useEditedList("/api/formats", toast);
  const [file, setFile] = useState(null);

  const lookAt = async (chosen) => {
    try {
      const text = await chosen.text();
      setFile({ ...(await api.post(`${SAVED_FORMATS}/file`, { file: text })), text });
    } catch (error) {
      setFile({ name: chosen.name, problem: error.message });
    }
  };

  // Saves what is in the file looked at and resolves to its id, or null. `how` is for a name that is taken: `{ keepBoth
  // }` or `{ replace }`.
  const addFile = async (how = {}) => {
    const answer = await send(() => api.post(SAVED_FORMATS, { file: file.text, ...how }), ({ name }) => `Added ${name}.`);
    if (answer) setFile(null);
    return answer?.id ?? null;
  };

  const saveAsFile = async ({ savedFormatId, name }) => {
    try {
      download(`${name}.json`, { madeWith: __APP_VERSION__, ...(await api.get(`${SAVED_FORMATS}/${savedFormatId}/file`)) });
    } catch (error) {
      toast(error.message, "error");
    }
  };

  return {
    formats: list,
    busy,
    file,
    lookAt,
    addFile,
    closeFile: () => setFile(null),
    saveAsFile,
    save: (eventId, name) => during(() => saveFormatAs({ eventId, name, toast })),
    update: ({ savedFormatId }, { name, description }) => send(() => api.put(`${SAVED_FORMATS}/${savedFormatId}`, { name, description }), `Saved ${name.trim()}.`),
    remove: ({ savedFormatId, name, events }) =>
      send(() => api.del(`${SAVED_FORMATS}/${savedFormatId}`), `${name} is deleted.${events.length ? " The events that used it keep their own copy." : ""}`),
  };
}
