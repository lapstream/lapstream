import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { OVERLAY_THEMES } from "@/lib/overlayThemes";
import { CONTRAST_RULES, contrastFailures, contrastLabel, resolveColours } from "@/lib/overlayContrast";
import "@/styles/overlays/theme-tokens.css";

// The values the customiser offers, as the server accepts them (raceStore/events.js,
// OVERLAY_THEME_VALUES): a colour, or a length in whole pixels up to `maximum`.
const VALUES = [
  { name: "ground", label: "Ground" },
  { name: "panel", label: "Panel" },
  { name: "text", label: "Text" },
  { name: "accent", label: "Accent" },
  { name: "positive", label: "Positive" },
  { name: "warning", label: "Warning" },
  { name: "danger", label: "Danger" },
  { name: "state-staging", label: "Staging" },
  { name: "state-finished", label: "Finished" },
  { name: "keyline-width", label: "Keyline width", maximum: 12 },
  { name: "radius", label: "Corner radius", maximum: 24 },
];

// The contrast rules without the team colours: those are drawn through `.overlay-identity`,
// whose stylesheet the admin doesn't load, and the customiser doesn't change their range.
const RULES = CONTRAST_RULES.map((rule) => ({ ...rule, pairs: rule.pairs.filter((pair) => !pair.some((name) => name.startsWith("team:"))) }));
const NAMES = [...new Set(RULES.flatMap((rule) => rule.pairs.flat()))];

// Waits this long after the last pick before saving, so dragging across a colour picker saves
// once rather than on every step.
const SAVE_DELAY_MS = 400;

// One value's row: its picker (a colour, or a length in pixels up to `maximum`), what it is now,
// and a reset to the theme's when it has been picked.
function ValueRow({ name, label, maximum, value, own, onChange, onReset }) {
  const id = `theme-value-${name}`;
  return (
    <div className="flex h-8 items-center gap-2">
      <label htmlFor={id} className="w-28 shrink-0 text-muted-foreground">
        {label}
      </label>
      {maximum === undefined ? (
        <input
          id={id}
          type="color"
          className="h-7 w-12 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          value={value || "#000000"}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type="number"
          min="0"
          max={maximum}
          className="h-7 w-16 shrink-0 rounded-md bg-field px-2 text-foreground"
          value={parseInt(value, 10) || 0}
          onChange={(e) => onChange(`${Math.min(maximum, Math.max(0, Math.round(Number(e.target.value) || 0)))}px`)}
        />
      )}
      <code className="text-xs text-faint-foreground">{value}</code>
      {own ? (
        <Button tone="quiet" size="sm" className="ml-auto" onClick={onReset}>
          Reset
        </Button>
      ) : (
        <span className="ml-auto text-xs text-faint-foreground">theme</span>
      )}
    </div>
  );
}

// The active event and the theme values it has picked, with `pick` to replace them: the new set
// shows at once and saves a moment after the last pick. A value left out is the theme's.
function usePickedThemeValues() {
  const toast = useToast();
  const [event, setEvent] = useState(null);
  const [values, setValues] = useState({});
  const saveTimer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const active = await api.get("/api/events/active");
        if (cancelled || !active) return;
        setEvent(active);
        setValues(active.overlayThemeValues || {});
      } catch (err) {
        if (!cancelled) toast(err.message, "error");
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(saveTimer.current);
    };
  }, [toast]);

  const pick = (next) => {
    setValues(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await api.put(`/api/events/${event.id}`, { overlayThemeValues: next });
      } catch (err) {
        toast(err.message, "error");
      }
    }, SAVE_DELAY_MS);
  };

  return { event, values, pick };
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

// The theme customiser, on the Overlays page's Branding view: the active event's theme values
// as pickers, starting from its theme, each saved as it is picked and laid over the theme for
// every overlay (the event's overlay CSS still goes on top). Contrast is checked as you pick
// against the overlays' rules, as a warning: the picks are the organiser's to make.
export default function ThemeValuesPanel() {
  const { event, values, pick } = usePickedThemeValues();
  const [themeValues, setThemeValues] = useState({});
  const [failures, setFailures] = useState([]);
  const themeRoot = useRef(null);
  const pickedRoot = useRef(null);

  // The theme's own values, read once its attribute is on the probe root.
  useLayoutEffect(() => {
    if (!event) return;
    const style = getComputedStyle(themeRoot.current);
    setThemeValues(Object.fromEntries(VALUES.map(({ name }) => [name, style.getPropertyValue(`--overlay-${name}`).trim()])));
  }, [event]);

  // The contrast of the theme with the picks laid over it, checked after each pick renders.
  useLayoutEffect(() => {
    if (!event) return;
    setFailures(contrastFailures(resolveColours(pickedRoot.current, NAMES), RULES));
  }, [event, values]);

  const theme = event?.overlayTheme || "default";
  const themeLabel = OVERLAY_THEMES.find(([key]) => key === theme)?.[1] || theme;
  const pickedStyle = Object.fromEntries(Object.entries(values).map(([name, value]) => [`--overlay-${name}`, value]));

  return (
    <Card className="mb-2">
      <CardHeader>
        <CardTitle>Theme colours</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {/* Never shown: the theme's values, and the theme with the picks, for reading back. */}
        <div ref={themeRoot} className="overlay-root" data-overlay-theme={theme} hidden />
        <div ref={pickedRoot} className="overlay-root" data-overlay-theme={theme} style={pickedStyle} hidden />
        {!event ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              For {event.name}, starting from its theme, {themeLabel} (chosen in Edit event on the Events page).
              Each change saves straight away and every open overlay follows, so pick before the event. Overlay
              CSS uploaded below still goes on top.
            </p>
            <div className="grid grid-cols-1 gap-y-1.5">
              {VALUES.map(({ name, label, maximum }) => (
                <ValueRow
                  key={name}
                  name={name}
                  label={label}
                  maximum={maximum}
                  value={values[name] ?? themeValues[name]}
                  own={values[name] !== undefined}
                  onChange={(value) => pick({ ...values, [name]: value })}
                  onReset={() => pick(Object.fromEntries(Object.entries(values).filter(([key]) => key !== name)))}
                />
              ))}
            </div>
            <ContrastSummary failures={failures} onResetAll={Object.keys(values).length > 0 ? () => pick({}) : null} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
