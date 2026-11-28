// A thin timeline strip under a race recording's <video>, showing one tick per incident
// marker logged during that recording. Native <video> has no concept of custom markers on
// its own scrubber, so this renders a separate duration-scaled track underneath instead --
// simplest thing that works, no player library needed (see the judging-system plan).
//
// `markers`: [{ id, offsetMs, label, isSelected }], offsetMs relative to the recording's
// own start (judging_events.markerOffsetMs, computed server-side at flag time).
// `durationMs`: total length of the recording; ticks position themselves as a percentage
// of it. `onSeek(offsetMs)`: called when a tick is clicked.
export default function RecordingMarkerStrip({ markers, durationMs, onSeek }) {
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : null;
  const items = Array.isArray(markers) ? markers.filter((m) => Number.isFinite(m?.offsetMs)) : [];

  return (
    <div className="space-y-1">
      <div className="relative h-6 rounded bg-muted">
        {safeDuration &&
          items.map((marker) => {
            const pct = Math.min(100, Math.max(0, (marker.offsetMs / safeDuration) * 100));
            return (
              <button
                key={marker.id}
                type="button"
                title={marker.label || `Marker at ${(marker.offsetMs / 1000).toFixed(1)}s`}
                onClick={() => onSeek?.(marker.offsetMs)}
                style={{ left: `${pct}%` }}
                className={`absolute top-0 -translate-x-1/2 h-full w-1.5 rounded-sm transition ${
                  marker.isSelected ? "bg-selected" : "bg-warn/80 hover:bg-warn"
                }`}
              />
            );
          })}
        {!safeDuration && (
          <div className="absolute inset-0 flex items-center justify-center text-[13px] text-faint-foreground">
            Waiting for recording duration...
          </div>
        )}
      </div>
      {safeDuration && items.length > 0 && (
        <div className="text-[13px] text-faint-foreground">
          {items.length} marker{items.length === 1 ? "" : "s"} on this recording -- click a tick to jump to it.
        </div>
      )}
    </div>
  );
}
