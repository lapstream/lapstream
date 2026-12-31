import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";

const inWords = (names) => new Intl.ListFormat("en-GB").format(names);

// How many pilots have a custom threshold in a profile, in words.
const customCount = ({ customThresholds: count }) => (count ? `${count} custom threshold${count === 1 ? "" : "s"}` : "no custom thresholds");

// Names a new profile, a copy of the event's, which it is then on.
function NewProfile({ current, make, onClose }) {
  const [name, setName] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    if (await make(name)) onClose();
  };
  return (
    <Dialog
      title="New profile"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="new-profile" tone="primary" disabled={!name.trim()}>
            Make the profile
          </Button>
        </>
      }
    >
      <form id="new-profile" onSubmit={submit} className="space-y-2 text-sm">
        <label htmlFor="profile-name" className="block font-medium">
          Name
        </label>
        <input id="profile-name" autoFocus placeholder="For example, the venue or the type of drone" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        <p className="text-muted-foreground">
          It starts as a copy of {current.name}, with the same levels and {customCount(current)}. This event will use it straight away, and changing it won&apos;t change {current.name}.
        </p>
        <p className="text-muted-foreground">Make a profile for each kind of place you race, or each type of drone. It keeps the levels for all of your timers, and the pilots&apos; custom thresholds.</p>
      </form>
    </Dialog>
  );
}

// Asks before `profile` goes, and which of the `others` the events on it should use instead.
function DeleteProfile({ profile, others, remove, onClose }) {
  const { name, otherEvents } = profile;
  const [instead, setInstead] = useState(String(others.find(({ inUse }) => inUse).id));
  const one = otherEvents.length === 1;
  const confirm = async () => {
    if (await remove(profile, otherEvents.length ? instead : null)) onClose();
  };
  return (
    <Dialog
      title={`Delete ${name}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="danger" onClick={confirm}>
            Delete the profile
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm">
        <p>Its levels and {customCount(profile)} will be lost. Races already flown keep the levels they were flown with.</p>
        {otherEvents.length > 0 && (
          <>
            <label htmlFor="profile-instead" className="block font-medium">
              {inWords(otherEvents)} {one ? "uses" : "use"} it. Which profile should {one ? "it" : "they"} use instead?
            </label>
            <select id="profile-instead" value={instead} onChange={(e) => setInstead(e.target.value)} className={inputClass}>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </Dialog>
  );
}

// Which events are on a profile, in words.
function usedBy({ inUse, otherEvents }) {
  if (!inUse) return otherEvents.length ? `Used by ${inWords(otherEvents)}` : "Not used by any event";
  return otherEvents.length ? `In use at this event, and by ${inWords(otherEvents)}` : "In use at this event";
}

// A profile in the list, with its pencil, which turns its name into a field, and its bin, off for the one this event
// is on and not there for the only one.
function ProfileRow({ profile, only, rename, onDelete }) {
  const { id, name, inUse } = profile;
  const [draft, setDraft] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (draft.trim() === name || (await rename(id, draft))) setDraft(null);
  };
  if (draft !== null) {
    return (
      <li className="py-2.5">
        <form onSubmit={submit} className="flex gap-2">
          <input aria-label={`New name for ${name}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className={inputClass} />
          <Button type="submit" tone="primary" disabled={!draft.trim()}>
            Save
          </Button>
          <Button onClick={() => setDraft(null)}>Cancel</Button>
        </form>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2 py-2.5">
      <span className="min-w-0 flex-1">
        <strong className="block font-cond text-lg leading-snug font-bold break-words">{name}</strong>
        <span className="block text-[13px] text-faint-foreground">
          {usedBy(profile)} · {customCount(profile)}
        </span>
      </span>
      <Button size="icon" title={`Rename ${name}`} aria-label={`Rename ${name}`} onClick={() => setDraft(name)}>
        <Pencil size={14} aria-hidden="true" />
      </Button>
      {!only && (
        <Button size="icon" tone="danger" disabled={inUse} title={inUse ? "Choose another profile for this event before you delete this one" : `Delete ${name}`} aria-label={`Delete ${name}`} onClick={onDelete}>
          <Trash2 size={14} aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

// Every profile, to rename or delete.
function ManageProfiles({ profiles, rename, remove, onClose }) {
  const [deleting, setDeleting] = useState(null);
  if (deleting) return <DeleteProfile profile={deleting} others={profiles.filter(({ id }) => id !== deleting.id)} remove={remove} onClose={() => setDeleting(null)} />;
  const only = profiles.length === 1;
  return (
    <Dialog title={only ? "Rename the profile" : "Manage profiles"} onClose={onClose}>
      <ul className="-my-2.5 divide-y divide-secondary">
        {profiles.map((profile) => (
          <ProfileRow key={profile.id} profile={profile} only={only} rename={rename} onDelete={() => setDeleting(profile)} />
        ))}
      </ul>
    </Dialog>
  );
}

// The event's profile, in the Timing page's bar (docs/design/timing-page.md, "Profiles"): its name, a list to choose from once
// there is more than one, and the dialogs that make, rename and delete them. `list` is useTimerProfiles's, and `held`
// says why the event's can't change now, or null.
export default function ProfilePicker({ list, held }) {
  const [dialog, setDialog] = useState(null);
  const { profiles, current, make, use, rename, remove } = list;
  if (!current) return null;
  const many = profiles.length > 1;
  const close = () => setDialog(null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm lg:border-l lg:border-secondary lg:pl-3.5">
      {many ? (
        <>
          <label htmlFor="profile" className="text-muted-foreground">
            Profile
          </label>
          <select id="profile" value={current.id} disabled={held !== null} onChange={(e) => use(e.target.value)} className={cn(inputClass, "w-auto max-w-[240px] min-w-[150px] font-semibold")}>
            {profiles.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </>
      ) : (
        <span className="text-muted-foreground">
          Profile <strong className="ml-1 font-semibold text-foreground">{current.name}</strong>
        </span>
      )}
      <Button disabled={held !== null} onClick={() => setDialog("new")}>
        New profile
      </Button>
      <Button onClick={() => setDialog("manage")}>{many ? "Manage profiles" : "Rename"}</Button>
      {held && <span className="text-[13px] text-warn">{held}</span>}
      {dialog === "new" && <NewProfile current={current} make={make} onClose={close} />}
      {dialog === "manage" && <ManageProfiles profiles={profiles} rename={rename} remove={remove} onClose={close} />}
    </div>
  );
}
