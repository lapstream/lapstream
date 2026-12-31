import { inputClass } from "../ui/input";

// One category's places in a ranking, as the server has them, with where each pilot is in it all and, where `figureOf(pilotId)`
// is given, their figure.
function CategoryPlaces({ category, places, figureOf, pilotName }) {
  if (!places.length) return <p className="text-sm text-muted-foreground">Nobody in {category.name} is in it.</p>;
  return (
    <table aria-label={category.name} className="w-full text-sm">
      <thead>
        <tr className="text-[13px] text-faint-foreground">
          <th className="w-8 font-normal text-right">#</th>
          <th className="px-2 text-left font-normal">Pilot</th>
          {figureOf && <th aria-label="Figure" />}
          <th className="w-16 text-right font-normal">Overall</th>
        </tr>
      </thead>
      <tbody>
        {places.map(({ pilotId, place, tied, overall }) => (
          <tr key={pilotId}>
            <td className="py-0.5 text-right font-mono text-[13px] text-faint-foreground">{tied ? `=${place}` : place}</td>
            <td className="px-2 py-0.5">{pilotName(pilotId)}</td>
            {figureOf && <td className="py-0.5 text-right font-mono text-[13px] text-muted-foreground">{figureOf(pilotId)}</td>}
            <td className="py-0.5 text-right font-mono text-[13px] text-faint-foreground">{overall}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// A ranking on the panel, `children`, with a choice above it of one category's pilots alone, where there are categories.
// `ranks` is what NodePanel gives every ranking.
export default function Ranked({ ranks, figureOf, children }) {
  const { nodeId, categories, picked, onPick, pilotName } = ranks;
  if (!categories.length) return children;
  const category = categories.find(({ id }) => String(id) === picked);
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Pilots</span>
        <select className={inputClass} value={category ? picked : ""} onChange={(e) => onPick(e.target.value)}>
          <option value="">Everyone</option>
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {category ? <CategoryPlaces category={category} places={category.places[nodeId] ?? []} figureOf={figureOf} pilotName={pilotName} /> : children}
    </>
  );
}
