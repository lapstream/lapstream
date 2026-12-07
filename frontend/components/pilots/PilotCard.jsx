// One pilot in the Roster's Pilots grid: headshot, name, code, nickname, team and team colour.
// Clicking it opens the pilot's dialog.
export default function PilotCard({ pilot, onEdit, headshotBase, cacheBust }) {
  const headshotUrl = `${headshotBase}/media/headshot?id=${pilot.id}&v=${cacheBust}`;

  return (
    <button
      className="flex w-full items-center gap-3 rounded-lg bg-muted p-3 text-left hover:bg-secondary"
      onClick={() => onEdit(pilot)}
    >
      <div className="h-14 w-14 flex-shrink-0 overflow-hidden rounded-full bg-secondary">
        <img
          src={headshotUrl}
          alt={pilot.name}
          className="w-full h-full object-cover"
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = "/assets/user-placeholder.svg";
          }}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <div className="truncate font-cond text-lg font-semibold">{pilot.name}</div>
          {pilot.code && <div className="font-mono text-xs text-faint-foreground">#{pilot.code}</div>}
        </div>
        <div className="text-sm text-muted-foreground">{pilot.nickname || "No nickname"}</div>
        <div className="text-xs text-faint-foreground">{pilot.teamName || "No team"}</div>
      </div>
      <div
        className="h-6 w-6 shrink-0 rounded-full"
        style={{ backgroundColor: pilot.teamColor || "var(--faint-foreground)" }}
      />
    </button>
  );
}
