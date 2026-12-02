import { useCallback, useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { moveItem, useSortable } from "../ui/sortable";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { serverOrigin } from "@/lib/serverOrigin";
import { logoToPng, nameFromFile } from "./logoImage";

const imageUrl = (kind, id, updatedAt) => `${serverOrigin()}/media/${kind}?id=${id}&v=${encodeURIComponent(updatedAt)}`;

// A logo as the overlays draw it: on the dark of the scenes, whole, within a fixed box.
function Thumb({ src, alt, className = "h-12 w-28" }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-md bg-field p-1.5 ${className}`}>
      <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
    </div>
  );
}

// A button saying what it does that picks an image file and hands it on. The browser's own file
// box says only "Choose File", which with three of them on the card doesn't say which is which.
function PickImage({ label, disabled, onPick, size = "sm" }) {
  const inputRef = useRef(null);
  return (
    <>
      <Button size={size} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {label}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        aria-label={label}
        disabled={disabled}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPick(file);
        }}
      />
    </>
  );
}

// One sponsor in the row: its place, its logo, its name (saved on leaving the box), a new logo,
// and removing it. The grip moves it along the row: dragged, or by the left and right arrow keys.
function SponsorCard({ sponsor, place, busy, itemRef, gripRef, onGripPointerDown, onStep, onRename, onReplace, onRemove }) {
  const [name, setName] = useState(sponsor.name);
  useEffect(() => setName(sponsor.name), [sponsor.name]);
  const save = () => {
    if (name.trim() && name.trim() !== sponsor.name) onRename(name);
    else setName(sponsor.name);
  };
  const step = (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    onStep(by);
  };
  return (
    <li ref={itemRef} className="flex min-w-0 flex-col gap-2 rounded-md bg-muted p-2">
      <div className="flex items-center gap-2">
        <button
          ref={gripRef}
          type="button"
          aria-label={`Move ${sponsor.name}: drag, or press the left and right arrow keys`}
          disabled={busy}
          className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-faint-foreground hover:text-foreground focus-visible:text-foreground active:cursor-grabbing"
          onPointerDown={onGripPointerDown}
          onKeyDown={step}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <span className="w-4 shrink-0 text-center text-xs text-muted-foreground">{place}</span>
        <Thumb src={imageUrl("sponsorLogo", sponsor.id, sponsor.updatedAt)} alt={sponsor.name} />
        <input
          className={`${inputClass} min-w-0 flex-1`}
          aria-label={`Name of ${sponsor.name}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PickImage label="New logo" disabled={busy} onPick={onReplace} />
        <Button size="sm" tone="danger" className="ml-auto" disabled={busy} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}

// The sponsor being dragged, following the pointer from where it was picked up.
function DraggedSponsor({ sponsor, drag }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-md bg-muted p-2 opacity-90 shadow-2xl ring-1 ring-primary"
      style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.width, height: drag.height }}
    >
      <GripVertical size={16} aria-hidden="true" className="shrink-0 text-foreground" />
      <Thumb src={imageUrl("sponsorLogo", sponsor.id, sponsor.updatedAt)} alt="" />
      <span className="truncate">{sponsor.name}</span>
    </div>
  );
}

// The event's logo: what it is now, a new one, and removing it. `act` runs a change and reloads.
function EventLogoSection({ event, logo, busy, act }) {
  return (
    <section aria-label="Event logo" className="space-y-2">
      <h3 className="font-semibold">Event logo</h3>
      <p className="text-muted-foreground">In the title block on every scene, and in any cell a pilot grid leaves empty.</p>
      <div className="flex flex-wrap items-center gap-3">
        {logo ? <Thumb src={imageUrl("eventLogo", event.id, logo.updatedAt)} alt={`${event.name} logo`} className="h-20 w-40" /> : <span className="text-muted-foreground">None yet.</span>}
        <div className="flex flex-wrap items-center gap-2">
          <PickImage
            label={logo ? "Replace the event logo" : "Upload the event logo"}
            disabled={busy}
            onPick={(file) => act(async () => api.put(`/api/events/${event.id}/logo`, { imageData: await logoToPng(file) }), "Event logo saved")}
          />
          {logo && (
            <Button size="sm" tone="danger" disabled={busy} onClick={() => act(() => api.del(`/api/events/${event.id}/logo`), "Event logo removed")}>
              Remove the logo
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

// The sponsors in their order, two to a row, and adding one. A sponsor is dragged by its grip
// to a new place, with a placeholder where it would land. `act` runs a change and reloads.
function SponsorsSection({ event, sponsors, busy, act }) {
  const grips = useRef(new Map());
  const refocus = useRef(null);
  const reorder = (from, to) => {
    const ids = moveItem(sponsors.map((s) => s.id), from, to);
    return act(() => api.put(`/api/events/${event.id}/sponsors/order`, { ids }), "Sponsors reordered");
  };
  const { drag, register, orderOf, start } = useSortable(reorder);

  // A grip moved by the keyboard keeps the focus once its card has moved.
  useEffect(() => {
    if (refocus.current == null) return;
    grips.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [sponsors]);
  const step = (index, by) => {
    const to = index + by;
    if (to < 0 || to >= sponsors.length) return;
    refocus.current = sponsors[index].id;
    reorder(index, to);
  };

  return (
    <section aria-label="Sponsors" className="space-y-2">
      <h3 className="font-semibold">Sponsors</h3>
      <p className="text-muted-foreground">
        The row along the foot of the scenes, left to right in this order, each drawn at the same visual size. Drag a
        sponsor by its grip to move it.
      </p>
      {sponsors.length > 0 ? (
        <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {orderOf(sponsors).map((sponsor, slot) =>
            sponsor ? (
              <SponsorCard
                key={sponsor.id}
                sponsor={sponsor}
                place={slot + 1}
                busy={busy}
                itemRef={register(slot)}
                gripRef={(element) => (element ? grips.current.set(sponsor.id, element) : grips.current.delete(sponsor.id))}
                onGripPointerDown={(pointer) => start(pointer, sponsors.indexOf(sponsor))}
                onStep={(by) => step(sponsors.indexOf(sponsor), by)}
                onRename={(name) => act(() => api.put(`/api/sponsors/${sponsor.id}`, { name }), "Sponsor renamed")}
                onReplace={(file) => act(async () => api.put(`/api/sponsors/${sponsor.id}`, { imageData: await logoToPng(file) }), "Sponsor logo saved")}
                onRemove={() => act(() => api.del(`/api/sponsors/${sponsor.id}`), `${sponsor.name} removed`)}
              />
            ) : (
              <li key="placeholder" ref={register(slot)} aria-hidden="true" className="rounded-md border-2 border-dashed border-muted-foreground/40" style={{ height: drag.height }} />
            )
          )}
        </ol>
      ) : (
        <p className="text-muted-foreground">None yet.</p>
      )}
      {drag && <DraggedSponsor sponsor={sponsors[drag.from]} drag={drag} />}
      <div className="flex flex-wrap items-center gap-2">
        <PickImage
          label="Add a sponsor"
          disabled={busy}
          onPick={(file) =>
            act(async () => api.post(`/api/events/${event.id}/sponsors`, { name: nameFromFile(file), imageData: await logoToPng(file) }), "Sponsor added")
          }
        />
        <span className="text-muted-foreground">Named from its file; change the name in its box.</span>
      </div>
    </section>
  );
}

// The active event's logo and sponsors, on the Overlays page. The logo is drawn in
// every scene's title block and in a pilot grid's empty cells; the sponsors are the row along the
// foot of the scenes that carry it, in this order. Each change saves straight away and reaches the
// overlays at once. A chosen image is scaled down in the browser and sent as a PNG (logoImage.js).
export default function EventLogosPanel() {
  const toast = useToast();
  const [event, setEvent] = useState(null);
  const [logo, setLogo] = useState(null);
  const [sponsors, setSponsors] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (eventId) => {
    const branding = await api.get(`/api/events/${eventId}/branding`);
    setLogo(branding.logo);
    setSponsors(branding.sponsors);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const active = await api.get("/api/events/active");
        if (cancelled || !active) return;
        await load(active.id);
        if (!cancelled) setEvent(active);
      } catch (err) {
        if (!cancelled) toast(err.message, "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, toast]);

  // Runs one change, then reads the logos again, so the page shows what the server stored.
  const act = async (change, message) => {
    setBusy(true);
    try {
      await change();
      await load(event.id);
      toast(message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (!event) {
    return (
      <Card className="mb-2">
        <CardHeader>
          <CardTitle>Logos</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">Loading…</CardContent>
      </Card>
    );
  }

  return (
    <Card className="mb-2">
      <CardHeader>
        <CardTitle>Logos</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          For this event, {event.name}. PNG, JPEG, WebP or SVG; each is scaled down to fit 800 pixels. Trim empty margins first: a logo is sized by its
          whole image, margins included.
        </p>

        <EventLogoSection event={event} logo={logo} busy={busy} act={act} />
        <SponsorsSection event={event} sponsors={sponsors} busy={busy} act={act} />
      </CardContent>
    </Card>
  );
}
