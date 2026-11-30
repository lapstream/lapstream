import { heatIdentity, roundNumber } from "@/lib/overlayUtils";
import { useRace } from "./RaceDataProvider";

// Where in the program the race on screen sits: which round, and which heat of it.
//
// Two facts, one card. They are the same two the title block carries in its grey detail
// line, named by the same helpers (`heatIdentity` / `roundNumber` in overlayUtils), promoted
// to a stat card so a scene can state them on their own -- a between-heats board, or the
// pilot grid's top strip beside the race status. It is built to the same
// four-part shape as `RaceStatusWidget` (accent rule, eyebrow, display headline, footer)
// so a strip carrying both reads as one graphics package rather than two designs.
//
// THE HEAT IS THE HEADLINE, with the round demoted to the footer. Both are needed to say
// where you are in the program, but the round is the slow-moving half -- it holds for an
// hour of racing, while the heat is what changes between one graphic and the next, and is
// therefore what someone glancing at the card is actually checking. The eyebrow says
// "Heat" so the headline needs no label of its own, exactly as "RACE STATUS" heads
// "RACING" on the card beside it.
//
// IN NO SCENE, ON PURPOSE. It is registered (the gallery, /overlay/solo/round-heat) so it is
// ready for a layout that needs it; the title block already names the round and heat. To put
// it in the pilot grid's strip: `.overlay-strip` is a three-track grid whose widths, gaps and
// insets total 1920 exactly, so a fourth slot has to be taken out of the other three by
// retuning `--strip-medium` / `--strip-small` in scenes.css.
//
// BOTH VALUES COME STRAIGHT FROM THE TIMING FEED, not the database program. `round` is
// `Race.RoundOrderNumber` and `information` is `Race.Information`, so this card describes
// the race the timing system is running right now -- which is the point, since the program
// row for it may not have been written yet. See docs/normalized-schema.md.

export default function RoundHeatWidget({ className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const session = normalized?.session || null;

  const round = roundNumber(session?.round);
  const heat = heatIdentity(session);

  // Holding state before the first message, matching the other cards: the card renders at
  // its true size so an OBS transform lined up against it fits the live one.
  const isPlaceholder = !normalized;

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div
        className="stat-card stat-card--round-heat"
        data-placeholder={isPlaceholder ? "on" : "off"}
      >
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Heat</div>
        {/* Dashed placeholders rather than hidden lines: the card must not change height
            between a feed that publishes these and one that does not, or it would jump in
            the scene at the moment a new heat is called up. */}
        <div className="overlay-display overlay-truncate stat-card__headline">{heat || "--"}</div>
        <div className="stat-card__footer">
          {/* Label first, unlike the other cards. Their footer figure is the fact and the
              label only names it; here the round is a supporting detail, so it reads as
              the phrase it would be spoken as -- "Round 6". */}
          <span className="overlay-eyebrow stat-card__meta">Round</span>
          <span className="stat-card__value">{round ?? "--"}</span>
        </div>
      </div>
    </div>
  );
}

// No options: the card states two facts and there is nothing on it worth hiding -- a
// round-only or heat-only version would be a differently shaped card, not this one with a
// switch. The export is kept so the registry entry looks like every other one.
export function paramsToProps() {
  return {};
}
