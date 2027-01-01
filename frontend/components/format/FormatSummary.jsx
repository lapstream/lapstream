import { Suspense, lazy, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { apiOf } from "./formatAddress";

// What the All formats page shows of a format, whether it is in the list or in a file.

const FormatPicture = lazy(() => import("./FormatCanvas").then((canvas) => ({ default: canvas.FormatPicture })));

// As many as a saved format opens with, so that every picture has the same.
const PILOTS = 12;

// Its name, with its buttons after it.
export const FormatName = ({ name, children }) => (
  <div className="flex items-center gap-1.5">
    <h2 className="min-w-0 font-cond text-[21px] font-semibold leading-tight wrap-anywhere">{name}</h2>
    {children}
  </div>
);

export const About = ({ children }) => <p className="max-w-[74ch] whitespace-pre-line text-sm text-muted-foreground">{children}</p>;

// Its canvas, as large as there is room for, once its `view` has loaded. A small screen has none.
export function Picture({ view, name, error = null }) {
  return (
    <div role="img" aria-label={`The format ${name}`} className="hidden min-h-[260px] flex-[1_1_260px] overflow-hidden rounded-md bg-canvas roomy:block">
      {error && <p className="p-3 text-sm text-destructive">{error}</p>}
      {view && (
        <Suspense>
          <FormatPicture view={view} />
        </Suspense>
      )}
    </div>
  );
}

// The picture of a format in the list, by its `place` (formatAddress.js). An event's has made-up pilots in it too, as
// it is the format that is being chosen, and not what came of it there.
export function PictureOf({ place, name }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState(null);
  const path = place.kind === "event" ? `${apiOf(place)}/dry-run?field=${PILOTS}` : apiOf(place);
  useEffect(() => {
    let isGone = false;
    api.get(path).then(
      (found) => !isGone && setView(found),
      (e) => !isGone && setError(e.message)
    );
    return () => {
      isGone = true;
    };
  }, [path]);
  return <Picture view={view} error={error} name={name} />;
}
