import type { LogEntry } from "@/hooks/use-time-tracking";

export interface AttendancePunch {
  type: "IN" | "OUT";
  time: string;
}

export interface TodayAttendance {
  workDate: string;
  employeeName: string;
  requiredMinutes: number | null;
  hasSequenceError: boolean;
  punches: AttendancePunch[];
}

export interface AttendanceSession {
  sessionDate: string;
  startTime: string;
  totalBreakMinutes: number;
  totalBreakMs: number;
  isOnBreak: boolean;
  breakStartTime: string | null;
  logs: LogEntry[];
}

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The attendance API works in Indian dates, whatever time zone this code runs in. */
export const workDateInIndia = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);

/** Picks one employee's day out of the live attendance response, keeping only what the UI needs. */
export function parseLiveResponse(json: unknown, employeeId: string): TodayAttendance | null {
  const data = isRecord(json) ? json.data : null;
  const rows = isRecord(data) && Array.isArray(data.rows) ? data.rows : [];
  const row = rows.find((r) => isRecord(r) && String(r.employeeId) === employeeId);
  if (!isRecord(row)) return null;

  const punches = (Array.isArray(row.punches) ? row.punches : [])
    .flatMap((p): AttendancePunch[] => {
      if (!isRecord(p) || (p.eventType !== "IN" && p.eventType !== "OUT")) return [];
      const time = new Date(String(p.eventTime));
      return isNaN(time.getTime()) ? [] : [{ type: p.eventType, time: time.toISOString() }];
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  const requiredMinutes = Number(row.requiredMinutes);

  return {
    workDate: String(row.workDate ?? ""),
    employeeName: String(row.employeeName ?? ""),
    requiredMinutes: requiredMinutes > 0 ? requiredMinutes : null,
    hasSequenceError: row.hasSequenceError === true,
    punches,
  };
}

/** Turns punches into the session shape the dashboard uses. Null until the first punch in. */
export function toSession(today: TodayAttendance): AttendanceSession | null {
  const firstIn = today.punches.findIndex((p) => p.type === "IN");
  if (firstIn === -1) return null;

  const punches = today.punches.slice(firstIn);
  const logs: LogEntry[] = [];
  let totalBreakMs = 0;
  // Set while out. A repeated OUT keeps the first one, and a repeated IN changes nothing.
  let outSince: string | null = null;

  punches.forEach(({ type, time }, index) => {
    if (type === "OUT") {
      outSince ??= time;
      logs.push({ type: "break-start", timestamp: time, message: "Punched Out" });
      return;
    }

    if (outSince) {
      const breakMs = Date.parse(time) - Date.parse(outSince);
      totalBreakMs += breakMs;
      outSince = null;
      logs.push({
        type: "break-end",
        timestamp: time,
        message: `Punched In (${Math.floor(breakMs / 60000)}m break)`,
      });
      return;
    }

    logs.push({
      type: index === 0 ? "punch-in" : "break-end",
      timestamp: time,
      message: "Punched In",
    });
  });

  return {
    sessionDate: today.workDate,
    startTime: punches[0].time,
    totalBreakMinutes: Math.floor(totalBreakMs / 60000),
    totalBreakMs,
    isOnBreak: outSince !== null,
    breakStartTime: outSince,
    logs,
  };
}

/** Accepts a token however it was copied. Null if it can't be one or isn't safe to send in a header. */
export function cleanToken(input: string): string | null {
  const token = input
    .trim()
    .replace(/^authorization:\s*/i, "")
    .replace(/^bearer\s+/i, "")
    .replace(/^["']|["']$/g, "");
  return /^[A-Za-z0-9._~+/=-]{20,4096}$/.test(token) ? token : null;
}

/** Reads the employee id and expiry from a JWT. The API checks the token itself; this is a hint. */
export function readTokenClaims(token: string): {
  employeeId: string | null;
  expiresAt: number | null;
} {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims: unknown = JSON.parse(atob(payload));
    if (!isRecord(claims)) return { employeeId: null, expiresAt: null };

    const user = isRecord(claims.user) ? claims.user : {};
    const id = [claims.employeeId, claims.userId, claims.user_id, claims.id, user.id, claims.sub]
      .map(String)
      .find((value) => /^\d{1,10}$/.test(value));

    return {
      employeeId: id ?? null,
      expiresAt: typeof claims.exp === "number" ? claims.exp * 1000 : null,
    };
  } catch {
    return { employeeId: null, expiresAt: null };
  }
}
