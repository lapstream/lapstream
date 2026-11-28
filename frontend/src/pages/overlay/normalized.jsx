import useRaceData from "../../../hooks/useRaceData";

// Overlay entry: dumps the normalized race feed for debugging; relies only on overlays.css.
export default function NormalizedDebug() {
  const { data } = useRaceData();
  const normalized = data?.normalized || {};

  return (
    <div className="normalized-overlay">
      <h1 className="normalized-overlay__title">Normalized Feed Debug</h1>
      <pre className="normalized-overlay__panel">
        {JSON.stringify(normalized, null, 2)}
      </pre>
    </div>
  );
}
