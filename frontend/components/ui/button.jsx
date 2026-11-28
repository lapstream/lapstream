import { cn } from "@/lib/utils";

// A button in the admin's look. `tone` picks primary (the one action that matters), plain,
// danger (deletes or removes something), or quiet (no fill until hovered, for a row of
// secondary actions). `size` sm suits a button inside a list row; lg is for the one control
// a page is about, like starting the timing source. `className` overrides the defaults.
export function Button({ tone = "plain", size = "md", className = "", ...props }) {
  const tones = {
    primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
    plain: "bg-secondary text-foreground hover:bg-accent",
    danger: "bg-secondary text-destructive hover:bg-accent",
    quiet: "text-muted-foreground hover:bg-secondary hover:text-foreground",
  };
  const sizes = { sm: "h-7 px-2 text-[13px]", md: "h-8 px-3 text-sm", lg: "h-10 px-4 text-base" };
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:cursor-not-allowed disabled:opacity-45",
        sizes[size],
        tones[tone],
        className
      )}
      {...props}
    />
  );
}
