import { useState } from "react";
import { Lightbulb, LightbulbOff, Search } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { PLACE_WORDS, UNUSED, ledCount, lightName } from "./words";

// What a light last said, in words. `answering` is null until it has been asked.
const STATE_WORDS = { true: "It is answering.", false: "It isn't answering. Check that it is on, and on the same network as this computer.", null: "Waiting for it to answer." };

// The lights a search found that aren't in the list, to flash and to add.
function Found({ lights: { found, searching, add, flash } }) {
  const [adding, setAdding] = useState(false);
  if (searching) return <p className="rounded-md bg-muted px-3 py-2 text-sm">Looking for lights on your network…</p>;
  if (!found) return null;
  if (!found.length) return <p className="rounded-md bg-muted px-3 py-2 text-sm">No new lights were found.</p>;
  const addThese = async (these) => {
    setAdding(true);
    for (const light of these) await add(light);
    setAdding(false);
  };
  return (
    <div className="grid gap-1.5 rounded-md bg-muted p-3">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold">{found.length === 1 ? "1 new light found" : `${found.length} new lights found`}</h3>
        {found.length > 1 && (
          <Button size="sm" tone="primary" disabled={adding} onClick={() => addThese(found)}>
            Add them all
          </Button>
        )}
      </div>
      <ul className="grid gap-1.5">
        {found.map((light) => (
          <li key={light.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {lightName(light)}, {ledCount(light)}
            </span>
            <Button size="sm" aria-label={`Flash ${lightName(light)}`} onClick={() => flash(light, true)}>
              Flash it
            </Button>
            <Button size="sm" tone="primary" aria-label={`Add ${lightName(light)}`} disabled={adding} onClick={() => addThese([light])}>
              Add
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// For a light the search can't reach, on another part of the network.
function ByAddress({ searching, search }) {
  const [address, setAddress] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    if (await search(address.trim())) setAddress("");
  };
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">A light wasn&apos;t found?</summary>
      <form onSubmit={submit} className="mt-1.5 grid gap-1.5">
        <label htmlFor="light-address" className="text-muted-foreground">
          Type its network address, which its WLED app shows.
        </label>
        <div className="flex gap-2">
          <input id="light-address" className={inputClass} placeholder="192.168.1.50" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Button type="submit" disabled={searching || !address.trim()}>
            Find it
          </Button>
        </div>
      </form>
    </details>
  );
}

// One light: its row, and where it is and what can be done with it while it is the one open.
function LightRow({ light, open, onOpen, lights }) {
  const { id, address, place, answering } = light;
  const silent = answering === false;
  const Icon = silent ? LightbulbOff : Lightbulb;
  const remove = () => {
    if (window.confirm(`Take ${lightName(light)} out of the list? You can find it again later.`)) lights.remove(light);
  };
  return (
    <li className={open ? "rounded-md bg-muted" : ""}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="grid min-h-9 w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-3 py-1 text-left hover:bg-secondary">
        <Icon size={16} aria-hidden="true" className={silent ? "text-warn" : place ? "text-link" : "text-faint-foreground"} />
        <span className="truncate font-cond text-base font-semibold leading-tight">{lightName(light)}</span>
        {silent && <span className="text-sm text-warn">Not answering</span>}
      </button>
      {open && (
        <div className="grid gap-2.5 px-3 pb-3 pt-1 text-sm">
          <p className="text-muted-foreground">{STATE_WORDS[answering]}</p>
          <label className="grid gap-1">
            <span className="text-muted-foreground">Where it is</span>
            <select className={inputClass} value={place ?? ""} onChange={(e) => lights.place(light, e.target.value || null)}>
              {Object.entries(PLACE_WORDS).map(([key, words]) => (
                <option key={key} value={key}>
                  {words}
                </option>
              ))}
              <option value="">{UNUSED}</option>
            </select>
          </label>
          <p className="text-xs text-faint-foreground">
            {ledCount(light)}, at{" "}
            <a href={`http://${address}`} target="_blank" rel="noreferrer" className="text-link hover:underline">
              {address}
            </a>
            , hardware address {id}
          </p>
          <div className="flex gap-2">
            <Button onClick={() => lights.flash(light)} disabled={silent}>
              Flash it
            </Button>
            <Button tone="danger" className="ml-auto" onClick={remove}>
              Remove
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

// "Your lights": finding them, and the list, by where they are. `lights` is useLights'.
export default function YourLights({ lights }) {
  const [openId, setOpenId] = useState(null);
  const list = lights.lights;
  const groups = [...Object.entries(PLACE_WORDS), [null, UNUSED]].map(([key, words]) => [words, (list ?? []).filter(({ place }) => place === key)]).filter(([, those]) => those.length);
  return (
    <div className="grid gap-3 p-3">
      {list?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Lapstream can run any LED lights that use WLED, on your gates or anywhere else. Connect each one to the same network as this computer, using its own app, then click Find lights.
        </p>
      )}
      <Button tone={list?.length ? "plain" : "primary"} className="justify-self-start" disabled={lights.searching} onClick={() => lights.search()}>
        <Search size={14} aria-hidden="true" />
        Find lights
      </Button>
      <Found lights={lights} />
      <ByAddress searching={lights.searching} search={lights.search} />
      {groups.map(([words, those]) => (
        <section key={words}>
          <h3 className="px-3 pb-1 text-sm font-semibold text-muted-foreground">{words}</h3>
          <ul className="grid gap-0.5">
            {those.map((light) => (
              <LightRow key={light.id} light={light} open={light.id === openId} onOpen={() => setOpenId(light.id === openId ? null : light.id)} lights={lights} />
            ))}
          </ul>
        </section>
      ))}
      {list?.some(({ place }) => place) && <p className="text-xs text-faint-foreground">For now, every light in use does the same, wherever it is.</p>}
    </div>
  );
}
