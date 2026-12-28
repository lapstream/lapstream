import { useState } from "react";
import { MOMENTS } from "@shared/looks.mjs";
import useSavedList from "@/hooks/useSavedList";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { ROW_BAR } from "../ui/row-bar";
import SavedLooks from "./SavedLooks";
import { EFFECT_WORDS, MOMENT_WORDS } from "./words";

// What a rule looks like, as a CSS background.
function swatch({ effect, colour, to }) {
  if (effect === "rainbow") return "linear-gradient(90deg, #ff3030, #ffd030, #30e060, #30c0ff, #a040ff)";
  return EFFECT_WORDS[effect].colours.length > 1 ? `linear-gradient(90deg, ${colour} 50%, ${to} 50%)` : colour;
}

function Field({ label, children }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

// What the lights do at one moment: `rule`, and `onChange` with what of it is changed.
function RuleFields({ rule, onChange }) {
  const { colours, does } = EFFECT_WORDS[rule.effect];
  return (
    <div className="grid gap-2.5">
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Effect">
          <select className={inputClass} value={rule.effect} onChange={(e) => onChange({ effect: e.target.value })}>
            {Object.entries(EFFECT_WORDS).map(([effect, { name }]) => (
              <option key={effect} value={effect}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          {colours.map((label, idx) => {
            const key = idx ? "to" : "colour";
            return (
              <Field key={key} label={label}>
                <input type="color" className="h-8 w-full cursor-pointer rounded-md bg-field p-1" value={rule[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
              </Field>
            );
          })}
        </div>
      </div>
      {rule.effect !== "steady" && (
        <Field label="Speed">
          <input type="range" min={0} max={100} step={5} value={rule.speed} onChange={(e) => onChange({ speed: Number(e.target.value) })} className="w-full accent-primary" />
          <span className="flex justify-between text-xs text-faint-foreground">
            <span>Slow</span>
            <span>Fast</span>
          </span>
        </Field>
      )}
      <p className="text-sm text-muted-foreground">{does}</p>
    </div>
  );
}

// One moment of the look: its row, which shows it on the course, and its settings while it is the one open.
function Moment({ moment, rule, open, playing, onOpen, onChange }) {
  const [name, when] = MOMENT_WORDS[moment];
  return (
    <li className={`shadow-[0_1px_0_var(--secondary)] ${open || playing ? "bg-muted" : ""} ${playing ? ROW_BAR : ""}`}>
      <button type="button" aria-expanded={open} onClick={onOpen} className="grid min-h-10 w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-1 text-left hover:bg-secondary">
        <span aria-hidden="true" className="h-4 rounded-sm ring-1 ring-white/20" style={{ background: swatch(rule) }} />
        <span className="font-cond text-base font-semibold leading-tight">{name}</span>
        <span className="text-sm text-muted-foreground">{EFFECT_WORDS[rule.effect].name}</span>
      </button>
      {open && (
        <div className="grid gap-2 px-3 pb-3 pt-1">
          <p className="text-sm text-muted-foreground">{when}</p>
          <RuleFields rule={rule} onChange={onChange} />
        </div>
      )}
    </li>
  );
}

// Which of the looks saved by name the event plays, and saving its own as one. A look changed since it was chosen
// is the event's own, and is said to be.
function LookPicker({ event, editing, toast }) {
  const { look, saved, change, reload } = editing;
  const [open, setOpen] = useState(false);
  const list = useSavedList({ path: "/api/saved-looks", key: "looks", what: "saved look", from: "look", keeps: "Events using it", toast });
  const looks = list.items ?? [];
  const same = looks.find(({ name, moments, leader }) => name === look.name && leader === look.leader && JSON.stringify(moments) === JSON.stringify(look.moments));
  const choose = (id) => {
    const next = looks.find((each) => each.id === Number(id));
    if (!same && !window.confirm(`Use ${next.name}? Your changes to ${look.name} aren't saved, so they will be lost.`)) return;
    change({ name: next.name, moments: next.moments, leader: next.leader });
  };
  const save = async (name) => {
    if (await list.save(event.id, name)) reload();
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <select aria-label="Look" className={inputClass} value={same?.id ?? ""} disabled={list.items === null} onChange={(e) => choose(e.target.value)}>
        {!same && <option value="">{list.items === null ? look.name : `${look.name}, changed`}</option>}
        {looks.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <Button onClick={() => setOpen(true)}>Saved looks</Button>
      {open && <SavedLooks look={look} list={list} ready={saved} onSave={save} onClose={() => setOpen(false)} />}
    </div>
  );
}

// "What the lights do": the look, and each moment of it, one open at a time. `editing` is useLook's, `opened` the
// moment open, null during a sample race, and `playing` the one the course shows.
export default function LookSection({ event, editing, opened, onOpen, playing, toast }) {
  const { look, change } = editing;
  return (
    <div>
      <div className="grid gap-2.5 p-3 shadow-[0_1px_0_var(--secondary)]">
        <LookPicker event={event} editing={editing} toast={toast} />
        {!event.isActive && <p className="text-sm text-muted-foreground">The lights follow the active event, so they don&apos;t play this look yet.</p>}
      </div>
      <ul>
        {MOMENTS.map((moment) => (
          <Moment
            key={moment}
            moment={moment}
            rule={look.moments[moment]}
            open={moment === opened}
            playing={moment === playing}
            onOpen={() => onOpen(moment)}
            onChange={(changes) => change({ ...look, moments: { ...look.moments, [moment]: { ...look.moments[moment], ...changes } } })}
          />
        ))}
      </ul>
    </div>
  );
}
