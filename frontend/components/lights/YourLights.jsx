import { useState } from "react";
import { Lightbulb, LightbulbOff, Search } from "lucide-react";
import { Button } from "../ui/button";
import { ROW_BAR } from "../ui/row-bar";
import { inputClass } from "../ui/input";
import ReplaceLight from "./ReplaceLight";
import { gateOf } from "./lightGates";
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

// Where a light is: on one of the course's `gates`, or anywhere else. `taken` are the keys of those that have one.
function WhereItIs({ light, gate, gates, taken, onPlace }) {
  const choose = (value) => {
    const chosen = gates.find(({ key }) => key === value);
    onPlace(chosen ? "course" : value || null, chosen?.at);
  };
  return (
    <label className="grid gap-1">
      <span className="text-muted-foreground">Where it is</span>
      <select className={inputClass} value={gate?.key ?? light.place ?? ""} onChange={(e) => choose(e.target.value)}>
        {gates.length > 0 && (
          <optgroup label="On a gate">
            {gates.map(({ key, label }) => (
              <option key={key} value={key}>
                {taken.has(key) && key !== gate?.key ? `${label} (has a light)` : label}
              </option>
            ))}
          </optgroup>
        )}
        {Object.entries(PLACE_WORDS).map(([key, words]) => (
          <option key={key} value={key}>
            {key === "course" && gates.length ? "On the course, not matched to a gate" : words}
          </option>
        ))}
        <option value="">{UNUSED}</option>
      </select>
    </label>
  );
}

// One light: its row, and where it is and what can be done with it while it is the one open. `gate` is the one it
// is on, of `gates`, if any.
function LightRow({ light, gate, gates, taken, open, onOpen, lights }) {
  const [replacing, setReplacing] = useState(false);
  const { id, address, place, answering } = light;
  const silent = answering === false;
  const Icon = silent ? LightbulbOff : Lightbulb;
  const remove = () => {
    if (window.confirm(`Take ${lightName(light)} out of the list? You can find it again later.`)) lights.remove(light);
  };
  return (
    <li className={`shadow-[0_1px_0_var(--secondary)] ${open ? `bg-muted ${ROW_BAR}` : ""}`}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="grid min-h-10 w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-1 text-left hover:bg-secondary">
        <Icon size={16} aria-hidden="true" className={silent ? "text-warn" : place ? "text-link" : "text-faint-foreground"} />
        <span className="truncate font-cond text-base font-semibold leading-tight">{lightName(light)}</span>
        <span className={`truncate text-sm ${silent ? "text-warn" : "text-muted-foreground"}`}>{[gate?.label, silent && "Not answering"].filter(Boolean).join(" · ")}</span>
      </button>
      {open && (
        <div className="grid gap-2.5 px-3 pb-3 pt-1 text-sm">
          <p className="text-muted-foreground">{STATE_WORDS[answering]}</p>
          <WhereItIs light={light} gate={gate} gates={gates} taken={taken} onPlace={(next, at) => lights.place(light, next, at)} />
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
            {place && <Button onClick={() => setReplacing(true)}>Replace it</Button>}
            <Button tone="danger" className="ml-auto" onClick={remove}>
              Remove
            </Button>
          </div>
          {replacing && <ReplaceLight light={light} where={gate?.label} lights={lights} onClose={() => setReplacing(false)} />}
        </div>
      )}
    </li>
  );
}

// "Your lights": finding them, matching them to the course's `gates` (lightGates.js), and the list, by where they
// are and then in flying order. `lights` is useLights', `openId` the light that is open, and `matching` whether they
// are being matched now.
export default function YourLights({ lights, gates, openId, onOpen, matching, onMatch }) {
  const list = lights.lights;
  const gateIds = new Map((list ?? []).map((light) => [light.id, gateOf(gates, light)]));
  const taken = new Set([...gateIds.values()].map((gate) => gate?.key));
  const inLap = ({ id }) => (gateIds.get(id) ? gates.indexOf(gateIds.get(id)) : gates.length);
  const groups = [...Object.entries(PLACE_WORDS), [null, UNUSED]]
    .map(([key, words]) => [words, (list ?? []).filter(({ place }) => place === key).sort((a, b) => inLap(a) - inLap(b))])
    .filter(([, those]) => those.length);
  const canMatch = gates.length > 0 && list?.some(({ place, answering }) => place === "course" && answering !== false);
  return (
    <div className="grid gap-3 p-3">
      {list?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Lapstream can run any LED lights that use WLED, on your gates or anywhere else. Connect each one to the same network as this computer, using its own app, then click Find lights.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button tone={list?.length ? "plain" : "primary"} disabled={lights.searching} onClick={() => lights.search()}>
          <Search size={14} aria-hidden="true" />
          Find lights
        </Button>
        {canMatch && <Button disabled={matching} onClick={onMatch}>Match lights to gates</Button>}
      </div>
      <Found lights={lights} />
      <ByAddress searching={lights.searching} search={lights.search} />
      {groups.map(([words, those]) => (
        // Out to the column's edges, as the other lists are.
        <section key={words} className="-mx-3">
          <h3 className="px-3 pb-1 text-sm font-semibold text-muted-foreground">{words}</h3>
          <ul>
            {those.map((light) => (
              <LightRow
                key={light.id}
                light={light}
                gate={gateIds.get(light.id)}
                gates={gates}
                taken={taken}
                open={light.id === openId}
                onOpen={() => onOpen(light.id === openId ? null : light.id)}
                lights={lights}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
