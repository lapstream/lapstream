import { useEffect, useState } from "react";
import { useSession } from "../components/auth/SessionGate";
import { api } from "@/lib/api";
import { isNewer } from "@/lib/versions";

// How often a page left open asks the server, which asks GitHub far less often.
const EVERY_MS = 3600_000;

// Lapstream's latest release, `{ version, url }`, when it is newer than the app this page is from; else null, also
// while it isn't known and for anyone but the admin.
export default function useNewerRelease() {
  const isAdmin = useSession()?.level === "admin";
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    if (!isAdmin) return undefined;
    // A failed read is not worth a word: there is nothing to do about it, and it is read again.
    const read = () => api.get("/api/latest-release").then(setLatest).catch(() => {});
    read();
    const timer = setInterval(read, EVERY_MS);
    return () => clearInterval(timer);
  }, [isAdmin]);
  return latest && isNewer(latest.version, __APP_VERSION__) ? latest : null;
}
