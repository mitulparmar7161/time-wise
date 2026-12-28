/** Whether a request comes from one of our own pages, and not from another website. */
export function isOurPage({ headers }: Request) {
  try {
    const host = headers.get("x-forwarded-host") ?? headers.get("host");
    return new URL(headers.get("origin") ?? "").host === host;
  } catch {
    return false;
  }
}
