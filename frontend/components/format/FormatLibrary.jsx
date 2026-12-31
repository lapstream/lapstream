import { Suspense, lazy, useEffect, useState } from "react";
import { Button } from "../ui/button";
import { apiOf } from "./formatAddress";
import { TemplateQuestions, useTemplateQuestions } from "./TemplateQuestions";
import { api } from "@/lib/api";

const FormatPicture = lazy(() => import("./FormatCanvas").then((canvas) => ({ default: canvas.FormatPicture })));

const FIELD = "w-full rounded-md bg-field px-2 text-sm text-foreground ring-1 ring-inset ring-secondary";
const listed = new Intl.ListFormat("en-GB", { type: "unit" });

function Finder({ autoFocus, typed, onType, groups, picked, onPick }) {
  const wanted = typed.trim().toLowerCase();
  const matches = (item) => `${item.name} ${item.description ?? ""}`.toLowerCase().includes(wanted);
  const found = groups.map(({ heading, items }) => ({ heading, isEmpty: items.length === 0, items: items.filter(matches) })).filter(({ isEmpty, items }) => items.length || (isEmpty && !wanted));
  return (
    <div className="border-b border-secondary px-2 pb-3 pt-2.5 md:border-b-0 md:border-r">
      <input autoFocus={autoFocus} value={typed} onChange={(e) => onType(e.target.value)} placeholder="Find a format" aria-label="Find a format" className={`${FIELD} h-8`} />
      {found.map(({ heading, items }) => (
        <section key={heading}>
          <h3 className="px-2 pb-1 pt-3 text-[13px] font-semibold text-muted-foreground">{heading}</h3>
          {!items.length && <p className="px-2 py-1 text-sm text-muted-foreground">None yet.</p>}
          <ul>
            {items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  aria-pressed={item.key === picked?.key}
                  onClick={() => onPick(item.key)}
                  className={`w-full truncate rounded px-2 py-1 text-left text-[15px] font-medium ${item.key === picked?.key ? "bg-secondary" : "hover:bg-muted"}`}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!found.length && <p className="p-2 text-sm text-muted-foreground">Nothing matches that.</p>}
    </div>
  );
}

// Escape cancels it, and only it, where the library is a window that Escape closes too.
function DescribeForm({ item, busy, onSave, onClose }) {
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? "");
  const submit = async (e) => {
    e.preventDefault();
    if (await onSave(item, { name, description })) onClose();
  };
  const cancel = (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose();
  };
  return (
    <form onSubmit={submit} onKeyDown={cancel} className="flex flex-col gap-2 text-sm">
      <label className="flex flex-col gap-1">
        Name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${FIELD} h-8`} />
      </label>
      <label className="flex flex-col gap-1">
        What it&apos;s for
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} className={`${FIELD} h-20 resize-none py-1.5`} />
      </label>
      <div className="flex gap-1.5">
        <Button size="sm" tone="primary" type="submit" disabled={busy || !name.trim()}>
          Save
        </Button>
        <Button size="sm" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// The format as its canvas draws it, with the made-up pilots the server enters.
function Picture({ item }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState(null);
  const base = apiOf(item);
  useEffect(() => {
    let isGone = false;
    api.get(base).then(
      (found) => !isGone && setView(found),
      (e) => !isGone && setError(e.message)
    );
    return () => {
      isGone = true;
    };
  }, [base]);
  return (
    <div className="aspect-[1064/624] overflow-hidden rounded-md bg-canvas">
      {error && <p className="p-3 text-sm text-destructive">{error}</p>}
      {view && (
        <Suspense>
          <FormatPicture view={view} />
        </Suspense>
      )}
    </div>
  );
}

// What can be done with the format picked: `use` first, then what is done to the format itself.
function Buttons({ item, library, useIt, isReady, asking, onAsk, onCopy }) {
  const own = item.kind === "template";
  if (asking === "delete") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Delete {item.name}? Events built from it keep their own copy.</span>
        <Button size="sm" tone="danger" disabled={library.busy} onClick={() => library.remove(item)}>
          Delete
        </Button>
        <Button size="sm" onClick={() => onAsk(null)}>
          Keep it
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" tone="primary" disabled={library.busy || !isReady} onClick={useIt.run}>
        {useIt.label}
      </Button>
      {own ? (
        <>
          <Button size="sm" onClick={() => onAsk("describe")}>
            Rename or describe
          </Button>
          <Button size="sm" tone="danger" onClick={() => onAsk("delete")}>
            Delete
          </Button>
        </>
      ) : (
        <Button size="sm" disabled={library.busy} onClick={onCopy}>
          Save a copy to edit
        </Button>
      )}
    </div>
  );
}

// The format picked: what it is for, what building an event's from it asks, its picture and its sessions.
function Picked({ item, library, use, onCopy }) {
  // "describe" or "delete" while that is being done.
  const [asking, setAsking] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const { eventId = null, discipline = null } = use;
  const source = eventId === null ? null : { ...(item.kind === "template" ? { templateId: item.id } : { preset: item.id }), ...(discipline && { discipline }) };
  const asked = useTemplateQuestions(eventId, source);
  const run = async () => {
    setIsRunning(true);
    // One refused may be for a class or discipline changed since the questions were asked.
    if (!(await use.run(source ? { ...source, answers: asked.answers } : item)) && source) asked.reload();
    setIsRunning(false);
  };
  if (asking === "describe") return <DescribeForm item={item} busy={library.busy} onSave={library.update} onClose={() => setAsking(null)} />;
  return (
    <>
      <div>
        <h2 className="font-cond text-xl font-semibold leading-snug">{item.name}</h2>
        <p className="max-w-[74ch] whitespace-pre-line text-sm text-muted-foreground">{item.description || "No description yet."}</p>
      </div>
      {source && <TemplateQuestions asked={asked} />}
      <Buttons item={item} library={library} useIt={{ label: use.label, run }} isReady={!isRunning && (!source || asked.isReady)} asking={asking} onAsk={setAsking} onCopy={onCopy} />
      <Picture item={item} />
      {item.sessions.length > 0 && <p className="text-[13px] text-muted-foreground">Sessions: {listed.format(item.sessions)}.</p>}
    </>
  );
}

// The format library: the user's own templates and the built-in formats, to find one by name or description, look at it,
// and do something with it. `library` is useFormatLibrary's. `use` is its first button: `label`, and `run(item)`, or with an
// `eventId`, `run(source)` for building that event's format, which first asks what the event needs answered
// (TemplateQuestions.jsx), `discipline` being the one it is for if not all of them. `first` is the key of the format picked to
// begin with. `onCopied(id)` is told of a built-in one copied, which is otherwise picked. `autoFocus` puts
// the cursor in the search.
export default function FormatLibrary({ library, use, first = null, onCopied = null, autoFocus = false }) {
  const [typed, setTyped] = useState("");
  const [pickedKey, setPickedKey] = useState(first);
  if (!library.mine || !library.builtIn) return <p className="p-4 text-sm text-muted-foreground">Loading...</p>;
  // A template with races for several disciplines can't be for one of them.
  const mine = library.mine.filter((item) => !use.discipline || item.disciplines < 2);
  const all = [...mine, ...library.builtIn];
  const picked = all.find((item) => item.key === pickedKey) ?? all[0];
  const copy = async () => {
    const id = await library.copy(picked);
    if (id === null) return;
    if (onCopied) onCopied(id);
    else setPickedKey(`template:${id}`);
  };
  return (
    <div className="grid md:grid-cols-[330px_minmax(0,1fr)]">
      <Finder
        autoFocus={autoFocus}
        typed={typed}
        onType={setTyped}
        groups={[
          { heading: "Yours", items: mine },
          { heading: "Built in", items: library.builtIn },
        ]}
        picked={picked}
        onPick={setPickedKey}
      />
      <div className="flex min-w-0 flex-col gap-2.5 px-4 py-3.5 md:min-h-[520px]">
        {picked && <Picked key={picked.key} item={picked} library={library} use={use} onCopy={copy} />}
      </div>
    </div>
  );
}
