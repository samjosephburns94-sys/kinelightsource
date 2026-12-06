const df = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const day = (d: Date | null | undefined) => (d ? df.format(d) : "—");

export function ago(d: Date | null | undefined) {
  if (!d) return "never";
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 90) return "just now";
  const m = Math.round(s / 60); if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 36) return `${h} h ago`;
  const days = Math.round(h / 24); if (days < 45) return `${days} days ago`;
  return day(d);
}

/** Milliseconds since a moment (server pages render once per request, so "now" is the request time). */
export const since = (d: Date | null | undefined) => (d ? Date.now() - d.getTime() : Infinity);
/** A moment some days before the request. */
export const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);
