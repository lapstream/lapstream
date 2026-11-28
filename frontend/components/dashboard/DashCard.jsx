import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { cn } from "@/lib/utils";

// A card on the Dashboard. Its type is a step up from the admin's other pages (a 20px title over
// 16px text, where they have 18 over 14): the Dashboard is read at a glance, often from arm's length
// at an event, where the settings pages are read up close. Only the Dashboard's own pieces take it,
// so the base size every other page uses is unchanged. `aside` sits right of the title (a link, a
// count); `className` goes on the card (a tint), `bodyClassName` on its content.
export default function DashCard({ title, aside, className, bodyClassName, children }) {
  return (
    <Card className={cn("mb-2", className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CardTitle className="text-xl">{title}</CardTitle>
          {aside}
        </div>
      </CardHeader>
      <CardContent className={cn("text-base", bodyClassName)}>{children}</CardContent>
    </Card>
  );
}
