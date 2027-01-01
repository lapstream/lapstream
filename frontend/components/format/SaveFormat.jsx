import SaveAs from "../SaveAs";
import { Dialog } from "../ui/dialog";

// Asks for the name to save an event's format under, `suggested` to begin with. `onSave(name)` resolves to null where
// it wasn't saved.
export default function SaveFormat({ suggested, onSave, onClose }) {
  return (
    <Dialog title="Save this format by name" onClose={onClose}>
      <div className="grid gap-3 pb-1">
        <p className="text-sm text-muted-foreground">You can then find it by its name and use it at other events. It names no pilots.</p>
        <SaveAs label="Name to save it under" placeholder="A name for it" suggested={suggested} onSave={async (name) => (await onSave(name)) !== null && onClose()} />
      </div>
    </Dialog>
  );
}
