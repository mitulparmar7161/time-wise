import { pageview } from "@vercel/analytics";

/** Only these fixed names are ever sent, never anything about the person or their team. */
export type Feature =
  | "break"
  | "break-adjust"
  | "team-board"
  | "teammate-clock"
  | "attendance-sync"
  | "synced"
  | "guide"
  | "sand-look"
  | "theme";

const counted = new Set<Feature>();

/** Shows up as a page view, because the free Vercel plan has no custom events. Once per page load. */
export function countUse(feature: Feature) {
  if (counted.has(feature)) return;
  counted.add(feature);
  try {
    const path = `/use/${feature}`;
    pageview({ route: path, path });
  } catch {
    // Counting must never get in the way of the feature
  }
}
