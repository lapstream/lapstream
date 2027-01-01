import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, ExternalLink, Printer } from "lucide-react";
import { encode } from "uqr";
import { copyText } from "@/lib/clipboard";
import { addressWith, packTrack } from "@/lib/trackLink";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import RealSize from "./RealSize";

// The website's page, which draws the track in a link in the visitor's own browser.
const PAGE = "https://lapstream.org/track/";
// More squares across than this and a phone has to be held close to a big copy of the code.
const FINE = 105;

// The code holding `text`, as the squares across it and an SVG path of the dark ones; null for more than one can hold.
function codeOf(text) {
  try {
    const { data, size } = encode(text, { ecc: "L", border: 0 });
    return { size, path: data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("") };
  } catch {
    return null;
  }
}

// Dark on white with a white edge, or a phone doesn't find it.
function Code({ code, className }) {
  const { size, path } = code;
  return (
    <svg role="img" aria-label="Code for the track's link" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className={`bg-white ${className}`}>
      <path d={path} fill="#000" />
    </svg>
  );
}

// The code with what it is for, as the only thing on a printed page (globals.css).
function Sheet({ name, code }) {
  return createPortal(
    <div className="print-sheet bg-white text-center text-black">
      <h1 className="font-cond text-4xl font-bold">{name}</h1>
      <p className="mt-2 text-xl">Scan this with your phone to learn the track in 3D</p>
      <Code code={code} className="mx-auto w-full max-w-[17cm]" />
    </div>,
    document.body
  );
}

// `track` as a link once it is packed, and its code: `{ text, link, code }`, null until then.
function useTrackLink(name, { plan, aspect, size }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    let live = true;
    packTrack({ name, plan, aspect, size }).then((packed) => live && setText(packed));
    return () => {
      live = false;
    };
  }, [name, plan, aspect, size]);
  return useMemo(() => {
    const link = text && addressWith(PAGE, text);
    return link && { text, link, code: codeOf(link) };
  }, [text]);
}

function Sharing({ name, track, toast, onClose }) {
  const shared = useTrackLink(name, track);
  const copy = async () => {
    if (await copyText(shared.link)) toast("Link copied", "success");
    else toast("The link couldn't be copied", "error");
  };
  return (
    <Dialog title="Share this track" subtitle="Pilots can look round the course on their phone, and fly a lap of it, before they fly it for real." onClose={onClose} className="max-w-2xl">
      {shared && (
        <div className="grid items-start gap-5 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
          {shared.code && <Code code={shared.code} className="w-72 rounded-md" />}
          <div className="grid gap-3">
            <p>{shared.code ? "Pilots scan this code with their phone, or open the link. It uses their own mobile data, so they don't need your network." : "This track is too big to fit in a code, so send pilots the link."}</p>
            {shared.code?.size > FINE && <p className="rounded-md bg-muted px-3 py-2">This is a big track, so the code is very fine. Print it large, or send the link instead.</p>}
            <div className="flex flex-wrap gap-2">
              <Button tone="primary" onClick={copy}>
                <Copy size={14} aria-hidden="true" />
                Copy the link
              </Button>
              {shared.code && (
                <Button onClick={() => window.print()}>
                  <Printer size={14} aria-hidden="true" />
                  Print the code
                </Button>
              )}
              <Button onClick={() => window.open(addressWith("/pilot-view", shared.text), "_blank")}>
                <ExternalLink size={14} aria-hidden="true" />
                See what pilots see
              </Button>
            </div>
            <p className="text-muted-foreground">The whole track is inside the link, as it is now. If you change the course, share it again. The layout image is left out, as it wouldn&apos;t fit.</p>
          </div>
          {shared.code && <Sheet name={name} code={shared.code} />}
        </div>
      )}
    </Dialog>
  );
}

// Shares a track with pilots under its `name` (docs/design/track-page.md, 16), asking for its real size first when it has none,
// as they see it in 3D. `track` is useTrackEditor's, with a line to fly.
export default function ShareTrack({ name, track, toast, onClose }) {
  if (track.size) return <Sharing name={name} track={track} toast={toast} onClose={onClose} />;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Share this track">
      <RealSize size={null} hasLayout={Boolean(track.layoutUrl)} saveLabel="Next" onSave={track.giveSize} onCancel={onClose} />
    </div>
  );
}
