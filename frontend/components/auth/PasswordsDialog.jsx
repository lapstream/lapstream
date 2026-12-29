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

// Whether an admin may sign in from other devices than the computer that runs Lapstream. Its words never say
// "this computer", which would be another one for whoever reads them elsewhere.
function AdminFromOtherDevices() {
  const [setting, setSetting] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .get("/api/auth/admin-from-other-devices")
      .then(setSetting)
      .catch((err) => setError(err.message));
  }, []);

  const change = async (allowed) => {
    setError(null);
    try {
      setSetting(await api.put("/api/auth/admin-from-other-devices", { allowed }));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="mt-4 space-y-1">
      {setting && (
        <label className="flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={setting.allowed}
            disabled={!setting.changeable}
            onChange={(e) => change(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Let an admin sign in from other devices</span>
        </label>
      )}
      <p className="text-xs text-faint-foreground">
        If this isn&apos;t ticked, the admin password only works on the computer that runs Lapstream, so nobody who
        finds it out can use it from their own device. Tick it if someone needs to be an admin on another computer or a
        phone. Judges can always sign in on their own devices.
        {setting && !setting.changeable && " You can only change this on the computer that runs Lapstream."}
      </p>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

// The admin's Passwords dialog, opened from the top bar: one password per level, shared by
// everyone at that level, and whether an admin may sign in from other devices (docs/design/logins.md).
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
      <AdminFromOtherDevices />
    </Dialog>
  );
}
