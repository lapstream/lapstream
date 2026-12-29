// Each kind of obstacle, a gate as many high as it is, a control point, a timing point and the starting grid, as the Add menu and the
// course's list draw it, in the text's colour.
const STACK = {
  1: <rect x="9" y="5" width="26" height="26" rx="6" strokeWidth="3.5" />,
  2: (
    <>
      <rect x="14" y="3" width="16" height="15" rx="4" strokeWidth="3" />
      <rect x="14" y="20" width="16" height="15" rx="4" strokeWidth="3" />
    </>
  ),
  3: (
    <>
      <rect x="15" y="2" width="14" height="10" rx="3" strokeWidth="2.5" />
      <rect x="15" y="14" width="14" height="10" rx="3" strokeWidth="2.5" />
      <rect x="15" y="26" width="14" height="10" rx="3" strokeWidth="2.5" />
    </>
  ),
};
const SHAPES = {
  flag: <path d="M17 34V12Q18 4 28 4" strokeWidth="3.5" />,
  tunnel: (
    <>
      <rect x="4" y="11" width="21" height="21" rx="5" strokeWidth="3" />
      <rect x="11" y="7.5" width="21" height="21" rx="5" strokeWidth="3" opacity=".6" />
      <rect x="18" y="4" width="21" height="21" rx="5" strokeWidth="3" opacity=".35" />
    </>
  ),
  dive: (
    <>
      <path d="M6 13L16 6H38L28 13Z" strokeWidth="3" strokeLinejoin="round" />
      <path d="M6 13V34M28 13V34M38 6V27" strokeWidth="3" />
    </>
  ),
  controlPoint: (
    <>
      <path d="M4 30Q12 12 22 16T40 8" strokeWidth="3" opacity=".5" />
      <circle cx="22" cy="16" r="5" strokeWidth="3" fill="var(--card)" />
    </>
  ),
  grid: (
    <>
      {[4, 14, 24, 34].map((x) => (
        <rect key={x} x={x} y="16" width="6" height="6" rx="1" strokeWidth="3" />
      ))}
    </>
  ),
  timingPoint: (
    <>
      <path d="M4 19H40" strokeWidth="3" opacity=".5" />
      <path d="M22 5V33" strokeWidth="4" />
    </>
  ),
};

export default function ObstacleIcon({ kind, high = 1, className = "" }) {
  return (
    <svg viewBox="0 0 44 38" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" className={`h-6 w-7 shrink-0 ${className}`}>
      {kind === "gate" ? STACK[high] : SHAPES[kind]}
    </svg>
  );
}
