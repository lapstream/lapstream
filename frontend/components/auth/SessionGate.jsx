import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { api, SESSION_ENDED } from "@/lib/api";
import { canOpen, homeFor } from "@/lib/access";
import { Button } from "../ui/button";
import { AuthFrame, SetUpScreen, SignInScreen } from "./SignInScreens";

// While a page is open it asks who is signed in this often. That keeps the session from
// ending while the page sits unused (sessions end after 6 hours idle), and notices one that
// was ended elsewhere.
const HEARTBEAT_MS = 5 * 60 * 1000;
// The wait before asking again when the server didn't answer.
const RETRY_MS = 3000;

const SessionContext = createContext(null);

// The signed-in user on an admin page: { name, level, signOut }.
export function useSession() {
  return useContext(SessionContext);
}

// The layout route around every admin page (App.jsx). Until someone is signed in it shows the
// set-up or sign-in screen instead of the page, so a page's own calls never run unsigned. A
// page the sign-in's level can't open sends it to its own main page.
export default function SessionGate() {
  const [state, setState] = useState({ loading: true });
  const location = useLocation();

  const load = useCallback(async () => {
    try {
      const { signedIn, setupRequired } = await api.get("/api/auth/session", { cache: "no-store" });
      setState({ signedIn, setupRequired });
    } catch (err) {
      // A signed-in page stays up while the server is away: its link to the feed says so and comes
      // back by itself.
      setState((was) => (was.signedIn ? was : { error: err.message }));
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(SESSION_ENDED, load);
    return () => window.removeEventListener(SESSION_ENDED, load);
  }, [load]);

  useEffect(() => {
    if (!state.signedIn) return undefined;
    const timer = setInterval(load, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [state.signedIn, load]);

  // Each failure is a new state, so this waits and asks again until the server answers.
  useEffect(() => {
    if (!state.error) return undefined;
    const timer = setTimeout(load, RETRY_MS);
    return () => clearTimeout(timer);
  }, [state, load]);

  const signOut = useCallback(async () => {
    await api.post("/api/auth/sign-out").catch(() => {});
    await load();
  }, [load]);

  if (state.loading) return <AuthFrame />;
  if (state.error) {
    return (
      <AuthFrame title="Can't reach the race server">
        <p className="text-sm text-muted-foreground">{state.error}</p>
        <Button tone="primary" onClick={load}>
          Try again
        </Button>
      </AuthFrame>
    );
  }
  if (state.setupRequired) return <SetUpScreen onDone={load} />;
  if (!state.signedIn) return <SignInScreen onDone={load} />;
  if (!canOpen(state.signedIn.level, location.pathname)) return <Navigate to={homeFor(state.signedIn.level)} replace />;
  return (
    <SessionContext.Provider value={{ ...state.signedIn, signOut }}>
      <Outlet />
    </SessionContext.Provider>
  );
}
