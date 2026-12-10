// Kingston runs on Pacific time; the server may not.
// These helpers keep all wall-clock math anchored to America/Los_Angeles.

const TZ = "America/Los_Angeles";

/**
 * A Kingston calendar day as "YYYY-MM-DD".
 *
 * The en-CA locale is what makes this SORTABLE, which is the whole reason it
 * exists alongside formatPacificDate(): comparing two days with `<` needs the
 * ISO-ordered form, not "Thu, Jul 2". Callers that only need to know whether
 * two instants fall on the same day can keep using formatPacificDate equality.
 */
export function pacificDay(instant: string | number | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(instant));
}

/**
 * A Kingston calendar month as "YYYY-MM" — the reporting period the Chamber
 * files on. Pacific, not UTC: an evening visit on the 31st belongs to that
 * month, not the next one.
 */
export function pacificMonth(instant: string | number | Date): string {
  return pacificDay(instant).slice(0, 7);
}

/** "2026-11" -> "November 2026". Returns the input unchanged if malformed. */
export function formatMonthLabel(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  // Mid-month noon UTC is the same calendar month in every timezone.
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${m[1]}-${m[2]}-15T12:00:00Z`),
  );
}

/** Today's date in Kingston as "YYYY-MM-DD". */
export function todayPacific(): string {
  return pacificDay(new Date());
}

/** Convert a Pacific wall time ("YYYY-MM-DD", "HH:mm") to a real ISO instant. */
export function pacificWallTimeToISO(dateStr: string, hhmm: string): string {
  // Find the UTC offset in effect on that date (handles PDT vs PST).
  const probe = new Date(`${dateStr}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    timeZoneName: "longOffset",
  }).formatToParts(probe);
  const offset =
    parts.find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") || "-08:00";
  return `${dateStr}T${hhmm}:00${offset}`;
}

/** Format an ISO instant as a Kingston wall-clock time, e.g. "2:35 PM". */
export function formatPacificTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Format an ISO instant as a Kingston date, e.g. "Thu, Jul 2". */
export function formatPacificDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

const NAIVE_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/**
 * Attach a real Pacific UTC offset to a naive "YYYY-MM-DDTHH:mm[:ss]" string
 * (what a `datetime-local` input submits), leaving anything that already
 * carries a Z/offset — or anything else unrecognized — unchanged.
 *
 * Load-bearing property: the naive wall-time PREFIX is preserved verbatim
 * ("2026-08-01T15:00" -> "2026-08-01T15:00:00-07:00"), not converted to a UTC
 * clock time. Callers rely on being able to `.slice(0, 16)` the result back
 * into a datetime-local input (the portal editor's round-trip) and on
 * pacificDateKey()-style date-prefix slicing continuing to work on it.
 */
export function normalizeEventTimestamp(value: string): string {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(value)) return value;
  if (!NAIVE_DATETIME_RE.test(value)) return value;
  return pacificWallTimeToISO(value.slice(0, 10), value.slice(11, 16));
}
