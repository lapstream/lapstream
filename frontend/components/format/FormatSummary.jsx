import { Suspense, lazy } from "react";

// What the format library shows of a format, whether it is in the library or in a file.

const FormatPicture = lazy(() => import("./FormatCanvas").then((canvas) => ({ default: canvas.FormatPicture })));
const listed = new Intl.ListFormat("en-GB", { type: "unit" });

// Its name, with `text`, what it is for.
export function About({ name, text }) {
  return (
    <div>
      <h2 className="font-cond text-xl font-semibold leading-snug">{name}</h2>
      <p className="max-w-[74ch] whitespace-pre-line text-sm text-muted-foreground">{text || "No description yet."}</p>
    </div>
  );
}

// Its canvas, once its `view` has loaded.
export function Picture({ view, error = null }) {
  return (
    <div className="aspect-[1064/624] overflow-hidden rounded-md bg-canvas">
      {error && <p className="p-3 text-sm text-destructive">{error}</p>}
      {view && (
        <Suspense>
          <FormatPicture view={view} />
        </Suspense>
      )}
    </div>
  );
}

export const Sessions = ({ names }) => names.length > 0 && <p className="text-[13px] text-muted-foreground">Sessions: {listed.format(names)}.</p>;
