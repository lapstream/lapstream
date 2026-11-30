// Visible filler for an unassigned slot on a composite page.
//
// An empty slot rendering as nothing makes a half-built layout impossible to check
// against the video behind it, so the slot draws its own outline and name instead. Not
// for broadcast -- swap it for a real widget before the scene goes live.
export default function WidgetPlaceholder({ label = "Empty slot" }) {
  return (
    <div className="overlay-widget overlay-widget--placeholder">
      <span className="overlay-eyebrow overlay-widget__placeholder-label">{label}</span>
    </div>
  );
}
