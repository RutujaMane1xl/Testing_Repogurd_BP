/**
 * Timezone choices for organisation settings.
 *
 * A fixed list cannot serve a multi-tenant product, so "Custom…" reveals a
 * free-text IANA field — the same escape hatch ReportSchedulesModal already
 * uses, rather than a new pattern.
 *
 * NOTE: five other files (Profile, Schedules, RepositorySecurity and the two
 * schedule components) each declare their own TIMEZONES array, and they do not
 * agree — 6 zones, 8 zones, and 2-plus-custom respectively. They are left alone
 * here deliberately: consolidating them means editing working code, which is a
 * separate change. This file is the list to converge on when that happens.
 */
export const CUSTOM_TZ = "__custom__";

export const TZ_ZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
];

const SHORT = { "Asia/Kolkata": "IST", UTC: "UTC" };

export const TIMEZONE_OPTIONS = [
  ...TZ_ZONES.map((v) => ({ value: v, label: SHORT[v] ? `${v} (${SHORT[v]})` : v })),
  { value: CUSTOM_TZ, label: "Custom…" },
];

/** True when a saved zone is not one of the presets, so the custom field shows. */
export const isCustomZone = (tz) => !!tz && !TZ_ZONES.includes(tz);

/**
 * Does the browser recognise this IANA zone? Mirrors the server-side check, so
 * a typo is caught before saving rather than silently falling back to UTC when
 * a report renders.
 */
export function isValidZone(tz) {
  const v = String(tz || "").trim();
  if (!v) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/**
 * What the platform actually resolves a zone to. Intl accepts legacy
 * abbreviations, and some are traps: "EST" resolves to America/Panama, which
 * does NOT observe daylight saving, so it drifts an hour from US Eastern for
 * half the year. Surfacing the resolved id makes that visible before saving
 * instead of six months later.
 */
export function resolvedZone(tz) {
  if (!isValidZone(tz)) return null;
  try { return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone; }
  catch { return null; }
}

/** "02 Sep 2026, 3:51 PM" — matches the format used in report emails. */
export function nowIn(tz) {
  if (!isValidZone(tz)) return null;
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, day: "2-digit", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(new Date()).reduce((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}
