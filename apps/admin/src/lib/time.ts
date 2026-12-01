/** UTC, format YYYY-MM-DDTHH:MM:SSZ (Design 4.1). */
export const isoUtc = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * 86_400_000);

/** Staff screens show India time (PRD R-18). */
export function formatIst(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d)} IST`;
}

export const hoursBetween = (fromIso: string, to: Date): number =>
  (to.getTime() - new Date(fromIso).getTime()) / 3_600_000;

/** "7h 20m left" or "overdue 2h 5m" for the 24-hour clock (R-25). */
export function clockLabel(
  startedAt: string | null,
  now: Date,
): { text: string; late: boolean; soon: boolean } {
  if (!startedAt) return { text: "-", late: false, soon: false };
  const left = 24 - hoursBetween(startedAt, now);
  const abs = Math.abs(left);
  const h = Math.floor(abs);
  const m = Math.floor((abs - h) * 60);
  return left >= 0
    ? { text: `${h}h ${m}m left`, late: false, soon: left < 4 }
    : { text: `overdue ${h}h ${m}m`, late: true, soon: true };
}

const IST_MIN = 330;

/** End moment of a site: 11:59 pm India time on (day of `base` + `days`), as UTC text (PRD B-02). */
export function endMomentIst(base: Date, days: number): string {
  const ist = new Date(base.getTime() + IST_MIN * 60_000);
  const end =
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, 23, 59, 0) -
    IST_MIN * 60_000;
  return isoUtc(new Date(end));
}
