import { cn } from "@/lib/utils";

// Every button has a coloured fill, off or on, as a grey one blends into the card. One that is off has a fainter
// one, but for a choice that is on (`aria-pressed`), which has to still show.
const BASE =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:cursor-not-allowed disabled:bg-button-off disabled:text-faint-foreground";
const TONES = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-hover disabled:aria-pressed:bg-primary/40",
  plain: "bg-button text-foreground hover:bg-button-hover",
  danger: "bg-button-danger text-button-danger-foreground hover:bg-button-danger-hover",
};
const SIZES = { sm: "h-7 px-2 text-[13px]", md: "h-8 px-3 text-sm", lg: "h-10 px-4 text-base", icon: "size-7 shrink-0" };

// The classes of a button in the admin's look, for a link drawn as one. `tone` picks primary (the one action
// that matters), plain, or danger (deletes or removes something). `size` sm suits a button inside a list row; lg is
// for the one control a page is about, like starting the timing source; and icon is for an icon alone, which needs an
// `aria-label` and a `title`. `className` overrides the defaults.
export const buttonClass = ({ tone = "plain", size = "md", className = "" } = {}) => cn(BASE, SIZES[size], TONES[tone], className);

// A button in the admin's look (buttonClass).
export function Button({ tone, size, className, ...props }) {
  return <button type="button" className={buttonClass({ tone, size, className })} {...props} />;
}
