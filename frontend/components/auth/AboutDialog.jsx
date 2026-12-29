import { useState } from "react";
import useNewerRelease from "../../hooks/useNewerRelease";
import notice from "../../../NOTICE.md?raw";
import licence from "../../../LICENSE?raw";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

// NOTICE.md as blocks to lay out: a heading (a line underlined with dashes), a list (its "- "
// items), or a paragraph. The file wraps at 100 columns for reading as text, so the lines of a
// paragraph or item are joined again; the first paragraph, the name and copyright, keeps its lines.
function noticeBlocks(text) {
  const unwrap = (lines) => lines.map((line) => line.trim()).join(" ");
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((block, idx) => {
      const lines = block.split("\n");
      if (lines.length === 2 && /^-+$/.test(lines[1])) return { kind: "heading", text: lines[0] };
      if (lines[0].startsWith("- ")) return { kind: "list", items: block.split(/\n(?=- )/).map((item) => unwrap(item.slice(2).split("\n"))) };
      return { kind: "paragraph", text: idx === 0 ? lines.join("\n") : unwrap(lines) };
    });
}

// The app's Appropriate Legal Notices (AGPL section 0): the copyright, the licence and its
// additional terms, that there is no warranty, and the full licence text, all as NOTICE.md and
// LICENSE say them, so the words live in one place. With the credit line NOTICE.md's term a (7b)
// requires here, the version, and the link to the source this build was made from (section 13),
// set in the root package.json's `repository`.
export default function AboutDialog({ onClose }) {
  const [showLicence, setShowLicence] = useState(false);
  const newer = useNewerRelease();
  return (
    <Dialog title="About" subtitle={`Lapstream, by Karl Payne and contributors · Version ${__APP_VERSION__}`} onClose={onClose} className="max-w-3xl">
      <div className="flex flex-col gap-4 text-sm">
        {newer && (
          <p>
            Lapstream {newer.version} is available.{" "}
            <a href={newer.url} target="_blank" rel="noreferrer" className="text-link hover:underline">
              See what&apos;s new and download it
            </a>
          </p>
        )}
        <p>
          Source code:{" "}
          {__APP_SOURCE_URL__ ? (
            <a href={__APP_SOURCE_URL__} target="_blank" rel="noreferrer" className="text-link hover:underline">
              {__APP_SOURCE_URL__}
            </a>
          ) : (
            <span className="text-muted-foreground">not published yet.</span>
          )}
        </p>
        {noticeBlocks(notice).map((block, idx) => {
          if (block.kind === "heading") return <h3 key={idx} className="mt-2 font-semibold">{block.text}</h3>;
          if (block.kind === "list") {
            return (
              <ul key={idx} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            );
          }
          return (
            <p key={idx} className={idx === 0 ? "whitespace-pre-line font-semibold" : ""}>
              {block.text}
            </p>
          );
        })}
        <div>
          <Button aria-expanded={showLicence} onClick={() => setShowLicence(!showLicence)}>
            {showLicence ? "Hide the licence" : "Show the licence"}
          </Button>
          {showLicence && (
            <pre aria-label="GNU Affero General Public License" className="mt-3 max-h-[50vh] overflow-y-auto rounded-md bg-field p-3 font-mono text-[13px] whitespace-pre-wrap">
              {licence}
            </pre>
          )}
        </div>
      </div>
    </Dialog>
  );
}
