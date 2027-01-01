import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { inputClass } from "./ui/input";

// A name to save something under, starting as `suggested`. `tone` is its button's, for where saving isn't the main thing to do.
export default function SaveAs({ label, suggested = "", placeholder, tone = "primary", disabled, onSave }) {
  const [name, setName] = useState(suggested);
  const submit = (e) => {
    e.preventDefault();
    onSave(name);
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input aria-label={label} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} className={cn(inputClass, "flex-1")} />
      <Button tone={tone} type="submit" disabled={disabled || !name.trim()}>
        Save
      </Button>
    </form>
  );
}
