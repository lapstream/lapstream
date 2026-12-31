import { Dialog } from "../ui/dialog";
import FormatChooser from "./FormatChooser";

// Starts a discipline the format has no races for from a format of its own, added below the others' (`discipline` as in the
// event's entrants).
export default function StartDiscipline({ discipline, eventId, onBuild, onClose, busy }) {
  if (!discipline) return null;
  return (
    <Dialog title={`Choose a format for ${discipline.name}`} subtitle="Its races are added below the others, in sessions of their own." onClose={onClose} className="max-w-5xl">
      <FormatChooser eventId={eventId} discipline={discipline.key} onBuild={onBuild} busy={busy} />
    </Dialog>
  );
}
