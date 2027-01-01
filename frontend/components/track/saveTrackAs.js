import { api } from "@/lib/api";

// Saves the track of the event `eventId` under `name`, for any event to use. A name already taken asks before it replaces
// that one, unless the person has already said to (`sure`). Resolves to the saved track's id, or null if it wasn't saved.
export default async function saveTrackAs({ eventId, name, sure = false, toast }) {
  const trimmed = name.trim();
  const save = (replace) => api.post("/api/saved-tracks", { eventId, name: trimmed, replace });
  try {
    const { id } = await save(sure);
    toast(sure ? `${trimmed} is now the same as this track.` : `Saved as ${trimmed}. You can use it at any event.`, "success");
    return id;
  } catch (error) {
    if (error.code !== "DUPLICATE") {
      toast(error.message, "error");
      return null;
    }
    if (!window.confirm(`There's already a saved track called ${trimmed}. Replace it with this track?`)) return null;
    return saveTrackAs({ eventId, name, sure: true, toast });
  }
}
