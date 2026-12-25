export const SAND_FRAMES = ["black", "white", "oak"] as const;
export type SandFrame = (typeof SAND_FRAMES)[number];

/** How someone's sand picture looks. Everyone on the team board sees it. */
export interface SandLook {
  /** Like "#3f74c8" */
  color: string;
  /** Null picks whichever stands out on the page: black when it's light, white when it's dark. */
  frame: SandFrame | null;
}

export const SAND_COLORS = [
  { name: "Blue", color: "#3f74c8" },
  { name: "Pink", color: "#e0447f" },
  { name: "Orange", color: "#f26b1d" },
  { name: "Green", color: "#2f9e6e" },
  { name: "Purple", color: "#7d5bd0" },
  { name: "Teal", color: "#1d9aa8" },
  { name: "Red", color: "#cf3a34" },
  { name: "Gold", color: "#d39a1e" },
  { name: "Olive", color: "#7fa52b" },
  { name: "Slate", color: "#5b6b80" },
];

export const DEFAULT_LOOK: SandLook = { color: SAND_COLORS[0].color, frame: null };

/** Checks a look that came from a browser or from storage. */
export function parseLook(value: unknown): SandLook | null {
  if (typeof value !== "object" || value === null) return null;
  const { color, frame } = value as Record<string, unknown>;
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  return {
    color: color.toLowerCase(),
    frame: SAND_FRAMES.find((known) => known === frame) ?? null,
  };
}

/** The first colour nobody has yet. Once they're all taken, the one the fewest people have. */
export function pickFreeLook(taken: SandLook[]): SandLook {
  const count = (color: string) => taken.filter((look) => look.color === color).length;
  const [first] = [...SAND_COLORS].sort((a, b) => count(a.color) - count(b.color));
  return { color: first.color, frame: null };
}

/** Everyone's look. People who joined before there were colours get one that's still free. */
export function assignLooks(people: Iterable<[id: string, saved: unknown]>) {
  const looks = new Map<string, SandLook>();
  const without: string[] = [];
  for (const [id, saved] of people) {
    const look = parseLook(saved);
    if (look) looks.set(id, look);
    else without.push(id);
  }
  for (const id of without.sort()) looks.set(id, pickFreeLook([...looks.values()]));
  return looks;
}
