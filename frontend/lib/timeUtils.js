export function formatMs(ms) {
  if (ms === null || ms === undefined) return null;
  const seconds = ms / 1000;
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const remainder = (seconds % 60).toFixed(3).padStart(6, "0");
    return `${minutes}:${remainder}`;
  }
  return seconds.toFixed(3);
}

// An ISO timestamp as "14:32" when it is today, "12 Sep 14:32" otherwise, in the viewer's
// locale. Null for a missing or unreadable one.
export function formatStamp(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

// A moment as a local clock time, "14:32:07", from a millisecond timestamp or an ISO string.
// "N/A" for a missing or unreadable one.
export function formatClock(value) {
  if (value === null || value === undefined || value === "") return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
