// Marks a part of the app that is still being built, so a first-time user doesn't take its rough
// edges for the app being broken. Sets its own font, as it sits inside headings.
export function ExperimentalTag() {
  return (
    <span
      title="Still being built: try it, but don't rely on it at an event yet."
      className="inline-flex shrink-0 items-center rounded bg-warn/15 px-1.5 py-0.5 font-sans text-[13px] font-medium leading-none text-warn"
    >
      Experimental
    </span>
  );
}
