import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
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

// One sponsor in the row: its logo, its name (saved on leaving the box), moving it along the row,
// a new logo, and removing it.
function SponsorRow({ sponsor, first, last, busy, onRename, onMove, onReplace, onRemove }) {
  const [name, setName] = useState(sponsor.name);
  useEffect(() => setName(sponsor.name), [sponsor.name]);
  const save = () => {
    if (name.trim() && name.trim() !== sponsor.name) onRename(name);
    else setName(sponsor.name);
  };
  return (
    <li className="flex flex-col gap-2 rounded-md bg-muted p-2">
      <div className="flex items-center gap-2">
        <Thumb src={imageUrl("sponsorLogo", sponsor.id, sponsor.updatedAt)} alt={sponsor.name} />
        <input
          className={`${inputClass} min-w-0 flex-1`}
          aria-label={`Name of ${sponsor.name}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <Button size="sm" tone="quiet" aria-label={`Move ${sponsor.name} earlier`} disabled={busy || first} onClick={() => onMove(-1)}>
          <ArrowUp size={14} aria-hidden="true" />
        </Button>
        <Button size="sm" tone="quiet" aria-label={`Move ${sponsor.name} later`} disabled={busy || last} onClick={() => onMove(1)}>
          <ArrowDown size={14} aria-hidden="true" />
        </Button>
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

// The sponsors in their order, and adding one. `act` runs a change and reloads.
function SponsorsSection({ event, sponsors, busy, act }) {
  const move = (idx, step) => {
    const ids = sponsors.map((s) => s.id);
    [ids[idx], ids[idx + step]] = [ids[idx + step], ids[idx]];
    return act(() => api.put(`/api/events/${event.id}/sponsors/order`, { ids }), "Sponsors reordered");
  };
  return (
    <section aria-label="Sponsors" className="space-y-2">
      <h3 className="font-semibold">Sponsors</h3>
      <p className="text-muted-foreground">The row along the foot of the scenes, left to right in this order, each drawn at the same visual size.</p>
      {sponsors.length > 0 ? (
        <ol className="space-y-2">
          {sponsors.map((sponsor, idx) => (
            <SponsorRow
              key={sponsor.id}
              sponsor={sponsor}
              first={idx === 0}
              last={idx === sponsors.length - 1}
              busy={busy}
              onRename={(name) => act(() => api.put(`/api/sponsors/${sponsor.id}`, { name }), "Sponsor renamed")}
              onMove={(step) => move(idx, step)}
              onReplace={(file) => act(async () => api.put(`/api/sponsors/${sponsor.id}`, { imageData: await logoToPng(file) }), "Sponsor logo saved")}
              onRemove={() => act(() => api.del(`/api/sponsors/${sponsor.id}`), `${sponsor.name} removed`)}
            />
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground">None yet.</p>
      )}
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
