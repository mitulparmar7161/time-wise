"use server";

import { cookies } from "next/headers";

import { cleanToken, readTokenClaims, TodayAttendance } from "@/lib/attendance";
import { getSignInUrl } from "@/services/extension";
import {
  EMPLOYEE_COOKIE,
  fetchLiveAttendance,
  getSavedCredentials,
  isResourceManagementEnabled,
  TOKEN_COOKIE,
} from "@/services/resource-management";

const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export type AttendanceResult =
  | { status: "connected"; today: TodayAttendance | null }
  | { status: "disabled" | "disconnected" | "expired" | "error" };

export type ConnectResult =
  | { status: "connected"; today: TodayAttendance | null }
  | { status: "disabled" | "invalid-token" | "needs-employee-id" | "rejected" | "error" };

async function clearCookies() {
  const store = await cookies();
  store.delete(TOKEN_COOKIE);
  store.delete(EMPLOYEE_COOKIE);
}

export async function connectAttendanceAction(
  tokenInput: string,
  employeeIdInput = ""
): Promise<ConnectResult> {
  if (!isResourceManagementEnabled()) return { status: "disabled" };

  const token = cleanToken(String(tokenInput));
  if (!token) return { status: "invalid-token" };

  // The token's own id always wins, so a typed id can't point the sync at someone else.
  const claims = readTokenClaims(token);
  const typedId = String(employeeIdInput).trim();
  const employeeId = claims.employeeId ?? (/^\d{1,10}$/.test(typedId) ? typedId : null);
  if (!employeeId) return { status: "needs-employee-id" };

  const secondsLeft = claims.expiresAt
    ? Math.floor((claims.expiresAt - Date.now()) / 1000)
    : MAX_AGE_SECONDS;
  if (secondsLeft <= 0) return { status: "rejected" };

  const result = await fetchLiveAttendance(token, employeeId);
  if (result.status === "unauthorized") return { status: "rejected" };
  if (result.status === "error") return { status: "error" };

  const store = await cookies();
  const options = {
    httpOnly: true, // Page scripts can't read the token
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge: Math.min(secondsLeft, MAX_AGE_SECONDS),
  };
  store.set(TOKEN_COOKIE, token, options);
  store.set(EMPLOYEE_COOKIE, employeeId, options);

  return { status: "connected", today: result.today };
}

export async function getTodayAttendanceAction(): Promise<AttendanceResult> {
  if (!isResourceManagementEnabled()) return { status: "disabled" };

  const saved = await getSavedCredentials();
  if (!saved) return { status: "disconnected" };

  const result = await fetchLiveAttendance(saved.token, saved.employeeId);
  if (result.status === "unauthorized") {
    await clearCookies();
    return { status: "expired" };
  }
  if (result.status === "error") return { status: "error" };

  return { status: "connected", today: result.today };
}

/** Where to sign in for the browser extension, or null when it isn't offered here. */
export async function getSignInUrlAction(): Promise<string | null> {
  return getSignInUrl();
}

export async function disconnectAttendanceAction() {
  await clearCookies();
}
