import { cookies } from "next/headers";

import {
  parseLiveResponse,
  readTokenClaims,
  TodayAttendance,
  workDateInIndia,
} from "@/lib/attendance";

export const TOKEN_COOKIE = "rm_token";
export const EMPLOYEE_COOKIE = "rm_employee_id";

const TIMEOUT_MS = 10_000;

export type LiveAttendanceResult =
  | { status: "ok"; today: TodayAttendance | null }
  | { status: "unauthorized" }
  | { status: "error" };

// Attendance sync stays off unless this is set.
const apiUrl = () => process.env.RESOURCE_MANAGEMENT_API_URL?.replace(/\/+$/, "") || null;

export const isResourceManagementEnabled = () => apiUrl() !== null;

/** The connected person's token and id. The id inside the token wins over the saved one. */
export async function getSavedCredentials() {
  const store = await cookies();
  const token = store.get(TOKEN_COOKIE)?.value;
  const employeeId =
    (token && readTokenClaims(token).employeeId) || store.get(EMPLOYEE_COOKIE)?.value;
  return token && employeeId ? { token, employeeId } : null;
}

/** Read-only: the only Resource Management request TimeWise makes. Never log the token. */
export async function fetchLiveAttendance(
  token: string,
  employeeId: string
): Promise<LiveAttendanceResult> {
  const params = new URLSearchParams({ date: workDateInIndia(), employeeId });

  try {
    const response = await fetch(`${apiUrl()}/attendance/live?${params}`, {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error", // Never forward the token to another address
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (response.status === 401 || response.status === 403) return { status: "unauthorized" };
    if (!response.ok) return { status: "error" };

    return { status: "ok", today: parseLiveResponse(await response.json(), employeeId) };
  } catch {
    return { status: "error" };
  }
}
