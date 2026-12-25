import { NextRequest, NextResponse } from "next/server";

import { isExtensionAvailable, zipExtension } from "@/services/extension";

/** Downloads the browser extension. */
export async function GET(request: NextRequest) {
  if (!isExtensionAvailable()) {
    return NextResponse.json({ status: "not-available" }, { status: 404 });
  }

  const zip = await zipExtension(request.nextUrl.origin);
  return new NextResponse(zip, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="timewise-extension.zip"',
      "cache-control": "no-store",
    },
  });
}
