import { useMemo, useRef } from "react";
import { Upload } from "lucide-react";
import { Button } from "../ui/button";
import { About, FormatName, Picture } from "./FormatSummary";
import { RacesInFull } from "./RaceCounts";
import useRaceCounts from "./useRaceCounts";

// Adding a format somebody has exported to the user's own. `list` is useFormats'.

// Chooses a file, for the page to show.
export function ImportButton({ list }) {
  const input = useRef(null);
  return (
    <>
      <Button title="Add a format somebody has sent you" onClick={() => input.current.click()}>
        <Upload size={14} aria-hidden="true" />
        Import a file
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="Format file"
        className="hidden"
        onChange={(e) => {
          const [chosen] = e.target.files;
          // So that choosing the same file again is a change.
          e.target.value = "";
          if (chosen) list.lookAt(chosen);
        }}
      />
    </>
  );
}

// What the file holds, before it is saved, or why it can't be. `isForOne` is whether the page is choosing a format for
// one discipline, and `pilots` how many to count its races for. `onAdded(id)` is told of the saved format it becomes.
export function ImportedFile({ list, isForOne, pilots, onAdded }) {
  const { file, busy, closeFile } = list;
  const countOf = useRaceCounts(
    useMemo(() => (file.problem ? [] : [file]), [file]),
    pilots
  );
  const add = async (how) => {
    const id = await list.addFile(how);
    if (id !== null) onAdded(id);
  };
  if (file.problem) {
    return (
      <>
        <FormatName name={file.name} />
        <About>{file.problem}</About>
        <div>
          <Button onClick={closeFile}>Close</Button>
        </div>
      </>
    );
  }
  return (
    <>
      <FormatName name={file.name} />
      {file.description && <About>{file.description}</About>}
      <RacesInFull count={countOf(file)} />
      {file.isTaken && <p className="text-sm text-warn">You already have a format called {file.name}.</p>}
      {isForOne && file.disciplines > 1 && <p className="text-sm text-warn">It has races for {file.disciplines} disciplines, so you can add it to your formats but not use it for one of them.</p>}
      <div className="flex flex-wrap gap-1.5">
        {file.isTaken ? (
          <>
            <Button tone="primary" disabled={busy} onClick={() => add({ keepBoth: true })}>
              Keep both
            </Button>
            <Button tone="danger" disabled={busy} onClick={() => add({ replace: true })} title="Makes this its newest version. The older ones stay, to go back to">
              Replace mine
            </Button>
          </>
        ) : (
          <Button tone="primary" disabled={busy} onClick={() => add()}>
            Add to your formats
          </Button>
        )}
        <Button onClick={closeFile}>Cancel</Button>
      </div>
      <Picture view={file.view} name={file.name} />
      <p className="text-sm text-muted-foreground">Made with Lapstream {file.madeWith}. It names no pilots.</p>
    </>
  );
}
