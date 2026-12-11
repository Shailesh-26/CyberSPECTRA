// Log Lens times arrive already shifted to the viewer's chosen zone, as plain "YYYY-MM-DDTHH:MM:SS" text with no
// offset. They are formatted here without going through Date's own time zone, which would shift them again.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parts(iso: string) {
  const [d, t = "00:00:00"] = iso.split("T");
  const [Y, M, D] = d.split("-").map(Number);
  const [h = "0", m = "0", s = "0"] = t.replace("Z", "").split(":");
  return { Y, M, D, h: Number(h), m: Number(m), s: Math.floor(Number(s)) };
}
const two = (n: number) => String(n).padStart(2, "0");

export function fmtDay(iso: string) {
  const p = parts(iso);
  return `${p.D} ${MONTHS[p.M - 1]}`;
}
export function fmtTime(iso: string, seconds = false) {
  const p = parts(iso);
  return `${two(p.h)}:${two(p.m)}${seconds ? `:${two(p.s)}` : ""}`;
}
export function fmtWhen(iso: string, seconds = false) {
  return `${fmtDay(iso)}, ${fmtTime(iso, seconds)}`;
}
/** Local wall-clock text to an absolute UTC instant for the API (tz = minutes ahead of UTC). */
export function toUtc(iso: string, tz: number) {
  const p = parts(iso);
  return new Date(Date.UTC(p.Y, p.M - 1, p.D, p.h, p.m, p.s) - tz * 60000).toISOString().replace(".000Z", "Z");
}
/** An absolute UTC instant to wall-clock text in the viewer's zone. */
export function fromUtc(isoZ: string, tz: number) {
  return new Date(new Date(isoZ).getTime() + tz * 60000).toISOString().slice(0, 19);
}
export function addSeconds(iso: string, seconds: number) {
  const p = parts(iso);
  return new Date(Date.UTC(p.Y, p.M - 1, p.D, p.h, p.m, p.s) + seconds * 1000).toISOString().slice(0, 19);
}
export function zoneLabel(tz: number) {
  if (!tz) return "UTC";
  return `UTC${tz > 0 ? "+" : "-"}${two(Math.floor(Math.abs(tz) / 60))}:${two(Math.abs(tz) % 60)}`;
}
export function duration(seconds: number) {
  const m = Math.round(seconds / 60);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(h / 24)} days`;
}
