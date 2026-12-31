import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import useCategories from "../../hooks/useCategories";
import { NamedRow, unusedName } from "../events/namedRows";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";

const UNDO_MS = 6000;
// The pilots' list that shows those in no category.
const NONE = "none";
const nameOf = (pilot) => pilot.nickname || pilot.name;
const inAny = (categories, pilotId) => categories.some(({ pilotIds }) => pilotIds.includes(pilotId));

// The pilots that `show` (a category's id, NONE, or "" for everyone) and the typed `search` leave, by name.
function listed({ pilots, categories, show, search }) {
  const wanted = search.trim().toLowerCase();
  const picked = categories.find(({ id }) => String(id) === show);
  return pilots
    .filter(({ id }) => (show === NONE ? !inAny(categories, id) : !picked || picked.pilotIds.includes(id)))
    .filter(({ name, nickname, teamName }) => [name, nickname, teamName].some((text) => text?.toLowerCase().includes(wanted)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

// Every pilot listed, with a tick for each category.
function PilotTable({ pilots, categories, onTick }) {
  return (
    <table aria-label="Pilots and their categories" className="w-full table-fixed text-[15px]">
      <thead className="text-left text-[13px] text-muted-foreground">
        <tr className="h-7">
          <th className="pl-1 font-medium">Pilot</th>
          <th className="font-medium">Team</th>
          {categories.map(({ id, name }) => (
            <th key={id} className={cn("truncate px-1 text-center font-medium", categories.length > 5 ? "w-24" : "w-32")} title={name}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pilots.map((pilot) => (
          <tr key={pilot.id} className="h-8 shadow-[inset_0_-1px_0_var(--secondary)] hover:bg-muted">
            <td className="truncate pl-1" title={pilot.name}>
              {nameOf(pilot)}
            </td>
            <td className="truncate text-muted-foreground">{pilot.teamName}</td>
            {categories.map(({ id, name, pilotIds }) => (
              <td key={id} className="text-center">
                <input
                  type="checkbox"
                  aria-label={`${nameOf(pilot)} is in ${name}`}
                  checked={pilotIds.includes(pilot.id)}
                  onChange={(e) => onTick(id, pilot.id, e.target.checked)}
                  className="h-4 w-4 align-middle accent-primary"
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// The search box and which pilots to show, over the table.
function Finder({ pilots, categories, search, onSearch, show, onShow }) {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <input
        aria-label="Search by name or team"
        placeholder="Search by name or team"
        autoComplete="off"
        className={cn(inputClass, "max-w-80")}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      <select aria-label="Show" className={cn(inputClass, "ml-auto w-auto")} value={show} onChange={(e) => onShow(e.target.value)}>
        <option value="">Everyone ({pilots.length})</option>
        {categories.map(({ id, name, pilotIds }) => (
          <option key={id} value={id}>
            {name} ({pilotIds.length})
          </option>
        ))}
        <option value={NONE}>In no category ({pilots.filter(({ id }) => !inAny(categories, id)).length})</option>
      </select>
    </div>
  );
}

// The categories themselves, beside the table: name, how many are in it, and removing it, with an Undo.
function CategoryList({ categories, change, toast }) {
  const [added, setAdded] = useState(null);
  const add = async () => {
    const name = unusedName("New category", categories.map((category) => category.name));
    if (await change(() => api.post("/api/categories", { name }))) setAdded(name);
  };
  const remove = async (category) => {
    if (!(await change(() => api.del(`/api/categories/${category.id}`)))) return;
    toast(`${category.name} is removed.`, "success", { duration: UNDO_MS, action: { label: "Undo", onClick: () => change(() => api.post("/api/categories", category)) } });
  };
  return (
    <section aria-label="Categories" className="flex flex-col gap-2 text-sm">
      <Eyebrow>Categories</Eyebrow>
      <p className="text-muted-foreground">Labels such as Club Members or Over 40. Use them to find pilots, and to give a group a leaderboard of its own.</p>
      {categories.map((category) => (
        <NamedRow
          key={category.id}
          name={category.name}
          count={category.pilotIds.length}
          isNew={added === category.name}
          onRename={(name) => change(() => api.patch(`/api/categories/${category.id}`, { name }))}
          onRemove={() => remove(category)}
        />
      ))}
      <Button className="self-start" onClick={add}>
        Add a category
      </Button>
    </section>
  );
}

// The Roster's Categories view: who is in each category, one row a pilot, and the categories themselves. Changes save as they
// are made. See docs/ideas/entrants.md, "Categories".
export default function CategoriesView() {
  const toast = useToast();
  const { categories, change } = useCategories(toast);
  const [pilots, setPilots] = useState(null);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState("");
  useEffect(() => {
    api.get("/api/pilots").then(setPilots, (error) => toast(error.message, "error"));
  }, [toast]);
  if (!categories || !pilots) return null;

  const tick = (categoryId, pilotId, on) => {
    const withTick = ({ id, pilotIds, ...rest }) => ({ ...rest, id, pilotIds: id !== categoryId ? pilotIds : on ? [...pilotIds, pilotId] : pilotIds.filter((other) => other !== pilotId) });
    change(() => api.patch(`/api/categories/${categoryId}`, { [on ? "add" : "remove"]: [pilotId] }), categories.map(withTick));
  };
  const rows = listed({ pilots, categories, show, search });
  const nobody = categories.length ? "Nobody here." : "There are no categories yet. Add one, then tick the pilots in it here.";
  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_256px]">
      <div className="flex min-w-0 flex-col gap-2.5">
        {categories.length > 0 && <Finder pilots={pilots} categories={categories} search={search} onSearch={setSearch} show={show} onShow={setShow} />}
        {categories.length > 0 && rows.length > 0 ? (
          <div className="overflow-x-auto">
            <PilotTable pilots={rows} categories={categories} onTick={tick} />
          </div>
        ) : (
          <p className="px-1 py-6 text-[15px] text-muted-foreground">{nobody}</p>
        )}
      </div>
      <CategoryList categories={categories} change={change} toast={toast} />
    </div>
  );
}
