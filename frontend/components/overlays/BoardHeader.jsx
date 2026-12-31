// Characters a title can have before it takes a third line at full size, which the form chart has no room for.
const LONG_TITLE = 48;

// The heading of a full-screen board graphic: what it is, over what it measures or counts up to (`detail`). Right-aligned,
// because the show's title block holds the top-left of every scene: two blocks at opposite ends read as one
// header, and a title under the logo as a collision.
export default function BoardHeader({ title, detail }) {
  return (
    <div className="overlay-board-header">
      <div className="overlay-board-header__title" data-long={title.length > LONG_TITLE || undefined}>
        {title}
      </div>
      {detail && <div className="overlay-board-header__detail">{detail}</div>}
    </div>
  );
}
