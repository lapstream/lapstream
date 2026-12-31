import { useEffect } from "react";
import { Button } from "../ui/button";
import FormatLibrary from "./FormatLibrary";
import { ImportButton } from "./ImportFile";
import useFormatLibrary from "./useFormatLibrary";

// The format library over the page, which Escape closes. The rest is FormatLibrary's.
export default function LibraryWindow({ title = "Format library", subtitle, onClose, onRemoved, ...props }) {
  const library = useFormatLibrary({ onRemoved });
  useEffect(() => {
    const escape = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/65 px-4 py-6 lg:pt-16">
      <section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-[1120px] rounded-lg bg-card shadow-[0_24px_60px_rgba(0,0,0,0.8)] ring-1 ring-secondary">
        <header className="flex min-h-13 items-center gap-2 border-b border-secondary py-2 pl-4 pr-3">
          <div className="min-w-0 flex-1">
            <h1 className="font-cond text-xl font-semibold">{title}</h1>
            {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <ImportButton library={library} />
          <Button size="sm" onClick={onClose}>
            Close
          </Button>
        </header>
        <FormatLibrary autoFocus library={library} {...props} />
      </section>
    </div>
  );
}
