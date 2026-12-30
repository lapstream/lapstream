import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

// A dialog over the page: a title, a close button, a body that scrolls when it is taller
// than the window, and the actions in a footer. Clicking outside does not close it, so a
// half-filled form is not lost to a stray click. `className` sizes it (max-w-lg by default).
export function Dialog({ title, subtitle, onClose, footer, className = "", children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
      <div
        className={cn(
          "flex max-h-[90vh] w-full max-w-lg flex-col rounded-lg bg-card text-card-foreground shadow-[0_10px_30px_rgba(0,0,0,0.55)]",
          className
        )}
      >
        <div className="flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <h2 className="font-cond text-xl font-semibold">{title}</h2>
            {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
          </div>
          <Button size="icon" aria-label="Close" title="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}
