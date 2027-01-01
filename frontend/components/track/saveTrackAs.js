import saveByName from "@/lib/saveByName";

// Saves the track of the event `eventId` under `name`, for any event to use (lib/saveByName.js).
const saveTrackAs = (asked) =>
  saveByName({
    path: "/api/saved-tracks",
    question: (name) => `There's already a saved track called ${name}. Replace it with this track?`,
    done: (name, sure) => (sure ? `${name} is now the same as this track.` : `Saved as ${name}. You can use it at any event.`),
    ...asked,
  });

export default saveTrackAs;
