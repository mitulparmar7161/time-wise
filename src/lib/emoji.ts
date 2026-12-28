export interface Emoji {
  char: string;
  /** Its name and other words to find it by. */
  words: string;
}
export interface EmojiGroup {
  name: string;
  emoji: Emoji[];
}

/** Every emoji up to version 15, which phones and computers from 2023 on can show. */
export async function loadEmoji(): Promise<EmojiGroup[]> {
  // Made from emojibase-data (MIT licence, github.com/milesj/emojibase)
  const { default: groups } = await import("@/lib/emoji-data.json");
  return groups.map(({ name, emoji }) => ({
    name,
    emoji: emoji.split("|").map((entry) => {
      const space = entry.indexOf(" ");
      return { char: entry.slice(0, space), words: entry.slice(space + 1) };
    }),
  }));
}

/** Emoji that have every word of the search, or a word that starts like it. */
export function searchEmoji(groups: EmojiGroup[], search: string): Emoji[] {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  return groups
    .flatMap(({ emoji }) => emoji)
    .filter(({ words }) => terms.every((term) => ` ${words}`.includes(` ${term}`)));
}

const ONLY_EMOJI =
  /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\s\u{e0020}-\u{e007f}])+$/u;
const MOST_SHOWN_BIG = 3;

/** One to three emoji without any words are shown big. */
export function isBigEmoji(text: string) {
  if (!text || text.length > 60 || !ONLY_EMOJI.test(text)) return false;
  const count = [...new Intl.Segmenter().segment(text.replace(/\s/g, ""))].length;
  return count <= MOST_SHOWN_BIG;
}
