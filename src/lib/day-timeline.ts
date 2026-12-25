import type { LogEntry } from "@/hooks/use-time-tracking";

export interface DayBreak {
  start: number;
  end: number;
}

/** Breaks with a known start, in order. A break still running ends now. */
export function getBreaks(logs: LogEntry[], now: number): DayBreak[] {
  const breaks: DayBreak[] = [];
  let openSince: number | null = null;

  for (const { type, timestamp } of logs) {
    const time = Date.parse(timestamp);
    if (type === "break-start") openSince ??= time;
    if (type === "break-end" && openSince !== null) {
      breaks.push({ start: openSince, end: time });
      openSince = null;
    }
  }
  if (openSince !== null) breaks.push({ start: openSince, end: Math.max(openSince, now) });

  return breaks;
}

export interface DaySegment extends DayBreak {
  type: "work" | "break";
}

/** The day so far as stretches of work and breaks, in order. */
export function getSegments(start: number, now: number, breaks: DayBreak[]): DaySegment[] {
  const segments: DaySegment[] = [];
  let from = start;
  for (const { start: breakStart, end } of breaks) {
    if (breakStart > from) segments.push({ type: "work", start: from, end: breakStart });
    segments.push({ type: "break", start: breakStart, end });
    from = Math.max(from, end);
  }
  if (now > from) segments.push({ type: "work", start: from, end: now });
  return segments;
}

/** Time worked by a moment of the day. After now, it assumes no more breaks. */
export function workedAt(
  time: number,
  {
    start,
    now,
    breaks,
    workDoneMs,
  }: Record<"start" | "now" | "workDoneMs", number> & { breaks: DayBreak[] }
) {
  if (time >= now) return workDoneMs + (time - now);
  const onBreak = breaks.reduce((sum, b) => sum + Math.max(0, Math.min(b.end, time) - b.start), 0);
  return Math.max(0, Math.min(workDoneMs, time - start - onBreak));
}

/** "2h 45m", "45m" or "0m". */
export function formatDuration(ms: number) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${minutes}m`;
}

/** "02:45:00" */
export function formatClock(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/**
 * Which centred labels fit without touching each other or the labels at both ends.
 * All values are pixels along the track.
 */
export function pickLabels(
  centers: number[],
  labelWidth: number,
  { trackWidth, startWidth, endWidth }: Record<"trackWidth" | "startWidth" | "endWidth", number>
) {
  let lastEdge = startWidth;
  return centers.map((center) => {
    const fits =
      center - labelWidth / 2 >= lastEdge && center + labelWidth / 2 <= trackWidth - endWidth;
    if (fits) lastEdge = center + labelWidth / 2;
    return fits;
  });
}
