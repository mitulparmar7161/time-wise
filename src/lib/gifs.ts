import type { Media } from "@/lib/chat";

export type Gif = Extract<Media, { type: "gif" }>;
export interface FoundGif extends Gif {
  preview: string;
}

export class TooManySearches extends Error {}

const SEARCH_URL = "https://api.giphy.com/v1/gifs";
const RESULTS = 24;

// GIPHY wants browsers to ask it directly, and nothing it answers to be kept. Messages only have
// the id of a GIF, and this is where that one is.
const fileUrl = (id: string, file: string) => `https://i.giphy.com/media/${id}/${file}`;
export const getGifUrl = (id: string) => fileUrl(id, "200.webp");
/** Without motion. */
export const getStillUrl = (id: string) => fileUrl(id, "200_s.gif");

interface Answer {
  data?: {
    id: string;
    title?: string;
    images?: Record<string, { url?: string; webp?: string; width?: string; height?: string }>;
  }[];
}

/** GIFs that are fine to show at work, or the popular ones when nothing is searched for. */
export async function findGifs(
  key: string,
  search: string,
  signal: AbortSignal
): Promise<FoundGif[]> {
  const query = new URLSearchParams({ api_key: key, limit: String(RESULTS), rating: "g" });
  if (search) query.set("q", search.slice(0, 50));
  const response = await fetch(`${SEARCH_URL}/${search ? "search" : "trending"}?${query}`, {
    signal,
    referrerPolicy: "no-referrer",
  });
  if (response.status === 429) throw new TooManySearches();
  if (!response.ok) throw new Error(`GIPHY returned ${response.status}`);

  const { data = [] }: Answer = await response.json();
  return data.flatMap(({ id, title = "", images }) => {
    const size = images?.fixed_height;
    const small = images?.fixed_width_small ?? size;
    const preview = small?.webp ?? small?.url;
    const [width, height] = [Number(size?.width), Number(size?.height)];
    return preview && width && height
      ? [{ type: "gif" as const, id, title, width, height, preview }]
      : [];
  });
}
