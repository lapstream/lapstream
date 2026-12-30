import { useState } from "react";
import { Download, X } from "lucide-react";
import useNewerRelease from "../../hooks/useNewerRelease";
import { Card, CardContent } from "../ui/card";
import { Button } from "../ui/button";

const DISMISSED_KEY = "lapstream-dismissed-release";

// The version whose line was last dismissed in this browser. Storage can be turned off, and then a line dismissed
// is back when the page is next opened.
function readDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function saveDismissed(version) {
  try {
    localStorage.setItem(DISMISSED_KEY, version);
  } catch {
    // See readDismissed.
  }
}

// The Dashboard's line saying there is a newer Lapstream, until it is dismissed; the next version brings it back.
export default function NewerRelease() {
  const release = useNewerRelease();
  const [dismissed, setDismissed] = useState(readDismissed);
  if (!release || release.version === dismissed) return null;
  const dismiss = () => {
    saveDismissed(release.version);
    setDismissed(release.version);
  };
  return (
    <Card className="mb-2">
      <CardContent role="status" className="flex items-center gap-3 py-0 text-sm">
        <Download size={16} className="shrink-0 text-link" aria-hidden="true" />
        <p className="min-w-0 flex-1">
          Lapstream {release.version} is available. You have {__APP_VERSION__}.{" "}
          <a href={release.url} target="_blank" rel="noreferrer" className="text-link hover:underline">
            See what&apos;s new and download it
          </a>
        </p>
        <Button size="icon" aria-label="Dismiss" title="Dismiss" onClick={dismiss}>
          <X size={15} aria-hidden="true" />
        </Button>
      </CardContent>
    </Card>
  );
}
