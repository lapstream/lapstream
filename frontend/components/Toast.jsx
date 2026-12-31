import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CircleCheck, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { Button } from "./ui/button";

const ToastContext = createContext(null);

// One notice: a dark panel with its kind shown by the icon's colour, so a stack of them
// reads as the admin's, not as a row of coloured blocks. `action` is a button on it, `{ label, onClick }`, which closes it.
function ToastItem({ toast, onClose }) {
  const looks = {
    success: { icon: CircleCheck, colour: "text-ok" },
    error: { icon: CircleX, colour: "text-destructive" },
    info: { icon: Info, colour: "text-link" },
    warning: { icon: TriangleAlert, colour: "text-warn" },
  };
  const { icon: Icon, colour } = looks[toast.type] || looks.info;

  return (
    <div className="flex items-start gap-2.5 rounded-lg bg-popover px-3 py-2.5 text-sm text-foreground shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
      <Icon size={16} className={`mt-0.5 shrink-0 ${colour}`} aria-hidden="true" />
      <span className="flex-1">{toast.message}</span>
      {toast.action && (
        <Button
          size="sm"
          className="-my-1"
          onClick={() => {
            onClose(toast.id);
            toast.action.onClick();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <Button size="icon" className="-my-1 -mr-1" aria-label="Close" title="Close" onClick={() => onClose(toast.id)}>
        <X size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((message, type = "info", { duration = 2500, action = null } = {}) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type, action }]);
    if (duration > 0) {
      setTimeout(() => remove(id), duration);
    }
  }, [remove]);

  const value = useMemo(() => ({ addToast }), [addToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-3 max-w-sm w-full items-end">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onClose={remove} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx.addToast;
}
