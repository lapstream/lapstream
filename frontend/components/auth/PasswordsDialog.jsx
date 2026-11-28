import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { LEVEL_LABELS } from "@/lib/access";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";

const LEVELS = ["admin", "headJudge", "judge"];

// Who a new password signs out (server/services/auth.js setPassword).
const AFTER_SAVE = {
  admin: "Saved. Any other admin sign-ins have been signed out.",
  headJudge: "Saved. Anyone signed in as head judge has been signed out.",
  judge: "Saved. Every judge and button signed in has been signed out.",
};

// One level's password: whether it is set, and a box to set a new one.
function PasswordRow({ level, isSet, onSaved }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      onSaved(await api.put(`/api/auth/passwords/${level}`, { password }));
      setPassword("");
      setNote({ ok: true, text: AFTER_SAVE[level] });
    } catch (err) {
      setNote({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{LEVEL_LABELS[level]}</span>
        <span className="text-xs text-faint-foreground">{isSet ? "Set" : "Not set, so nobody can sign in at this level"}</span>
      </div>
      <div className="flex gap-2">
        <input
          className={inputClass}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password"
          autoComplete="new-password"
          minLength={6}
          required
          disabled={busy}
        />
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
      </div>
      {note && <p className={`text-xs ${note.ok ? "text-ok" : "text-destructive"}`}>{note.text}</p>}
    </form>
  );
}

// The admin's Passwords dialog, opened from the top bar: one password per level, shared by
// everyone at that level (docs/design/logins.md).
export default function PasswordsDialog({ onClose }) {
  const [isSet, setIsSet] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .get("/api/auth/passwords")
      .then(setIsSet)
      .catch((err) => setError(err.message));
  }, []);

  return (
    <Dialog title="Passwords" subtitle="One for each level" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {isSet && (
        <div className="space-y-4">
          {LEVELS.map((level) => (
            <PasswordRow key={level} level={level} isSet={isSet[level]} onSaved={setIsSet} />
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-faint-foreground">
        Signing in asks for a name and a password, and the password decides the level, so each level needs a different one.
        Changing a password signs out everyone at that level.
      </p>
    </Dialog>
  );
}
