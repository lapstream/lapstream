import { api } from "@/lib/api";

// Saves the format of the event `eventId` under `name`, for any event to use. A name already taken asks before this
// becomes the newest version of that one, unless the person has already said to (`sure`). Resolves to the id it is saved
// under, or null if it wasn't.
export default async function saveFormatAs({ eventId, name, sure = false, toast }) {
  const trimmed = name.trim();
  try {
    const { id } = await api.post("/api/saved-formats", { eventId, name: trimmed, replace: sure });
    toast(sure ? `This is now the newest version of ${trimmed}.` : `Saved as ${trimmed}. You can use it at any event.`, "success");
    return id;
  } catch (error) {
    if (error.code !== "DUPLICATE") {
      toast(error.message, "error");
      return null;
    }
    if (!window.confirm(`You already have a format called ${trimmed}. Make this its newest version? You can still go back to the older ones.`)) return null;
    return saveFormatAs({ eventId, name, sure: true, toast });
  }
}
