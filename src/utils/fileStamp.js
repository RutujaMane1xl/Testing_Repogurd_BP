// Timestamp for a downloaded filename: "2026-09-24_15-03-48".
//
// Without it the browser disambiguates repeat exports itself — "bugs (1).csv",
// "bugs (2).csv" — which records the order you clicked, not when the data was
// taken.
//
// Uses the viewer's own clock, matching the header clock: this names a file on
// their machine. Hyphens rather than colons because Windows forbids `:` in a
// filename, and year-first so exports sort chronologically in any folder.
export function fileStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` +
    `_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
  );
}

/** "bugs" -> "bugs-2026-09-24_15-03-48" */
export function stampedName(name) {
  return `${name}-${fileStamp()}`;
}
