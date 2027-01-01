import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { dayOf, isAt, racedAt, titleOf } from "@/lib/findByEvent";
import { useToast } from "../Toast";
import { AskDelete, AskToUse, NameButtons } from "../ChosenPanel";
import { Button, buttonClass } from "../ui/button";
import { inputClass, textareaClass } from "../ui/input";
import { BuildQuestions, useBuildQuestions } from "./BuildQuestions";
import { About, FormatName, PictureOf } from "./FormatSummary";
import { RacesInFull } from "./RaceCounts";
import SaveFormat from "./SaveFormat";
import { kindOf, placeOf, sourceOf } from "./findFormats";
import { ACTIVE_EVENT, addressOf } from "./formatAddress";
import useCopyBuiltIn from "./useCopyBuiltIn";

const inWords = new Intl.ListFormat("en-GB");

// How many of the events that used a format are listed at first.
const EVENTS_SHOWN = 6;

// The Format page's address for an event's own format.
const ofEvent = (event, node = null) => addressOf("canvas", event.isActive ? ACTIVE_EVENT : { kind: "event", id: event.id }, node);

// What one that isn't described is.
function ownWords({ startedFrom, events }) {
  if (!startedFrom) return `It isn't saved by name. It's kept with the ${events.length > 1 ? "events" : "event"} that used it.`;
  return events.length > 1 ? `It started from ${startedFrom} and was changed.` : `It started from ${startedFrom} and was changed for this event.`;
}

function DescribeForm({ format, busy, onSave, onClose }) {
  const [name, setName] = useState(format.name);
  const [description, setDescription] = useState(format.description ?? "");
  const submit = async (e) => {
    e.preventDefault();
    if (await onSave({ name, description })) onClose();
  };
  return (
    <form onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onClose()} className="grid max-w-[560px] gap-2 text-sm text-muted-foreground">
      <label className="grid gap-1">
        Name
        <input autoFocus onFocus={(e) => e.target.select()} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </label>
      <label className="grid gap-1">
        What it&apos;s for
        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
      </label>
      <div className="flex gap-1.5">
        <Button tone="primary" type="submit" disabled={busy || !name.trim()}>
          Save
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

// What using another format does to the one the event has, `replaces` as GET /api/events/:id/format/build gives it.
function replacingWords({ disciplines, hasLineupChanges }) {
  const races = disciplines.length ? `, with its races for ${inWords.format(disciplines)}` : "";
  const lost = hasLineupChanges ? " Anything you changed by hand in its line-ups is lost, even if you go back." : "";
  return `It replaces the format there now${races}. Everyone entered stays entered, and you can go back to the old format from its saved versions.${lost}`;
}

// Its name and what it is for, or the form to change them while `isDescribing`. `onAsk` is given "describe" or "delete"
// when that is clicked, and null when the form is done with.
function Heading({ format, name, isDescribing, list, onAsk }) {
  if (isDescribing) return <DescribeForm format={format} busy={list.busy} onSave={(changes) => list.update(format, changes)} onClose={() => onAsk(null)} />;
  const about = format.name ? format.description : ownWords(format);
  return (
    <>
      <FormatName name={name}>
        {kindOf(format) === "saved" && <NameButtons change="Rename or describe" onChange={() => onAsk("describe")} onDelete={() => onAsk("delete")} />}
      </FormatName>
      {about && <About>{about}</About>}
    </>
  );
}

// Builds the format of `event`, or its races for one `discipline`, from this one and opens it. `source` is null where it
// can't be used there, and `replaces` what it takes the place of, if anything.
function useBuilding({ event, discipline, source }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const asked = useBuildQuestions(event?.id, source);
  const replaces = asked.match?.replaces ?? null;
  const build = async () => {
    setBusy(true);
    try {
      const { edit } = await api.post(`/api/events/${event.id}/format/build`, { ...source, answers: asked.answers, baseVersion: replaces?.version });
      navigate(ofEvent(event, discipline && edit.nodeIds[0]));
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
      // It may be for a class or discipline changed since the questions were asked.
      asked.reload();
    }
  };
  return { asked, replaces, build, busy, isReady: !busy && asked.isReady };
}

// What can be done with it: using it (`onUse`), where `building` it is possible, or opening it, and then what is done to
// the format itself.
function Buttons({ format, event, discipline, building, list, onUse, onSaveAs }) {
  const copyBuiltIn = useCopyBuiltIn();
  const kind = kindOf(format);
  const isHere = Boolean(event) && !discipline && isAt(format, event.id);
  const canOpen = !isHere || kind === "saved";
  return (
    <div className="flex flex-wrap gap-1.5">
      {building && (
        <Button tone="primary" disabled={!building.isReady} onClick={onUse}>
          {discipline ? `Use for ${discipline.name}` : `Use at ${event.name}`}
        </Button>
      )}
      {isHere && (
        <Link to={ofEvent(event)} className={buttonClass({ tone: "primary" })}>
          Open this event&apos;s format
        </Link>
      )}
      {canOpen && (
        <Link to={addressOf("canvas", placeOf(format))} title="See it on the Format page" className={buttonClass({ tone: building || isHere ? "plain" : "primary" })}>
          {isHere ? "Open the saved one" : "Open"}
        </Link>
      )}
      {kind === "saved" && (
        <Button title="Save it as a file, to send to somebody else. It names no pilots" onClick={() => list.saveAsFile(format)}>
          Export
        </Button>
      )}
      {kind === "builtin" && <Button onClick={() => copyBuiltIn(format.preset)}>Save a copy to edit</Button>}
      {kind === "event" && <Button onClick={onSaveAs}>Save by name</Button>}
    </div>
  );
}

// The events that used it, each leading to its own format. `eventId`, the one the page is for, is only among them once
// it has raced.
function UsedAt({ format, eventId }) {
  const [isAll, setIsAll] = useState(false);
  const raced = racedAt(format);
  const events = [...raced, ...format.events.filter((event) => !raced.includes(event) && event.id !== eventId)];
  // One event's own says so already.
  if (!events.length || (!format.name && format.events.length === 1)) return null;
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <h3 className="font-cond text-[15px] font-semibold">
          Used at {events.length} {events.length === 1 ? "event" : "events"}
        </h3>
        {events.length > EVENTS_SHOWN && (
          <button type="button" className="rounded px-1.5 py-0.5 text-[13px] text-link hover:bg-muted" onClick={() => setIsAll(!isAll)}>
            {isAll ? "Show fewer" : "Show them all"}
          </button>
        )}
      </div>
      <ul className="-mx-1.5 grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-3">
        {(isAll ? events : events.slice(0, EVENTS_SHOWN)).map(({ id, name, lastRaceAt }) => (
          <li key={id}>
            <Link to={addressOf("canvas", { kind: "event", id })} title="Open this event's format" className="flex items-baseline gap-2.5 rounded px-1.5 py-1 text-sm hover:bg-muted">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="text-[13px] text-muted-foreground">{lastRaceAt ? dayOf(lastRaceAt) : "Not raced yet"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What is said under the buttons: what using it does where the event, or its `discipline`, has no format yet
// (`isChoosing`), or why an event that `hasRaced` can't.
function UseNote({ event, discipline, isChoosing, hasRaced }) {
  let words = null;
  if (discipline) words = "Its races are added below the others, in sessions of their own.";
  else if (isChoosing) words = "It takes whoever is entered, now or later, and you can change anything in it afterwards.";
  else if (hasRaced) words = `${event.name} has raced, so it keeps the format it has.`;
  return words && <p className="text-sm text-muted-foreground">{words}</p>;
}

// The format chosen on the All formats page: what it is, what is done with it, its picture, and the events that used
// it. `event` is the one the page is for, or null, and `discipline` the one of its disciplines. `isChoosing` is whether
// it has no format yet, and `hasRaced` whether it is too late to change the one it has. `count` is how many
// races it makes (useRaceCounts), `list` is useFormats', and `onSave(name)` and `onRemove()` keep it chosen through the
// change.
export default function ChosenFormat({ format, event, discipline, isChoosing, hasRaced, count, list, onSave, onRemove }) {
  // "describe", "delete", "save" or "use" while that is being done.
  const [asking, setAsking] = useState(null);
  const close = () => setAsking(null);
  const isOwn = Boolean(event) && isAt(format, event.id);
  const canUse = isChoosing || (Boolean(event) && !hasRaced && !isOwn);
  const building = useBuilding({ event, discipline, source: canUse ? { ...sourceOf(format), ...(discipline && { discipline: discipline.key }) } : null });
  const name = titleOf(format);
  return (
    <>
      <Heading format={format} name={name} isDescribing={asking === "describe"} list={list} onAsk={setAsking} />
      <RacesInFull count={count} />
      {canUse && <BuildQuestions asked={building.asked} />}
      {asking === "delete" ? (
        <AskDelete busy={list.busy} onDelete={onRemove} onKeep={close}>
          Delete {name}? The events that used it keep their own copy.
        </AskDelete>
      ) : (
        <Buttons
          format={format}
          event={event}
          discipline={discipline}
          building={canUse ? building : null}
          list={list}
          onUse={() => (building.replaces ? setAsking("use") : building.build())}
          onSaveAs={() => setAsking("save")}
        />
      )}
      <UseNote event={event} discipline={discipline} isChoosing={isChoosing} hasRaced={hasRaced && !isOwn} />
      <PictureOf place={placeOf(format)} name={name} />
      <UsedAt format={format} eventId={event?.id} />
      {asking === "save" && <SaveFormat suggested={name} onSave={onSave} onClose={close} />}
      {asking === "use" && building.replaces && (
        <AskToUse name={name} event={event} busy={building.busy} onUse={building.build} onClose={close}>
          {replacingWords(building.replaces)}
        </AskToUse>
      )}
    </>
  );
}
