import LibraryWindow from "./LibraryWindow";

// Starts a discipline the format has no races for from a format of its own, added below the others' (`discipline` as in the
// event's entrants).
export default function StartDiscipline({ discipline, eventId, onBuild, onClose }) {
  if (!discipline) return null;
  return (
    <LibraryWindow
      title={`Choose a format for ${discipline.name}`}
      subtitle="Its races are added below the others, in sessions of their own."
      use={{ label: "Use this format", eventId, discipline: discipline.key, run: onBuild }}
      onClose={onClose}
    />
  );
}
