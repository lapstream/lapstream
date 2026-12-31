import { Link } from "react-router-dom";
import FormatLibrary from "./FormatLibrary";
import useFormatLibrary from "./useFormatLibrary";

// Builds an event's first format from one in the library, for whoever is entered, which can be nobody yet. `onBuild(source)`
// answers null when it was refused.
export default function StartFormat({ eventId, onBuild }) {
  const library = useFormatLibrary();
  return (
    <>
      <header className="flex min-h-13 items-center border-b border-secondary px-4 py-2">
        <h2 className="font-cond text-xl font-semibold">Choose a format to start from</h2>
      </header>
      <FormatLibrary library={library} use={{ label: "Use this format", eventId, run: onBuild }} />
      <p className="border-t border-secondary px-4 py-2.5 text-sm text-muted-foreground">
        It takes whoever is on the event&apos;s{" "}
        <Link to={`/events/${eventId}/entrants`} className="text-link hover:underline">
          Entrants list
        </Link>
        , which you can fill in before or after. Everything in it can be changed once it is built.
      </p>
    </>
  );
}
