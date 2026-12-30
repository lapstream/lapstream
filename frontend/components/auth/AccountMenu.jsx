import { useState } from "react";
import { Bug, ChevronDown, Info, KeyRound, LogOut, UserRound } from "lucide-react";
import { LEVEL_LABELS } from "@/lib/access";
import useCloseOnEscape from "../../hooks/useCloseOnEscape";
import { Button } from "../ui/button";
import PasswordsDialog from "./PasswordsDialog";
import AboutDialog from "./AboutDialog";
import ReportProblemDialog from "./ReportProblemDialog";
import { useSession } from "./SessionGate";

// One entry in the account menu.
function MenuItem({ icon: Icon, onClick, children }) {
  return (
    <button
      type="button"
      role="menuitem"
      className="flex h-8 w-full items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
      onClick={onClick}
    >
      <Icon size={14} aria-hidden="true" />
      {children}
    </button>
  );
}

// Who is signed in, as one small button in the top bar. Its menu says at what level, opens About
// (the licence and its notices, for every sign-in), signs out, and for the admin opens the
// Passwords dialog and Report a problem.
export default function AccountMenu() {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showReport, setShowReport] = useState(false);

  useCloseOnEscape(open, () => setOpen(false));

  if (!session) return null;

  return (
    <div className="relative">
      <Button size="sm" onClick={() => setOpen((isOpen) => !isOpen)} aria-haspopup="menu" aria-expanded={open}>
        <UserRound size={14} aria-hidden="true" />
        <span className="max-w-[10rem] truncate">{session.name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {open && (
        <>
          {/* Catches a click anywhere else, which closes the menu. */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 top-full z-50 mt-1 min-w-[180px] rounded-md bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
            <div className="px-3 py-1.5">
              <div className="truncate text-sm text-foreground">{session.name}</div>
              <div className="text-xs text-muted-foreground">Signed in as {LEVEL_LABELS[session.level].toLowerCase()}</div>
            </div>
            {session.level === "admin" && (
              <MenuItem
                icon={KeyRound}
                onClick={() => {
                  setOpen(false);
                  setShowPasswords(true);
                }}
              >
                Passwords
              </MenuItem>
            )}
            {session.level === "admin" && __APP_SOURCE_URL__ && (
              <MenuItem
                icon={Bug}
                onClick={() => {
                  setOpen(false);
                  setShowReport(true);
                }}
              >
                Report a problem
              </MenuItem>
            )}
            <MenuItem
              icon={Info}
              onClick={() => {
                setOpen(false);
                setShowAbout(true);
              }}
            >
              About
              {/* Set at build time from the root package.json (vite.config.js). */}
              <span className="ml-auto pl-3 text-xs text-muted-foreground">v{__APP_VERSION__}</span>
            </MenuItem>
            <MenuItem icon={LogOut} onClick={session.signOut}>
              Sign out
            </MenuItem>
          </div>
        </>
      )}
      {showPasswords && <PasswordsDialog onClose={() => setShowPasswords(false)} />}
      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
      {showReport && <ReportProblemDialog onClose={() => setShowReport(false)} />}
    </div>
  );
}
