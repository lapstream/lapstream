// The under-review mark after a pilot's name: a flag raised against them waits on the head
// judge in the race being judged. The server says who (`derived.underReview`, carried on each
// entry as `underReview`); this only draws it, amber like a caution flag, sized to the name.
export default function ReviewFlag({ className = "" }) {
  return (
    <svg className={`overlay-review-flag ${className}`.trim()} viewBox="0 0 16 16" role="img" aria-label="Under review">
      <title>Under review</title>
      <path d="M3.5 1.5v13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <path d="M4.5 2h8.5l-2.25 3.25L13 8.5H4.5z" fill="currentColor" />
    </svg>
  );
}
