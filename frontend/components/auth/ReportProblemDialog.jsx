import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { textareaClass } from "../ui/input";

// The repository's form (.github/ISSUE_TEMPLATE/bug.yml), its `version` field filled in. The log is pasted in by
// hand, as it is too long for an address. A modified version's reports go to its own repository.
const FORM = `${__APP_SOURCE_URL__}/issues/new?${new URLSearchParams({ template: "bug.yml", version: __APP_VERSION__ })}`;

// Opens the log at its end, where what just went wrong is.
const showEnd = (box) => {
  if (box) box.scrollTop = box.scrollHeight;
};

// The admin's way to report a problem on GitHub: the end of the app's log, to read through, edit and copy, and the
// form to paste it into. Nothing is sent from here.
export default function ReportProblemDialog({ onClose }) {
  // undefined until it is read, null when there is none.
  const [log, setLog] = useState(undefined);
  const [error, setError] = useState(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    api
      .get("/api/app-log")
      .then(setLog)
      .catch((err) => setError(err.message));
  }, []);

  const copy = async () => setNote((await copyText(log)) ? "Copied. Paste it into the form's box for the log." : "It couldn't be copied. Select the text and copy it yourself.");

  return (
    <Dialog
      title="Report a problem"
      subtitle="Reports go on GitHub, where anyone can read them. You need a free GitHub account."
      onClose={onClose}
      className="max-w-3xl"
      footer={
        <>
          {log && (
            <Button onClick={copy}>
              <Copy size={14} aria-hidden="true" />
              Copy the log
            </Button>
          )}
          <Button tone="primary" onClick={() => window.open(FORM, "_blank", "noopener")}>
            <ExternalLink size={14} aria-hidden="true" />
            Open the form
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {error && <p className="text-destructive">{error}</p>}
        {log === null && <p>There is no log to add, as Lapstream wasn&apos;t started from its own window. Say what happened in the form.</p>}
        {log && (
          <>
            <p>
              This is the end of Lapstream&apos;s log, which helps to find what went wrong. What Lapstream knows to be private is left out, but read through it
              first, and delete anything else you would rather not share.
            </p>
            <textarea
              ref={showEnd}
              aria-label="The log"
              className={`${textareaClass} h-[45vh] resize-none font-mono text-[13px]`}
              value={log}
              onChange={(e) => setLog(e.target.value)}
              spellCheck={false}
            />
          </>
        )}
        <p role="status" className="min-h-5 text-muted-foreground">
          {note}
        </p>
      </div>
    </Dialog>
  );
}
