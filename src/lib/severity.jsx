// Shared severity classification for scan findings.

export const LEVEL = {
  critical: { key: "critical", label: "Critical", cls: "bg-danger/15 text-danger", rank: 4 },
  risk: { key: "risk", label: "Security Risk", cls: "bg-danger/15 text-danger", rank: 3 },
  major: { key: "major", label: "Major", cls: "bg-warn/15 text-warn", rank: 2 },
  minor: { key: "minor", label: "Minor", cls: "bg-ok/15 text-ok", rank: 1 },
};

// A local / internal / private host that shouldn't be exposed in code.
export function isLocalOrInternal(s = "") {
  return (
    /(^|\/\/|@|:)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)\b/i.test(s) ||
    /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(s) ||
    /\b192\.168\.\d{1,3}\.\d{1,3}\b/.test(s) ||
    /\b172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/.test(s) ||
    /\.(local|internal|intranet|test|lan|corp)\b/i.test(s)
  );
}
// Insecure transport (non-TLS).
export function isInsecureHttp(s = "") {
  return /\bhttp:\/\//i.test(s);
}

// Map a finding to a severity level from its category, value and pattern severity.
export function severityLevel(f) {
  if (f.category === "secrets" || f.category === "credentials") return LEVEL.critical;
  if (f.category === "pii") return LEVEL.risk;
  if (f.category === "links" || f.category === "network") {
    if (isLocalOrInternal(f.match)) return LEVEL.risk;
    if (isInsecureHttp(f.match)) return LEVEL.major;
  }
  if (f.severity === "danger") return LEVEL.critical;
  if (f.severity === "warn") return LEVEL.major;
  return LEVEL.minor;
}

// A Common Feature row is status — "Exists" / "Does Not Exist" — so its cell
// says so rather than borrowing a defect's severity. Display only: `severityLevel`
// is untouched, so every count, filter, sort and rank stays exactly as it is.
export const FEATURE_TAG = { label: "Common Feature", cls: "bg-brand/15 text-brand" };

/** The words a finding's Severity cell should carry, wherever it is rendered. */
export function severityLabel(f) {
  return f?.category === "common-feature" ? FEATURE_TAG.label : severityLevel(f).label;
}

export function SeverityTag({ finding }) {
  const lvl = finding?.category === "common-feature" ? FEATURE_TAG : severityLevel(finding);
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${lvl.cls}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" /> {lvl.label}
    </span>
  );
}
