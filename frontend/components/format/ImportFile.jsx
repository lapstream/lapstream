import { useRef } from "react";
import { Button } from "../ui/button";
import { About, Picture, Sessions } from "./FormatSummary";

// Adding a format somebody has exported to the format library (`library`, useFormatLibrary.js).

// Chooses a file for the library to show.
export function ImportButton({ library }) {
  const input = useRef(null);
  return (
    <>
      <Button size="sm" disabled={library.busy} title="Add a format somebody has exported from their own library" onClick={() => input.current.click()}>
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
          if (chosen) library.lookAt(chosen);
        }}
      />
    </>
  );
}

// What an imported file holds, before it is saved, or why it can't be. `isForOne` is whether the library is
// open to choose a format for one discipline. `onAdded(id)` is told of the saved format it becomes.
export function ImportedFile({ library, isForOne, onAdded }) {
  const { file, busy, closeFile } = library;
  const add = async (how) => {
    const id = await library.addFile(how);
    if (id !== null) onAdded(id);
  };
  if (file.problem) {
    return (
      <>
        <About name={file.name} text={file.problem} />
        <div>
          <Button size="sm" onClick={closeFile}>
            Close
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <About name={file.name} text={file.description} />
      {file.isTaken && <p className="text-sm text-warn">You already have a format called {file.name}.</p>}
      {isForOne && file.disciplines > 1 && <p className="text-sm text-warn">It has races for {file.disciplines} disciplines, so you can add it to your library but not use it for one of them.</p>}
      <div className="flex flex-wrap gap-1.5">
        {file.isTaken ? (
          <>
            <Button size="sm" tone="primary" disabled={busy} onClick={() => add({ keepBoth: true })}>
              Keep both
            </Button>
            <Button size="sm" tone="danger" disabled={busy} onClick={() => add({ replace: true })} title="Makes this its newest version. The older ones stay, to go back to">
              Replace mine
            </Button>
          </>
        ) : (
          <Button size="sm" tone="primary" disabled={busy} onClick={() => add()}>
            Add to your library
          </Button>
        )}
        <Button size="sm" onClick={closeFile}>
          Cancel
        </Button>
      </div>
      <Picture view={file.view} />
      <Sessions names={file.sessions} />
      <p className="text-[13px] text-muted-foreground">Made with Lapstream {file.madeWith}. It names no pilots.</p>
    </>
  );
}
