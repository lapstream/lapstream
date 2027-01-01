import { api } from "@/lib/api";

// Saves the track or the format of the event `eventId` under `name`, for any event to use, by a request to `path`. A
// name already taken asks `question(name)` before it replaces that one, unless the person has already said to (`sure`).
// `done(name, sure)` is what to say afterwards. Resolves to the id it is saved under, or null if it wasn't.
export default async function saveByName({ path, eventId, name, sure = false, question, done, toast }) {
  const trimmed = name.trim();
  try {
    const { id } = await api.post(path, { eventId, name: trimmed, replace: sure });
    toast(done(trimmed, sure), "success");
    return id;
  } catch (error) {
    if (error.code !== "DUPLICATE") {
      toast(error.message, "error");
      return null;
    }
    if (!window.confirm(question(trimmed))) return null;
    return saveByName({ path, eventId, name, sure: true, question, done, toast });
  }
}
