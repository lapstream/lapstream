// Each kind of obstacle, a gate as many high as it is, and a bend and a timing point, as the Add menu and the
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
  bend: <path d="M8 32Q34 32 34 6" strokeWidth="3" strokeDasharray="4 5" />,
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
