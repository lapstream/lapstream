import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { HelpTip } from "../ui/help-tip";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import { OVERLAY_THEMES } from "@/lib/overlayThemes";
import { CONTRAST_RULES, contrastFailures, contrastLabel, resolveColours } from "@/lib/overlayContrast";
import "@/styles/overlays/theme-tokens.css";

// The values the customiser offers, as the server accepts them (raceStore/events.js,
// OVERLAY_THEME_VALUES): a colour, or a length in whole pixels up to `maximum`. `help` says
// where each shows, from the overlay stylesheets' use of it. Grouped by what they are for, a
// column each when there is room.
const GROUPS = [
  {
    title: "Base",
    values: [
      { name: "ground", label: "Ground", help: "The colour behind everything: the boards' backgrounds, the borders between pilot tiles, and the text on accent and state badges." },
      { name: "panel", label: "Panel", help: "The surface most graphics draw on: tables, cards, the tower. Raised rows, borders and dimmer text are mixed from it and the text colour." },
      { name: "text", label: "Text", help: "The main text on every graphic. Hairlines, borders and the dimmer labels are mixed from it too." },
      { name: "accent", label: "Accent", help: "The show's own colour: the keyline round the screen, the line-up and race recap badges, the bracket's next race, and record cards." },
    ],
  },
  {
    title: "Signals",
    values: [
      { name: "positive", label: "Positive", help: "A gain or a good state: places gained, the leader's place badge, a race under way, a healthy live signal, and the session bar in the title block and ticker." },
      { name: "warning", label: "Warning", help: "Needs attention, not yet wrong: places lost, a penalty still to be applied, a race arming, a late live signal." },
      { name: "danger", label: "Danger", help: "A penalty or a fault: a penalty applied, a disqualification, a lost live signal, and the tower leader's place." },
    ],
  },
  {
    title: "Race status",
    values: [
      { name: "state-staging", label: "Staging", help: "The race status card while pilots are staging." },
      { name: "state-finished", label: "Finished", help: "The race status card once the race has finished." },
    ],
  },
  {
    title: "Shape",
    values: [
      { name: "keyline-width", label: "Keyline width", maximum: 12, help: "The frame drawn round the whole screen in the accent colour. 0 for none, and the graphics take back its margin." },
      { name: "radius", label: "Corner radius", maximum: 24, help: "How round the corners of panels and cards are. Chips, bars and swatches take a fraction of it." },
    ],
  },
];
const VALUES = GROUPS.flatMap((group) => group.values);

// The contrast rules without the team colours: those are drawn through `.overlay-identity`,
// whose stylesheet the admin doesn't load, and the customiser doesn't change their range.
const RULES = CONTRAST_RULES.map((rule) => ({ ...rule, pairs: rule.pairs.filter((pair) => !pair.some((name) => name.startsWith("team:"))) }));
const NAMES = [...new Set(RULES.flatMap((rule) => rule.pairs.flat()))];

// Waits this long after the last pick before saving, so dragging across a colour picker saves
// once rather than on every step.
const SAVE_DELAY_MS = 400;

// One value's row: its picker (a colour, or a length in pixels up to `maximum`), its name over
// what it is now, and a reset to the theme's when it has been picked.
function ValueRow({ name, label, help, maximum, value, own, onChange, onReset }) {
  const id = `theme-value-${name}`;
  return (
    <div className="flex items-center gap-3">
      {maximum === undefined ? (
        <input
          id={id}
          type="color"
          className="h-10 w-16 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0"
          value={value || "#000000"}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type="number"
          min="0"
          max={maximum}
          className="h-10 w-16 shrink-0 rounded-md bg-field px-2 text-foreground"
          value={parseInt(value, 10) || 0}
          onChange={(e) => onChange(`${Math.min(maximum, Math.max(0, Math.round(Number(e.target.value) || 0)))}px`)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <label htmlFor={id}>{label}</label>
          <HelpTip label={`About ${label}`}>{help}</HelpTip>
        </div>
        <code className="text-xs text-faint-foreground">{value}</code>
      </div>
      {own ? (
        <Button tone="quiet" size="sm" onClick={onReset}>
          Reset
        </Button>
      ) : (
        <span className="text-xs text-faint-foreground">theme</span>
      )}
    </div>
  );
}

// The event's theme and the values it has picked over it, each with a setter that shows the
// change at once and saves it: the theme straight away, the values a moment after the last pick.
// A value left out is the theme's. Calls `onChanged` after the theme saves, so the page's copy of
// the event follows.
function useEventTheme(event, onChanged, toast) {
  const [theme, setTheme] = useState(event.overlayTheme || "default");
  const [values, setValues] = useState(event.overlayThemeValues || {});
  const saveTimer = useRef(null);

  const save = async (change) => {
    try {
      await api.put(`/api/events/${event.id}`, change);
      return true;
    } catch (err) {
      toast(err.message, "error");
      return false;
    }
  };

  const pickTheme = async (next) => {
    setTheme(next);
    if (await save({ overlayTheme: next })) await onChanged();
  };

  // The timer is left to run when the panel goes (another event or view chosen mid-pick), so the
  // last pick still saves.
  const pick = (next) => {
    setValues(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save({ overlayThemeValues: next }), SAVE_DELAY_MS);
  };

  return { theme, pickTheme, values, pick };
}

// Whether the picks pass the contrast rules, and each pair that doesn't.
function ContrastSummary({ failures, onResetAll }) {
  return (
    <>
      <div className="flex items-center gap-2 text-xs">
        <span className={`rounded-full px-2 py-1 ${failures.length ? "bg-warn/10 text-warn" : "bg-ok/10 text-ok"}`}>
          {failures.length ? `${failures.length} contrast ${failures.length === 1 ? "problem" : "problems"}` : "Contrast passes"}
        </span>
        {onResetAll && (
          <Button tone="danger" size="sm" onClick={onResetAll}>
            Reset all to the theme
          </Button>
        )}
      </div>
      {failures.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs text-warn">
          {failures.map(({ foreground, background, ratio, minimum }) => (
            <li key={`${foreground}|${background}|${minimum}`}>
              <code>{contrastLabel(foreground)}</code> on <code>{contrastLabel(background)}</code>:{" "}
              {ratio === null ? "not opaque" : `${ratio.toFixed(2)}:1`}, needs {minimum}:1
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// The event's overlay theme and the values it picks over it, the Events page's Colours view:
// the theme, then each value as a picker starting from it, laid over the theme for every overlay
// (the event's overlay CSS still goes on top). Contrast is checked as you pick against the
// overlays' rules, as a warning: the picks are the organiser's to make.
export default function ThemeValuesPanel({ event, onChanged, toast }) {
  const { theme, pickTheme, values, pick } = useEventTheme(event, onChanged, toast);
  const [themeValues, setThemeValues] = useState({});
  const [failures, setFailures] = useState([]);
  const themeRoot = useRef(null);
  const pickedRoot = useRef(null);

  // The theme's own values, read once its attribute is on the probe root.
  useLayoutEffect(() => {
    const style = getComputedStyle(themeRoot.current);
    setThemeValues(Object.fromEntries(VALUES.map(({ name }) => [name, style.getPropertyValue(`--overlay-${name}`).trim()])));
  }, [theme]);

  // The contrast of the theme with the picks laid over it, checked after each pick renders.
  useLayoutEffect(() => {
    setFailures(contrastFailures(resolveColours(pickedRoot.current, NAMES), RULES));
  }, [theme, values]);

  const pickedStyle = Object.fromEntries(Object.entries(values).map(([name, value]) => [`--overlay-${name}`, value]));

  return (
    <div className="space-y-4 text-sm">
        {/* Never shown: the theme's values, and the theme with the picks, for reading back. */}
        <div ref={themeRoot} className="overlay-root" data-overlay-theme={theme} hidden />
        <div ref={pickedRoot} className="overlay-root" data-overlay-theme={theme} style={pickedStyle} hidden />
        <div className="flex max-w-md items-center gap-2">
          <label htmlFor="event-overlay-theme" className="shrink-0 text-muted-foreground">
            Theme
          </label>
          <select id="event-overlay-theme" className={inputClass} value={theme} onChange={(e) => pickTheme(e.target.value)}>
            {OVERLAY_THEMES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <p className="max-w-3xl text-xs text-muted-foreground">
          The colours and shapes every overlay draws in. Change any of the values below to make it the event&apos;s own; each starts from the theme&apos;s, and every change saves straight away.
        </p>
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 2xl:grid-cols-4">
          {GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title} className="space-y-3">
              <Eyebrow>{group.title}</Eyebrow>
              {group.values.map(({ name, label, help, maximum }) => (
                <ValueRow
                  key={name}
                  name={name}
                  label={label}
                  help={help}
                  maximum={maximum}
                  value={values[name] ?? themeValues[name]}
                  own={values[name] !== undefined}
                  onChange={(value) => pick({ ...values, [name]: value })}
                  onReset={() => pick(Object.fromEntries(Object.entries(values).filter(([key]) => key !== name)))}
                />
              ))}
            </section>
          ))}
        </div>
        <ContrastSummary failures={failures} onResetAll={Object.keys(values).length > 0 ? () => pick({}) : null} />
    </div>
  );
}
