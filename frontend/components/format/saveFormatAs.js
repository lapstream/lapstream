import saveByName from "@/lib/saveByName";

// Saves the format of the event `eventId` under `name`, for any event to use (lib/saveByName.js).
const saveFormatAs = (asked) =>
  saveByName({
    path: "/api/saved-formats",
    question: (name) => `You already have a format called ${name}. Make this its newest version? You can still go back to the older ones.`,
    done: (name, sure) => (sure ? `This is now the newest version of ${name}.` : `Saved as ${name}. You can use it at any event.`),
    ...asked,
  });

export default saveFormatAs;
