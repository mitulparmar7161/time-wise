"use client";

import { useEffect, useState } from "react";

import { PickerPanel } from "@/components/features/picker-panel";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { Emoji, EmojiGroup, loadEmoji, searchEmoji } from "@/lib/emoji";

const MAX_RECENT = 16;
const FIRST: string[] = ["👍", "😂", "❤️", "🙌", "🔥", "🎉", "😅", "🙏"];

export function EmojiPicker({
  label = "Emoji",
  onPick,
  onClose,
}: {
  label?: string;
  onPick: (char: string) => void;
  onClose: () => void;
}) {
  const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useLocalStorage<string[]>("timewise_recent_emoji", FIRST);

  useEffect(() => {
    loadEmoji()
      .then(setGroups)
      .catch(() => setHasFailed(true));
  }, []);

  const pick = (char: string) => {
    setRecent([char, ...recent.filter((other) => other !== char)].slice(0, MAX_RECENT));
    onPick(char);
  };

  const found = groups && search.trim() ? searchEmoji(groups, search) : null;
  const names = new Map(groups?.flatMap(({ emoji }) => emoji.map((e) => [e.char, e])));

  return (
    <PickerPanel
      label={label}
      placeholder="Search emoji"
      search={search}
      onSearch={setSearch}
      onClose={onClose}
    >
      {found ? (
        found.length ? (
          <Group emoji={found} onPick={pick} />
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No emoji for this.</p>
        )
      ) : (
        <>
          <Group
            name="Recent"
            emoji={recent.map((char) => names.get(char) ?? { char, words: char })}
            onPick={pick}
          />
          {hasFailed && (
            <p className="py-4 text-sm text-muted-foreground">
              The others couldn&apos;t be loaded. Close this and open it again.
            </p>
          )}
          {groups?.map(({ name, emoji }) => (
            <Group key={name} name={name} emoji={emoji} onPick={pick} />
          ))}
        </>
      )}
    </PickerPanel>
  );
}

function Group({
  name,
  emoji,
  onPick,
}: {
  name?: string;
  emoji: Emoji[];
  onPick: (char: string) => void;
}) {
  return (
    <section
      aria-label={name ?? "Found"}
      // Groups out of view aren't drawn, because there are nearly 2000 emoji
      className="[contain-intrinsic-size:auto_400px] [content-visibility:auto]"
    >
      {name && <h4 className="py-1.5 text-xs font-semibold text-muted-foreground">{name}</h4>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]">
        {emoji.map(({ char, words }) => (
          <button
            key={char}
            type="button"
            title={words.split(" ").slice(0, 3).join(" ")}
            aria-label={words}
            onClick={() => onPick(char)}
            className="flex h-9 items-center justify-center rounded-lg text-2xl leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {char}
          </button>
        ))}
      </div>
    </section>
  );
}
