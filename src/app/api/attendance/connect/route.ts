import { NextRequest, NextResponse } from "next/server";

import { connectAttendanceAction } from "@/app/attendance-actions";

/** Used by the browser extension. The token goes into the same HTTP-only cookie as a pasted one. */
export async function POST(request: NextRequest) {
  // Only TimeWise's own pages may connect an account, so another site can't swap in a different one
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origin = request.headers.get("origin");
  const isJson = request.headers.get("content-type")?.startsWith("application/json");
  if (!isJson || !origin || !URL.canParse(origin) || new URL(origin).host !== host) {
    return NextResponse.json({ status: "error" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const result = await connectAttendanceAction(
    String(body?.token ?? ""),
    String(body?.employeeId ?? "")
  );
  return NextResponse.json({ status: result.status });
}
