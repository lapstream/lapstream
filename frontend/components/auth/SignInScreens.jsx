import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";

const NAME_KEY = "signInName";

// The name typed last time in this browser, so a judge signing in again the next day needn't
// retype it. Storage can be missing or blocked (a private window); then there is none.
function rememberedName() {
  try {
    return localStorage.getItem(NAME_KEY) || "";
  } catch {
    return "";
  }
}

// Keeps the name for next time, where the browser allows it.
function rememberName(name) {
  try {
    localStorage.setItem(NAME_KEY, name.trim());
  } catch {
    /* not kept: the field just starts empty next time */
  }
}

// What a signed-out admin page shows instead of itself: the logo, a title and a form, on the
// admin's background.
export function AuthFrame({ title, children }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 font-sans text-foreground [color-scheme:dark]">
      <div className="w-full max-w-sm space-y-4 rounded-lg bg-card p-5">
        <img src="/assets/lapstream-logo.svg" alt="Lapstream" width={131} height={32} className="h-8 w-[131px]" />
        {title && <h1 className="font-cond text-xl font-semibold">{title}</h1>}
        {children}
      </div>
    </div>
  );
}

// A labelled text box.
function Field({ label, ...props }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted-foreground">{label}</span>
      <input className={inputClass} {...props} />
    </label>
  );
}

// A form's submit: runs `send`, then `onDone` (which reloads the session, replacing the form),
// or shows the server's reason for refusing.
function useSubmit(send, onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send();
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

// Signing in: a name and the password for your level, which decides what you can open.
export function SignInScreen({ onDone }) {
  const [name, setName] = useState(rememberedName);
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    await api.post("/api/auth/sign-in", { name, password });
    rememberName(name);
  }, onDone);

  return (
    <AuthFrame title="Sign in">
      <form className="space-y-3" onSubmit={submit}>
        <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoFocus={!name} required />
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={Boolean(name)}
          required
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" tone="primary" className="w-full" disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </Button>
        <p className="text-xs text-faint-foreground">
          Judges, the head judge and the admin each have their own password. Ask the event&apos;s organiser for yours.
        </p>
      </form>
    </AuthFrame>
  );
}

// The first admin password, set with the one-time code only the server's machine shows.
export function SetUpScreen({ onDone }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState(rememberedName);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    if (password !== again) throw new Error("The two passwords don't match");
    await api.post("/api/auth/setup", { code, name, password });
    rememberName(name);
  }, onDone);

  return (
    <AuthFrame title="Set the admin password">
      <p className="text-sm text-muted-foreground">
        There is no admin password yet: this is a new install, or the password was reset. The set-up code is shown in the
        Lapstream window on the computer running the server, or in the server&apos;s console.
      </p>
      <form className="space-y-3" onSubmit={submit}>
        <Field
          label="Set-up code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="ABCD-EFGH"
          autoComplete="off"
          autoFocus
          required
        />
        <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" required />
        <Field
          label="Admin password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={6}
          required
        />
        <Field
          label="Admin password again"
          type="password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
          required
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" tone="primary" className="w-full" disabled={busy}>
          {busy ? "Setting it..." : "Set password and sign in"}
        </Button>
      </form>
    </AuthFrame>
  );
}
