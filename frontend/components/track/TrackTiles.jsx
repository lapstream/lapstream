import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import TrackPicture from "./TrackPicture";
import { dayOf, isAt, racedAt, titleOf } from "@/lib/findByEvent";
import { keyOf } from "./findTracks";

const PICTURE = "block overflow-hidden rounded-md";

// When a track in the list was flown and where, or that it is the event's now.
function When({ item: { track, by, matched }, sort, eventId }) {
  if (isAt(track, eventId)) return <span className="text-ok">This event&apos;s track now</span>;
  if (!by?.lastRaceAt) return "Not flown yet";
  const day = dayOf(by.lastRaceAt);
  const times = racedAt(track).length;
  if (sort === "most" && !matched && times > 1) return `Flown ${times} times · last ${day}`;
  return (
    <>
      <span className={matched ? "text-link" : ""}>{day}</span> · {track.name ? by.name : "not saved by name"}
    </>
  );
}

// The tile one row up or down from `here` and nearest to being straight above or below it, as a row holds as many as fit.
function nextRow(tiles, here, down) {
  const from = here.getBoundingClientRect();
  const places = tiles.map((tile) => ({ tile, at: tile.getBoundingClientRect() })).filter(({ at }) => (down ? at.top > from.top + 4 : at.top < from.top - 4));
  const row = (down ? Math.min : Math.max)(...places.map(({ at }) => at.top));
  const inRow = places.filter(({ at }) => Math.abs(at.top - row) < 4);
  return inRow.sort((a, b) => Math.abs(a.at.left - from.left) - Math.abs(b.at.left - from.left))[0]?.tile;
}

// The pictures to choose a track from, `items` as findTracks lists them. The arrow keys go from one to the next, choosing it. With
// `drawNew`, the address of an empty map, drawing one comes first.
export default function TrackTiles({ items, picked, sort, eventId, drawNew, onPick }) {
  const list = useRef(null);
  const moveBy = (e) => {
    const here = e.target.closest("[data-track]");
    if (!here || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const tiles = [...list.current.querySelectorAll("[data-track]")];
    const beside = tiles[tiles.indexOf(here) + (e.key === "ArrowRight" ? 1 : -1)];
    const next = e.key === "ArrowDown" || e.key === "ArrowUp" ? nextRow(tiles, here, e.key === "ArrowDown") : beside;
    if (!next) return;
    next.focus();
    onPick(next.dataset.track);
  };
  // The one chosen before, when somebody comes back to the page, may be a long way down.
  useEffect(() => {
    list.current.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <ul ref={list} onKeyDown={moveBy} className="grid grid-cols-[repeat(auto-fill,minmax(186px,1fr))] gap-x-2.5 gap-y-3 max-[480px]:grid-cols-2">
      {drawNew && (
        <li>
          <Link to={drawNew} state={{ draw: true }} className="group block rounded-md">
            <span className={cn(PICTURE, "grid aspect-[200/128] place-items-center bg-button group-hover:bg-button-hover")}>
              <Plus size={26} aria-hidden="true" />
            </span>
            <span className="mt-1 block font-cond text-[15px] font-semibold leading-tight">Draw a new track</span>
            <span className="block text-[13px] leading-snug text-muted-foreground">Start with an empty map</span>
          </Link>
        </li>
      )}
      {items.map((item) => {
        const { track } = item;
        const key = keyOf(track);
        const isPicked = key === picked;
        return (
          <li key={key}>
            <button type="button" data-track={key} aria-pressed={isPicked} title={titleOf(track)} onClick={() => onPick(key)} className="group block w-full rounded-md text-left focus-visible:outline-none">
              <span
                className={cn(
                  PICTURE,
                  "bg-field group-hover:bg-muted group-focus-visible:outline-3 group-focus-visible:-outline-offset-3 group-focus-visible:outline-ring",
                  isPicked && "outline-2 -outline-offset-2 outline-selected group-focus-visible:outline-selected"
                )}
              >
                <TrackPicture track={track} />
              </span>
              <span className="mt-1 flex items-baseline gap-2">
                <span className="line-clamp-2 min-w-0 flex-1 font-cond text-[15px] font-semibold leading-tight">{titleOf(track)}</span>
                {track.lapMetres && <span className="text-[13px] text-muted-foreground">{track.lapMetres} m</span>}
              </span>
              <span className="block truncate text-[13px] leading-snug text-muted-foreground">
                <When item={item} sort={sort} eventId={eventId} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
